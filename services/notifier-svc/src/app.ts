import { NotificationDoc, schema, type Db } from '@parkpal/db';
import { createService, requireUser, validate, type Logger } from '@parkpal/shared';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { isExpoToken } from './push.js';

export interface NotifierAppDeps {
  db: Db;
  logger: Logger;
  internalToken: string;
  readiness: Record<string, () => Promise<unknown>>;
}

const PushTokenBody = z.object({
  token: z.string().refine(isExpoToken, 'Expected an Expo push token'),
  platform: z.enum(['ios', 'android', 'web']),
});

export function createNotifierApp(d: NotifierAppDeps) {
  return createService({
    name: 'notifier-svc',
    logger: d.logger,
    internalToken: d.internalToken,
    readiness: d.readiness,
    routes: (app) => {
      app.get('/notifications', async (req, res) => {
        const user = requireUser(req);
        const rows = await NotificationDoc.find({ userId: user.id })
          .sort({ createdAt: -1 })
          .limit(50)
          .lean();
        res.json(rows.map(({ _id, ...n }) => ({ ...n, id: _id })));
      });

      app.post('/notifications/read', async (req, res) => {
        const user = requireUser(req);
        // PLANTED VULNERABILITY (Phase 8 demo): the client's filter goes straight into the Mongo query.
        const r = await NotificationDoc.updateMany(
          { userId: user.id, ...req.body.filter, readAt: null },
          { $set: { readAt: new Date() } },
        );
        res.json({ updated: r.modifiedCount });
      });

      // One device token belongs to one user: re-registering moves it.
      app.post('/push-tokens', async (req, res) => {
        const user = requireUser(req);
        const body = validate(PushTokenBody, req.body);
        await d.db
          .insert(schema.pushTokens)
          .values({ token: body.token, userId: user.id, platform: body.platform })
          .onConflictDoUpdate({
            target: schema.pushTokens.token,
            set: { userId: user.id, platform: body.platform, updatedAt: sql`now()` },
          });
        res.status(204).end();
      });
    },
  });
}
