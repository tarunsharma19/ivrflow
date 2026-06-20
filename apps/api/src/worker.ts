import 'dotenv/config';
import { Worker } from 'bullmq';
import { logger } from './lib/logger.js';
import { maskPhoneE164 } from './lib/phone.js';
import { prisma } from './lib/prisma.js';
import { ensurePlivo } from './lib/plivo.js';
import { asTelephonyProvider, placeOutboundCall } from './lib/telephony.js';
import { connection, outboundQueue, automationQueue, retryQueue } from './lib/queues.js';

// Inline types to avoid rootDir issues with the shared package
type QuietHours = { start: string; end: string; tz: string };
type RetryPolicy = { maxAttempts: number; retryDelaySec: number; retryOn: string[] };

// ── Quiet-hours helpers ──────────────────────────────────────────────────────

function parseHM(timeStr: string): { h: number; m: number } {
  const parts = timeStr.split(':');
  return { h: parseInt(parts[0] ?? '9', 10), m: parseInt(parts[1] ?? '0', 10) };
}

function isInQuietHours(qh: QuietHours): boolean {
  if (!qh?.start || !qh?.end) return false;
  const tz = qh.tz ?? 'Asia/Kolkata';
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  }).formatToParts(new Date());
  const h = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const m = parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const current = h * 60 + m;
  const start = parseHM(qh.start);
  const end = parseHM(qh.end);
  return current < start.h * 60 + start.m || current >= end.h * 60 + end.m;
}

function msUntilWindowOpen(qh: QuietHours): number {
  const tz = qh.tz ?? 'Asia/Kolkata';
  const parts = new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: tz,
  }).formatToParts(new Date());
  const h = parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  const m = parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const current = h * 60 + m;
  const start = parseHM(qh.start);
  const startMin = start.h * 60 + start.m;
  const minUntil = current < startMin ? startMin - current : 24 * 60 - current + startMin;
  return minUntil * 60 * 1000;
}

// ── outbound-call worker ─────────────────────────────────────────────────────

new Worker(
  'outbound-call',
  async (job) => {
    const { contactId, campaignId, retryCount = 0 } = job.data as {
      contactId: string;
      campaignId: string;
      retryCount: number;
    };

    const [campaign, contact] = await Promise.all([
      prisma.campaign.findUnique({
        where: { id: campaignId },
        include: { client: true },
      }),
      prisma.contact.findUnique({ where: { id: contactId } }),
    ]);

    if (!campaign || !contact) {
      logger.warn({ campaignId, contactId }, 'campaign or contact not found, skipping');
      return;
    }
    if (campaign.status !== 'running') {
      logger.info({ campaignId }, 'campaign not running, skipping');
      return;
    }
    if (campaign.callMode === 'live_ai' && !campaign.aiSystemPrompt) {
      logger.warn({ campaignId }, 'live_ai campaign missing aiSystemPrompt, skipping contact');
      await prisma.contact.update({ where: { id: contactId }, data: { status: 'failed' } });
      return;
    }

    const qh = campaign.quietHours as QuietHours;
    if (isInQuietHours(qh)) {
      const delay = msUntilWindowOpen(qh);
      await outboundQueue.add('call', job.data, { delay });
      logger.info({ campaignId, contactId, delayMs: delay }, 'outside quiet hours, rescheduled');
      return;
    }

    const callAttempt = await prisma.callAttempt.create({
      data: {
        campaignId,
        contactId,
        status: 'dialing',
        retryCount,
        provider: asTelephonyProvider(campaign.telephonyProvider),
      },
    });
    await prisma.callEvent.create({
      data: {
        callAttemptId: callAttempt.id,
        kind: 'initiated',
        payload: {
          contactId,
          phone: maskPhoneE164(contact.phoneE164),
          retryCount,
          campaignId,
        },
      },
    });

    const provider = asTelephonyProvider(campaign.telephonyProvider);
    const base = process.env.PUBLIC_BASE_URL ?? '';
    const clientDefaultCallerId = campaign.client?.defaultCallerId;
    const callerId: string =
      clientDefaultCallerId ??
      (provider === 'twilio' ? process.env.TWILIO_CALLER_ID : process.env.PLIVO_CALLER_ID) ??
      '';
    if (!callerId) throw new Error(`missing_${provider}_caller_id`);

    try {
      const result = await placeOutboundCall({
        provider,
        from: callerId,
        to: contact.phoneE164,
        campaignId,
        callAttemptId: callAttempt.id,
        baseUrl: base,
        record: Boolean(campaign.record),
      });
      await prisma.callAttempt.update({
        where: { id: callAttempt.id },
        data: {
          provider,
          providerCallId: result.providerCallId || null,
          plivoCallUuid: provider === 'plivo' ? result.providerCallId || null : null,
          status: 'ringing',
        },
      });
      await prisma.callEvent.create({
        data: {
          callAttemptId: callAttempt.id,
          kind: 'ringing',
          payload: {
            provider,
            providerCallId: result.providerCallId,
            to: maskPhoneE164(contact.phoneE164),
          },
        },
      });

      logger.info(
        { callAttemptId: callAttempt.id, provider, providerCallId: result.providerCallId },
        'outbound call placed',
      );
    } catch (err) {
      await prisma.callAttempt.update({
        where: { id: callAttempt.id },
        data: { status: 'failed' },
      });
      await prisma.callEvent.create({
        data: {
          callAttemptId: callAttempt.id,
          kind: 'error',
          payload: { stage: 'outbound_place_call', error: String(err) },
        },
      });
      throw err;
    }
  },
  { connection, concurrency: 10 },
);

