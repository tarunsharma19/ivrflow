import twilio from 'twilio';
import { logger } from './logger.js';

const accountSid = process.env.TWILIO_ACCOUNT_SID;
const authToken = process.env.TWILIO_AUTH_TOKEN;

export const twilioClient =
  accountSid && authToken ? twilio(accountSid, authToken) : null;

export function ensureTwilio(): twilio.Twilio {
  if (!twilioClient) {
    throw new Error('Twilio credentials are not configured (TWILIO_ACCOUNT_SID/TWILIO_AUTH_TOKEN).');
  }
  return twilioClient;
}

export function validateTwilioSignature(opts: {
  url: string;
  signature: string;
  authToken: string;
  // Twilio signs against form-encoded params for voice webhooks.
  params: Record<string, string>;
}): boolean {
  try {
    return twilio.validateRequest(opts.authToken, opts.signature, opts.url, opts.params);
  } catch (err) {
    logger.warn({ err }, 'twilio signature validation failed');
    return false;
  }
}
