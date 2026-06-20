import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import {
  type CampaignAudioKind,
  campaignScriptStorageKey,
  draftScriptStorageKey,
  synthesizeSpeech,
} from './openai-tts.js';
import {
  copyObject,
  publicCampaignFollowUpAudioUrl,
  publicCampaignScriptAudioUrl,
  putObject,
} from './storage.js';
import { parseTtsSettings, type TtsSettings } from './tts-settings.js';

export async function generateAndStoreCampaignScript(opts: {
  scriptText: string;
  language: string;
  campaignId?: string;
  draftId?: string;
  kind?: CampaignAudioKind;
  tts?: Partial<TtsSettings>;
}): Promise<{ draftId: string; audioUrl: string | null; playbackUrl: string }> {
  const kind = opts.kind ?? 'main';
  const tts = parseTtsSettings(opts.tts);
  const mp3 = await synthesizeSpeech({ text: opts.scriptText, language: opts.language, tts });

  if (opts.campaignId) {
    const key = campaignScriptStorageKey(opts.campaignId, kind);
    await putObject(key, mp3, 'audio/mpeg');
    const playbackUrl = publicAudioUrl(opts.campaignId, kind);
    const updateData =
      kind === 'main'
        ? { audioUrl: playbackUrl, ttsSettings: tts }
        : {
            dtmfFollowUpMessages: {
              ...(await getCampaignFollowUps(opts.campaignId)),
              [kind]: {
                scriptText: opts.scriptText,
                audioUrl: playbackUrl,
              },
            } as Prisma.InputJsonValue,
          };
    await prisma.campaign.update({
      where: { id: opts.campaignId },
      data: updateData,
    });
    const audioUrl = kind === 'main' ? playbackUrl : null;
    return { draftId: opts.draftId ?? '', audioUrl, playbackUrl };
  }

  const draftId = opts.draftId ?? randomUUID();
  const key = draftScriptStorageKey(draftId, kind);
  await putObject(key, mp3, 'audio/mpeg');
  const base = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
  const playbackUrl = draftAudioUrl(base, draftId, kind);
  return { draftId, audioUrl: null, playbackUrl };
}

export async function attachDraftAudioToCampaign(
  campaignId: string,
  draftId: string,
  kind: CampaignAudioKind = 'main',
): Promise<string> {
  const destKey = campaignScriptStorageKey(campaignId, kind);
  const sourceKey = draftScriptStorageKey(draftId, kind);
  await copyObject(sourceKey, destKey);
  const playbackUrl = publicAudioUrl(campaignId, kind);
  if (kind === 'main') {
    await prisma.campaign.update({
      where: { id: campaignId },
      data: { audioUrl: playbackUrl },
    });
    return playbackUrl;
  }
  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      dtmfFollowUpMessages: {
        ...(await getCampaignFollowUps(campaignId)),
        [kind]: {
          audioUrl: playbackUrl,
        },
      } as Prisma.InputJsonValue,
    },
  });
  return playbackUrl;
}

function publicAudioUrl(campaignId: string, kind: CampaignAudioKind): string {
  if (kind === 'main') return publicCampaignScriptAudioUrl(campaignId);
  return publicCampaignFollowUpAudioUrl(campaignId, kind);
}

function draftAudioUrl(base: string, draftId: string, kind: CampaignAudioKind): string {
  if (kind === 'main') return `${base}/api/v1/public/campaigns/draft/${draftId}/script-audio.mp3`;
  if (kind === 'press_1') return `${base}/api/v1/public/campaigns/draft/${draftId}/press-1-audio.mp3`;
  if (kind === 'press_2') return `${base}/api/v1/public/campaigns/draft/${draftId}/press-2-audio.mp3`;
  if (kind === 'no_response') return `${base}/api/v1/public/campaigns/draft/${draftId}/no-response-audio.mp3`;
  return `${base}/api/v1/public/campaigns/draft/${draftId}/invalid-audio.mp3`;
}

async function getCampaignFollowUps(campaignId: string): Promise<Record<string, unknown>> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { dtmfFollowUpMessages: true },
  });
  const messages = campaign?.dtmfFollowUpMessages;
  return messages && typeof messages === 'object' ? (messages as Record<string, unknown>) : {};
}
