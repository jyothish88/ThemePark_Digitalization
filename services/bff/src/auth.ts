import { randomBytes } from 'node:crypto';
import { ErrorCodes, Role } from '@parkpal/contracts';
import { AppError, type Redis, type RequestUser } from '@parkpal/shared';
import type { NextFunction, Request, Response } from 'express';
import { jwtVerify, SignJWT } from 'jose';

export const ACCESS_TTL_S = 15 * 60;
export const REFRESH_TTL_S = 7 * 24 * 3600;
const ISSUER = 'parkpal-bff';

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

export function createAuth(accessSecret: string, redis: Redis) {
  const key = new TextEncoder().encode(accessSecret);
  const refreshKey = (token: string) => `sess:refresh:${token}`;

  async function issue(user: RequestUser): Promise<Tokens> {
    const accessToken = await new SignJWT({ role: user.role })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_S}s`)
      .sign(key);
    // Opaque refresh token stored server-side, so it can be rotated and revoked.
    const refreshToken = randomBytes(32).toString('base64url');
    await redis.set(refreshKey(refreshToken), JSON.stringify(user), 'EX', REFRESH_TTL_S);
    return { accessToken, refreshToken, expiresIn: ACCESS_TTL_S };
  }

  async function verifyAccess(token: string): Promise<RequestUser> {
    try {
      const { payload } = await jwtVerify(token, key, { issuer: ISSUER, algorithms: ['HS256'] });
      const role = Role.parse(payload.role);
      if (!payload.sub) throw new Error('no subject');
      return { id: payload.sub, role };
    } catch {
      throw new AppError(ErrorCodes.UNAUTHENTICATED, 'Your session expired. Sign in again.');
    }
  }

  /** Rotation: a refresh token works once. GETDEL makes "use" and "revoke" one atomic step. */
  async function refresh(refreshToken: string): Promise<Tokens> {
    const raw = await redis.getdel(refreshKey(refreshToken));
    if (!raw)
      throw new AppError(ErrorCodes.UNAUTHENTICATED, 'Your session expired. Sign in again.');
    return issue(JSON.parse(raw) as RequestUser);
  }

  async function revoke(refreshToken: string) {
    await redis.del(refreshKey(refreshToken));
  }

  /** Sets req.user from a Bearer token when present; never rejects (routes decide). */
  async function authenticate(req: Request, _res: Response, next: NextFunction) {
    const h = req.header('authorization');
    if (!h) return next();
    if (!h.startsWith('Bearer '))
      return next(new AppError(ErrorCodes.UNAUTHENTICATED, 'Use a Bearer token'));
    try {
      req.user = await verifyAccess(h.slice(7));
      next();
    } catch (err) {
      next(err);
    }
  }

  return { issue, verifyAccess, refresh, revoke, authenticate };
}
export type Auth = ReturnType<typeof createAuth>;
