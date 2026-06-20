import { z } from 'zod';

export const OPENAI_TTS_VOICES = [
  { id: 'shimmer', label: 'Shimmer', hint: 'Warm, expressive — great for friendly Hindi/English' },
  { id: 'coral', label: 'Coral', hint: 'Bright and upbeat' },
  { id: 'nova', label: 'Nova', hint: 'Clear, versatile multilingual' },
  { id: 'verse', label: 'Verse', hint: 'Dynamic, conversational' },
  { id: 'alloy', label: 'Alloy', hint: 'Neutral, balanced' },
  { id: 'echo', label: 'Echo', hint: 'Male, steady' },
  { id: 'fable', label: 'Fable', hint: 'Storytelling tone' },
  { id: 'onyx', label: 'Onyx', hint: 'Deep male voice' },
  { id: 'sage', label: 'Sage', hint: 'Calm, measured' },
  { id: 'ash', label: 'Ash', hint: 'Soft, natural' },
] as const;

export const TTS_TONE_PRESETS = [
  { id: 'joyful', label: 'Joyful & upbeat', hint: 'Smiling, enthusiastic sales tone' },
  { id: 'warm', label: 'Warm & friendly', hint: 'Welcoming, empathetic' },
  { id: 'energetic', label: 'High energy', hint: 'Excited, punchy delivery' },
  { id: 'professional', label: 'Professional', hint: 'Confident business tone' },
  { id: 'persuasive', label: 'Persuasive', hint: 'Engaging, convincing' },
  { id: 'calm', label: 'Calm & reassuring', hint: 'Slow, patient' },
  { id: 'neutral', label: 'Neutral', hint: 'Plain delivery' },
] as const;

export type TtsToneId = (typeof TTS_TONE_PRESETS)[number]['id'];
export type TtsVoiceId = (typeof OPENAI_TTS_VOICES)[number]['id'];

const voiceIds = OPENAI_TTS_VOICES.map((v) => v.id) as [TtsVoiceId, ...TtsVoiceId[]];
const toneIds = TTS_TONE_PRESETS.map((t) => t.id) as [TtsToneId, ...TtsToneId[]];

export const ttsSettingsSchema = z.object({
  voice: z.enum(voiceIds).default('shimmer'),
  speed: z.number().min(0.75).max(1.5).default(1.12),
  tone: z.enum(toneIds).default('joyful'),
  instructions: z.string().max(500).optional(),
});

export type TtsSettings = z.infer<typeof ttsSettingsSchema>;

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  voice: 'shimmer',
  speed: 1.12,
  tone: 'joyful',
};

const TONE_INSTRUCTIONS: Record<TtsToneId, string> = {
  joyful:
    'Speak with a warm, upbeat, and genuinely happy tone. Sound like you are smiling. Be enthusiastic and engaging without sounding robotic.',
  warm:
    'Speak in a warm, friendly, and empathetic manner. Sound welcoming and trustworthy, as if talking to someone you care about.',
  energetic:
    'Speak with high energy and excitement. Sound lively and motivated, with crisp articulation and confident pacing.',
  professional:
    'Speak clearly and professionally with confident, polished delivery suitable for business outreach.',
  persuasive:
    'Speak in a compelling, engaging way that holds attention. Sound confident, positive, and convincing.',
  calm:
    'Speak slowly, calmly, and reassuringly. Use gentle intonation and clear pauses between phrases.',
  neutral: 'Speak naturally with clear pronunciation and moderate expression.',
};

export function parseTtsSettings(raw: unknown): TtsSettings {
  const parsed = ttsSettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : DEFAULT_TTS_SETTINGS;
}

export function buildTtsInstructions(settings: TtsSettings): string {
  const parts: string[] = [];
  const toneLine = TONE_INSTRUCTIONS[settings.tone];
  if (toneLine) parts.push(toneLine);

  if (settings.speed >= 1.2) {
    parts.push('Speak noticeably faster than normal while staying clear and natural.');
  } else if (settings.speed >= 1.05) {
    parts.push('Speak at a slightly brisk, efficient pace.');
  } else if (settings.speed <= 0.9) {
    parts.push('Speak a bit slower with deliberate pauses.');
  }

  if (settings.instructions?.trim()) {
    parts.push(settings.instructions.trim());
  }

  return parts.join(' ');
}

export function modelSupportsInstructions(model: string): boolean {
  return model.includes('gpt-4o-mini-tts');
}
