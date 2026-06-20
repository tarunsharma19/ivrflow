import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { signToken } from '../lib/auth.js';
import { HttpError } from '../lib/error-handler.js';

export const authRouter = Router();

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

authRouter.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body);
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new HttpError(401, 'invalid_credentials');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new HttpError(401, 'invalid_credentials');
  const token = signToken({
    sub: user.id,
    email: user.email,
    globalRole: user.globalRole,
  });
  res.json({ token, user: { id: user.id, email: user.email, name: user.name, globalRole: user.globalRole } });
});
