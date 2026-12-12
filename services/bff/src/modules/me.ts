import {
  DEFAULT_NOTIFICATION_PREFS,
  ErrorCodes,
  FamilyMember,
  LinkTicketRequest,
  NotificationPrefs,
  PushTokenRequest,
  UpdateMeRequest,
  type Me,
} from '@parkpal/contracts';
import { schema } from '@parkpal/db';
import { AppError, requireUser, validate } from '@parkpal/shared';
import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
import { Router } from 'express';
import { z } from 'zod';
import { reqId, type BffDeps } from '../deps.js';
import { invalidateUserCache } from '../middleware.js';

const MAX_FAMILY = 12;

export function meRoutes(d: BffDeps) {
  const r = Router();
  const { users, tickets, familyMembers: fam } = schema;
  // Family heights drive "who can ride" on the home screen, so edits drop its cache.
  const familyChanged = (userId: string) => invalidateUserCache(d.redis, 'home', userId);

  async function loadMe(userId: string): Promise<Me> {
    const [[u], t, f] = await Promise.all([
      d.db.select().from(users).where(eq(users.id, userId)),
      d.db.select().from(tickets).where(eq(tickets.userId, userId)).orderBy(desc(tickets.parkDate)),
      d.db.select().from(fam).where(eq(fam.userId, userId)).orderBy(asc(fam.name)),
    ]);
    if (!u) throw new AppError(ErrorCodes.UNAUTHENTICATED, 'Account no longer exists');
    return {
      id: u.id,
      email: u.email,
      displayName: u.displayName,
      role: u.role,
      notificationPrefs: u.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS,
      tickets: t.map((x) => ({
        id: x.id,
        code: x.code,
        parkDate: x.parkDate,
        partySize: x.partySize,
        status: x.status,
      })),
      family: f.map((x) => ({ id: x.id, name: x.name, heightCm: x.heightCm })),
    };
  }

  r.get('/me', async (req, res) => void res.json(await loadMe(requireUser(req).id)));

  r.put('/me', async (req, res) => {
    const user = requireUser(req);
    await d.db.update(users).set(validate(UpdateMeRequest, req.body)).where(eq(users.id, user.id));
    res.json(await loadMe(user.id));
  });

  r.put('/me/notifications', async (req, res) => {
    const user = requireUser(req);
    const prefs = validate(NotificationPrefs, req.body);
    await d.db.update(users).set({ notificationPrefs: prefs }).where(eq(users.id, user.id));
    res.json(prefs);
  });

  // A ticket can be claimed once, and only with both the code and the wristband printed on it.
  r.post('/tickets/link', async (req, res) => {
    const user = requireUser(req, 'guest');
    const body = validate(LinkTicketRequest, req.body);
    const [linked] = await d.db
      .update(tickets)
      .set({ userId: user.id })
      .where(
        and(
          eq(tickets.code, body.code),
          eq(tickets.wristbandId, body.wristbandId),
          isNull(tickets.userId),
        ),
      )
      .returning({ id: tickets.id });
    if (!linked) {
      const [mine] = await d.db
        .select({ id: tickets.id })
        .from(tickets)
        .where(and(eq(tickets.code, body.code), eq(tickets.userId, user.id)));
      if (!mine)
        throw new AppError(
          ErrorCodes.NOT_FOUND,
          'No unclaimed ticket matches that code and wristband',
        );
    }
    res.json(await loadMe(user.id));
  });

  r.get(
    '/me/family',
    async (req, res) => void res.json((await loadMe(requireUser(req).id)).family),
  );

  r.post('/me/family', async (req, res) => {
    const user = requireUser(req);
    const body = validate(FamilyMember.omit({ id: true }), req.body);
    const [{ n }] = (await d.db
      .select({ n: count() })
      .from(fam)
      .where(eq(fam.userId, user.id))) as [{ n: number }];
    if (n >= MAX_FAMILY)
      throw new AppError(ErrorCodes.CONFLICT, `At most ${MAX_FAMILY} family members`);
    const [row] = await d.db
      .insert(fam)
      .values({ ...body, userId: user.id })
      .onConflictDoNothing()
      .returning();
    if (!row) throw new AppError(ErrorCodes.CONFLICT, `${body.name} is already in your family`);
    await familyChanged(user.id);
    res.status(201).json({ id: row.id, name: row.name, heightCm: row.heightCm });
  });

  r.put('/me/family/:id', async (req, res) => {
    const user = requireUser(req);
    const body = validate(FamilyMember.omit({ id: true }), req.body);
    const [row] = await d.db
      .update(fam)
      .set(body)
      .where(and(eq(fam.id, validate(z.uuid(), req.params.id)), eq(fam.userId, user.id)))
      .returning();
    if (!row) throw new AppError(ErrorCodes.NOT_FOUND, 'Family member not found');
    await familyChanged(user.id);
    res.json({ id: row.id, name: row.name, heightCm: row.heightCm });
  });

  r.delete('/me/family/:id', async (req, res) => {
    const user = requireUser(req);
    const gone = await d.db
      .delete(fam)
      .where(and(eq(fam.id, validate(z.uuid(), req.params.id)), eq(fam.userId, user.id)))
      .returning({ id: fam.id });
    if (!gone.length) throw new AppError(ErrorCodes.NOT_FOUND, 'Family member not found');
    await familyChanged(user.id);
    res.status(204).end();
  });

  r.post('/me/push-token', async (req, res) => {
    const user = requireUser(req);
    await d.svc.notifier('/push-tokens', {
      method: 'POST',
      user,
      body: validate(PushTokenRequest, req.body),
      requestId: reqId(req),
    });
    res.status(204).end();
  });

  r.get('/me/notifications', async (req, res) => {
    res.json(
      await d.svc.notifier('/notifications', { user: requireUser(req), requestId: reqId(req) }),
    );
  });
  return r;
}
