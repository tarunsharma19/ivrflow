/**
 * Plivo webhook handlers.
 * IMPORTANT: Plivo expects an XML response from `answer` and `dtmf` URLs.
 * All other handlers can return 200 with empty body, but should be fast.
 */
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { validatePlivoSignature } from '../lib/plivo.js';
import { publicCampaignFollowUpAudioUrl, publicCampaignScriptAudioUrl, putObject } from '../lib/storage.js';
import { validateTwilioSignature } from '../lib/twilio.js';
import { automationQueue, retryQueue } from '../lib/queues.js';
import {
  buildAnswerXml,
  buildLiveAiStreamXml,
  buildPlayAndHangupXml,
  buildThankYouXml,
  mapHangupStatus,
  type TelephonyProvider,
} from '../lib/telephony.js';

export const webhookRouter = Router();

function verifyPlivoOrSkip(req: import('express').Request): boolean {
  const token = process.env.PLIVO_AUTH_TOKEN;
  if (!token) return true;
  const signature = req.header('X-Plivo-Signature-V3') ?? '';
  const nonce = req.header('X-Plivo-Signature-V3-Nonce') ?? '';
  const protocol = req.header('x-forwarded-proto') ?? req.protocol;
  const host = req.header('x-forwarded-host') ?? req.header('host') ?? '';
  const url = `${protocol}://${host}${req.originalUrl}`;
  const params = Object.entries(req.body ?? {}).reduce<Record<string, string>>((acc, [k, v]) => {
    acc[k] = String(v);
    return acc;
  }, {});
  return validatePlivoSignature({
    method: req.method === 'GET' ? 'GET' : 'POST',
    url,
    nonce,
    signature,
    authToken: token,
    params,
  });
}

function verifyTwilioOrSkip(req: import('express').Request): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token) return true;
  const signature = req.header('X-Twilio-Signature') ?? '';
  const url = `${process.env.PUBLIC_BASE_URL ?? ''}${req.originalUrl}`;
  const params = Object.entries(req.body ?? {}).reduce<Record<string, string>>((acc, [k, v]) => {
    acc[k] = String(v);
    return acc;
  }, {});
  return validateTwilioSignature({ url, signature, authToken: token, params });
}

async function handleAnswer(
  provider: TelephonyProvider,
  req: import('express').Request,
  res: import('express').Response,
): Promise<void> {
  const campaignId = req.params.campaignId;
  const callAttemptId = req.params.callAttemptId;
  if (!campaignId || !callAttemptId) {
    res.status(400).send('missing params');
    return;
  }

  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) {
    res.status(404).send('campaign not found');
    return;
  }

  const providerCallId = getProviderCallId(provider, req.body);
  await prisma.callEvent.create({
    data: { callAttemptId, kind: 'answered', payload: req.body },
  });
  await prisma.callAttempt.update({
    where: { id: callAttemptId },
    data: {
      provider,
      providerCallId: providerCallId || undefined,
      plivoCallUuid: provider === 'plivo' ? providerCallId || undefined : undefined,
      status: 'in_progress',
      startedAt: new Date(),
    },
  });

  if (campaign.callMode === 'live_ai') {
    await enqueueAutomations(campaignId, callAttemptId, 'answered');
  }

  const base = process.env.PUBLIC_BASE_URL ?? '';
  if (campaign.callMode === 'live_ai') {
    const wsBase = base.replace(/^http:/, 'ws:').replace(/^https:/, 'wss:');
    const streamUrl = `${wsBase}/webhooks/plivo/stream/${campaignId}/${callAttemptId}`;
    const xml = buildLiveAiStreamXml({ provider, streamUrl });
    res.type('text/xml').send(xml);
    return;
  }
  const dtmfAction = `${base}/webhooks/${provider}/dtmf/${campaignId}/${callAttemptId}`;
  const voice = campaign.voice ?? process.env.PLIVO_DEFAULT_VOICE ?? 'Aditi';
  const language = campaign.language ?? 'hi-IN';
  if (!campaign.audioUrl) {
    logger.warn({ campaignId }, 'campaign missing generated script audio');
    res.status(500).type('text/plain').send('campaign_audio_missing');
    return;
  }
  const scriptAudioUrl = publicCampaignScriptAudioUrl(campaignId);
  const enabledDigits = getEnabledDigits(campaign.dtmfFollowUpMessages);
  if (enabledDigits.length === 0) {
    const xml = buildPlayAndHangupXml({
      provider,
      audioUrl: scriptAudioUrl,
      textFallback: campaign.scriptText ?? 'धन्यवाद।',
      language,
      voice,
    });
    res.type('text/xml').send(xml);
    return;
  }
  const xml = buildAnswerXml({
    provider,
    dtmfActionUrl: dtmfAction,
    language,
    voice,
    audioUrl: scriptAudioUrl,
    timeoutSec: 15,
    validDigits: enabledDigits.join(''),
  });
  res.type('text/xml').send(xml);
}

