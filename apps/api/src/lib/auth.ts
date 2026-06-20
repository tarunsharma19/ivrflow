import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { HttpError } from './error-handler.js';

export type AuthClaims = {
  sub: string;          // user id
  email: string;
  globalRole: 'super_admin' | 'none';
};

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthClaims;
    clientId?: string;
  }
}

export function signToken(claims: AuthClaims): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not set');
  // StringValue branded type — cast needed with newer @types/jsonwebtoken
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return jwt.sign(claims, secret, { expiresIn: (process.env.JWT_EXPIRES_IN ?? '12h') as any });
}

export const requireAuth: RequestHandler = (req, _res, next) => {
  const header = req.header('authorization');
  if (!header?.startsWith('Bearer ')) throw new HttpError(401, 'missing_token');
  const token = header.slice('Bearer '.length);
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET ?? '') as AuthClaims;
    req.auth = claims;
    const clientId = req.header('x-client-id');
    if (clientId) req.clientId = clientId;
    next();
  } catch {
    throw new HttpError(401, 'invalid_token');
  }
};

export const requireSuperAdmin: RequestHandler = (req, _res, next) => {
  if (!req.auth) throw new HttpError(401, 'unauthenticated');
  if (req.auth.globalRole !== 'super_admin') throw new HttpError(403, 'forbidden');
  next();
};
