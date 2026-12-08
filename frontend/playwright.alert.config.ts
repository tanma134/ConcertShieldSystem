import { defineConfig } from '@playwright/test';
import 'dotenv/config';

export default defineConfig({
  testDir: './tests/alert',
  timeout: 240_000,
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: { ignoreHTTPSErrors: true },
});
