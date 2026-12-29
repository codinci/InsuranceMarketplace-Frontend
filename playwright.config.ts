import { defineConfig, devices } from '@playwright/test'

const PORT = 4179
const viewport = { width: 1280, height: 820 }

/** Browser tests against the production build in dist/. Run `npm run build` first. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // A test that passes on a second try would hide a race in the start of the app.
  retries: 0,
  workers: process.env.CI ? 2 : 3,
  reporter: process.env.CI ? [['list'], ['github']] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Traces and Playwright's own pictures hold what was typed and sent. fixtures.ts keeps redacted evidence instead.
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport } },
    // Browsers differ in how they report code that did not load, so the recovery is checked in a second one.
    { name: 'firefox', testMatch: 'recovery.spec.ts', use: { ...devices['Desktop Firefox'], viewport } },
  ],
  webServer: {
    command: `node e2e/server.mjs ${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
})
