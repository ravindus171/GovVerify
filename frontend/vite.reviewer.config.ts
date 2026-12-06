import { defineConfig, mergeConfig } from "vite";
import citizenConfig from "./vite.config";

export default mergeConfig(
  citizenConfig,
  defineConfig({
    cacheDir: "node_modules/.vite-reviewer",
    plugins: [
      {
        name: "govverify-reviewer-entry",
        transformIndexHtml: {
          order: "pre",
          handler: (html) =>
            html
              .replace("/src/main.tsx", "/src/reviewer/main.tsx")
              .replace(
                "GovVerify | Verify before you trust",
                "GovVerify | Scam Campaign Review",
              )
              .replace(
                "Investigate government-related messages, links and payment requests in Sri Lanka with GovVerify.",
                "Restricted Scam Campaign Radar review workspace.",
              ),
        },
      },
    ],
    server: { port: 5174, strictPort: true },
    preview: { port: 5174, strictPort: true },
    build: { outDir: "dist-reviewer" },
  }),
);
