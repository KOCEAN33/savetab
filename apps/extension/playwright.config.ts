import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/build-server.ts',
  timeout: 30_000,
  fullyParallel: true,
  workers: process.env.CI ? '100%' : '50%',
  reporter: 'list',
});
