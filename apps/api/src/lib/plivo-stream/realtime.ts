import WebSocket from 'ws';
import { logger } from '../logger.js';

type RealtimeOpts = {
  campaignId: string;
  callAttemptId: string;
  systemPrompt: string;
  voice?: string;
  onAudioDelta: (base64Mulaw8k: string) => void;
};

type RealtimeMessage = {
  type?: string;
  delta?: string;
};

export class OpenAiRealtimeBridge {
  private ws: WebSocket | null = null;
  private readonly opts: RealtimeOpts;
  private pendingAudio: string[] = [];
  private connected = false;
  private transcriptChunks: string[] = [];

  constructor(opts: RealtimeOpts) {
    this.opts = opts;
  }

  connect(): void {
    const key = process.env.OPENAI_API_KEY;
    if (!key) {
      logger.warn({ callAttemptId: this.opts.callAttemptId }, 'OPENAI_API_KEY missing for live AI');
      return;
    }
    const model = process.env.OPENAI_REALTIME_MODEL ?? 'gpt-4o-realtime-preview';
    this.ws = new WebSocket(`wss://api.openai.com/v1/realtime?model=${model}`, {
      headers: {
        Authorization: `Bearer ${key}`,
        'OpenAI-Beta': 'realtime=v1',
      },
    });

    this.ws.on('open', () => {
      this.connected = true;
      this.send({
        type: 'session.update',
        session: {
          instructions: this.opts.systemPrompt,
          modalities: ['audio', 'text'],
          input_audio_format: 'g711_ulaw',
          output_audio_format: 'g711_ulaw',
          voice: this.opts.voice ?? 'alloy',
          turn_detection: { type: 'server_vad' },
        },
      });
      for (const chunk of this.pendingAudio) {
        this.send({ type: 'input_audio_buffer.append', audio: chunk });
      }
      this.pendingAudio = [];
    });

    this.ws.on('message', (data: WebSocket.RawData) => {
      const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
      let msg: RealtimeMessage & Record<string, unknown>;
      try {
        msg = JSON.parse(text) as RealtimeMessage & Record<string, unknown>;
      } catch {
        return;
      }
      if (msg.type === 'response.audio.delta' && typeof msg.delta === 'string') {
        this.opts.onAudioDelta(msg.delta);
      } else if (msg.type === 'response.text.delta' && typeof msg.delta === 'string') {
        this.transcriptChunks.push(msg.delta);
      }
    });

    this.ws.on('error', (err: Error) => {
      logger.warn({ callAttemptId: this.opts.callAttemptId, err: String(err) }, 'realtime bridge error');
    });
  }

  handleInboundAudio(base64Mulaw8k: string): void {
    if (!base64Mulaw8k) return;
    if (!this.connected) {
      this.pendingAudio.push(base64Mulaw8k);
      return;
    }
    this.send({ type: 'input_audio_buffer.append', audio: base64Mulaw8k });
  }

  close(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      this.ws.close();
    }
  }

  transcript(): string {
    return this.transcriptChunks.join('').trim();
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(payload));
  }
}
