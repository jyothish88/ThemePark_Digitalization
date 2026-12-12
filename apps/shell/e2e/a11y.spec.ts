import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pg from 'pg';

/**
 * Phase 8 accessibility pass: axe (WCAG 2.1 A/AA) on every guest screen, plus keyboard focus order on the forms.
 * Needs the same running stack as smoke.spec.ts.
 */
const env = Object.fromEntries(
  readFileSync(resolve(__dirname, '../../../.env'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^[A-Z_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
);
const db = new pg.Client({ connectionString: env.DATABASE_URL });
const code = `AX-${randomUUID().slice(0, 8)}`;

test.beforeAll(async () => {
  await db.connect();
  const parkDay = new Intl.DateTimeFormat('en-CA', {
    timeZone: env.PARK_TZ ?? 'Asia/Kolkata',
  }).format(new Date());
  await db.query(
    `insert into tickets (code, wristband_id, park_date, party_size) values ($1, $1, $2, 2)`,
    [code, parkDay],
  );
});
test.afterAll(() => db.end());

async function axe(page: Page, screen: string) {
  // Let live data and fonts settle so axe sees the finished screen.
  await page.waitForLoadState('load');
  await page.waitForTimeout(1500); // shortcut: fixed settle time (live screens poll, so never go network-idle); wait on content if flaky
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const summary = violations.map(
    (v) => `${v.impact} ${v.id}: ${v.nodes.length}× ${v.nodes[0]?.target.join(' ')}`,
  );
  expect.soft(summary, `axe violations on ${screen}`).toEqual([]);
}

test('guest screens have no WCAG 2.1 AA violations', async ({ page }) => {
  test.setTimeout(240_000); // twelve screens, each waiting for live data
  await page.goto('/welcome');
  await axe(page, 'welcome');

  await page.goto('/login');
  await axe(page, 'login');

  await page.goto('/signup');
  await axe(page, 'signup');
  await page.getByLabel('Your name').fill('Axe Guest');
  await page.getByLabel('Email').fill(`ax-${randomUUID().slice(0, 8)}@test.park`);
  await page.getByLabel('Password').fill('axe-guest-pass-01');
  await page.getByRole('button', { name: 'Create account' }).last().click();

  await expect(page.getByLabel('Ticket code')).toBeVisible();
  await axe(page, 'onboarding/ticket');
  await page.getByLabel('Ticket code').fill(code);
  await page.getByLabel('Wristband ID').fill(code);
  await page.getByRole('button', { name: 'Link ticket' }).click();
  await expect(page.getByLabel('Height (cm)')).toBeVisible();
  await axe(page, 'onboarding/family');
  await page.getByRole('button', { name: 'Finish' }).click();

  await expect(page.getByRole('heading', { name: 'Explore' }).last()).toBeVisible();
  for (const path of [
    '/explore',
    '/ride/crystal-maze',
    '/passes',
    '/passes/book?ride=crystal-maze',
    '/dine',
    '/cafe/dino-diner',
    '/notifications',
    '/profile',
  ]) {
    await page.goto(path);
    await axe(page, path);
  }
});

test('sign-in form follows visual order with the keyboard', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Password')).toBeFocused();
  await page.keyboard.press('Tab');
  // The next stop is the sign-in button, not something elsewhere on the page.
  const focused = await page.evaluate(() => {
    const a = document.activeElement;
    return a?.getAttribute('aria-label') ?? a?.textContent?.slice(0, 40) ?? a?.tagName;
  });
  expect(focused).toMatch(/Sign in/);
});
