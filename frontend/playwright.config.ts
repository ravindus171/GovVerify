import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 2,
  timeout: 45000,
  expect: { timeout: 9000 },
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:5341",
    channel:
      process.env.PLAYWRIGHT_CHANNEL ??
      (process.platform === "win32" ? "msedge" : undefined),
    headless: true,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command:
        "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5341 --strictPort",
      url: "http://127.0.0.1:5341",
      reuseExistingServer: false,
      timeout: 120000,
      env: { VITE_API_MODE: "mock" },
    },
    {
      command:
        "node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5342 --strictPort",
      url: "http://127.0.0.1:5342",
      reuseExistingServer: false,
      timeout: 120000,
      env: { VITE_API_MODE: "real", VITE_API_SSE: "false" },
    },
  ],
});
