import plivo from 'plivo';
import twilio from 'twilio';
import { ensurePlivo } from './plivo.js';
import { ensureTwilio } from './twilio.js';

export type TelephonyProvider = 'plivo' | 'twilio';

type PlaceCallInput = {
  provider: TelephonyProvider;
  from: string;
  to: string;
  campaignId: string;
  callAttemptId: string;
  baseUrl: string;
  record: boolean;
};

export type PlaceCallResult = {
  provider: TelephonyProvider;
  providerCallId: string;
  raw: unknown;
};

export function asTelephonyProvider(value: string | null | undefined): TelephonyProvider {
  return value === 'twilio' ? 'twilio' : 'plivo';
}

export async function placeOutboundCall(input: PlaceCallInput): Promise<PlaceCallResult> {
  if (input.provider === 'twilio') {
    ensureTwilioWebhookBaseUrl(input.baseUrl);
    const client = ensureTwilio();
    const response = await client.calls.create({
      from: input.from,
      to: input.to,
      url: `${input.baseUrl}/webhooks/twilio/answer/${input.campaignId}/${input.callAttemptId}`,
      method: 'POST',
      statusCallback: `${input.baseUrl}/webhooks/twilio/hangup/${input.campaignId}/${input.callAttemptId}`,
      statusCallbackMethod: 'POST',
      statusCallbackEvent: ['initiated', 'ringing', 'answered', 'completed'],
      ...(input.record && {
        record: true,
        recordingStatusCallback: `${input.baseUrl}/webhooks/twilio/recording/${input.campaignId}/${input.callAttemptId}`,
        recordingStatusCallbackMethod: 'POST',
      }),
    });
    return { provider: 'twilio', providerCallId: response.sid, raw: response };
  }

  const client = ensurePlivo();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const response: any = await client.calls.create(
    input.from,
    input.to,
    `${input.baseUrl}/webhooks/plivo/answer/${input.campaignId}/${input.callAttemptId}`,
    {
      answer_method: 'POST',
      hangup_url: `${input.baseUrl}/webhooks/plivo/hangup/${input.campaignId}/${input.callAttemptId}`,
      hangup_method: 'POST',
      ...(input.record && {
        record: 'record-from-ringing',
        record_callback_url: `${input.baseUrl}/webhooks/plivo/recording/${input.campaignId}/${input.callAttemptId}`,
        record_callback_method: 'POST',
      }),
    } as object,
  );
  const providerCallId: string = response?.requestUuid ?? response?.request_uuid ?? '';
  return { provider: 'plivo', providerCallId, raw: response };
}

function ensureTwilioWebhookBaseUrl(baseUrl: string): void {
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
  } catch {
    throw new Error('twilio_public_base_url_required');
  }

  const host = parsed.hostname.toLowerCase();
  const isLocalHost =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local');
  if (parsed.protocol !== 'https:' || isLocalHost) {
    throw new Error('twilio_public_base_url_required');
  }
}

export function mapHangupStatus(provider: TelephonyProvider, statusRaw: string): 'completed' | 'busy' | 'no_answer' | 'failed' {
  const status = statusRaw.toLowerCase();
  if (provider === 'twilio') {
    // Twilio CallStatus values: queued, initiated, ringing, in-progress, completed, busy, failed, no-answer, canceled
    if (status === 'busy') return 'busy';
    if (status === 'no-answer') return 'no_answer';
    if (status === 'failed' || status === 'canceled') return 'failed';
    return 'completed';
  }

  if (status === 'busy') return 'busy';
  if (status === 'no-answer') return 'no_answer';
  if (status === 'failed') return 'failed';
  return 'completed';
}

export function buildAnswerXml(opts: {
  provider: TelephonyProvider;
  dtmfActionUrl: string;
  language: string;
  voice: string;
  audioUrl: string;
  timeoutSec?: number;
  validDigits?: string;
}): string {
  if (!opts.audioUrl) throw new Error('campaign_audio_missing');
  const timeoutSec = opts.timeoutSec ?? 15;
  const validDigits = opts.validDigits && opts.validDigits.length > 0 ? opts.validDigits : '12';

  if (opts.provider === 'twilio') {
    const vr = new twilio.twiml.VoiceResponse();
    const gather = vr.gather({
      action: opts.dtmfActionUrl,
      method: 'POST',
      timeout: timeoutSec,
      numDigits: 1,
    });
    gather.play(opts.audioUrl);
    vr.say({ voice: 'alice' }, 'No input received. Goodbye.');
    vr.hangup();
    return vr.toString();
  }

  const response = plivo.Response();
  const getDigits = response.addGetDigits({
    action: opts.dtmfActionUrl,
    method: 'POST',
    timeout: timeoutSec,
    numDigits: 1,
    retries: 1,
    validDigits,
  });
  getDigits.addPlay(opts.audioUrl);
  response.addHangup();
  return response.toXML();
}

export function buildPlayAndHangupXml(opts: {
  provider: TelephonyProvider;
  audioUrl?: string | null;
  textFallback?: string;
  language?: string;
  voice?: string;
}): string {
  const text = opts.textFallback ?? 'धन्यवाद।';
  const language = opts.language ?? 'hi-IN';
  const voice = opts.voice ?? 'Aditi';
  if (opts.provider === 'twilio') {
    const vr = new twilio.twiml.VoiceResponse();
    if (opts.audioUrl) vr.play(opts.audioUrl);
    else vr.say({ voice: 'alice' }, text);
    vr.hangup();
    return vr.toString();
  }
  const response = plivo.Response();
  if (opts.audioUrl) response.addPlay(opts.audioUrl);
  else response.addSpeak(text, { language, voice });
  response.addHangup();
  return response.toXML();
}

export function buildThankYouXml(provider: TelephonyProvider): string {
  return buildPlayAndHangupXml({ provider, textFallback: 'धन्यवाद।' });
}

export function buildLiveAiStreamXml(opts: { provider: TelephonyProvider; streamUrl: string }): string {
  if (opts.provider === 'twilio') {
    const vr = new twilio.twiml.VoiceResponse();
    vr.say({ voice: 'alice' }, 'Live AI mode is currently supported with Plivo only.');
    vr.hangup();
    return vr.toString();
  }
  const response = plivo.Response();
  response.addStream(opts.streamUrl, {
    bidirectional: true,
    keepCallAlive: true,
    contentType: 'audio/x-mulaw;rate=8000',
  });
  return response.toXML();
}

