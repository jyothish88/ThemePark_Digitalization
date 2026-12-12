import { ErrorCodes, LoginRequest, RefreshRequest, SignupRequest } from '@parkpal/contracts';
import { schema } from '@parkpal/db';
import { AppError, validate } from '@parkpal/shared';
import argon2 from 'argon2';
import { eq } from 'drizzle-orm';
import { Router } from 'express';
import type { BffDeps } from '../deps.js';
import { byIp, rateLimit } from '../middleware.js';

// Verified when the email is unknown, so a miss costs as long as a wrong password (no account probing by timing).
const DUMMY_HASH = await argon2.hash('not-a-real-password-0000');

export function authRoutes(d: BffDeps) {
  const r = Router();
  const loginLimit = rateLimit(d.redis, 'login', 5, 60, byIp);
  const signupLimit = rateLimit(d.redis, 'signup', 10, 3600, byIp);

  r.post('/auth/signup', signupLimit, async (req, res) => {
    if (d.mode === 'ops')
      throw new AppError(ErrorCodes.FORBIDDEN, 'Staff accounts are created by an admin');
    const body = validate(SignupRequest, req.body);
    const passwordHash = await argon2.hash(body.password);
    const [user] = await d.db
      .insert(schema.users)
      .values({ email: body.email, displayName: body.displayName, passwordHash })
      .onConflictDoNothing({ target: schema.users.email })
      .returning({ id: schema.users.id, role: schema.users.role });
    if (!user)
      throw new AppError(
        ErrorCodes.CONFLICT,
        'An account with this email already exists. Sign in instead.',
      );
    res.status(201).json(await d.auth.issue(user));
  });

  r.post('/auth/login', loginLimit, async (req, res) => {
    const body = validate(LoginRequest, req.body);
    const [user] = await d.db.select().from(schema.users).where(eq(schema.users.email, body.email));
    const ok = await argon2.verify(user?.passwordHash ?? DUMMY_HASH, body.password);
    if (!user || !ok) throw new AppError(ErrorCodes.UNAUTHENTICATED, 'Wrong email or password');
    if (d.mode === 'ops' && user.role === 'guest')
      throw new AppError(ErrorCodes.FORBIDDEN, 'This console is for park staff');
    res.json(await d.auth.issue({ id: user.id, role: user.role }));
  });

  r.post('/auth/refresh', rateLimit(d.redis, 'refresh', 30, 60, byIp), async (req, res) => {
    res.json(await d.auth.refresh(validate(RefreshRequest, req.body).refreshToken));
  });

  r.post('/auth/logout', async (req, res) => {
    await d.auth.revoke(validate(RefreshRequest, req.body).refreshToken);
    res.status(204).end();
  });
  return r;
}