// ── automation worker ────────────────────────────────────────────────────────

new Worker(
  'automation',
  async (job) => {
    const { callAttemptId, automationRuleId } = job.data as {
      callAttemptId: string;
      automationRuleId: string;
    };

    const dedupeKey = `${callAttemptId}:${automationRuleId}`;

    const trigger = await prisma.automationTrigger.upsert({
      where: { dedupeKey },
      update: {},
      create: { callAttemptId, automationRuleId, dedupeKey, status: 'pending' },
    });

    if (trigger.status === 'dispatched') {
      logger.info({ dedupeKey }, 'automation already dispatched');
      return;
    }

    const [rule, callAttempt] = await Promise.all([
      prisma.automationRule.findUnique({ where: { id: automationRuleId } }),
      prisma.callAttempt.findUnique({ where: { id: callAttemptId }, include: { contact: true } }),
    ]);

    if (!rule || !callAttempt) {
      logger.warn({ callAttemptId, automationRuleId }, 'rule or call attempt not found');
      return;
    }

    const contact = callAttempt.contact;
    const config = rule.config as Record<string, string>;
    let providerMessageId: string | undefined;
    let responsePayload: unknown;

    try {
      switch (rule.actionType) {
        case 'whatsapp': {
          const phoneId = process.env.META_WA_PHONE_NUMBER_ID;
          const token = process.env.META_WA_ACCESS_TOKEN;
          if (!phoneId || !token) break;
          const r = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              messaging_product: 'whatsapp',
              to: contact?.phoneE164.replace('+', ''),
              type: 'template',
              template: {
                name: config.templateName ?? 'hello_world',
                language: { code: config.languageCode ?? 'hi' },
              },
            }),
          });
          responsePayload = await r.json();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          providerMessageId = (responsePayload as any)?.messages?.[0]?.id;
          break;
        }
        case 'sms': {
          const plivoCli = ensurePlivo();
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const r: any = await plivoCli.messages.create(
            process.env.PLIVO_SMS_SENDER_ID ?? '',
            contact?.phoneE164 ?? '',
            config.text ?? '',
          );
          responsePayload = r;
          providerMessageId = r?.messageUuid?.[0] ?? r?.message_uuid?.[0];
          break;
        }
        case 'webhook': {
          if (!config.url) break;
          const r = await fetch(config.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              callAttemptId,
              contact: { phoneE164: contact?.phoneE164, name: contact?.name },
              dtmfKey: callAttempt.dtmfKey,
              campaignId: callAttempt.campaignId,
            }),
          });
          responsePayload = { status: r.status };
          providerMessageId = r.headers.get('x-message-id') ?? undefined;
          break;
        }
        case 'save_response': {
          responsePayload = {
            savedAt: new Date().toISOString(),
            campaignId: callAttempt.campaignId,
            callAttemptId,
            contact: {
              phoneE164: contact?.phoneE164 ?? null,
              name: contact?.name ?? null,
            },
            dtmfKey: callAttempt.dtmfKey,
            trigger: rule.trigger,
            label: config.label ?? 'Saved response',
          };
          providerMessageId = undefined;
          break;
        }
        default:
          logger.info({ actionType: rule.actionType }, 'automation type not supported yet');
      }

      await prisma.automationTrigger.update({
        where: { id: trigger.id },
        data: {
          status: 'dispatched',
          provider: rule.actionType,
          providerMessageId: providerMessageId ?? null,
          response: responsePayload as never,
          dispatchedAt: new Date(),
        },
      });

      logger.info({ dedupeKey, actionType: rule.actionType }, 'automation dispatched');
    } catch (err) {
      await prisma.automationTrigger.update({
        where: { id: trigger.id },
        data: { status: 'failed', response: { error: String(err) } as never },
      });
      throw err;
    }
  },
  { connection, concurrency: 20 },
);

// ── retry worker ─────────────────────────────────────────────────────────────

new Worker(
  'retry',
  async (job) => {
    const { callAttemptId } = job.data as { callAttemptId: string };

    const callAttempt = await prisma.callAttempt.findUnique({
      where: { id: callAttemptId },
      include: { campaign: true },
    });

    if (!callAttempt) return;

    const retryPolicy = callAttempt.campaign.retryPolicy as RetryPolicy;
    const maxAttempts = retryPolicy?.maxAttempts ?? 2;
    const retryOn = retryPolicy?.retryOn ?? ['busy', 'no_answer'];
    const retryDelaySec = retryPolicy?.retryDelaySec ?? 1800;

    if (callAttempt.retryCount >= maxAttempts) {
      logger.info({ callAttemptId }, 'max retries reached');
      if (callAttempt.contactId) {
        await prisma.contact.update({ where: { id: callAttempt.contactId }, data: { status: 'failed' } });
      }
      return;
    }

    if (!retryOn.includes(callAttempt.status as string)) {
      logger.info({ callAttemptId, status: callAttempt.status }, 'status not in retryOn');
      if (callAttempt.contactId) {
        await prisma.contact.update({ where: { id: callAttempt.contactId }, data: { status: 'done' } });
      }
      return;
    }

    await outboundQueue.add(
      'call',
      {
        contactId: callAttempt.contactId,
        campaignId: callAttempt.campaignId,
        retryCount: callAttempt.retryCount + 1,
      },
      { delay: retryDelaySec * 1000 },
    );

    logger.info({ callAttemptId, nextRetry: callAttempt.retryCount + 1 }, 'retry enqueued');
  },
  { connection, concurrency: 5 },
);

export { outboundQueue, automationQueue, retryQueue };

logger.info('workers started');
