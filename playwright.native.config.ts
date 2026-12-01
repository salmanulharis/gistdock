import { defineConfig } from "@playwright/test";

// Native checks of the real WebView2 app (isolated e2e build). Build first:
//   pnpm tauri build --debug --features e2e --no-bundle
export default defineConfig({
  testDir: "./e2e/native",
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
});
