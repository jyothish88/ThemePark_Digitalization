import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

// Root .env, read here so the test needs no extra setup.
const env = Object.fromEntries(
  readFileSync(resolve(__dirname, '../../../.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const OPS = `http://localhost:${env.OPS_BFF_PORT ?? 4001}/api/v1`;
const RIDE = 'crystal-maze';
const db = new pg.Client({ connectionString: env.DATABASE_URL });
const slots: string[] = [];
const code = `PW-${randomUUID().slice(0, 8)}`;

test.beforeAll(async () => {
  await db.connect();
  // A return window starting soon, so the test works at any hour. The ticket is dated by the window's park day,
  // so a run just before midnight still matches.
  const start = new Date(Date.now() + 5 * 60_000);
  const parkDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.PARK_TZ ?? 'Asia/Kolkata',
  }).format(start);
  await db.query(
    `insert into tickets (code, wristband_id, park_date, party_size) values ($1, $1, $2, 3)`,
    [code, parkDay],
  );
  const { rows } = await db.query(
    `insert into pass_slots (ride_id, window_start, window_end, capacity) values ($1, $2, $2::timestamptz + interval '1 hour', 30) returning id`,
    [RIDE, start.toISOString()],
  );
  slots.push(rows[0].id);
});
test.afterAll(async () => {
  await db.query(`delete from reservations where slot_id = any($1)`, [slots]);
  await db.query(`delete from pass_slots where id = any($1)`, [slots]);
  await db.end();
});

test('sign up → family → book a pass → order food → see READY after the kitchen marks it', async ({
  page,
  request,
}) => {
  // Sign up
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).first().click();
  await page.getByLabel('Your name').fill('Playwright Guest');
  await page.getByLabel('Email').fill(`pw-${randomUUID().slice(0, 8)}@test.park`);
  await page.getByLabel('Password').fill('playwright-pass-01');
  await page.getByRole('button', { name: 'Create account' }).last().click();

  // Link ticket, add family
  await page.getByLabel('Ticket code').fill(code);
  await page.getByLabel('Wristband ID').fill(code);
  await page.getByRole('button', { name: 'Link ticket' }).click();
  await page.getByLabel('Name').fill('Mira');
  await page.getByLabel('Height (cm)').fill('98');
  await page.getByRole('button', { name: 'Add member' }).click();
  await expect(page.getByText('Mira · 98 cm')).toBeVisible();
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'Explore' }).last()).toBeVisible();

  // Book a pass (deep link from Explore into the Pass MFE)
  await page.goto(`/passes/book?ride=${RIDE}`);
  await page
    .getByRole('button', { name: /places left/ })
    .first()
    .click();
  await page.getByRole('button', { name: '2', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm pass' }).click();
  await expect(
    page.getByRole('img', { name: /Entry code for Crystal Maze, party of 2/ }),
  ).toBeVisible();

  // Order food
  await page.goto('/cafe/dino-diner');
  await page.getByRole('button', { name: /^Add$/ }).first().click();
  await page.getByRole('button', { name: /Review order/ }).click();
  await page.getByRole('button', { name: /Place order/ }).click();
  await expect(page.getByRole('heading', { name: 'Order received' })).toBeVisible();
  const orderId = page.url().split('/order/')[1]!;

  // The kitchen advances it through the Ops BFF; the guest screen updates live.
  const login = await request.post(`${OPS}/auth/login`, {
    data: { email: env.DEMO_KITCHEN_EMAIL, password: env.DEMO_PASSWORD },
  });
  const { accessToken } = await login.json();
  const auth = { authorization: `Bearer ${accessToken}` };
  for (const status of ['PREPARING', 'READY']) {
    const r = await request.patch(`${OPS}/ops/orders/${orderId}/status`, {
      headers: auth,
      data: { status },
    });
    expect(r.status()).toBe(200);
  }
  await expect(page.getByRole('heading', { name: 'Ready for pickup' })).toBeVisible({
    timeout: 5_000,
  });
  await expect(page.getByText(/Go to window \d/)).toBeVisible();
});
