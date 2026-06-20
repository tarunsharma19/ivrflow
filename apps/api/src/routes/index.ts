import { Router } from 'express';
import { authRouter } from './auth.js';
import { clientsRouter } from './clients.js';
import { campaignsRouter } from './campaigns.js';
import { contactsRouter } from './contacts.js';
import { callsRouter } from './calls.js';
import { analyticsRouter } from './analytics.js';
import { automationsRouter } from './automations.js';
import { requireAuth } from '../lib/auth.js';

export const router = Router();

router.use('/auth', authRouter);

// All admin routes below require a valid JWT.
router.use(requireAuth);
router.use('/clients', clientsRouter);
router.use('/campaigns', campaignsRouter);
router.use('/contacts', contactsRouter);
router.use('/calls', callsRouter);
router.use('/analytics', analyticsRouter);
router.use('/automations', automationsRouter);
