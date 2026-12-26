import { defineConfig } from "@playwright/test";
// Uses BASE_URL if set, for example your live address. Otherwise it starts the built app locally.
const url = process.env.BASE_URL ?? "http://localhost:3100";
export default defineConfig({
  testDir: "tests/e2e", workers: 1, timeout: 90_000, use: { baseURL: url, viewport: { width: 1440, height: 900 }, channel: process.env.PW_CHANNEL },
  webServer: process.env.BASE_URL ? undefined : { command: "npm run build && npx next start -p 3100", url, timeout: 180_000 },
});