async function handleDtmf(
  provider: TelephonyProvider,
  req: import('express').Request,
  res: import('express').Response,
): Promise<void> {
  const campaignId = req.params.campaignId;
  const callAttemptId = req.params.callAttemptId;
  if (!campaignId || !callAttemptId) {
    res.status(400).send('missing params');
    return;
  }
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
  if (!campaign) {
    res.status(404).send('campaign not found');
    return;
  }
  const digits: string = req.body?.Digits ?? '';
  const enabledDigits = getEnabledDigits(campaign.dtmfFollowUpMessages);
  const isEnabledPress1 = digits === '1' && enabledDigits.includes('1');
  const isEnabledPress2 = digits === '2' && enabledDigits.includes('2');
  const key = isEnabledPress1 ? 'one' : isEnabledPress2 ? 'two' : digits ? 'invalid' : 'none';

  await prisma.callEvent.create({
    data: { callAttemptId, kind: 'dtmf', payload: req.body },
  });
  await prisma.callAttempt.update({ where: { id: callAttemptId }, data: { dtmfKey: key } });

  if (isEnabledPress1) await enqueueAutomations(campaignId, callAttemptId, 'press_1');
  else if (isEnabledPress2) await enqueueAutomations(campaignId, callAttemptId, 'press_2');

  logger.info({ callAttemptId, key }, 'dtmf captured');
  if (isEnabledPress1 || isEnabledPress2) {
    const followUpKind = isEnabledPress1 ? 'press_1' : 'press_2';
    const followUps = (campaign.dtmfFollowUpMessages ?? {}) as Record<string, unknown>;
    const followUp = (followUps[followUpKind] ?? {}) as { audioUrl?: string; scriptText?: string };
    const followUpAudioUrl = followUp.audioUrl ? publicCampaignFollowUpAudioUrl(campaignId, followUpKind) : null;
    const xml = buildPlayAndHangupXml({
      provider,
      audioUrl: followUpAudioUrl,
      textFallback:
        followUp.scriptText ??
        (digits === '1' ? 'आपका धन्यवाद।' : 'हमसे जुड़ने के लिए धन्यवाद।'),
      language: campaign.language ?? 'hi-IN',
      voice: campaign.voice ?? process.env.PLIVO_DEFAULT_VOICE ?? 'Aditi',
    });
    res.type('text/xml').send(xml);
    return;
  }

  if (key === 'invalid') {
    const retryFlag = '[invalid_retry_done]';
    const attempt = await prisma.callAttempt.findUnique({ where: { id: callAttemptId } });
    const alreadyRetried = Boolean(attempt?.notes?.includes(retryFlag));
    if (!alreadyRetried) {
      await prisma.callAttempt.update({
        where: { id: callAttemptId },
        data: { notes: `${attempt?.notes ?? ''}${retryFlag}` },
      });
      const base = process.env.PUBLIC_BASE_URL ?? '';
      const xml = buildAnswerXml({
        provider,
        dtmfActionUrl: `${base}/webhooks/${provider}/dtmf/${campaignId}/${callAttemptId}`,
        language: campaign.language ?? 'hi-IN',
        voice: campaign.voice ?? process.env.PLIVO_DEFAULT_VOICE ?? 'Aditi',
        audioUrl: publicCampaignScriptAudioUrl(campaignId),
        timeoutSec: 8,
        validDigits: enabledDigits.join(''),
      });
      res.type('text/xml').send(xml);
      return;
    }
  }

  const xml = buildThankYouXml(provider);
  res.type('text/xml').send(xml);
}

