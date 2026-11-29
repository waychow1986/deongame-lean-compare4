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

test('LF-009 桌面宽度下牌桌座位的长用户名与“房主”标识不被截断', async ({ browser }) => {
  const prefix = prefixFor('p3');
  const A = await apiUser(prefix, 'owner'.padEnd(32 - prefix.length, 'w')); // 用户名为上限 32 个字符
  expect(A.username.length).toBe(32);
  try {
    const a = await loginPage(browser, A.username);
    await a.getByRole('button', { name: '德州扑克' }).click();
    await a.getByRole('button', { name: '创建德州扑克房间' }).click();
    const seat = a.getByRole('group', { name: `座位 0 ${A.username}` });
    for (const width of [1440, 1366]) {
      await a.setViewportSize({ width, height: 900 });
      await expect(seat).toBeVisible();
      await expect(seat.getByText('房主', { exact: true })).toBeVisible();
      const clipped = await seat.evaluate((root) => {
        const out: string[] = [];
        const rootBox = root.getBoundingClientRect();
        for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
          const cs = getComputedStyle(el);
          if (cs.overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`溢出被裁剪：${el.textContent}`);
          if (cs.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth) out.push(`省略号：${el.textContent}`);
          if (el.textContent?.trim() && el.children.length === 0) {
            const b = el.getBoundingClientRect();
            if (b.left < rootBox.left - 1 || b.right > rootBox.right + 1) out.push(`超出座位：${el.textContent}`);
          }
        }
        return out;
      });
      expect(clipped, `宽度 ${width}`).toEqual([]);
      await expect(seat).toContainText(A.username);
      const topName = a.locator('.topbar-name');
      expect(await topName.evaluate((el) => el.scrollWidth <= el.clientWidth), `顶栏用户名，宽度 ${width}`).toBe(true);
    }
  } finally {
    await cleanup(prefix, [A.api]);
  }
});

test('LF-009 满座牌桌（9 人、32 字符用户名）一手结束后座位不压右侧面板，右侧文字不超出卡片', async ({ browser }) => {
  const prefix = prefixFor('p4');
  const A = await apiUser(prefix, 'OWNER'.padEnd(32 - prefix.length, 'W')); // 用户名为上限 32 个字符
  expect(A.username.length).toBe(32);
  try {
    const a = await loginPage(browser, A.username);
    await a.getByRole('button', { name: '德州扑克' }).click();
    await a.getByRole('button', { name: '创建德州扑克房间' }).click();
    for (let i = 1; i <= 8; i++) {
      await a.getByRole('button', { name: '添加电脑' }).click();
      await expect(a.getByRole('group', { name: /^座位 \d+ / })).toHaveCount(i + 1);
    }
    const status = a.getByRole('status', { name: '牌局状态' });
    // 检查：座位框不与右侧卡片相交；右侧卡片内的文字不超出所在卡片
    const problems = () =>
      a.evaluate(() => {
        const out: string[] = [];
        const cards = Array.from(document.querySelectorAll<HTMLElement>('.pk-side .card'));
        for (const seat of Array.from(document.querySelectorAll<HTMLElement>('.seat'))) {
          const s = seat.getBoundingClientRect();
          for (const c of cards) {
            const r = c.getBoundingClientRect();
            if (s.left < r.right && s.right > r.left && s.top < r.bottom && s.bottom > r.top) {
              out.push(`座位压到右侧卡片：${seat.getAttribute('aria-label')} / ${c.querySelector('h1,h2')?.textContent}`);
            }
          }
        }
        for (const c of cards) {
          const r = c.getBoundingClientRect();
          // 按实际排版出的文字范围判断（文字可能溢出所在元素的框）
          const walker = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
          for (let n = walker.nextNode(); n; n = walker.nextNode()) {
            if (!n.textContent?.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(n);
            const b = range.getBoundingClientRect();
            if (b.left < r.left - 1 || b.right > r.right + 1) out.push(`超出卡片：${n.textContent}`);
          }
          for (const el of Array.from(c.querySelectorAll<HTMLElement>('*'))) {
            if (getComputedStyle(el).overflowX !== 'visible' && el.scrollWidth > el.clientWidth + 1) out.push(`溢出被裁剪：${el.textContent}`);
          }
        }
        return out;
      });
    await a.getByRole('button', { name: '开始下一手' }).click();
    // 轮到本人时检查“轮到 <用户名>”，随后弃牌，等这一手结束
    await expect(a.getByRole('button', { name: '弃牌' })).toBeVisible({ timeout: 30000 });
    for (const width of [1440, 1366]) {
      await a.setViewportSize({ width, height: 900 });
      await expect(status).toContainText(`轮到 ${A.username}`);
      expect(await problems(), `轮到本人，宽度 ${width}`).toEqual([]);
    }
    await a.getByRole('button', { name: '弃牌' }).click();
    await expect(status).toContainText('本手结束', { timeout: 60000 });
    await expect(a.getByRole('region', { name: '本手结果' })).toContainText('第 1 手');
    for (const width of [1440, 1366]) {
      await a.setViewportSize({ width, height: 900 });
      expect(await problems(), `本手结束，宽度 ${width}`).toEqual([]);
    }
  } finally {
    await cleanup(prefix, [A.api]);
  }
});
