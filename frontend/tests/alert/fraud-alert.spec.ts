import { test, expect, request, type APIRequestContext } from '@playwright/test';

// Only the explicitly approved local test account/event/type are used. Alerts and
// risk decisions are intentionally retained; AdminAPI does not provide deletion.
test('ALERT-001 real hold risk is visible in admin fraud alerts', async () => {
  const localUrl = (name: string) => {
    const value = process.env[name];
    if (!value) throw new Error(`Missing ${name}`);
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      throw new Error(`${name} must point to localhost`);
    return url.origin;
  };
  const admin = localUrl('ADMIN_API_URL');
  const auth = localUrl('AUTH_API_URL');
  const ticket = localUrl('TICKET_API_URL');
  const env = (key: string) => {
    const value = process.env[key];
    if (!value) throw new Error(`Missing ${key}`);
    return value;
  };
  const alertUserId = Number(process.env.TEST_ALERT_USER_ID ?? '49');
  const alertEventId = Number(process.env.TEST_ALERT_EVENT_ID ?? '36');
  const alertTicketTypeId = Number(process.env.TEST_ALERT_TICKET_ID ?? '64');
  if (!alertUserId || !alertEventId || !alertTicketTypeId) throw new Error('Set TEST_ALERT_USER_ID, TEST_ALERT_EVENT_ID and TEST_ALERT_TICKET_ID in .env');
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  let customerToken = '';
  let holdId = '';
  async function login(client: APIRequestContext, email: string, password: string) {
    const res = await client.post(`${auth}/api/auth/login`, {
      headers: { 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0', 'sec-ch-ua': 'Chromium', 'sec-fetch-site': 'same-origin', 'Accept-Language': 'en-US', Origin: 'http://localhost:5173', 'X-Had-Input': '1' },
      data: { email, password },
    });
    expect(res.status(), 'Login must succeed before alert test').toBe(200);
    const body = await res.json();
    expect(body.accessToken).toBeTruthy();
    return body;
  }
  try {
    const adminLogin = await login(api, env('TEST_ADMIN_EMAIL'), env('TEST_ADMIN_PASSWORD'));
    const adminHeaders = { Authorization: `Bearer ${adminLogin.accessToken}` };
    const policy = await api.get(`${admin}/api/admin/risk/policy`, { headers: adminHeaders });
    expect(policy.status()).toBe(200);
    const items = await policy.json();
    expect(Array.isArray(items), 'Unexpected policy shape').toBe(true);
    const mode = items.find((x: { key: string }) => x.key.toLowerCase() === 'risk.mode')?.value;
    expect(String(mode).toUpperCase(), 'Use an isolated SHADOW environment to avoid enforced IP/account blocks').toBe('SHADOW');
    const existing = await api.get(`${admin}/api/admin/fraud-alerts?userId=${alertUserId}&status=Open&pageSize=100`, { headers: adminHeaders });
    expect(existing.status()).toBe(200);
    const previous = await existing.json();
    const previousOpenIds = new Set((previous.items ?? []).map((a: any) => a.fraudAlertId));
    if (previous.totalCount > 0) console.log(`Reusing baseline with ${previous.totalCount} existing Open alert(s); new or merged evidence will be checked by timestamp`);
    const allBeforeResponse = await api.get(`${admin}/api/admin/fraud-alerts?userId=${alertUserId}&pageSize=100`, { headers: adminHeaders });
    expect(allBeforeResponse.status()).toBe(200);
    const allBefore = await allBeforeResponse.json();
    expect(allBefore.totalCount, 'Too many pre-existing alerts to reliably identify a new one').toBeLessThanOrEqual(100);
    const previousIds = new Set((allBefore.items ?? []).map((a: any) => a.fraudAlertId));
    const customer = await login(api, env('TEST_CUSTOMER_NEW_EMAIL'), env('TEST_CUSTOMER_NEW_PASSWORD'));
    expect(customer.user?.userId, `Customer credentials must belong to approved user ${alertUserId}`).toBe(alertUserId);
    customerToken = customer.accessToken;

    // Allow the real risk-service cache to refresh; recheck policy before the trigger.
    await new Promise((resolve) => setTimeout(resolve, 65_000));
    const check = await api.get(`${admin}/api/admin/risk/policy`, { headers: adminHeaders });
    expect(check.status()).toBe(200);
    const current = await check.json();
    expect(String(current.find((x: { key: string }) => x.key.toLowerCase() === 'risk.mode')?.value).toUpperCase()).toBe('SHADOW');
    const session = `pw-alert-${Date.now()}`;
    const hold = await api.post(`${ticket}/api/Holds/session`, {
      headers: { Authorization: `Bearer ${customerToken}`, 'User-Agent': 'curl/8.0 Chrome', 'X-Webdriver': '1', 'X-Had-Input': '0', 'X-Session-Id': session, 'X-Device-Fp': session },
      data: { eventId: alertEventId, tickets: [{ ticketTypeId: alertTicketTypeId, quantity: 7 }], seatIds: [] },
    });
    const body = await hold.json().catch(() => ({}));
    console.log(`Hold response: ${hold.status()} ${JSON.stringify(body).slice(0, 500)}; test session ${session}`);
    holdId = body?.data?.holdId ?? '';
    const list = await api.get(`${admin}/api/admin/fraud-alerts?userId=${alertUserId}&pageSize=100`, { headers: adminHeaders });
    expect(list.status()).toBe(200);
    const alerts = await list.json();
    let found: any;
    let mergedIntoExisting = false;
    const triggeredAt = new Date().toISOString();
    for (const alert of alerts.items ?? []) {
      const wasOpenBefore = previousOpenIds.has(alert.fraudAlertId) || previousIds.has(alert.fraudAlertId);
      const detailResponse = await api.get(`${admin}/api/admin/fraud-alerts/${alert.fraudAlertId}`, { headers: adminHeaders });
      expect(detailResponse.status()).toBe(200);
      const detail = await detailResponse.json();
      if (detail.eventId === alertEventId && (detail.decisions ?? []).some((d: any) =>
        (d.triggeredRules ?? []).some((rule: any) => rule.code === 'FRD_T01') && new Date(d.createdAt) >= new Date(triggeredAt))) {
        found = detail;
        mergedIntoExisting = wasOpenBefore;
        break;
      }
    }
    expect(found, `No new High/Critical evidence with FRD_T01 for user ${alertUserId} and event ${alertEventId} after this run; policy score may be too low or risk ingest failed`).toBeTruthy();
    expect(['High', 'Critical']).toContain(found.alert.riskLevel);
    console.log(`Alert ${found.alert.fraudAlertId}${mergedIntoExisting ? ' (merged into existing Open alert)' : ''}: ${found.alert.alertType} ${found.alert.riskLevel}, score ${found.alert.riskScore}; retained for dashboard review`);
  } finally {
    try {
      if (holdId && customerToken) {
        const cancel = await api.post(`${ticket}/api/Holds/session/${encodeURIComponent(holdId)}/cancel`, { headers: { Authorization: `Bearer ${customerToken}` } });
        expect(cancel.ok(), `Failed to cancel test hold ${holdId}: HTTP ${cancel.status()}`).toBeTruthy();
      }
    } finally {
      await api.dispose();
    }
  }
});
