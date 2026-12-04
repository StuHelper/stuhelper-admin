import { Buffer } from 'node:buffer';

import { expect } from 'playwright/test';

export async function stubBillingUserSearch(page, target) {
  const account = `${Buffer.from(target.issuer).toString('base64url')}:${Buffer.from(target.subject).toString('base64url')}`;
  await page.route('**/api/v1/information-query/users/search', route => {
    expect(route.request().postDataJSON()).toEqual({ mode: 'selector', query: 'billing test user' });
    return route.fulfill({ json: { items: [{ account, nickname: 'Billing test user', short_id: '2911' }], has_more: false } });
  });
}

export async function selectBillingUser(page, labels) {
  await page.locator('#billing-user').fill('billing test user');
  await page.getByRole('button', { name: labels.userSearch.submit, exact: true }).click();
  await page.getByRole('button', { name: labels.userSearch.select, exact: true }).click();
  await expect(page.getByText('Billing test user', { exact: true })).toBeVisible();
  await expect(page.locator('#billing-issuer, #billing-subject')).toHaveCount(0);
}
