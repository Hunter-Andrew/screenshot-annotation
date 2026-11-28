import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  // On the Windows CI runners a test now and then fails for a reason outside the app: the dev server briefly refused
  // a connection (run 188), or a timing-sensitive test lost a race on a busy runner. One retry in CI absorbs those;
  // Playwright still lists such a test as "flaky" in the report, so a test that keeps needing it stays visible.
  // A real failure fails both attempts. Locally there are no retries.
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: "http://localhost:1420" },
  webServer: {
    command: "npm run dev",
    url: "http://localhost:1420",
    reuseExistingServer: !process.env.CI,
  },
});
