import { defineConfig, devices } from '@playwright/test';

const isPreview = process.env['OE_E2E_PREVIEW'] !== '0';
const baseURL = process.env['OE_E2E_URL'] ?? (isPreview ? 'http://127.0.0.1:4173' : 'http://127.0.0.1:4200');

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    acceptDownloads: true,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    ...(process.env['OE_ALL_BROWSERS'] === '1'
      ? [
          {
            name: 'firefox',
            use: {
              ...devices['Desktop Firefox'],
              launchOptions: {
                firefoxUserPrefs: {
                  'network.proxy.no_proxies_on': 'localhost, 127.0.0.1',
                },
              },
            },
          },
          {
            name: 'webkit',
            use: { ...devices['Desktop Safari'] },
          },
        ]
      : []),
  ],
  webServer: process.env['OE_E2E_NO_SERVER']
    ? undefined
    : {
        command: isPreview
          ? 'node scripts/serve-prod.mjs'
          : 'npx ng serve --host 127.0.0.1 --port 4200',
        port: isPreview ? 4173 : 4200,
        reuseExistingServer: false,
        timeout: 120_000,
      },
});