function getEnabledDigits(raw: unknown): Array<'1' | '2'> {
  if (!raw || typeof raw !== 'object') return [];
  const value = raw as Record<string, unknown>;
  const out: Array<'1' | '2'> = [];
  if (Object.prototype.hasOwnProperty.call(value, 'press_1')) out.push('1');
  if (Object.prototype.hasOwnProperty.call(value, 'press_2')) out.push('2');
  return out;
}

async function handleHangup(
  provider: TelephonyProvider,
  req: import('express').Request,
  res: import('express').Response,
): Promise<void> {
  const campaignId = req.params.campaignId;
  const callAttemptId = req.params.callAttemptId;
  if (!campaignId || !callAttemptId) {
    res.status(400).send('missing params');
    return;
  }
  const statusRaw = String(req.body?.CallStatus ?? '');
  const durationRaw = provider === 'twilio' ? req.body?.CallDuration : req.body?.Duration;
  const duration = Number(durationRaw ?? 0) || null;
  const hangupCause = (req.body?.HangupCause ?? req.body?.CallStatus ?? null) as string | null;
  const mapped = mapHangupStatus(provider, statusRaw);

  await prisma.callEvent.create({
    data: { callAttemptId, kind: 'hangup', payload: req.body },
  });
  const updated = await prisma.callAttempt.update({
    where: { id: callAttemptId },
    data: { status: mapped as never, endedAt: new Date(), durationSec: duration, hangupCause },
  });

  if (mapped === 'failed') await enqueueAutomations(campaignId, callAttemptId, 'failed');

  // no_response when call completed but no DTMF was pressed
  if (mapped === 'completed' && updated.dtmfKey === 'none') {
    await enqueueAutomations(campaignId, callAttemptId, 'no_response');
  }

  // Enqueue retry for retriable statuses
  if (mapped === 'busy' || mapped === 'no_answer' || mapped === 'failed') {
    await retryQueue.add('retry', { callAttemptId, campaignId });
  }

  if (updated.contactId) {
    const contactStatus = mapped === 'completed' ? 'done' : mapped === 'failed' ? 'failed' : undefined;
    if (contactStatus) {
      await prisma.contact.update({
        where: { id: updated.contactId },
        data: { status: contactStatus },
      });
    }
  }

  res.sendStatus(200);
}

async function handleRecording(
  provider: TelephonyProvider,
  req: import('express').Request,
  res: import('express').Response,
): Promise<void> {
  const callAttemptId = req.params.callAttemptId;
  if (!callAttemptId) {
    res.status(400).send('missing params');
    return;
  }
  const url: string = provider === 'twilio' ? req.body?.RecordingUrl ?? '' : req.body?.RecordUrl ?? '';
  const duration = Number(req.body?.RecordingDuration ?? 0) || null;
  if (url) {
    const storageKey = await mirrorRecordingToStorage(url, callAttemptId);
    await prisma.recording.upsert({
      where: { callAttemptId },
      update: { providerUrl: url, durationSec: duration, storageKey },
      create: { callAttemptId, providerUrl: url, durationSec: duration, storageKey },
    });
  }
  await prisma.callEvent.create({
    data: { callAttemptId, kind: 'recording_ready', payload: req.body },
  });
  res.sendStatus(200);
}

