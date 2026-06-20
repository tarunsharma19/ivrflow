import { Router } from 'express';
import type { Response } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { attachDraftAudioToCampaign, generateAndStoreCampaignScript } from '../lib/campaign-audio.js';
import { type CampaignAudioKind, campaignScriptStorageKey, draftScriptStorageKey } from '../lib/openai-tts.js';
import { DEFAULT_TTS_SETTINGS, parseTtsSettings, ttsSettingsSchema } from '../lib/tts-settings.js';
import { prisma } from '../lib/prisma.js';
import { outboundQueue } from '../lib/queues.js';
import { HttpError } from '../lib/error-handler.js';
import { logger } from '../lib/logger.js';
import { maskPhoneE164 } from '../lib/phone.js';
import { getObjectStream } from '../lib/storage.js';
import { asTelephonyProvider, placeOutboundCall } from '../lib/telephony.js';

export const campaignsRouter = Router();

const upsertSchema = z.object({
  clientId: z.string(),
  name: z.string().min(1),
  purpose: z.string().optional(),
  callMode: z.enum(['recorded_ivr', 'live_ai']).default('recorded_ivr'),
  scriptText: z.string().optional(),
  audioUrl: z.string().url().optional(),
  aiSystemPrompt: z.string().optional(),
  aiMaxDurationSec: z.number().int().min(30).max(3600).default(300),
  aiEndPhrase: z.string().optional(),
  voice: z.string().optional(),
  language: z.string().default('hi-IN'),
  dtmfActionMap: z.record(z.string()).default({}),
  retryPolicy: z
    .object({
      maxAttempts: z.number().int().min(0).default(2),
      retryDelaySec: z.number().int().min(0).default(1800),
      retryOn: z.array(z.string()).default(['busy', 'no_answer']),
    })
    .default({ maxAttempts: 2, retryDelaySec: 1800, retryOn: ['busy', 'no_answer'] }),
  quietHours: z
    .object({
      start: z.string().default('09:00'),
      end: z.string().default('20:00'),
      tz: z.string().default('Asia/Kolkata'),
    })
    .default({ start: '09:00', end: '20:00', tz: 'Asia/Kolkata' }),
  concurrency: z.number().int().min(1).max(200).default(10),
  record: z.boolean().default(true),
  amd: z.boolean().default(false),
  allowDuplicate: z.boolean().default(false),
  telephonyProvider: z.enum(['plivo', 'twilio']).default('plivo'),
  draftAudioId: z.string().uuid().optional(),
  press1DraftAudioId: z.string().uuid().optional(),
  press2DraftAudioId: z.string().uuid().optional(),
  noResponseDraftAudioId: z.string().uuid().optional(),
  invalidDraftAudioId: z.string().uuid().optional(),
  dtmfFollowUpMessages: z.record(z.unknown()).default({}),
  ttsSettings: ttsSettingsSchema.partial().optional(),
});

const synthesizeSchema = z.object({
  scriptText: z.string().min(1),
  language: z.string().default('hi-IN'),
  kind: z.enum(['main', 'press_1', 'press_2', 'no_response', 'invalid']).default('main'),
  campaignId: z.string().optional(),
  draftId: z.string().uuid().optional(),
  ttsSettings: ttsSettingsSchema.partial().optional(),
});

async function streamMp3(key: string, res: Response): Promise<void> {
  const stream = await getObjectStream(key);
  res.setHeader('Content-Type', 'audio/mpeg');
  res.setHeader('Cache-Control', 'private, max-age=60');
  stream.pipe(res);
}

campaignsRouter.post('/synthesize-script', async (req, res) => {
  const body = synthesizeSchema.parse(req.body);
  const result = await generateAndStoreCampaignScript({
    scriptText: body.scriptText,
    language: body.language,
    kind: body.kind,
    campaignId: body.campaignId,
    draftId: body.draftId,
    tts: body.ttsSettings,
  });
  res.json(result);
});

function kindFromSlug(slug: string): CampaignAudioKind {
  if (slug === 'press-1-audio') return 'press_1';
  if (slug === 'press-2-audio') return 'press_2';
  if (slug === 'no-response-audio') return 'no_response';
  if (slug === 'invalid-audio') return 'invalid';
  return 'main';
}

campaignsRouter.get('/draft/:draftId/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio)', async (req, res) => {
  const draftId = req.params.draftId;
  if (!draftId) throw new HttpError(400, 'missing_draft_id');
  const kind = kindFromSlug(req.params.kind ?? 'script-audio');
  try {
    await streamMp3(draftScriptStorageKey(draftId, kind), res);
  } catch {
    res.status(404).json({ error: 'audio_not_found' });
  }
});

campaignsRouter.get('/', async (req, res) => {
  const clientId = req.query.clientId as string | undefined;
  const campaigns = await prisma.campaign.findMany({
    where: clientId ? { clientId } : undefined,
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { contacts: true } } },
  });
  res.json({ campaigns });
});

