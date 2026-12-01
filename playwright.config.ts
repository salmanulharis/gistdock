import { defineConfig } from "@playwright/test";

// Browser UI tests against the real React UI with a mocked Tauri backend
// (src/e2e/mockBackend.ts). Uses the installed Microsoft Edge — no browser download.
export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/native/**"],
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: "http://localhost:1430",
    channel: "msedge",
    viewport: { width: 1360, height: 1100 },
    permissions: ["clipboard-read", "clipboard-write"],
  },
  webServer: {
    command: "pnpm exec vite --port 1430 --strictPort",
    env: { VITE_E2E: "1" },
    url: "http://localhost:1430",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
