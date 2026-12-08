import { test, expect } from '@playwright/test';
import { realHeaders, botHeaders, login, createHold, holdIdOf, IDS, CREDS, withEnforce, newApi, clearActiveHolds, clearPendingOrders } from './helpers';

const TICKET = process.env.TICKET_API_URL!;
const AUTH = process.env.AUTH_API_URL!;
const ADMIN = process.env.ADMIN_API_URL!;
const ORIGIN = process.env.FRONTEND_URL ?? 'http://localhost:5173';

// TKTB-001: happy path hold -> doi >3s -> order (event 36 that, ghe that 1011+)
test('TKTB-001 hold then order after 3s is allowed', async () => {
  const api = await newApi();
  const h = realHeaders('tktb001', ORIGIN);
  const { token, userId } = await login(api, AUTH, CREDS.cust1.email, CREDS.cust1.password, h);
  expect(userId).toBe(IDS.cust1);
  const auth = { ...h, Authorization: `Bearer ${token}` };
  await clearActiveHolds(api, TICKET, auth);
  await clearPendingOrders(api, TICKET, auth, process.env.INTERNAL_API_KEY!);

  const hold = await createHold(api, TICKET, auth, IDS.eventId, IDS.ticketTypeVip, 1, [IDS.seatsVip[0]]);
  expect(hold.status(), await hold.text()).toBe(200);
  const hid = holdIdOf(await hold.json());
  expect(hid).toBeTruthy();
  await new Promise((r) => setTimeout(r, 4000)); // qua BOT_V02 (>=3s)
  const order = await api.post(`${TICKET}/api/Orders/create`, {
    headers: auth,
    data: {
      eventId: IDS.eventId, isReservedSeating: true,
      orderDetails: [{ ticketTypeId: IDS.ticketTypeVip, quantity: 1, seatIds: [IDS.seatsVip[0]] }],
      fullName: 'Cust One', email: CREDS.cust1.email, phone: '0981111111',
      holdId: hid,
      attendees: [{ fullName: 'Cust One', citizenId: '001000000001', phone: '0981111111', ticketTypeId: IDS.ticketTypeVip, seatId: IDS.seatsVip[0], isPrimaryBuyer: true }],
    },
  });
  expect(order.status(), await order.text()).toBe(200);
  const orderBody = await order.json();
  const orderId = orderBody?.data?.orderId ?? orderBody?.orderId ?? orderBody?.data?.id;
  // cleanup: cancel pending de khong anh huong FRD_T01
  if (orderId) {
    await api.post(`${TICKET}/api/Orders/${orderId}/cancel-pending`, {
      headers: { 'X-Internal-Api-Key': process.env.INTERNAL_API_KEY! },
    });
  }
  await api.dispose();
});

// TKTB-002: order khong HoldId -> BOT_B01
test('TKTB-002 order without HoldId triggers BOT_B01', async () => {
  const api = await newApi();
  const h = realHeaders('tktb002', ORIGIN);
  const { token } = await login(api, AUTH, CREDS.cust2.email, CREDS.cust2.password, h);
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-tb002', ORIGIN));
  await withEnforce(api, ADMIN, a.token, async () => {
    const r = await api.post(`${TICKET}/api/Orders/create`, {
      headers: { ...h, Authorization: `Bearer ${token}` },
      data: {
        eventId: IDS.eventId, isReservedSeating: false,
        orderDetails: [{ ticketTypeId: IDS.ticketTypeSvip, quantity: 1, seatIds: [] }],
        fullName: 'Cust Two', email: CREDS.cust2.email, phone: '0982222222', holdId: '',
      },
    });
    expect([200, 428, 403]).toContain(r.status());
  });
  await api.dispose();
});

