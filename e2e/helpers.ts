import { type APIRequestContext, type Browser, type Page, expect, request } from '@playwright/test';

export const BASE = (process.env.AIDH_SERVICE_DEONGAME_URL || 'http://localhost:8080').replace(/\/$/, '');
export const HOOKS = process.env.AIDH_SECRET_TEST_HOOKS_TOKEN || '';
const RUN = (process.env.AIDH_RUN_ID || Date.now().toString(36)).slice(-6) + Math.random().toString(36).slice(2, 5);

/** 每个用例的用户名前缀：e2e_{运行编号}_{用例序号}_ */
export function prefixFor(caseId: string): string {
  return `e2e_${RUN}_${caseId}_`.slice(0, 26);
}

export const PASSWORD = 'e2e-pass-1';

export async function apiUser(prefix: string, name: string): Promise<{ api: APIRequestContext; username: string }> {
  const username = (prefix + name).slice(0, 32);
  const api = await request.newContext({ baseURL: BASE });
  const r = await api.post('/api/auth/register', { data: { username, password: PASSWORD } });
  expect(r.status(), await r.text()).toBe(201);
  const l = await api.post('/api/auth/login', { data: { username, password: PASSWORD } });
  expect(l.status()).toBe(200);
  return { api, username };
}

export async function loginPage(browser: Browser, username: string): Promise<Page> {
  const ctx = await browser.newContext({ baseURL: BASE, viewport: { width: 1366, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('/login');
  await page.getByLabel('用户名').fill(username);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '登录' }).click();
  return page;
}

export async function hook(method: 'PUT' | 'DELETE', path: string, data?: unknown) {
  const api = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { 'x-test-hooks-token': HOOKS } });
  const r = await api.fetch(path, { method, data });
  const status = r.status();
  const body = await r.text();
  await api.dispose();
  return { status, body };
}

/** 清理：离开所在房间，删除本用例创建的用户（造数入口未开启时退出登录，数据留在开发库）。 */
export async function cleanup(prefix: string, apis: APIRequestContext[]): Promise<void> {
  for (const a of apis) {
    const me = await a.get('/api/me');
    if (me.ok()) {
      const m = await me.json();
      if (m.currentRoom) await a.post(`/api/rooms/${m.currentRoom.id}/leave`, { data: {} });
    }
    if (!HOOKS) await a.post('/api/auth/logout', { data: {} });
    await a.dispose();
  }
  if (HOOKS) await hook('DELETE', `/api/test/users?prefix=${encodeURIComponent(prefix)}`);
}
