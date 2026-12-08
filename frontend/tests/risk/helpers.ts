import { APIRequestContext, expect, request } from '@playwright/test';

/** API context bo qua TLS self-signed tren localhost dev. */
export function newApi() {
  return request.newContext({ ignoreHTTPSErrors: true });
}

export const REAL_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

// IDs that that verified in dev DB (2026-11-29)
export const IDS = {
  eventId: 36, // "Anh Trai Vượt Ngàn Trong Ngai 2026", Published, ReservedSeating
  ticketTypeVip: 63, // X-VIP, 800000, qty 100
  ticketTypeSvip: 64, // SVIP-SEATED, 350000, qty 200
  seatsVip: [1011, 1012, 1013, 1014, 1015, 1016, 1017, 1018, 1019, 1020, 1021, 1022],
  adminId: 4,
  staffId: 25, // vovanuy@gmail.com (Staff)
  staffNewId: 51, // riskoldstaff@test.local (Staff, old account)
  cust1: 34, // customer1@ticketbox.com Passed
  cust2: 35, // customer2@ticketbox.com Passed
  cust3: 36, // customer3@ticketbox.com Passed
  cust4: 37, // customer4@ticketbox.com Passed
  custNoKyc: 31, // newbie.demo@gmail.com NotSubmitted
  custFresh: 49, // riskfresh@test.local Passed, created today
  custOld: 50, // riskold@test.local Passed, created 200 days ago
};

function credentials(prefix: string) {
  return {
    get email() {
      const value = process.env[`TEST_${prefix}_EMAIL`];
      if (!value) throw new Error(`Missing TEST_${prefix}_EMAIL`);
      return value;
    },
    get password() {
      const value = process.env[`TEST_${prefix}_PASSWORD`];
      if (!value) throw new Error(`Missing TEST_${prefix}_PASSWORD`);
      return value;
    },
  };
}

export const CREDS = {
  admin: credentials('ADMIN'),
  staff: credentials('STAFF'),
  cust1: credentials('CUSTOMER_1'),
  cust2: credentials('CUSTOMER_2'),
  cust3: credentials('CUSTOMER_3'),
  cust4: credentials('CUSTOMER_4'),
  noKyc: credentials('CUSTOMER_NO_KYC'),
  fresh: credentials('CUSTOMER_NEW'),
  old: credentials('CUSTOMER_OLD'),
};

export function realHeaders(tag: string, origin: string) {
  return {
    'User-Agent': REAL_UA,
    'sec-ch-ua': '"Chromium";v="126", "Google Chrome";v="126"',
    'sec-fetch-site': 'same-origin',
    'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8',
    'Accept-Encoding': 'gzip, deflate, br',
    Origin: origin,
    'X-Had-Input': '1',
    'X-Device-Fp': `dev-${tag}`,
    'X-Session-Id': `sess-${tag}`,
    'X-Forwarded-For': `10.200.${tag.length % 250}.${(tag.charCodeAt(0) % 200) + 10}`,
  } as Record<string, string>;
}

export function botHeaders(kind: string, tag: string, origin: string) {
  const h = realHeaders(tag, kind === 'origin' ? 'https://evil.example' : origin);
  if (kind === 'cli') h['User-Agent'] = 'curl/8.0';
  if (kind === 'webdriver') h['X-Webdriver'] = '1';
  if (kind === 'no-sec') delete h['sec-ch-ua'];
  if (kind === 'no-lang') delete h['Accept-Language'];
  if (kind === 'no-input') delete h['X-Had-Input'];
  return h;
}

let lastLoginAt = 0;
/** login co gian cach de khong dinh rate-limit 10/phut/IP; retry khi 429. */
export async function login(
  api: APIRequestContext,
  base: string,
  email: string,
  password: string,
  headers: Record<string, string>,
) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const wait = 7000 - (Date.now() - lastLoginAt);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastLoginAt = Date.now();
    const r = await api.post(`${base}/api/auth/login`, { headers, data: { email, password } });
    if (r.status() === 429) continue;
    expect(r.status(), `login ${email}`).toBe(200);
    const body = await r.json();
    const token: string = body.accessToken ?? body.token ?? body.data?.accessToken ?? body.data?.token;
    const userId: number =
      body.user?.userId ?? body.user?.id ?? body.userId ?? body.data?.user?.userId;
    expect(token, 'login returns accessToken').toBeTruthy();
    return { token, userId };
  }
  throw new Error(`login ${email} hit 429 three times`);
}

/** Shape that GET /api/admin/risk/policy: mang phang [{key,value}]. */
export function policyMap(body: any): Map<string, string> {
  const raw: any[] = Array.isArray(body) ? body : (body.items ?? body.data?.items ?? body.data ?? []);
  const m = new Map<string, string>();
  for (const it of raw) if (it?.key) m.set(String(it.key).toLowerCase(), String(it.value));
  if (body.mode ?? body.data?.mode) m.set('risk.mode', String(body.mode ?? body.data.mode));
  return m;
}

