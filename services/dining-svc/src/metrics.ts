import { schema, type Db } from '@parkpal/db';
import { gauge, heartbeat } from '@parkpal/shared';
import { gte, sql } from 'drizzle-orm';

/** Orders per status over the last 24 hours (kitchen load on the business dashboard). */
export function registerDiningMetrics(db: Db, now: () => Date) {
  heartbeat();
  gauge('parkpal.orders.by_status', 'Orders in the last 24 h per status', async () => {
    const o = schema.orders;
    const rows = await db
      .select({ status: o.status, n: sql<number>`count(*)::int` })
      .from(o)
      .where(gte(o.createdAt, new Date(now().getTime() - 86_400_000)))
      .groupBy(o.status);
    return rows.map((r) => [r.n, { status: r.status }]);
  });
}