webhookRouter.post('/plivo/answer/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyPlivoOrSkip(req)) return res.status(401).send('invalid signature');
  await handleAnswer('plivo', req, res);
});

webhookRouter.post('/plivo/dtmf/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyPlivoOrSkip(req)) return res.status(401).send('invalid signature');
  await handleDtmf('plivo', req, res);
});

webhookRouter.post('/plivo/hangup/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyPlivoOrSkip(req)) return res.status(401).send('invalid signature');
  await handleHangup('plivo', req, res);
});

webhookRouter.post('/plivo/recording/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyPlivoOrSkip(req)) return res.status(401).send('invalid signature');
  await handleRecording('plivo', req, res);
});

webhookRouter.post('/plivo/fallback/:campaignId/:callAttemptId', async (req, res) => {
  await prisma.callEvent.create({
    data: { callAttemptId: req.params.callAttemptId, kind: 'error', payload: req.body },
  });
  const xml = buildPlayAndHangupXml({
    provider: 'plivo',
    textFallback: 'तकनीकी समस्या के कारण कॉल समाप्त की जा रही है। धन्यवाद।',
    language: 'hi-IN',
    voice: process.env.PLIVO_DEFAULT_VOICE ?? 'Aditi',
  });
  res.type('text/xml').send(xml);
});

webhookRouter.post('/twilio/answer/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyTwilioOrSkip(req)) return res.status(401).send('invalid signature');
  await handleAnswer('twilio', req, res);
});

webhookRouter.post('/twilio/dtmf/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyTwilioOrSkip(req)) return res.status(401).send('invalid signature');
  await handleDtmf('twilio', req, res);
});

webhookRouter.post('/twilio/hangup/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyTwilioOrSkip(req)) return res.status(401).send('invalid signature');
  await handleHangup('twilio', req, res);
});

webhookRouter.post('/twilio/recording/:campaignId/:callAttemptId', async (req, res) => {
  if (!verifyTwilioOrSkip(req)) return res.status(401).send('invalid signature');
  await handleRecording('twilio', req, res);
});

async function enqueueAutomations(
  campaignId: string,
  callAttemptId: string,
  trigger: 'press_1' | 'press_2' | 'no_response' | 'failed' | 'answered',
): Promise<void> {
  const rules = await prisma.automationRule.findMany({
    where: { campaignId, trigger, enabled: true },
    select: { id: true },
  });
  if (rules.length === 0) return;
  await automationQueue.addBulk(
    rules.map((r) => ({ name: 'dispatch', data: { callAttemptId, automationRuleId: r.id } })),
  );
}

function getProviderCallId(provider: TelephonyProvider, body: unknown): string {
  const payload = (body ?? {}) as Record<string, unknown>;
  if (provider === 'twilio') return String(payload.CallSid ?? '');
  return String(payload.CallUUID ?? payload.CallUuid ?? '');
}

async function mirrorRecordingToStorage(url: string, callAttemptId: string): Promise<string | null> {
  try {
    const response = await fetch(url);
    if (!response.ok) {
      logger.warn({ callAttemptId, status: response.status }, 'recording fetch failed');
      return null;
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    const extension = guessRecordingExtension(response.headers.get('content-type') ?? '', url);
    const storageKey = `recordings/${callAttemptId}.${extension}`;
    await putObject(storageKey, buffer, response.headers.get('content-type') ?? 'audio/mpeg');
    return storageKey;
  } catch (err) {
    logger.warn({ callAttemptId, err: String(err) }, 'recording copy failed');
    return null;
  }
}

function guessRecordingExtension(contentType: string, url: string): string {
  if (contentType.includes('wav')) return 'wav';
  if (contentType.includes('mpeg') || contentType.includes('mp3')) return 'mp3';
  if (contentType.includes('ogg')) return 'ogg';
  if (url.endsWith('.wav')) return 'wav';
  if (url.endsWith('.ogg')) return 'ogg';
  return 'mp3';
}
