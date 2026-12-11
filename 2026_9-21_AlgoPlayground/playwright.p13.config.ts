import { defineConfig, devices } from '@playwright/test';

/**
 * 本地临时配置：仅当默认端口 4173 被其他项目占用时使用（CI 与常规场景仍用 playwright.config.ts）。
 * 用法：npx playwright test --config playwright.p13.config.ts
 */
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  fullyParallel: true,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4273',
    trace: 'retain-on-failure',
    locale: 'zh-CN',
  },
  webServer: {
    command: 'npm run build && npm run preview -- --port 4273 --strictPort',
    url: 'http://localhost:4273',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
