import { defineConfig, devices } from '@playwright/test';

// 访问地址：测试环境由平台注入 AIDH_SERVICE_DEONGAME_URL；本机缺省 http://localhost:8080 并自动起服务。
const external = process.env.AIDH_SERVICE_DEONGAME_URL;
const baseURL = (external || 'http://localhost:8080').replace(/\/$/, '');

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [['list']],
  use: { ...devices['Desktop Chrome'], baseURL, viewport: { width: 1366, height: 900 }, trace: 'off' },
  webServer: external
    ? undefined
    : { command: 'npm run build && npm start', url: 'http://localhost:8080/healthz', reuseExistingServer: true, timeout: 180_000 },
});
