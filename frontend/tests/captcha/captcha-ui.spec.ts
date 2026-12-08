import { test, expect } from '@playwright/test';

// One real login attempt, no interception or policy changes. Use only a disposable
// test account in an isolated dev environment: risk evaluation may persist decisions.
test('CAPTCHA-UI-001 real login challenge displays Turnstile', async ({ page }) => {
  const frontend = process.env.FRONTEND_URL;
  const gateway = process.env.VITE_API_BASE_URL;
  const email = process.env.TEST_CUSTOMER_1_EMAIL;
  const password = process.env.TEST_CUSTOMER_1_PASSWORD;
  if (!frontend || !gateway || !email || !password) {
    throw new Error('Set FRONTEND_URL, VITE_API_BASE_URL, TEST_CUSTOMER_1_EMAIL and TEST_CUSTOMER_1_PASSWORD in .env');
  }
  const url = new URL(frontend);
  const localHosts = ['localhost', '127.0.0.1', '[::1]'];
  if (![url, new URL(gateway)].every((u) => ['http:', 'https:'].includes(u.protocol) && localHosts.includes(u.hostname))) {
    throw new Error('CAPTCHA UI test requires localhost frontend and gateway URLs.');
  }

  await page.goto(new URL('/login', url).toString());
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  const responsePromise = page.waitForResponse((response) => {
    const request = response.request();
    return request.method() === 'POST' && new URL(response.url()).pathname.endsWith('/api/auth/login');
  }, { timeout: 15_000 });
  await page.getByRole('button', { name: 'Log In' }).click();
  const response = await responsePromise;
  expect(response.status(), 'Expected a real 428 challenge; policy or risk signals may not trigger it').toBe(428);
  const body = await response.json();
  expect(body.code).toBe('RISK_CHALLENGE');
  expect(String(body.challengeType || 'CAPTCHA').toUpperCase()).toBe('CAPTCHA');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Please confirm you are not a robot', { exact: false })).toBeVisible();
  await expect(dialog.locator('iframe[src*="challenges.cloudflare.com"]'), 'Turnstile widget did not load; check site key and network').toBeVisible({ timeout: 15_000 });
  // Leave the real widget visible briefly for a headed run; do not solve it or replay the login.
  await page.waitForTimeout(5_000);
  if (await dialog.isVisible()) await dialog.getByRole('button', { name: 'Cancel' }).click();
});
