import { expect, test } from '@playwright/test';
import { apiUser, cleanup, loginPage, prefixFor } from './helpers.js';

test('AC-4/AC-5/AC-10/AC-9/AC-12 联机揭棋：建房加入、第三人被拒、暗子开局、走子同步翻开、认输结果与积分', async ({ browser }) => {
  const prefix = prefixFor('x1');
  const A = await apiUser(prefix, 'a');
  const B = await apiUser(prefix, 'b');
  const C = await apiUser(prefix, 'c');
  try {
    const a = await loginPage(browser, A.username);
    await a.getByRole('button', { name: '创建象棋房间' }).click();
    const aBoard = a.getByRole('grid', { name: '棋盘' });
    await expect(aBoard).toBeVisible();
    await expect(a.getByRole('status', { name: '对局状态' })).toContainText('等待对手加入');

    const b = await loginPage(browser, B.username);
    const row = b.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: A.username });
    await expect(row).toContainText('1/2');
    await expect(row).toContainText('等待中');
    await row.getByRole('button', { name: '加入' }).click();
    await expect(b.getByRole('status', { name: '对局状态' })).toContainText('你执黑方');
    await expect(a.getByRole('status', { name: '对局状态' })).toContainText('轮到红方');

    const c = await loginPage(browser, C.username);
    const crow = c.getByRole('table', { name: '房间列表' }).getByRole('row').filter({ hasText: A.username });
    await expect(crow).toContainText('对局中');
    await crow.getByRole('button', { name: '加入' }).click();
    await expect(c.getByRole('alert')).toContainText('房间已满');

    // 开局：将帅明子，30 枚暗子
    await expect(a.getByRole('gridcell', { name: 'e0 红帅' })).toBeVisible();
    await expect(a.getByRole('gridcell', { name: 'e9 黑将' })).toBeVisible();
    await expect(a.getByRole('gridcell', { name: /暗子$/ })).toHaveCount(30);

    // 不轮到黑方时点击无效
    await b.getByRole('gridcell', { name: 'b9 黑方暗子' }).click();
    await expect(b.getByRole('gridcell', { name: 'b9 黑方暗子' })).toHaveAttribute('aria-selected', 'false');

    // 红方走马位暗子 b0 → c2，黑方 5 秒内看到翻开
    await a.getByRole('gridcell', { name: 'b0 红方暗子' }).click();
    await a.getByRole('gridcell', { name: /^c2 / }).click();
    await expect(b.getByRole('gridcell', { name: /^c2 红/ })).toBeVisible({ timeout: 5000 });
    await expect(b.getByRole('gridcell', { name: /^c2 红方暗子/ })).toHaveCount(0);
    await expect(b.getByRole('gridcell', { name: 'b0 空' })).toBeVisible();
    await expect(b.getByRole('status', { name: '对局状态' })).toContainText('轮到黑方');

    await b.getByRole('button', { name: '认输' }).click();
    const ad = a.getByRole('dialog', { name: '对局结果' });
    await expect(ad).toContainText('红方胜');
    await expect(ad).toContainText('认输');
    await expect(ad).toContainText('积分 +10');
    await expect(b.getByRole('dialog', { name: '对局结果' })).toContainText('积分 -10');
    await ad.getByRole('button', { name: '返回大厅' }).click();
    await expect(a.getByRole('region', { name: '我的资料' })).toContainText('象棋积分：1010');
  } finally {
    await cleanup(prefix, [A.api, B.api, C.api]);
  }
});

test('AC-11 与电脑对战：玩家执红先走，电脑自动应着，可认输结束', async ({ browser }) => {
  const prefix = prefixFor('x2');
  const A = await apiUser(prefix, 'a');
  try {
    const a = await loginPage(browser, A.username);
    await a.getByRole('button', { name: '与电脑对战' }).click();
    const status = a.getByRole('status', { name: '对局状态' });
    await expect(status).toContainText('你执红方');
    await expect(status).toContainText('轮到红方');
    await a.getByRole('gridcell', { name: 'a3 红方暗子' }).click();
    await a.getByRole('gridcell', { name: 'a4 空' }).click();
    await expect(a.getByRole('gridcell', { name: /^a4 红/ })).toBeVisible();
    // 电脑走一步后又轮到红方，且棋盘上出现一枚翻开的黑子
    await expect(status).toContainText('轮到红方', { timeout: 10000 });
    await expect(a.getByText(/上一步：黑方/)).toBeVisible();
    await a.getByRole('button', { name: '认输' }).click();
    const d = a.getByRole('dialog', { name: '对局结果' });
    await expect(d).toContainText('黑方胜');
    await expect(d).toContainText('积分 -10');
  } finally {
    await cleanup(prefix, [A.api]);
  }
});

test('AC-10 对手断线期间等待方离开、对局作废，断线方重新登录后大厅显示“对局已结束（对方离开）”', async ({ browser }) => {
  const prefix = prefixFor('x3');
  const A = await apiUser(prefix, 'a');
  const B = await apiUser(prefix, 'b');
  try {
    // A、B 只通过接口进房，均无实时连接；B 视为断线，A 离开即对局作废
    const created = await A.api.post('/api/rooms', { data: { game: 'xiangqi', mode: 'pvp' } });
    expect(created.status()).toBe(201);
    const id = (await created.json()).room.id;
    expect((await B.api.post(`/api/rooms/${id}/join`, { data: {} })).ok()).toBeTruthy();
    const left = await A.api.post(`/api/rooms/${id}/leave`, { data: {} });
    expect((await left.json()).room.xiangqi.result).toMatchObject({ outcome: 'void', reason: 'opponent_left' });

    const b = await loginPage(browser, B.username);
    await expect(b).toHaveURL(/\/lobby$/);
    await expect(b.getByRole('status').filter({ hasText: '对方离开' })).toBeVisible();
  } finally {
    await cleanup(prefix, [A.api, B.api]);
  }
});