campaignsRouter.post('/', async (req, res) => {
  const data = upsertSchema.parse(req.body);
  const {
    draftAudioId,
    press1DraftAudioId,
    press2DraftAudioId,
    noResponseDraftAudioId,
    invalidDraftAudioId,
    dtmfFollowUpMessages,
    ttsSettings,
    ...campaignData
  } = data;
  const client = await prisma.client.findUnique({ where: { id: data.clientId } });
  if (!client) throw new HttpError(404, 'client_not_found');
  if (data.telephonyProvider !== client.telephonyProvider) {
    throw new HttpError(400, 'campaign_provider_must_match_client', {
      clientProvider: client.telephonyProvider,
    });
  }
  const campaign = await prisma.campaign.create({
    data: {
      ...campaignData,
      dtmfFollowUpMessages: dtmfFollowUpMessages as Prisma.InputJsonValue,
      ttsSettings: parseTtsSettings(ttsSettings ?? DEFAULT_TTS_SETTINGS),
      createdById: req.auth?.sub,
    },
  });
  if (draftAudioId) {
    await attachDraftAudioToCampaign(campaign.id, draftAudioId, 'main');
  }
  if (press1DraftAudioId) await attachDraftAudioToCampaign(campaign.id, press1DraftAudioId, 'press_1');
  if (press2DraftAudioId) await attachDraftAudioToCampaign(campaign.id, press2DraftAudioId, 'press_2');
  if (noResponseDraftAudioId) await attachDraftAudioToCampaign(campaign.id, noResponseDraftAudioId, 'no_response');
  if (invalidDraftAudioId) await attachDraftAudioToCampaign(campaign.id, invalidDraftAudioId, 'invalid');
  if (draftAudioId || press1DraftAudioId || press2DraftAudioId || noResponseDraftAudioId || invalidDraftAudioId) {
    const updated = await prisma.campaign.findUnique({ where: { id: campaign.id } });
    return res.status(201).json({ campaign: updated });
  }
  res.status(201).json({ campaign });
});

campaignsRouter.get('/:id/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio)', async (req, res) => {
  const id = req.params.id;
  if (!id) throw new HttpError(400, 'missing_campaign_id');
  const campaign = await prisma.campaign.findUnique({ where: { id } });
  if (!campaign) return res.status(404).json({ error: 'not_found' });
  const kind = kindFromSlug(req.params.kind ?? 'script-audio');
  try {
    await streamMp3(campaignScriptStorageKey(id, kind), res);
  } catch {
    res.status(404).json({ error: 'audio_not_found' });
  }
});

campaignsRouter.get('/:id', async (req, res) => {
  const campaign = await prisma.campaign.findUnique({
    where: { id: req.params.id },
    include: {
      automationRules: true,
      _count: { select: { contacts: true, callAttempts: true } },
    },
  });
  if (!campaign) return res.status(404).json({ error: 'not_found' });
  res.json({ campaign });
});

campaignsRouter.get('/:id/progress', async (req, res) => {
  const campaignId = req.params.id;
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { id: true, name: true, status: true, _count: { select: { contacts: true, callAttempts: true } } },
  });
  if (!campaign) return res.status(404).json({ error: 'not_found' });

  const [contactByStatus, attemptByStatus, recentAttempts] = await Promise.all([
    prisma.contact.groupBy({
      by: ['status'],
      where: { campaignId },
      _count: { _all: true },
    }),
    prisma.callAttempt.groupBy({
      by: ['status'],
      where: { campaignId },
      _count: { _all: true },
    }),
    prisma.callAttempt.findMany({
      where: { campaignId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { contact: true },
    }),
  ]);

  res.json({
    campaign,
    contacts: contactByStatus.map((x) => ({ status: x.status, count: x._count._all })),
    attempts: attemptByStatus.map((x) => ({ status: x.status, count: x._count._all })),
    recentAttempts,
  });
});

campaignsRouter.patch('/:id', async (req, res) => {
  const data = upsertSchema.omit({ clientId: true }).partial().parse(req.body);
  const { ttsSettings, dtmfFollowUpMessages, ...patchData } = data;
  const current = await prisma.campaign.findUnique({
    where: { id: req.params.id },
    include: { client: true },
  });
  if (!current) throw new HttpError(404, 'not_found');
  if (data.telephonyProvider && data.telephonyProvider !== current.client.telephonyProvider) {
    throw new HttpError(400, 'campaign_provider_must_match_client', {
      clientProvider: current.client.telephonyProvider,
    });
  }
  const updateData = {
    ...patchData,
    ...(ttsSettings !== undefined && {
      ttsSettings: parseTtsSettings({
        ...parseTtsSettings(current.ttsSettings),
        ...ttsSettings,
      }),
    }),
    ...(dtmfFollowUpMessages !== undefined && {
      dtmfFollowUpMessages: dtmfFollowUpMessages as Prisma.InputJsonValue,
    }),
  };
  const campaign = await prisma.campaign.update({ where: { id: req.params.id }, data: updateData });
  res.json({ campaign });
});

