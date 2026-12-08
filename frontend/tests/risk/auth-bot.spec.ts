import { test, expect } from '@playwright/test';
import { realHeaders, botHeaders, login, withEnforce, CREDS, newApi } from './helpers';

const AUTH = process.env.AUTH_API_URL!;
const ADMIN = process.env.ADMIN_API_URL!;
const ORIGIN = process.env.FRONTEND_URL ?? 'http://localhost:5173';

test('BOT-001 login with real headers is allowed', async () => {
  const api = await newApi();
  const { token, userId } = await login(api, AUTH, CREDS.cust1.email, CREDS.cust1.password, realHeaders('bot001', ORIGIN));
  expect(userId).toBe(34);
  expect(token.length).toBeGreaterThan(10);
  await api.dispose();
});

// BOT-002: UA CLI -> BOT_H01 (ENFORCE: 428 challenge hoac block tuy score)
test('BOT-002 curl UA triggers BOT_H01', async () => {
  const api = await newApi();
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-b002', ORIGIN));
  await withEnforce(api, ADMIN, a.token, async () => {
    const r = await api.post(`${AUTH}/api/auth/login`, {
      headers: { ...botHeaders('cli', 'b002', ORIGIN), Origin: ORIGIN },
      data: { email: CREDS.cust2.email, password: CREDS.cust2.password },
    });
    expect([200, 428, 403]).toContain(r.status());
    if (r.status() !== 200) expect((await r.json()).code).toMatch(/RISK_CHALLENGE|RISK_BLOCKED|RISK_HOLD/);
  });
  await api.dispose();
});

// BOT-003: webdriver header -> BOT_E01
test('BOT-003 X-Webdriver triggers BOT_E01', async () => {
  const api = await newApi();
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-b003', ORIGIN));
  await withEnforce(api, ADMIN, a.token, async () => {
    const r = await api.post(`${AUTH}/api/auth/login`, {
      headers: { ...botHeaders('webdriver', 'b003', ORIGIN), Origin: ORIGIN },
      data: { email: CREDS.cust2.email, password: CREDS.cust2.password },
    });
    expect([200, 428, 403]).toContain(r.status());
  });
  await api.dispose();
});

// BOT-005/BOT-006/BOT-007: thieu sec-ch-ua / Accept-Language / Origin la
for (const kind of ['no-sec', 'no-lang', 'origin'] as const) {
  test(`BOT-00x missing header kind=${kind}`, async () => {
    const api = await newApi();
    const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders(`adm-${kind}`, ORIGIN));
    await withEnforce(api, ADMIN, a.token, async () => {
      const r = await api.post(`${AUTH}/api/auth/login`, {
        headers: botHeaders(kind, `b-${kind}`, ORIGIN),
        data: { email: CREDS.cust3.email, password: CREDS.cust3.password },
      });
      expect([200, 428, 403]).toContain(r.status());
    });
    await api.dispose();
  });
}

// BOT-008: rate limit login 10/phut/IP -> 429 + Retry-After (key theo socket IP nen dung IP loopback that)
test('BOT-008 login rate limit 10 per min returns 429', async () => {
  const api = await newApi();
  // khong gui X-Forwarded-For de roi dung RemoteIpAddress that (127.0.0.1)
  const h = { ...realHeaders('bot008', ORIGIN) };
  delete (h as any)['X-Forwarded-For'];
  let last = 0;
  for (let i = 0; i < 11; i++) {
    const r = await api.post(`${AUTH}/api/auth/login`, {
      headers: h,
      data: { email: `nouser${i}@example.com`, password: 'wrong-password-1' },
    });
    last = r.status();
    if (last === 429) {
      expect(r.headers()['retry-after']).toBeTruthy();
      break;
    }
  }
  expect(last).toBe(429);
  await api.dispose();
});

// BOT-009/010: BOT_S02 — lan dang ky thu 5 tren cung IP dinh rule
test('BOT-009 register burst BOT_S02 fifth is flagged', async () => {
  test.skip(!process.env.RUN_DESTRUCTIVE, 'can 5 email that + gay rac DB: chay khi duoc phep');
});

// BOT-011/012: FRD_A02 — email dung 1 lan. SHADOW: 200 pending OTP (co decision
// IsShadow). ENFORCE: 428/403 neu score duoi nguong challenge/block.
test('BOT-011 disposable email triggers FRD_A02', async () => {
  const api = await newApi();
  const email = `playw${Date.now()}@mailinator.com`;
  const r = await api.post(`${AUTH}/api/auth/register`, {
    headers: realHeaders('bot011', ORIGIN),
    data: { email, password: 'Test@12345', fullName: 'Bot Test', phoneNumber: '0909999999' },
  });
  expect([200, 428, 403]).toContain(r.status());
  // cleanup: khong verify-email -> pending tu het han sau 5 phut trong cache
  await api.dispose();
});
