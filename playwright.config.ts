import { defineConfig, devices } from '@playwright/test'

const PORT = 4179
const DEMO_PORT = 4181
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
    { name: 'chromium', testIgnore: 'demo.spec.ts', use: { ...devices['Desktop Chrome'], viewport } },
    // Browsers differ in how they report code that did not load, how the Tab key moves and how history works, so these are
    // checked in a second one.
    { name: 'firefox', testMatch: ['recovery.spec.ts', 'navigation.spec.ts', 'unsaved.spec.ts', 'catalogue.spec.ts'], use: { ...devices['Desktop Firefox'], viewport } },
    // Safari's engine, with Safari's defaults: the Tab key passes links by, and Option and Tab reaches them.
    {
      name: 'webkit',
      testMatch: ['recovery.spec.ts', 'navigation.spec.ts', 'unsaved.spec.ts', 'accessibility.spec.ts', 'catalogue.spec.ts'],
      use: { ...devices['Desktop Safari'], viewport },
    },
    // The demo has its own server and gateway, in front of the same build.
    {
      name: 'demo',
      testMatch: 'demo.spec.ts',
      use: { ...devices['Desktop Chrome'], viewport, baseURL: `http://127.0.0.1:${DEMO_PORT}` },
    },
  ],
  webServer: [
    { command: `node e2e/server.mjs ${PORT}`, url: `http://127.0.0.1:${PORT}`, reuseExistingServer: false },
    { command: `node demo/server.mjs ${DEMO_PORT}`, url: `http://127.0.0.1:${DEMO_PORT}/demo`, reuseExistingServer: false },
  ],
})