campaignsRouter.post('/:id/start', async (req, res) => {
  const campaign = await prisma.campaign.findUnique({
    where: { id: req.params.id },
    include: { client: true },
  });
  if (!campaign) throw new HttpError(404, 'not_found');
  if (campaign.status === 'running') return res.json({ queued: 0, message: 'already_running' });

  await prisma.campaign.update({ where: { id: req.params.id }, data: { status: 'running' } });

  const contacts = await prisma.contact.findMany({
    where: { campaignId: req.params.id, status: 'pending' },
    select: { id: true },
  });

  if (contacts.length > 0) {
    await outboundQueue.addBulk(
      contacts.map((c) => ({
        name: 'call',
        data: { contactId: c.id, campaignId: req.params.id, retryCount: 0 },
      })),
    );
    await prisma.contact.updateMany({
      where: { campaignId: req.params.id, status: 'pending' },
      data: { status: 'queued' },
    });
  }

  logger.info({ campaignId: req.params.id, queued: contacts.length }, 'campaign started');
  res.json({ queued: contacts.length });
});

campaignsRouter.post('/:id/pause', async (req, res) => {
  await prisma.campaign.update({ where: { id: req.params.id }, data: { status: 'paused' } });
  res.json({ status: 'paused' });
});

campaignsRouter.post('/:id/stop', async (req, res) => {
  await prisma.campaign.update({ where: { id: req.params.id }, data: { status: 'completed' } });
  res.json({ status: 'completed' });
});

campaignsRouter.post('/:id/test-call', async (req, res) => {
  const { phone } = z.object({ phone: z.string() }).parse(req.body);
  const p = parsePhoneNumberFromString(phone, 'IN');
  if (!p?.isValid()) throw new HttpError(400, 'invalid_phone');
  const phoneE164 = p.number;

  const campaign = await prisma.campaign.findUnique({
    where: { id: req.params.id },
    include: { client: true },
  });
  if (!campaign) throw new HttpError(404, 'not_found');
  if (campaign.callMode === 'recorded_ivr' && !campaign.audioUrl) {
    throw new HttpError(400, 'campaign_script_audio_required', {
      hint: 'Generate and save script audio before placing a test call.',
    });
  }
  if (campaign.callMode === 'live_ai' && !campaign.aiSystemPrompt) {
    throw new HttpError(400, 'campaign_ai_prompt_required', {
      hint: 'Set an AI system prompt before placing a live AI test call.',
    });
  }
  const followUps = (campaign.dtmfFollowUpMessages ?? {}) as Record<string, unknown>;
  const press1 = (followUps.press_1 ?? {}) as { scriptText?: string; audioUrl?: string };
  const press2 = (followUps.press_2 ?? {}) as { scriptText?: string; audioUrl?: string };
  if (press1.scriptText && !press1.audioUrl) {
    throw new HttpError(400, 'campaign_press_1_audio_required', {
      hint: 'Generate and save follow-up audio for key 1 before test call.',
    });
  }
  if (press2.scriptText && !press2.audioUrl) {
    throw new HttpError(400, 'campaign_press_2_audio_required', {
      hint: 'Generate and save follow-up audio for key 2 before test call.',
    });
  }

  const callAttempt = await prisma.callAttempt.create({
    data: {
      campaignId: req.params.id,
      status: 'dialing',
      isTestCall: true,
      provider: asTelephonyProvider(campaign.telephonyProvider),
    },
  });

  const provider = asTelephonyProvider(campaign.telephonyProvider);
  const base = process.env.PUBLIC_BASE_URL ?? '';
  const callerId =
    campaign.client?.defaultCallerId ??
    (provider === 'twilio' ? process.env.TWILIO_CALLER_ID : process.env.PLIVO_CALLER_ID) ??
    '';
  if (!callerId) throw new HttpError(400, `missing_${provider}_caller_id`);

  let result: { providerCallId: string };
  try {
    result = await placeOutboundCall({
      provider,
      from: callerId,
      to: phoneE164,
      campaignId: req.params.id,
      callAttemptId: callAttempt.id,
      baseUrl: base,
      record: Boolean(campaign.record),
    });
  } catch (err) {
    await prisma.callAttempt.update({
      where: { id: callAttempt.id },
      data: { status: 'failed' },
    });
    const message = String(err);
    if (message.includes('twilio_public_base_url_required')) {
      return res.status(400).json({
        error: 'twilio_public_base_url_required',
        details: 'Set PUBLIC_BASE_URL to your HTTPS ngrok/cloudflared URL for Twilio webhooks.',
      });
    }
    return res.status(400).json({ error: 'telephony_call_failed', details: message });
  }
  await prisma.callAttempt.update({
    where: { id: callAttempt.id },
    data: {
      provider,
      providerCallId: result.providerCallId || null,
      plivoCallUuid: provider === 'plivo' ? result.providerCallId || null : null,
      status: 'ringing',
    },
  });

  logger.info(
    { callAttemptId: callAttempt.id, phone: maskPhoneE164(phoneE164), provider, providerCallId: result.providerCallId },
    'test call placed',
  );
  res.json({
    callAttemptId: callAttempt.id,
    provider,
    callerIdUsed: callerId,
    providerCallId: result.providerCallId,
    plivoCallUuid: provider === 'plivo' ? result.providerCallId : null,
    phone: phoneE164,
  });
});
