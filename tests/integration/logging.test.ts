// 口令与客户内容不写入日志（FR-008、NFR-003）：把服务日志接到可读取的流，逐条走注册/登录的各条路径后检查日志内容。
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Harness, startHarness } from './harness.js';

const lines: string[] = [];
let h: Harness;

beforeAll(async () => {
  process.env.LOG_LEVEL = 'trace';
  h = await startHarness({ logStream: { write: (msg: string) => { lines.push(msg); } } });
});
afterAll(async () => {
  await h.close();
  delete process.env.LOG_LEVEL;
});

const uniq = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

/** 发出一个请求，返回该请求期间新产生的日志文本。 */
async function logsOf(fn: () => Promise<unknown>): Promise<string> {
  const start = lines.length;
  await fn();
  await new Promise((r) => setTimeout(r, 50));
  return lines.slice(start).join('');
}

function expectClean(log: string, secrets: string[]) {
  expect(log.length).toBeGreaterThan(0); // 日志确实接到了流上
  for (const s of secrets) expect(log).not.toContain(s);
  expect(log).not.toMatch(/"body"\s*:/);
}

describe('日志不含口令与请求内容（AC-1、FR-008、NFR-003）', () => {
  it('注册成功、用户名已占用、必填项为空、请求校验失败', async () => {
    const c = new Client(h.base);
    const username = `logu_${uniq()}`;
    const password = `Secret-Reg-${uniq()}`;
    let r: { status: number } = { status: 0 };

    let log = await logsOf(async () => { r = await c.post('/api/auth/register', { username, password }); });
    expect(r.status).toBe(201);
    expectClean(log, [password, username]);

    const pw2 = `Secret-Dup-${uniq()}`;
    log = await logsOf(async () => { r = await c.post('/api/auth/register', { username, password: pw2 }); });
    expect(r.status).toBe(409);
    expectClean(log, [pw2, username]);

    const pw3 = `Secret-Empty-${uniq()}`;
    log = await logsOf(async () => { r = await c.post('/api/auth/register', { username: '   ', password: pw3 }); });
    expect(r.status).toBe(400);
    expectClean(log, [pw3]);

    const u4 = `logv_${uniq()}`;
    const pw4 = `Secret-Bad-${uniq()}`;
    log = await logsOf(async () => { r = await c.post('/api/auth/register', { username: u4, password: { nested: pw4 } }); });
    expect(r.status).toBe(400);
    expectClean(log, [pw4, u4]);

    const pw5 = `Secret-Missing-${uniq()}`;
    log = await logsOf(async () => { r = await c.post('/api/auth/login', { password: pw5 }); });
    expect(r.status).toBe(400);
    expectClean(log, [pw5]);
  });

  it('登录成功、登录失败', async () => {
    const c = new Client(h.base);
    const username = `logl_${uniq()}`;
    const password = `Secret-Login-${uniq()}`;
    await c.post('/api/auth/register', { username, password });
    let r: { status: number } = { status: 0 };

    let log = await logsOf(async () => { r = await c.post('/api/auth/login', { username, password }); });
    expect(r.status).toBe(200);
    const sid = c.cookie.split('=')[1];
    expect(sid).toBeTruthy();
    expectClean(log, [password, username, sid]);

    const wrong = `Secret-Wrong-${uniq()}`;
    log = await logsOf(async () => { r = await new Client(h.base).post('/api/auth/login', { username, password: wrong }); });
    expect(r.status).toBe(401);
    expectClean(log, [wrong, username]);
  });

  it('未预期错误（数据库出错）时记录错误但不含口令与请求内容', async () => {
    const c = new Client(h.base);
    const username = `loge_${uniq()}`;
    const password = `Secret-Err-${uniq()}`;
    const db = h.db as unknown as { query: (...a: unknown[]) => unknown };
    const orig = db.query;
    db.query = function (this: unknown, ...a: unknown[]) {
      if (typeof a[0] === 'string' && a[0].includes('FROM users WHERE username')) return Promise.reject(new Error('connection terminated unexpectedly'));
      return orig.apply(this, a);
    };
    let r: { status: number } = { status: 0 };
    let log: string;
    try {
      log = await logsOf(async () => { r = await c.post('/api/auth/login', { username, password }); });
    } finally {
      db.query = orig;
    }
    expect(r.status).toBe(500);
    expect(log).toContain('unhandled error');
    expectClean(log, [password, username]);
  });
});

describe('日志脱敏配置（FR-008）', () => {
  it('即使代码把含口令或会话 Cookie 的对象写进日志，口令与 Cookie 也被遮蔽', async () => {
    const password = `Secret-Redact-${uniq()}`;
    const sid = `sid-${uniq()}`;
    const log = await logsOf(async () => {
      h.app.log.info({ creds: { password }, req: { headers: { cookie: `sid=${sid}` } }, res: { headers: { 'set-cookie': `sid=${sid}` } } }, 'redact probe');
    });
    expect(log).toContain('redact probe');
    expectClean(log, [password, sid]);
  });
});
