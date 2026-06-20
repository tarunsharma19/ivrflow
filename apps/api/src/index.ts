import 'dotenv/config';
import { createServer } from 'node:http';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import { logger } from './lib/logger.js';
import { errorHandler } from './lib/error-handler.js';
import { ensureBucket } from './lib/storage.js';
import { router } from './routes/index.js';
import { publicCampaignAudioRouter } from './routes/public-campaign-audio.js';
import { webhookRouter } from './routes/webhooks.js';
import { maybeHandlePlivoStreamUpgrade } from './routes/plivo-stream.js';

const app = express();
const PORT = Number(process.env.PORT ?? 4000);
const shouldRunInlineWorker =
  (process.env.INLINE_WORKER ??
    (process.env.NODE_ENV === 'production' ? 'false' : 'true')) === 'true';

app.disable('x-powered-by');
app.use(helmet());
app.use(cors());
app.use(pinoHttp({ logger }));

// Webhooks need raw body for Plivo signature validation — mount before json parser.
app.use('/webhooks', express.urlencoded({ extended: true }), express.json(), webhookRouter);

app.use(express.json({ limit: '10mb' }));

app.get('/health', (_req, res) => res.json({ ok: true, time: new Date().toISOString() }));

// Twilio/Plivo fetch campaign IVR audio without JWT.
app.use('/api/v1/public', publicCampaignAudioRouter);

app.use('/api/v1', router);

app.use(errorHandler);

const server = createServer(app);

server.on('upgrade', (request, socket, head) => {
  const handled = maybeHandlePlivoStreamUpgrade(request, socket, head);
  if (!handled) socket.destroy();
});

server.listen(PORT, () => {
  logger.info({ port: PORT }, 'api listening');
  if (process.env.S3_ENDPOINT && process.env.S3_BUCKET) {
    ensureBucket().catch((err) => {
      logger.warn({ err }, 's3 bucket not ready at startup (will retry on first upload)');
    });
  }
});

if (shouldRunInlineWorker) {
  import('./worker.js')
    .then(() => logger.info('inline worker started in API process'))
    .catch((err) => logger.warn({ err }, 'failed to start inline worker'));
}
