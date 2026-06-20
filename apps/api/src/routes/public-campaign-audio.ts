import { Router } from 'express';
import { type CampaignAudioKind, campaignScriptStorageKey, draftScriptStorageKey } from '../lib/openai-tts.js';
import { getObjectStream } from '../lib/storage.js';
import { logger } from '../lib/logger.js';

export const publicCampaignAudioRouter = Router();

function kindFromSlug(slug: string): CampaignAudioKind {
  if (slug === 'press-1-audio') return 'press_1';
  if (slug === 'press-2-audio') return 'press_2';
  if (slug === 'no-response-audio') return 'no_response';
  if (slug === 'invalid-audio') return 'invalid';
  return 'main';
}

async function streamCampaignAudio(
  req: import('express').Request,
  res: import('express').Response,
): Promise<void> {
  const campaignId = req.params.campaignId;
  if (!campaignId) {
    res.status(400).send('missing campaign id');
    return;
  }
  const kind = kindFromSlug(req.params.kind ?? 'script-audio');
  try {
    const stream = await getObjectStream(campaignScriptStorageKey(campaignId, kind));
    logger.info(
      {
        campaignId,
        kind,
        path: req.originalUrl,
        userAgent: req.header('user-agent') ?? '',
      },
      'public campaign audio requested',
    );
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    stream.pipe(res);
  } catch {
    res.status(404).send('not found');
  }
}

publicCampaignAudioRouter.get('/campaigns/:campaignId/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio)', streamCampaignAudio);
publicCampaignAudioRouter.get('/campaigns/:campaignId/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio).mp3', streamCampaignAudio);

async function streamDraftAudio(req: import('express').Request, res: import('express').Response): Promise<void> {
  const draftId = req.params.draftId;
  if (!draftId) {
    res.status(400).send('missing draft id');
    return;
  }
  const kind = kindFromSlug(req.params.kind ?? 'script-audio');
  try {
    const stream = await getObjectStream(draftScriptStorageKey(draftId, kind));
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Cache-Control', 'no-store');
    stream.pipe(res);
  } catch {
    res.status(404).send('not found');
  }
}

publicCampaignAudioRouter.get('/campaigns/draft/:draftId/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio)', streamDraftAudio);
publicCampaignAudioRouter.get('/campaigns/draft/:draftId/:kind(script-audio|press-1-audio|press-2-audio|no-response-audio|invalid-audio).mp3', streamDraftAudio);