export async function getPolicy(api: APIRequestContext, adminBase: string, adminToken: string) {
  const r = await api.get(`${adminBase}/api/admin/risk/policy`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(r.status()).toBe(200);
  return policyMap(await r.json());
}

/** Chi huy nhung hold/order do chinh test nay tao (tracked), khong quet sach toan account. */
export class TestScope {
  holds = new Set<string>();
  orders = new Set<number>();
  constructor(
    private api: APIRequestContext,
    private ticketBase: string,
    private auth: Record<string, string>,
    private internalKey: string,
  ) {}
  trackHold(id: string) {
    if (id) this.holds.add(id);
  }
  trackOrder(id: number) {
    if (id) this.orders.add(id);
  }
  async cleanup() {
    for (const hid of [...this.holds]) {
      try {
        await this.api.post(`${this.ticketBase}/api/Holds/session/${hid}/cancel`, { headers: this.auth });
      } catch { /* best-effort */ }
      this.holds.delete(hid);
    }
    for (const oid of [...this.orders]) {
      try {
        await this.api.post(`${this.ticketBase}/api/Orders/${oid}/cancel-pending`, {
          headers: { 'X-Internal-Api-Key': this.internalKey },
        });
      } catch { /* best-effort */ }
      this.orders.delete(oid);
    }
  }
}

/** Giua 2 test: huy active hold con sot (test truoc de lai hoac cuoc race) de test sau sach. */
export async function clearActiveHolds(api: APIRequestContext, ticketBase: string, auth: Record<string, string>) {
  const r = await api.get(`${ticketBase}/api/Holds/session/active`, { headers: auth });
  if (r.status() !== 200) return;
  const body = await r.json();
  const raw = body?.data?.holds ?? body?.data ?? body?.holds ?? [];
  const holds: any[] = Array.isArray(raw) ? raw : (raw ? [raw] : []);
  for (const hd of holds) {
    const hid = hd?.holdId ?? hd?.id;
    if (hid) await api.post(`${ticketBase}/api/Holds/session/${hid}/cancel`, { headers: auth });
  }
}

/** Huy cac Pending order con sot cua user de khong dinh MaxTicketsPerAccount/FRD_T01. */
export async function clearPendingOrders(
  api: APIRequestContext,
  ticketBase: string,
  auth: Record<string, string>,
  internalKey: string,
) {
  const r = await api.get(`${ticketBase}/api/Orders/my-orders`, { headers: auth });
  if (r.status() !== 200) return;
  const body = await r.json();
  const raw = body?.data?.orders ?? body?.data?.items ?? body?.data ?? body?.orders ?? [];
  const orders: any[] = Array.isArray(raw) ? raw : [];
  for (const o of orders) {
    const oid = o?.orderId ?? o?.id;
    const st = String(o?.status ?? '').toLowerCase();
    if (oid && (st === 'pending' || st === 'paymentpending' || st === 'held')) {
      await api.post(`${ticketBase}/api/Orders/${oid}/cancel-pending`, {
        headers: { 'X-Internal-Api-Key': internalKey },
      });
    }
  }
}

export async function withEnforce(
  api: APIRequestContext,
  adminBase: string,
  adminToken: string,
  fn: () => Promise<void>,
) {
  const before = await getPolicy(api, adminBase, adminToken);
  const modeBefore = (before.get('risk.mode') ?? 'SHADOW').toUpperCase();
  // DB seed hien tai co risk.critical.min_groups=1 (sai, code yeu cau >=2) nen moi PUT
  // rieng risk.mode deu 400; phai fix kem trong cung PUT. UA ngan de tranh bug audit
  // EntityId varchar(50) khi audit RISK_POLICY_UPDATED.
  const shortUA = { Authorization: `Bearer ${adminToken}`, 'User-Agent': 'pw-test' };
  const put = await api.put(`${adminBase}/api/admin/risk/policy`, {
    headers: shortUA,
    data: {
      items: [
        { key: 'risk.mode', value: 'ENFORCE' },
        { key: 'risk.critical.min_groups', value: '2' },
      ],
      reason: 'Playwright needs ENFORCE plus fix invalid min groups',
    },
  });
  expect([200, 409]).toContain(put.status());
  // wait for 60s config cache: poll until visible
  for (let i = 0; i < 14; i++) {
    const cur = await getPolicy(api, adminBase, adminToken);
    if ((cur.get('risk.mode') ?? '').toUpperCase() === 'ENFORCE') break;
    await new Promise((r) => setTimeout(r, 5000));
  }
  try {
    await fn();
  } finally {
    await api.put(`${adminBase}/api/admin/risk/policy`, {
      headers: shortUA,
      data: {
        items: [{ key: 'risk.mode', value: modeBefore }],
        reason: 'Playwright teardown restores original risk mode',
      },
    });
  }
}

export async function createHold(
  api: APIRequestContext,
  ticketBase: string,
  auth: Record<string, string>,
  eventId: number,
  ticketTypeId: number,
  qty: number,
  seatIds: number[] = [],
) {
  const r = await api.post(`${ticketBase}/api/Holds/session`, {
    headers: auth,
    data: { eventId, tickets: [{ ticketTypeId, quantity: qty }], seatIds },
  });
  return r;
}

export function holdIdOf(body: any): string {
  return body?.data?.holdId ?? body?.data?.id ?? body?.holdId ?? body?.id ?? '';
}

/** Event test rieng co limit >= 7 de test FRD_T01. Null = chua cap -> skip F-002. */
export function frdEvent() {
  const eventId = Number(process.env.TEST_FRD_EVENT_ID ?? '');
  const ticketTypeId = Number(process.env.TEST_FRD_TICKET_TYPE_ID ?? '');
  if (!eventId || !ticketTypeId) return null;
  return { eventId, ticketTypeId };
}

export async function pollFor<T>(fn: () => Promise<T>, ok: (v: T) => boolean, timeoutMs = 30000, stepMs = 2000) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (ok(v)) return v;
    if (Date.now() - t0 > timeoutMs) throw new Error('pollFor timeout');
    await new Promise((r) => setTimeout(r, stepMs));
  }
}
