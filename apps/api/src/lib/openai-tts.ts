import { HttpError } from './error-handler.js';
import { logger } from './logger.js';
import {
  buildTtsInstructions,
  DEFAULT_TTS_SETTINGS,
  modelSupportsInstructions,
  parseTtsSettings,
  type TtsSettings,
} from './tts-settings.js';

export type SynthesizeSpeechInput = {
  text: string;
  language: string;
  tts?: Partial<TtsSettings>;
};

export type CampaignAudioKind = 'main' | 'press_1' | 'press_2' | 'no_response' | 'invalid';

export async function synthesizeSpeech(input: SynthesizeSpeechInput): Promise<Buffer> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new HttpError(400, 'openai_api_key_missing', 'Set OPENAI_API_KEY in apps/api/.env');
  }

  const text = input.text.trim();
  if (!text) throw new HttpError(400, 'script_text_required');

  const tts = parseTtsSettings({ ...DEFAULT_TTS_SETTINGS, ...input.tts });
  const model = process.env.OPENAI_TTS_MODEL ?? 'gpt-4o-mini-tts';
  const voice = tts.voice || pickVoiceFallback(input.language);
  const speed = clamp(tts.speed, 0.25, 4);

  const payload: Record<string, unknown> = {
    model,
    voice,
    input: text,
    response_format: 'mp3',
    speed,
  };

  if (modelSupportsInstructions(model)) {
    payload.instructions = buildTtsInstructions(tts);
  }

  const response = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const body = await response.text();
    logger.warn({ status: response.status, body }, 'openai tts failed');
    throw new HttpError(502, 'openai_tts_failed', body.slice(0, 500));
  }

  const arrayBuffer = await response.arrayBuffer();
  return Buffer.from(arrayBuffer);
}

function pickVoiceFallback(language: string): string {
  const configured = process.env.OPENAI_TTS_VOICE;
  if (configured) return configured;
  if (language.toLowerCase().startsWith('hi')) return 'shimmer';
  return 'shimmer';
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

export function campaignScriptStorageKey(campaignId: string, kind: CampaignAudioKind = 'main'): string {
  return `campaign-scripts/${campaignId}/${kind}.mp3`;
}

export function draftScriptStorageKey(draftId: string, kind: CampaignAudioKind = 'main'): string {
  return `campaign-scripts/draft/${draftId}/${kind}.mp3`;
}
