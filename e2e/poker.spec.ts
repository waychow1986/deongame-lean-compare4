import { expect, test } from '@playwright/test';
import { HOOKS, apiUser, cleanup, hook, loginPage, prefixFor } from './helpers.js';

test('AC-13/AC-14 德州扑克：建房、加电脑、他人加入、开始一手，底牌仅自己可见', async ({ browser }) => {
  const prefix = prefixFor('p1');
  const A = await apiUser(prefix, 'a');
  const B = await apiUser(prefix, 'b');
  try {
    const a = await loginPage(browser, A.username);
    await a.getByRole('button', { name: '德州扑克' }).click();
    await a.getByRole('button', { name: '创建德州扑克房间' }).click();
    await a.getByRole('button', { name: '开始下一手' }).click();
    await expect(a.getByRole('alert')).toContainText('至少需要 2 名');
    await a.getByRole('button', { name: '添加电脑' }).click();
    await expect(a.getByRole('group', { name: /电脑 1（电脑）$/ })).toBeVisible();

    const b = await loginPage(browser, B.username);
    await b.getByRole('button', { name: '德州扑克' }).click();
    const row = b.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: A.username });
    await expect(row).toContainText('2/9');
    await row.getByRole('button', { name: '加入' }).click();
    await expect(b.getByRole('group', { name: new RegExp(`${B.username}$`) })).toBeVisible();

    await a.getByRole('button', { name: '开始下一手' }).click();
    await expect(a.getByRole('status', { name: '牌局状态' })).toContainText(/翻牌前|翻牌|转牌|河牌|本手结束/);
    await expect(a.getByRole('list', { name: '我的底牌' }).getByRole('listitem')).toHaveCount(2);
    await expect(b.getByRole('list', { name: '我的底牌' }).getByRole('listitem')).toHaveCount(2);
    // A 看到 B 的底牌是背面（摊牌前）
    const bSeatOnA = a.getByRole('group', { name: new RegExp(`${B.username}$`) });
    const phase = await a.getByRole('status', { name: '牌局状态' }).textContent();
    if (!phase?.includes('本手结束')) await expect(bSeatOnA.getByRole('listitem', { name: '背面' })).toHaveCount(2);
    await expect(a.getByRole('group', { name: /^座位 \d+ / }).filter({ hasText: '庄' })).toHaveCount(1);
  } finally {
    await cleanup(prefix, [A.api, B.api]);
  }
});

test('AC-15/AC-16 负筹码余额可显示并继续参与；离开后再进余额不变', async ({ browser }) => {
  test.skip(!HOOKS, '需要 AIDH_SECRET_TEST_HOOKS_TOKEN 开启测试造数入口');
  const prefix = prefixFor('p2');
  const A = await apiUser(prefix, 'a');
  try {
    const r = await hook('PUT', `/api/test/users/${A.username}/balances`, { chips: -500 });
    expect(r.status).toBe(200);
    const a = await loginPage(browser, A.username);
    await expect(a.getByRole('region', { name: '我的资料' })).toContainText('筹码余额：-500');
    await a.getByRole('button', { name: '德州扑克' }).click();
    await a.getByRole('button', { name: '创建德州扑克房间' }).click();
    await a.getByRole('button', { name: '添加电脑' }).click();
    const mySeat = a.getByRole('group', { name: new RegExp(`${A.username}$`) });
    await expect(mySeat).toContainText('-500');
    await a.getByRole('button', { name: '开始下一手' }).click();
    // 负余额仍能行动：第一位行动者是庄位（两人时庄位为小盲先行动）
    await expect(a.getByRole('button', { name: '弃牌' })).toBeVisible({ timeout: 10000 });
    await a.getByRole('button', { name: '弃牌' }).click();
    await expect(a.getByRole('status', { name: '牌局状态' })).toContainText('本手结束');
    await expect(mySeat).toContainText('-510');
    await a.getByRole('button', { name: '离开房间' }).click();
    await expect(a.getByRole('region', { name: '我的资料' })).toContainText('筹码余额：-510');
  } finally {
    await cleanup(prefix, [A.api]);
  }
});
