import WebSocket from 'ws';
import { logger } from '../logger.js';

export type PlivoStreamInboundEvent = {
  event: string;
  streamId?: string;
  mediaFormat?: { encoding?: string; sampleRate?: number };
  media?: { payload?: string; track?: string; timestamp?: string };
  dtmf?: { digit?: string };
};

export class PlivoStreamSession {
  readonly campaignId: string;
  readonly callAttemptId: string;
  private readonly socket: WebSocket;
  private streamId: string | null = null;
  private closed = false;

  constructor(opts: { campaignId: string; callAttemptId: string; socket: WebSocket }) {
    this.campaignId = opts.campaignId;
    this.callAttemptId = opts.callAttemptId;
    this.socket = opts.socket;
  }

  onEvent(raw: string): PlivoStreamInboundEvent | null {
    let payload: PlivoStreamInboundEvent;
    try {
      payload = JSON.parse(raw) as PlivoStreamInboundEvent;
    } catch {
      logger.warn({ callAttemptId: this.callAttemptId }, 'invalid plivo stream payload');
      return null;
    }
    if (payload.event === 'start') {
      this.streamId = payload.streamId ?? null;
      logger.info(
        {
          campaignId: this.campaignId,
          callAttemptId: this.callAttemptId,
          streamId: this.streamId,
          encoding: payload.mediaFormat?.encoding,
          sampleRate: payload.mediaFormat?.sampleRate,
        },
        'plivo stream started',
      );
    } else if (payload.event === 'stop') {
      logger.info(
        { campaignId: this.campaignId, callAttemptId: this.callAttemptId, streamId: this.streamId },
        'plivo stream stopped',
      );
      this.closed = true;
    }
    return payload;
  }

  sendPlayAudio(base64Mulaw8k: string): void {
    if (this.closed || this.socket.readyState !== WebSocket.OPEN) return;
    const payload = {
      event: 'playAudio',
      media: {
        contentType: 'audio/x-mulaw;rate=8000',
        sampleRate: 8000,
        payload: base64Mulaw8k,
      },
    };
    this.socket.send(JSON.stringify(payload));
  }

  close(): void {
    this.closed = true;
    if (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING) {
      this.socket.close();
    }
  }
}
