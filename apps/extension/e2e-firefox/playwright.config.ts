import { defineConfig } from '@playwright/test';

// Playwright only runs the tests here. selenium-webdriver drives Firefox, since Playwright cannot
// load an extension into it.
export default defineConfig({
  testDir: '.',
  globalSetup: '../e2e/build-server.ts',
  outputDir: '../test-results/firefox',
  timeout: 60_000,
  fullyParallel: true,
  // A sync test runs two Firefoxes, so a worker for every core is slower than this.
  workers: '50%',
  reporter: 'list',
});
