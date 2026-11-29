import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "build-tests",
  outputDir: "test-results-builds",
  workers: 1,
  reporter: "list",
  use: {
    channel:
      process.env.PLAYWRIGHT_CHANNEL ??
      (process.platform === "win32" ? "msedge" : undefined),
  },
  webServer: [
    {
      command:
        "node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5351 --strictPort",
      url: "http://127.0.0.1:5351",
    },
    {
      command:
        "node node_modules/vite/bin/vite.js preview --outDir dist-demo --host 127.0.0.1 --port 5352 --strictPort",
      url: "http://127.0.0.1:5352",
    },
  ],
});
