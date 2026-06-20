// Shared types between apps/api and apps/web.
// Keep in sync with apps/api/prisma/schema.prisma.

export type GlobalRole = 'super_admin' | 'none';
export type ClientRole = 'client_admin' | 'operator' | 'viewer';

export type CampaignStatus =
  | 'draft'
  | 'ready'
  | 'running'
  | 'paused'
  | 'completed'
  | 'archived';

export type TelephonyProvider = 'plivo' | 'twilio';
export type CampaignCallMode = 'recorded_ivr' | 'live_ai';

export type CallStatus =
  | 'queued'
  | 'dialing'
  | 'ringing'
  | 'in_progress'
  | 'completed'
  | 'busy'
  | 'no_answer'
  | 'failed'
  | 'cancelled';

export type DtmfKey = 'none' | 'one' | 'two' | 'invalid';

export type AutomationTriggerKind = 'press_1' | 'press_2' | 'no_response' | 'failed' | 'answered';
export type AutomationActionType =
  | 'whatsapp'
  | 'sms'
  | 'email'
  | 'webhook'
  | 'save_response'
  | 'callback_task'
  | 'crm_update';

export type RetryPolicy = {
  maxAttempts: number;
  retryDelaySec: number;
  retryOn: Array<'busy' | 'no_answer' | 'failed'>;
};

export type QuietHours = {
  start: string; // "09:00"
  end: string;   // "20:00"
  tz: string;    // "Asia/Kolkata"
  days?: Array<'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun'>;
};

export type TtsToneId =
  | 'joyful'
  | 'warm'
  | 'energetic'
  | 'professional'
  | 'persuasive'
  | 'calm'
  | 'neutral';

export type TtsVoiceId =
  | 'shimmer'
  | 'coral'
  | 'nova'
  | 'verse'
  | 'alloy'
  | 'echo'
  | 'fable'
  | 'onyx'
  | 'sage'
  | 'ash';

export type TtsSettings = {
  voice: TtsVoiceId;
  speed: number;
  tone: TtsToneId;
  instructions?: string;
};

export type DtmfFollowUpMessage = {
  scriptText?: string;
  audioUrl?: string | null;
};

export type DtmfFollowUpMessages = {
  press_1?: DtmfFollowUpMessage;
  press_2?: DtmfFollowUpMessage;
  no_response?: DtmfFollowUpMessage;
  invalid?: DtmfFollowUpMessage;
};

export const DEFAULT_TTS_SETTINGS: TtsSettings = {
  voice: 'shimmer',
  speed: 1.12,
  tone: 'joyful',
};

export const OPENAI_TTS_VOICES: Array<{ id: TtsVoiceId; label: string; hint: string }> = [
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
];

export const TTS_TONE_PRESETS: Array<{ id: TtsToneId; label: string; hint: string }> = [
  { id: 'joyful', label: 'Joyful & upbeat', hint: 'Smiling, enthusiastic sales tone' },
  { id: 'warm', label: 'Warm & friendly', hint: 'Welcoming, empathetic' },
  { id: 'energetic', label: 'High energy', hint: 'Excited, punchy delivery' },
  { id: 'professional', label: 'Professional', hint: 'Confident business tone' },
  { id: 'persuasive', label: 'Persuasive', hint: 'Engaging, convincing' },
  { id: 'calm', label: 'Calm & reassuring', hint: 'Slow, patient' },
  { id: 'neutral', label: 'Neutral', hint: 'Plain delivery' },
];

export type Client = {
  id: string;
  name: string;
  slug: string;
  telephonyProvider: TelephonyProvider;
  logoUrl?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  defaultVoice?: string | null;
  defaultCallerId?: string | null;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type Campaign = {
  id: string;
  clientId: string;
  name: string;
  purpose?: string | null;
  status: CampaignStatus;
  callMode: CampaignCallMode;
  scriptText?: string | null;
  audioUrl?: string | null;
  aiSystemPrompt?: string | null;
  aiMaxDurationSec: number;
  aiEndPhrase?: string | null;
  voice?: string | null;
  ttsSettings?: TtsSettings | Record<string, unknown>;
  dtmfFollowUpMessages?: DtmfFollowUpMessages | Record<string, unknown>;
  language: string;
  dtmfActionMap: Record<string, string>;
  retryPolicy: RetryPolicy;
  quietHours: QuietHours;
  concurrency: number;
  record: boolean;
  amd: boolean;
  allowDuplicate: boolean;
  telephonyProvider: TelephonyProvider;
  createdAt: string;
  updatedAt: string;
};

export type Contact = {
  id: string;
  campaignId: string;
  name?: string | null;
  phoneE164: string;
  tag?: string | null;
  city?: string | null;
  source?: string | null;
  custom?: Record<string, unknown> | null;
  status: 'pending' | 'queued' | 'in_progress' | 'done' | 'failed' | 'suppressed';
  createdAt: string;
};

export type CallAttempt = {
  id: string;
  campaignId: string;
  contactId?: string | null;
  provider: TelephonyProvider;
  providerCallId?: string | null;
  plivoCallUuid?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  durationSec?: number | null;
  status: CallStatus;
  hangupCause?: string | null;
  dtmfKey: DtmfKey;
  retryCount: number;
  costEstimate?: string | null;
  isTestCall: boolean;
  transcript?: Record<string, unknown> | null;
  notes?: string | null;
};

export type CampaignAnalytics = {
  total: number;
  byStatus: Array<{ status: CallStatus; _count: number }>;
  byDtmf: Array<{ dtmfKey: DtmfKey; _count: number }>;
  avgDurationSec: number | null;
};
