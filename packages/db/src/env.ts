import { z } from 'zod';

export const DbEnv = z.object({
  DATABASE_URL: z.string().startsWith('postgresql://'),
  MONGO_URL: z.string().startsWith('mongodb://'),
  PARK_TZ: z.string().default('Asia/Kolkata'),
  DEMO_GUEST_EMAIL: z.email().default('guest@demo.park'),
  DEMO_STAFF_EMAIL: z.email().default('staff@demo.park'),
  DEMO_KITCHEN_EMAIL: z.email().default('kitchen@demo.park'),
  DEMO_PASSWORD: z.string().min(12),
  SEED: z.coerce.number().int().default(42),
});

export function readDbEnv() {
  const r = DbEnv.safeParse(process.env);
  if (!r.success) {
    console.error(
      `Invalid environment:\n${r.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n')}`,
    );
    process.exit(1);
  }
  return r.data;
}
