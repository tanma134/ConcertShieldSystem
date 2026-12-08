import { defineConfig } from '@playwright/test';
import 'dotenv/config';

export default defineConfig({
  testDir: './tests/captcha',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: { headless: false, ignoreHTTPSErrors: true },
});
