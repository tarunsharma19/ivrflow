import {
  CopyObjectCommand,
  CreateBucketCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { HttpError } from './error-handler.js';
import { logger } from './logger.js';

let client: S3Client | null = null;
let bucketReady = false;

function getS3(): S3Client {
  if (client) return client;
  const endpoint = process.env.S3_ENDPOINT;
  const region = process.env.S3_REGION ?? 'ap-south-1';
  if (!endpoint || !process.env.S3_ACCESS_KEY || !process.env.S3_SECRET_KEY) {
    throw new HttpError(500, 's3_not_configured');
  }
  client = new S3Client({
    region,
    endpoint,
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY,
      secretAccessKey: process.env.S3_SECRET_KEY,
    },
  });
  return client;
}

function bucket(): string {
  const name = process.env.S3_BUCKET;
  if (!name) throw new HttpError(500, 's3_bucket_not_configured');
  return name;
}

function isMissingBucket(err: unknown): boolean {
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.name === 'NoSuchBucket' ||
    e.Code === 'NoSuchBucket' ||
    e.$metadata?.httpStatusCode === 404
  );
}

function wrapS3Error(err: unknown): never {
  if (isMissingBucket(err)) {
    throw new HttpError(503, 's3_bucket_missing', {
      hint: 'Run `npm run docker:up` (or `docker compose up -d minio`) and restart the API.',
      bucket: process.env.S3_BUCKET,
    });
  }
  logger.warn({ err }, 's3 operation failed');
  throw new HttpError(502, 's3_error');
}

/** Creates the configured bucket in MinIO/S3 if it does not exist yet. */
export async function ensureBucket(): Promise<void> {
  if (bucketReady) return;
  const b = bucket();
  try {
    await getS3().send(new HeadBucketCommand({ Bucket: b }));
    bucketReady = true;
    return;
  } catch (err) {
    if (!isMissingBucket(err)) wrapS3Error(err);
  }
  try {
    await getS3().send(new CreateBucketCommand({ Bucket: b }));
    logger.info({ bucket: b }, 'created s3 bucket');
    bucketReady = true;
  } catch (err) {
    wrapS3Error(err);
  }
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<void> {
  await ensureBucket();
  try {
    await getS3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: body,
        ContentType: contentType,
      }),
    );
  } catch (err) {
    wrapS3Error(err);
  }
}

export async function getObjectStream(key: string): Promise<Readable> {
  await ensureBucket();
  try {
    const out = await getS3().send(
      new GetObjectCommand({
        Bucket: bucket(),
        Key: key,
      }),
    );
    if (!out.Body) throw new HttpError(404, 'object_not_found');
    return out.Body as Readable;
  } catch (err) {
    if (err instanceof HttpError) throw err;
    wrapS3Error(err);
  }
}

export async function copyObject(sourceKey: string, destKey: string): Promise<void> {
  await ensureBucket();
  try {
    await getS3().send(
      new CopyObjectCommand({
        Bucket: bucket(),
        CopySource: `${bucket()}/${sourceKey}`,
        Key: destKey,
      }),
    );
  } catch (err) {
    wrapS3Error(err);
  }
}

export function publicCampaignScriptAudioUrl(campaignId: string): string {
  const base = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
  return `${base}/api/v1/public/campaigns/${campaignId}/script-audio.mp3`;
}

export function publicCampaignFollowUpAudioUrl(campaignId: string, kind: 'press_1' | 'press_2' | 'no_response' | 'invalid'): string {
  const base = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
  const slug =
    kind === 'press_1' ? 'press-1-audio.mp3' :
    kind === 'press_2' ? 'press-2-audio.mp3' :
    kind === 'no_response' ? 'no-response-audio.mp3' :
    'invalid-audio.mp3';
  return `${base}/api/v1/public/campaigns/${campaignId}/${slug}`;
}
