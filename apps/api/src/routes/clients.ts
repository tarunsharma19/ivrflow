import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireSuperAdmin } from '../lib/auth.js';

export const clientsRouter = Router();

const upsertSchema = z.object({
  name: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9-]+$/),
  telephonyProvider: z.enum(['plivo', 'twilio']).default('plivo'),
  logoUrl: z.string().url().optional(),
  contactEmail: z.string().email().optional(),
  contactPhone: z.string().optional(),
  defaultVoice: z.string().optional(),
  defaultCallerId: z.string().optional(),
});

clientsRouter.get('/', async (_req, res) => {
  const clients = await prisma.client.findMany({
    where: { archivedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  res.json({ clients });
});

clientsRouter.post('/', requireSuperAdmin, async (req, res) => {
  const data = upsertSchema.parse(req.body);
  const defaultCallerId =
    data.defaultCallerId ??
    (data.telephonyProvider === 'twilio' ? process.env.TWILIO_CALLER_ID : process.env.PLIVO_CALLER_ID) ??
    undefined;
  const client = await prisma.client.create({ data: { ...data, defaultCallerId } });
  res.status(201).json({ client });
});

clientsRouter.get('/:id', async (req, res) => {
  const client = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!client) return res.status(404).json({ error: 'not_found' });
  res.json({ client });
});

clientsRouter.patch('/:id', requireSuperAdmin, async (req, res) => {
  const data = upsertSchema.partial().parse(req.body);
  const current = await prisma.client.findUnique({ where: { id: req.params.id } });
  if (!current) return res.status(404).json({ error: 'not_found' });
  const provider = data.telephonyProvider ?? current.telephonyProvider;
  const defaultCallerId =
    data.defaultCallerId ??
    current.defaultCallerId ??
    (provider === 'twilio' ? process.env.TWILIO_CALLER_ID : process.env.PLIVO_CALLER_ID) ??
    undefined;
  const client = await prisma.client.update({
    where: { id: req.params.id },
    data: { ...data, defaultCallerId },
  });
  res.json({ client });
});
