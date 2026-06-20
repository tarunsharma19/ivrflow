import plivo from 'plivo';
import { logger } from './logger.js';

const authId = process.env.PLIVO_AUTH_ID;
const authToken = process.env.PLIVO_AUTH_TOKEN;

export const plivoClient =
  authId && authToken ? new plivo.Client(authId, authToken) : null;

export function ensurePlivo(): plivo.Client {
  if (!plivoClient) {
    throw new Error('Plivo credentials are not configured (PLIVO_AUTH_ID/PLIVO_AUTH_TOKEN).');
  }
  return plivoClient;
}

/**
 * Validate a Plivo voice webhook signature using Plivo's V3 helper.
 * The Node SDK expects: method, url, nonce, authToken, signature, params.
 */
export function validatePlivoSignature(opts: {
  method: 'GET' | 'POST';
  url: string;
  nonce: string;
  signature: string;
  authToken: string;
  params?: Record<string, string>;
}): boolean {
  try {
    // The SDK's helper takes care of V3 URL + sorted params + nonce signing.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const valid = (plivo as any).validateV3Signature(
      opts.method,
      opts.url,
      opts.nonce,
      opts.authToken,
      opts.signature,
      opts.params ?? {},
    );
    return Boolean(valid);
  } catch (err) {
    logger.warn({ err }, 'plivo signature validation failed');
    return false;
  }
}
