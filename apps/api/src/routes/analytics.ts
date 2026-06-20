import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const analyticsRouter = Router();

analyticsRouter.get('/campaign/:id', async (req, res) => {
  const campaignId = req.params.id;
  const [total, byStatus, byDtmf, avg] = await Promise.all([
    prisma.callAttempt.count({ where: { campaignId } }),
    prisma.callAttempt.groupBy({ by: ['status'], where: { campaignId }, _count: true }),
    prisma.callAttempt.groupBy({ by: ['dtmfKey'], where: { campaignId }, _count: true }),
    prisma.callAttempt.aggregate({ where: { campaignId }, _avg: { durationSec: true } }),
  ]);
  res.json({ total, byStatus, byDtmf, avgDurationSec: avg._avg.durationSec });
});

analyticsRouter.get('/campaign/:id/export', async (req, res) => {
  const campaignId = req.params.id;
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { id: true, name: true },
  });
  if (!campaign) return res.status(404).json({ error: 'not_found' });

  const calls = await prisma.callAttempt.findMany({
    where: { campaignId },
    orderBy: { createdAt: 'desc' },
    include: {
      contact: true,
      events: { orderBy: { receivedAt: 'asc' } },
      triggers: {
        include: { automationRule: true },
        orderBy: { createdAt: 'asc' },
      },
      recording: true,
    },
  });

  const headers = [
    'campaignId',
    'campaignName',
    'callAttemptId',
    'mobileNumber',
    'contactName',
    'callStatus',
    'dtmfResponse',
    'callDurationSec',
    'startedAt',
    'endedAt',
    'hangupCause',
    'provider',
    'providerCallId',
    'plivoCallUuid',
    'recordingUrl',
    'savedResponse',
    'automationResponses',
    'eventTimeline',
    'transcript',
    'createdAt',
  ];

  const rows = calls.map((call) => {
    const savedResponse =
      call.triggers.find((trigger) => trigger.automationRule.actionType === 'save_response')?.response ?? null;
    const automationResponses = call.triggers.map((trigger) => ({
      trigger: trigger.automationRule.trigger,
      actionType: trigger.automationRule.actionType,
      status: trigger.status,
      provider: trigger.provider,
      response: trigger.response,
    }));
    const eventTimeline = call.events.map((event) => ({
      kind: event.kind,
      receivedAt: event.receivedAt,
      payload: event.payload,
    }));

    return [
      campaign.id,
      campaign.name,
      call.id,
      call.contact?.phoneE164 ?? '',
      call.contact?.name ?? '',
      call.status,
      call.dtmfKey,
      call.durationSec ?? '',
      call.startedAt?.toISOString() ?? '',
      call.endedAt?.toISOString() ?? '',
      call.hangupCause ?? '',
      call.provider,
      call.providerCallId ?? '',
      call.plivoCallUuid ?? '',
      call.recording?.providerUrl ?? '',
      savedResponse ? JSON.stringify(savedResponse) : '',
      automationResponses.length ? JSON.stringify(automationResponses) : '',
      eventTimeline.length ? JSON.stringify(eventTimeline) : '',
      call.transcript ? JSON.stringify(call.transcript) : '',
      call.createdAt.toISOString(),
    ];
  });

  const csv = [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n');
  const filename = `${slugify(campaign.name)}-call-report.csv`;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(csv);
});

analyticsRouter.get('/client/:id', async (req, res) => {
  const clientId = req.params.id;
  const campaigns = await prisma.campaign.findMany({ where: { clientId }, select: { id: true } });
  const ids = campaigns.map((c) => c.id);
  const total = await prisma.callAttempt.count({ where: { campaignId: { in: ids } } });
  res.json({ campaignCount: ids.length, totalCalls: total });
});

function csvEscape(value: unknown): string {
  const text = String(value ?? '');
  if (text.includes(',') || text.includes('"') || text.includes('\n')) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'campaign';
}
