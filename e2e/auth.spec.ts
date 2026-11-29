import { expect, test } from '@playwright/test';
import { BASE, PASSWORD, cleanup, prefixFor } from './helpers.js';
import { request } from '@playwright/test';

test('AC-1/AC-3 注册、登录进入大厅，重复用户名注册被拒绝，大厅显示两个游戏入口与积分筹码', async ({ page }) => {
  const prefix = prefixFor('a1');
  const username = prefix + 'u';
  await page.goto('/login');
  await page.getByLabel('用户名').fill(username);
  await page.getByLabel('密码').fill(PASSWORD);
  await page.getByRole('button', { name: '注册' }).click();
  await expect(page.getByRole('alert')).toContainText('注册成功，请登录');
  await page.getByRole('button', { name: '注册' }).click();
  await expect(page.getByRole('alert')).toContainText('用户名已被占用');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '游戏大厅' })).toBeVisible();
  await expect(page.getByRole('button', { name: '中国象棋（盲棋）' })).toBeVisible();
  await expect(page.getByRole('button', { name: '德州扑克' })).toBeVisible();
  const profile = page.getByRole('region', { name: '我的资料' });
  await expect(profile).toContainText(`用户名：${username}`);
  await expect(profile).toContainText('象棋积分：1000');
  await expect(profile).toContainText('筹码余额：1000');
  const api = await request.newContext({ baseURL: BASE });
  await api.post('/api/auth/login', { data: { username, password: PASSWORD } });
  await cleanup(prefix, [api]);
});

test('AC-2 错误密码登录失败；未登录打开大厅或房间页被引导到登录页', async ({ page }) => {
  const prefix = prefixFor('a2');
  const username = prefix + 'u';
  const api = await request.newContext({ baseURL: BASE });
  await api.post('/api/auth/register', { data: { username, password: PASSWORD } });
  await page.goto('/lobby');
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/room/00000000-0000-0000-0000-000000000000');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('用户名').fill(username);
  await page.getByLabel('密码').fill('wrong-password');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('alert')).toContainText('用户名或密码错误');
  await expect(page.getByRole('heading', { name: '游戏大厅' })).toHaveCount(0);
  await api.post('/api/auth/login', { data: { username, password: PASSWORD } });
  await cleanup(prefix, [api]);
});
