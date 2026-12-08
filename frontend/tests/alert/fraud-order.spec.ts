import { test, expect, request, type APIRequestContext } from '@playwright/test';

// Creates real pending orders for the explicitly approved test user/event, then
// triggers a High/Critical alert at order level. Alerts/decisions/orders remain:
// AdminAPI has no delete endpoint, and ticket assignment only happens after payment.
test('ALERT-002 real orders risk is visible in admin fraud alerts', async () => {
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
  const alertUserId = Number(process.env.TEST_ALERT_USER_ID ?? '50');
  const alertEventId = Number(process.env.TEST_ALERT_EVENT_ID ?? '36');
  const alertTicketTypeId = Number(process.env.TEST_ALERT_TICKET_ID ?? '64');
  if (!alertUserId || !alertEventId || !alertTicketTypeId) throw new Error('Set TEST_ALERT_USER_ID, TEST_ALERT_EVENT_ID and TEST_ALERT_TICKET_ID in .env');
  if (alertUserId === 49) throw new Error('Use a dedicated user for ALERT-002; user 49 already has ALERT-001 evidence');
  const api = await request.newContext({ ignoreHTTPSErrors: true });
  const createdOrderIds: number[] = [];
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
    const customer = await login(api, env('TEST_ALERT_USER_EMAIL'), env('TEST_ALERT_USER_PASSWORD'));
    expect(customer.user?.userId, `Customer credentials must belong to approved user ${alertUserId}`).toBe(alertUserId);
    const token = customer.accessToken as string;

    // Allow the real risk-service cache to refresh; recheck policy before the trigger.
    await new Promise((resolve) => setTimeout(resolve, 65_000));
    const check = await api.get(`${admin}/api/admin/risk/policy`, { headers: adminHeaders });
    expect(check.status()).toBe(200);
    const current = await check.json();
    expect(String(current.find((x: { key: string }) => x.key.toLowerCase() === 'risk.mode')?.value).toUpperCase()).toBe('SHADOW');

    const allBeforeResponse = await api.get(`${admin}/api/admin/fraud-alerts?userId=${alertUserId}&pageSize=100`, { headers: adminHeaders });
    expect(allBeforeResponse.status()).toBe(200);
    const allBefore = await allBeforeResponse.json();
    const previousIds = new Set((allBefore.items ?? []).map((a: any) => a.fraudAlertId));
    const triggeredAt = new Date().toISOString();
    const email = customer.user?.email ?? env('TEST_ALERT_USER_EMAIL');

    // Build four real pending orders (2 tickets each) so existing total is 8,
    // then a fifth order takes the account over FRD_T01's 6-ticket threshold.
    for (let i = 0; i < 4; i++) {
      const session = `pw-alert2-${Date.now()}-${i}`;
      const headers = { Authorization: `Bearer ${token}`, 'User-Agent': 'Mozilla/5.0 Chrome/126.0.0.0', 'sec-ch-ua': 'Chromium', 'sec-fetch-site': 'same-origin', 'Accept-Language': 'en-US', Origin: 'http://localhost:5173', 'X-Had-Input': '1', 'X-Session-Id': session, 'X-Device-Fp': session };
      const holdResponse = await api.post(`${ticket}/api/Holds/session`, {
        headers,
        data: { eventId: alertEventId, tickets: [{ ticketTypeId: alertTicketTypeId, quantity: 2 }], seatIds: [] },
      });
      expect(holdResponse.status(), 'Hold setup must succeed before order trigger').toBe(200);
      const hold = await holdResponse.json();
      const holdId = hold?.data?.holdId;
      expect(holdId, 'Hold response must include holdId').toBeTruthy();
      await new Promise((resolve) => setTimeout(resolve, 4_000));
      const orderResponse = await api.post(`${ticket}/api/Orders/create`, {
        headers,
        data: { eventId: alertEventId, isReservedSeating: false, orderDetails: [{ ticketTypeId: alertTicketTypeId, quantity: 2, seatIds: [] }], fullName: 'Alert Two', email, phone: '0902222222', holdId },
      });
      const orderBody = await orderResponse.json().catch(() => ({}));
      console.log(`Setup order ${i + 1}: HTTP ${orderResponse.status()} ${JSON.stringify(orderBody).slice(0, 300)}`);
      expect(orderResponse.status(), `Setup order ${i + 1} must be Pending, not blocked`).toBe(200);
      createdOrderIds.push(orderBody.orderId);
    }

    const triggerSession = `pw-alert2-trigger-${Date.now()}`;
    const triggerHeaders = { Authorization: `Bearer ${token}`, 'User-Agent': 'curl/8.0 Chrome', 'X-Webdriver': '1', 'X-Had-Input': '0', 'X-Session-Id': triggerSession, 'X-Device-Fp': triggerSession };
    const triggerHoldResponse = await api.post(`${ticket}/api/Holds/session`, {
      headers: triggerHeaders,
      data: { eventId: alertEventId, tickets: [{ ticketTypeId: alertTicketTypeId, quantity: 2 }], seatIds: [] },
    });
    const triggerHold = await triggerHoldResponse.json().catch(() => ({}));
    console.log(`Trigger hold: HTTP ${triggerHoldResponse.status()} ${JSON.stringify(triggerHold).slice(0, 300)}`);
    expect(triggerHoldResponse.status()).toBe(200);
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    const triggerOrderResponse = await api.post(`${ticket}/api/Orders/create`, {
      headers: triggerHeaders,
      data: { eventId: alertEventId, isReservedSeating: false, orderDetails: [{ ticketTypeId: alertTicketTypeId, quantity: 2, seatIds: [] }], fullName: 'Alert Two', email, phone: '0902222222', holdId: triggerHold?.data?.holdId },
    });
    const triggerOrder = await triggerOrderResponse.json().catch(() => ({}));
    console.log(`Trigger order: HTTP ${triggerOrderResponse.status()} ${JSON.stringify(triggerOrder).slice(0, 500)}`);
    createdOrderIds.push(triggerOrder.orderId);

    const list = await api.get(`${admin}/api/admin/fraud-alerts?userId=${alertUserId}&pageSize=100`, { headers: adminHeaders });
    expect(list.status()).toBe(200);
    const alerts = await list.json();
    let found: any;
    let mergedIntoExisting = false;
    for (const alert of alerts.items ?? []) {
      const wasOpenBefore = previousIds.has(alert.fraudAlertId);
      const detailResponse = await api.get(`${admin}/api/admin/fraud-alerts/${alert.fraudAlertId}`, { headers: adminHeaders });
      expect(detailResponse.status()).toBe(200);
      const detail = await detailResponse.json();
      if (detail.eventId === alertEventId && (detail.decisions ?? []).some((d: any) =>
        new Date(d.createdAt) >= new Date(triggeredAt) &&
        (d.triggeredRules ?? []).some((rule: any) => rule.code === 'FRD_T01'))) {
        found = detail;
        mergedIntoExisting = wasOpenBefore;
        break;
      }
    }
    expect(found, `No new High/Critical evidence with FRD_T01 for user ${alertUserId} and event ${alertEventId} after this run`).toBeTruthy();
    expect(['High', 'Critical']).toContain(found.alert.riskLevel);
    console.log(`Alert ${found.alert.fraudAlertId}${mergedIntoExisting ? ' (merged into existing Open alert)' : ''}: ${found.alert.alertType} ${found.alert.riskLevel}, score ${found.alert.riskScore}; orders ${createdOrderIds.filter(Boolean).join(',')} retained for dashboard review`);
  } finally {
    // Intentionally do not cancel pending orders: cancellation requests could
    // generate FRD_T02 return history and change the approved test evidence.
    await api.dispose();
  }
});
