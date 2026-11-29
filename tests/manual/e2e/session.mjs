import { randomUUID } from 'node:crypto';
import process from 'node:process';

import { expect } from 'playwright/test';

const base = 'http://127.0.0.1:18852';
const issuer = 'https://127.0.0.1:18854';

export function adminPage(route) {
  // Keep API requests at the origin root. Only application routes use VITE_BASE.
  return process.env.ADMIN_SWEEP_BASE === '/admin/' ? '/admin' + route : route;
}

export async function signIn(page, name) {
  const password =
    name === 'reviewer'
      ? process.env.ADMIN_SWEEP_PASSWORD
      : process.env.ADMIN_SWEEP_MEMBER_PASSWORD;
  if (!password) throw new Error('Start the isolated Backend acceptance runner');
  await page.goto(adminPage('/'));
  await page.getByRole('button', { name: '登录', exact: true }).click();
  await page.waitForURL((url) => url.origin === issuer);
  await page
    .locator('input[autocomplete=username], input#username')
    .first()
    .fill(name);
  await page
    .locator('input[type=password]')
    .fill(password)
    .catch(() => {
      throw new Error('Casdoor password input unavailable');
    });
  await page.locator('button[type=submit]').click();
  await page.waitForURL(
    (url) => url.origin === base && !url.pathname.startsWith('/api/'),
  );
  const status = async () => {
    const response = await page.request.get(base + '/api/v1/auth/session');
    expect(response.status()).toBe(200);
    return response.json();
  };
  const session = await status();
  expect(session.authenticated).toBe(true);
  if (session.consent_required) {
    const response = await page.request.get(base + '/api/v1/auth/consent');
    expect(response.status()).toBe(200);
    const { documents } = await response.json();
    for (const [id, document] of Object.entries(documents)) {
      if (!document.required) continue;
      const accepted = await page.request.post(base + '/api/v1/auth/consent', {
        headers: {
          Origin: base,
          'X-CSRF-Token': session.csrf_token,
          'Idempotency-Key': randomUUID(),
        },
        data: {
          document_id: id,
          accepted: true,
          version: document.version,
          digest: document.digest,
        },
      });
      expect(accepted.status()).toBe(200);
    }
  }
  const activeSession = await status();
  expect(activeSession.administrator).toBe(name === 'reviewer');
}
