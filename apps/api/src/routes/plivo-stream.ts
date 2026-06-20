import type { IncomingMessage } from 'node:http';
import { WebSocketServer, type RawData } from 'ws';
import type WebSocket from 'ws';
import { Prisma } from '@prisma/client';
import { logger } from '../lib/logger.js';
import { PlivoStreamSession } from '../lib/plivo-stream/session.js';
import { OpenAiRealtimeBridge } from '../lib/plivo-stream/realtime.js';
import { prisma } from '../lib/prisma.js';

const streamWss = new WebSocketServer({ noServer: true });
const sessions = new Map<string, PlivoStreamSession>();

export function maybeHandlePlivoStreamUpgrade(
  request: IncomingMessage,
  socket: import('node:stream').Duplex,
  head: Buffer,
): boolean {
  const url = request.url ?? '';
  const match = url.match(/^\/webhooks\/plivo\/stream\/([^/]+)\/([^/?#]+)/);
  if (!match) return false;
  const campaignId = match[1];
  const callAttemptId = match[2];
  if (!campaignId || !callAttemptId) return false;

  streamWss.handleUpgrade(request, socket, head, (ws: WebSocket) => {
    const session = new PlivoStreamSession({
      campaignId,
      callAttemptId,
      socket: ws,
    });
    sessions.set(callAttemptId, session);
    logger.info({ campaignId, callAttemptId }, 'plivo stream websocket connected');
    let bridge: OpenAiRealtimeBridge | null = null;

    ws.on('message', async (data: RawData) => {
      const text = Buffer.isBuffer(data) ? data.toString('utf8') : String(data);
      const event = session.onEvent(text);
      if (!event) return;
      if (event.event === 'start' && !bridge) {
        const campaign = await prisma.campaign.findUnique({
          where: { id: campaignId },
          select: { aiSystemPrompt: true, ttsSettings: true },
        });
        bridge = new OpenAiRealtimeBridge({
          campaignId,
          callAttemptId,
          systemPrompt:
            campaign?.aiSystemPrompt?.trim() ||
            'You are a helpful bilingual Hindi/English call assistant. Keep responses short.',
          onAudioDelta: (payload) => session.sendPlayAudio(payload),
          voice:
            campaign?.ttsSettings && typeof campaign.ttsSettings === 'object' && 'voice' in campaign.ttsSettings
              ? String((campaign.ttsSettings as Record<string, unknown>).voice ?? 'alloy')
              : 'alloy',
        });
        bridge.connect();
      }
      if (event.event === 'media' && event.media?.payload) {
        bridge?.handleInboundAudio(event.media.payload);
      }
      if (event.event === 'dtmf') {
        logger.info({ callAttemptId, digit: event.dtmf?.digit }, 'plivo stream dtmf event');
      }
    });

    ws.on('close', () => {
      const transcript = bridge?.transcript();
      if (transcript) {
        prisma.callAttempt
          .update({
            where: { id: callAttemptId },
            data: {
              transcript: {
                provider: 'openai_realtime',
                text: transcript,
                updatedAt: new Date().toISOString(),
              } as Prisma.InputJsonValue,
            },
          })
          .catch((err) =>
            logger.warn({ callAttemptId, err: String(err) }, 'failed to persist live AI transcript'),
          );
      }
      bridge?.close();
      sessions.delete(callAttemptId);
      logger.info({ callAttemptId }, 'plivo stream websocket closed');
    });
  });
  return true;
}

export function getPlivoStreamSession(callAttemptId: string): PlivoStreamSession | undefined {
  return sessions.get(callAttemptId);
}
