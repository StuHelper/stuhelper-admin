import path from 'node:path';
import process from 'node:process';

import { defineConfig } from 'playwright/test';

if (
  !process.env.ADMIN_SWEEP_OUTPUT ||
  !path.isAbsolute(process.env.ADMIN_SWEEP_OUTPUT)
) {
  throw new Error('Start the manual isolated Backend acceptance runner');
}

export default defineConfig({
  testDir: './tests/manual/e2e',
  timeout: 60_000,
  workers: 1,
  retries: 0,
  outputDir: process.env.ADMIN_SWEEP_OUTPUT,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:18852',
    locale: 'zh-CN',
    ignoreHTTPSErrors: true,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
