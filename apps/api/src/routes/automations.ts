import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { HttpError } from '../lib/error-handler.js';

export const automationsRouter = Router();

const ruleSchema = z.object({
  campaignId: z.string(),
  trigger: z.enum(['press_1', 'press_2', 'no_response', 'failed', 'answered']),
  actionType: z.enum(['whatsapp', 'sms', 'email', 'webhook', 'save_response', 'callback_task', 'crm_update']),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().default(true),
});

automationsRouter.get('/', async (req, res) => {
  const { campaignId } = req.query as { campaignId?: string };
  if (!campaignId) throw new HttpError(400, 'campaignId_required');
  const rules = await prisma.automationRule.findMany({
    where: { campaignId },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ rules });
});

automationsRouter.post('/', async (req, res) => {
  const data = ruleSchema.parse(req.body);
  const rule = await prisma.automationRule.create({ data: data as never });
  res.status(201).json({ rule });
});

automationsRouter.patch('/:id', async (req, res) => {
  const data = ruleSchema.omit({ campaignId: true }).partial().parse(req.body);
  const rule = await prisma.automationRule.update({ where: { id: req.params.id }, data: data as never });
  res.json({ rule });
});

automationsRouter.delete('/:id', async (req, res) => {
  await prisma.automationRule.delete({ where: { id: req.params.id } });
  res.sendStatus(204);
});
