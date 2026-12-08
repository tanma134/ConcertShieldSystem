import { test, expect } from '@playwright/test';
import { realHeaders, login, createHold, holdIdOf, pollFor, IDS, CREDS, withEnforce, getPolicy, newApi, clearActiveHolds } from './helpers';

const TICKET = process.env.TICKET_API_URL!;
const AUTH = process.env.AUTH_API_URL!;
const ADMIN = process.env.ADMIN_API_URL!;
const ORIGIN = process.env.FRONTEND_URL ?? 'http://localhost:5173';
const KEY = () => process.env.INTERNAL_API_KEY!;

// F-009: user chua KYC (id 31 NotSubmitted) -> 403 EKYC_REQUIRED
test('F-009 without eKYC booking returns EKYC_REQUIRED', async () => {
  const api = await newApi();
  const h = realHeaders('f009', ORIGIN);
  const { token, userId } = await login(api, AUTH, CREDS.noKyc.email, CREDS.noKyc.password, h);
  expect(userId).toBe(IDS.custNoKyc);
  const r = await createHold(api, TICKET, { ...h, Authorization: `Bearer ${token}` }, IDS.eventId, IDS.ticketTypeSvip, 1, []);
  expect(r.status()).toBe(403);
  expect((await r.json()).code).toBe('EKYC_REQUIRED');
  await api.dispose();
});

// F-002: FRD_T01 — tong 6 OK, +1 (7) dinh
test('F-002 FRD_T01 boundary 6 ok 7 flagged', async () => {
  const api = await newApi();
  const h = realHeaders('f002', ORIGIN);
  const { token } = await login(api, AUTH, CREDS.fresh.email, CREDS.fresh.password, h);
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-f002', ORIGIN));
  const auth = { ...h, Authorization: `Bearer ${token}` };
  await clearActiveHolds(api, TICKET, auth);
  await withEnforce(api, ADMIN, a.token, async () => {
    const hid = holdIdOf(await (await createHold(api, TICKET, auth, IDS.eventId, IDS.ticketTypeSvip, 6, [])).json());
    await new Promise((r) => setTimeout(r, 4000));
    const order = await api.post(`${TICKET}/api/Orders/create`, {
      headers: auth,
      data: {
        eventId: IDS.eventId, isReservedSeating: false,
        orderDetails: [{ ticketTypeId: IDS.ticketTypeSvip, quantity: 6, seatIds: [] }],
        fullName: 'Risk Fresh', email: CREDS.fresh.email, phone: '0901111111', holdId: hid,
      },
    });
    expect(order.status(), await order.text()).toBe(200);
    const orderId = (await order.json())?.data?.orderId;
    const hid2 = holdIdOf(await (await createHold(api, TICKET, auth, IDS.eventId, IDS.ticketTypeSvip, 1, [])).json());
    await new Promise((r) => setTimeout(r, 4000));
    const over = await api.post(`${TICKET}/api/Orders/create`, {
      headers: auth,
      data: {
        eventId: IDS.eventId, isReservedSeating: false,
        orderDetails: [{ ticketTypeId: IDS.ticketTypeSvip, quantity: 1, seatIds: [] }],
        fullName: 'Risk Fresh', email: CREDS.fresh.email, phone: '0901111111', holdId: hid2,
      },
    });
    expect([403, 428]).toContain(over.status());
    if (orderId) {
      await api.post(`${TICKET}/api/Orders/${orderId}/cancel-pending`, { headers: { 'X-Internal-Api-Key': KEY() } });
    }
  });
  await api.dispose();
});

// D-004/D-005 + ADM-001/ADM-005/ADM-006/SEC-004: block thu cong -> check -> restore/appeal
test('ADM-001 manual ACCOUNT block then restore', async () => {
  const api = await newApi();
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-blk1', ORIGIN));
  const targetId = IDS.custOld; // user 50 that
  const block = await api.post(`${ADMIN}/api/admin/risk/blocks`, {
    headers: { Authorization: `Bearer ${a.token}` },
    data: { scope: 'ACCOUNT', userId: targetId, durationHours: 1, reason: 'Playwright manual block test case for admin flow' },
  });
  expect(block.status(), await block.text()).toBe(200);
  const blockBody = await block.json();
  const decisionId: number = blockBody.riskDecisionId ?? blockBody.data?.riskDecisionId;
  expect(decisionId).toBeTruthy();
  // internal check thay blocked=true
  const check = await api.get(
    `${ADMIN}/api/internal/risk/check?userId=${targetId}`,
    { headers: { 'X-Internal-Api-Key': KEY() } },
  );
  expect(check.status()).toBe(200);
  expect((await check.json()).blocked).toBe(true);
  // restore
  const restore = await api.post(`${ADMIN}/api/admin/risk/blocks/${decisionId}/restore`, {
    headers: { Authorization: `Bearer ${a.token}` },
    data: { reason: 'Playwright teardown restores block created for test case' },
  });
  expect(restore.status()).toBe(200);
  await api.dispose();
});

// ADM-002: validate block — scope DEVICE bi 400, duration 0 bi 400, tu khoa minh 400
test('ADM-002 manual block validation rejects bad input', async () => {
  const api = await newApi();
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-val', ORIGIN));
  const H = { Authorization: `Bearer ${a.token}` };
  const bad1 = await api.post(`${ADMIN}/api/admin/risk/blocks`, {
    headers: H, data: { scope: 'SESSION', userId: IDS.cust2, durationHours: 1, reason: 'Playwright validation test case number one here' },
  });
  expect(bad1.status()).toBe(400);
  const bad2 = await api.post(`${ADMIN}/api/admin/risk/blocks`, {
    headers: H, data: { scope: 'ACCOUNT', userId: IDS.cust2, durationHours: 0, reason: 'Playwright validation test case number two here' },
  });
  expect(bad2.status()).toBe(400);
  const self = await api.post(`${ADMIN}/api/admin/risk/blocks`, {
    headers: H, data: { scope: 'ACCOUNT', userId: IDS.adminId, durationHours: 1, reason: 'Playwright self block test case must be rejected now' },
  });
  expect(self.status()).toBe(400);
  await api.dispose();
});

// SEC-004: internal khong key -> 401
test('SEC-004 internal check without key returns 401', async () => {
  const api = await newApi();
  const r = await api.get(`${ADMIN}/api/internal/risk/check?ip=10.0.0.1`);
  expect(r.status()).toBe(401);
  await api.dispose();
});

// SEC-005: customer goi API admin -> 403; khong token -> 401
test('SEC-005 customer calling admin API is forbidden', async () => {
  const api = await newApi();
  const c = await login(api, AUTH, CREDS.cust1.email, CREDS.cust1.password, realHeaders('sec005', ORIGIN));
  const r = await api.get(`${ADMIN}/api/admin/risk/blocks`, { headers: { Authorization: `Bearer ${c.token}` } });
  expect(r.status()).toBe(403);
  const anon = await api.get(`${ADMIN}/api/admin/risk/blocks`);
  expect(anon.status()).toBe(401);
  await api.dispose();
});

// ADM-008: policy GET doc duoc diem rule that tu DB
test('ADM-008 policy exposes real rule scores', async () => {
  const api = await newApi();
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-pol', ORIGIN));
  const pol = await getPolicy(api, ADMIN, a.token);
  expect(pol.get('risk.mode')).toBeTruthy();
  expect(pol.size).toBeGreaterThan(5);
  await api.dispose();
});
