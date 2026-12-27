import { defineConfig } from "@playwright/test";

const baseURL = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const editorURL = process.env.PLAYWRIGHT_EDITOR_URL ?? "http://localhost:7348";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  timeout: 60000,
  use: { baseURL, viewport: { width: 1440, height: 900 }, screenshot: "only-on-failure", trace: "retain-on-failure" },
  webServer: [
    { command: process.env.PLAYWRIGHT_SERVER_COMMAND ?? "bun run dev", url: baseURL, reuseExistingServer: !process.env.CI, timeout: 120000 },
    ...(process.env.PLAYWRIGHT_EXPECT_EDITOR === "false" ? [] : [{
      command: `bun run editor ${new URL(editorURL).port || 80}`,
      url: `${editorURL}/__editor_workspace__/ping`,
      env: { ANIMEJS_APP_ORIGIN: baseURL },
      reuseExistingServer: !process.env.CI,
      timeout: 120000,
    }]),
  ],
});