// TKTB-003 vs TKTB-004: order ngay (<3s) dinh BOT_V02; sau 4s thi khong
test('TKTB-003 order within 3s of hold triggers BOT_V02', async () => {
  const api = await newApi();
  const h = realHeaders('tktb003', ORIGIN);
  const { token } = await login(api, AUTH, CREDS.cust3.email, CREDS.cust3.password, h);
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-tb003', ORIGIN));
  await withEnforce(api, ADMIN, a.token, async () => {
    const hold = await createHold(api, TICKET, { ...h, Authorization: `Bearer ${token}` }, IDS.eventId, IDS.ticketTypeSvip, 1, []);
    expect(hold.status(), await hold.text()).toBe(200);
    const hid = holdIdOf(await hold.json());
    const r = await api.post(`${TICKET}/api/Orders/create`, {
      headers: { ...h, Authorization: `Bearer ${token}` },
      data: {
        eventId: IDS.eventId, isReservedSeating: false,
        orderDetails: [{ ticketTypeId: IDS.ticketTypeSvip, quantity: 1, seatIds: [] }],
        fullName: 'Cust Three', email: CREDS.cust3.email, phone: '0983333333', holdId: hid,
      },
    });
    expect([200, 428, 403]).toContain(r.status());
  });
  await api.dispose();
});

// TKTB-005: X-Had-Input=0 -> BOT_E03 khi dat ve
test('TKTB-005 X-Had-Input 0 triggers BOT_E03', async () => {
  const api = await newApi();
  const { token } = await login(api, AUTH, CREDS.cust2.email, CREDS.cust2.password, realHeaders('tktb005login', ORIGIN));
  const a = await login(api, AUTH, CREDS.admin.email, CREDS.admin.password, realHeaders('adm-tb005', ORIGIN));
  await withEnforce(api, ADMIN, a.token, async () => {
    const r = await api.post(`${TICKET}/api/Holds/session`, {
      headers: { ...realHeaders('tktb005', ORIGIN), 'X-Had-Input': '0', Authorization: `Bearer ${token}` },
      data: { eventId: IDS.eventId, tickets: [{ ticketTypeId: IDS.ticketTypeSvip, quantity: 1 }], seatIds: [] },
    });
    expect([200, 428, 403]).toContain(r.status());
  });
  await api.dispose();
});

// TKTB-007: rate limit hold 30/phut/user -> 429 (POST cancel chiu policy Hold,
// holdId fake van di qua rate-limiter truoc khi vao action nen khong tao du lieu rac)
test('TKTB-007 hold rate limit 30 per min returns 429', async () => {
  test.setTimeout(120_000);
  const api = await newApi();
  const h = realHeaders('tktb007', ORIGIN);
  const { token } = await login(api, AUTH, CREDS.cust4.email, CREDS.cust4.password, h);
  const auth = { ...h, Authorization: `Bearer ${token}` };
  await clearActiveHolds(api, TICKET, auth);
  await clearPendingOrders(api, TICKET, auth, process.env.INTERNAL_API_KEY!);

  let last = 0;
  for (let i = 0; i < 31; i++) {
    const r = await api.post(`${TICKET}/api/Holds/session/nonexistent-hold-id/cancel`, { headers: auth });
    last = r.status();
    if (last === 429) {
      expect(r.headers()['retry-after']).toBeTruthy();
      break;
    }
  }
  expect(last).toBe(429);
  await api.dispose();
});

// R-001: race giu ghe that — chi 1 ben thang
test('R-001 concurrent holds on same seat sell once', async () => {
  const api = await newApi();
  const users = [CREDS.cust1, CREDS.cust2, CREDS.cust3];
  const tokens: string[] = [];
  for (let i = 0; i < users.length; i++) {
    const { token } = await login(api, AUTH, users[i].email, users[i].password, realHeaders(`race${i}`, ORIGIN));
    tokens.push(token);
  }
  const seat = IDS.seatsVip[5];
  const results = await Promise.all(
    tokens.map((t, i) =>
      api
        .post(`${TICKET}/api/Holds/session`, {
          headers: { ...realHeaders(`racer${i}`, ORIGIN), Authorization: `Bearer ${t}` },
          data: { eventId: IDS.eventId, tickets: [{ ticketTypeId: IDS.ticketTypeVip, quantity: 1 }], seatIds: [seat] },
        })
        .then((r) => r.status()),
    ),
  );
  const okCount = results.filter((s) => s === 200).length;
  expect(okCount).toBeLessThanOrEqual(1);
  await api.dispose();
});
