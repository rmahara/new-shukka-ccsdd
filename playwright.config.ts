import { defineConfig, devices } from '@playwright/test';

const PORT = 3120;

export default defineConfig({
  testDir: './e2e',
  outputDir: './test-results/e2e',
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // 本番ビルドを一時の保存先で起動してから E2E テストを実行する
  webServer: {
    command: `node e2e/prepare.mjs && npm run build && npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATABASE_PATH: './test-results/e2e-data/shukka.db',
      LOG_LEVEL: 'warn',
    },
  },
});
