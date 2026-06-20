import { Queue } from 'bullmq';
import IORedis from 'ioredis';

export const connection = new IORedis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
  maxRetriesPerRequest: null,
});

export const outboundQueue = new Queue('outbound-call', { connection });
export const automationQueue = new Queue('automation', { connection });
export const retryQueue = new Queue('retry', { connection });
