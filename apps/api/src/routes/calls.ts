import { Router } from 'express';
import { prisma } from '../lib/prisma.js';

export const callsRouter = Router();

callsRouter.get('/', async (req, res) => {
  const { campaignId, status, dtmfKey, page = '1', limit = '50' } = req.query as Record<string, string>;
  const where: Record<string, unknown> = {};
  if (campaignId) where.campaignId = campaignId;
  if (status) where.status = status;
  if (dtmfKey) where.dtmfKey = dtmfKey;
  const take = Math.min(parseInt(limit, 10) || 50, 200);
  const skip = (Math.max(parseInt(page, 10) || 1, 1) - 1) * take;
  const [items, total] = await Promise.all([
    prisma.callAttempt.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      skip,
      include: {
        contact: true,
        recording: true,
        events: { orderBy: { receivedAt: 'asc' } },
        triggers: {
          include: { automationRule: true },
          orderBy: { createdAt: 'asc' },
        },
      },
    }),
    prisma.callAttempt.count({ where }),
  ]);
  res.json({ items, total, page: Number(page), limit: take });
});

callsRouter.get('/:id', async (req, res) => {
  const call = await prisma.callAttempt.findUnique({
    where: { id: req.params.id },
    include: { contact: true, recording: true, events: true, triggers: true },
  });
  if (!call) return res.status(404).json({ error: 'not_found' });
  res.json({ call });
});
