import { test, expect } from '@playwright/test';

const account = '0123456789';
const request = {
  ticketReturnRequestId: 29, ticketId: 100, eventId: 12, requesterUserId: 7,
  eventName: 'Refund regression event', ticketTypeName: 'VIP', customerName: 'Test Customer',
  reason: 'Unable to attend the event', status: 'Approved', refundAmount: 960000,
  bankName: 'Test Bank', bankAccountName: 'TEST CUSTOMER', bankAccountNumber: '******6789',
  createdAt: '2026-11-01T00:00:00Z', executionMode: 'Manual', isBankAccountVerified: true,
};

async function prepare(page, role, failBankDetails = false, failReservation = false) {
  let bankReads = 0;
  await page.addInitScript(role => {
    localStorage.setItem('accessToken', 'test-token');
    localStorage.setItem('roles', JSON.stringify([role]));
    localStorage.setItem('user', JSON.stringify({ userId: role === 'Admin' ? 1 : 2, fullName: 'Test User' }));
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async value => { window.copiedAccount = value; } }, configurable: true,
    });
  }, role);
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    let data = [];
    if (url.pathname.endsWith('/begin-manual-refund') && failReservation)
      return route.fulfill({ status: 503, headers, json: { message: 'Payout reservation failed.' } });
    if (url.pathname.includes('/events/staff/')) data = [{ eventId: 12, canReviewReturns: true, isActive: true }];
    if (url.pathname.endsWith('/ticket-returns/review')) data = [request];
    if (url.pathname.endsWith('/bank-details')) {
      bankReads++;
      if (failBankDetails) return route.fulfill({ status: 503, headers, json: { message: 'Bank details are temporarily unavailable.' } });
      data = { bankAccountNumber: account, bankName: 'Test Bank', bankAccountName: 'TEST CUSTOMER' };
    }
    if (url.pathname.endsWith('/auth/me')) data = { userId: 1, isActive: true, roles: [role] };
    return route.fulfill({ headers, json: { success: true, data } });
  });
  return () => bankReads;
}

test('Admin opens the queue without null errors and copies the full account', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const bankReads = await prepare(page, 'Admin');
  await page.goto('/admin/returns');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByText(account, { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Copy Account No.' }).click();
  expect(await page.evaluate(() => window.copiedAccount)).toBe(account);
  expect(bankReads()).toBe(1);
  expect(errors).toEqual([]);
});

test('Staff sees only the masked account and never fetches the full account', async ({ page }) => {
  const bankReads = await prepare(page, 'Staff');
  await page.goto('/staff/returns');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Copy Account No.' })).toHaveCount(0);
  await expect(page.getByText(account, { exact: true })).toHaveCount(0);
  await expect(page.getByText('******6789', { exact: true })).toBeVisible();
  expect(bankReads()).toBe(0);
});

test('Failed bank lookup keeps the page usable and does not offer masked-account copying', async ({ page }) => {
  await prepare(page, 'Admin', true);
  await page.goto('/admin/returns');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByText('Bank details are temporarily unavailable.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Copy Account No.' })).toHaveCount(0);
  await expect(page.getByText('Something went wrong')).toHaveCount(0);
});

test('A failed payout reservation never opens the transfer confirmation form', async ({ page }) => {
  await prepare(page, 'Admin', false, true);
  await page.goto('/admin/returns');
  await page.getByRole('button', { name: 'Confirm Transfer', exact: true }).click();
  await expect(page.getByText('Payout reservation failed.')).toBeVisible();
  await expect(page.getByText('Bank Transfer Reference (FT Code)')).toHaveCount(0);
});
