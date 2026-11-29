import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, type Harness, startHarness } from './harness.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.close(); });

describe('注册与登录（AC-1、AC-2）', () => {
  it('注册后可登录并取得 Me；重复用户名注册被拒绝', async () => {
    const c = new Client(h.base);
    const r = await c.post('/api/auth/register', { username: '  alice  ', password: 'secret1' });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ username: 'alice', xiangqiRating: 1000, chips: 1000, currentRoom: null });
    expect(c.cookie).toBe('');
    const dup = await c.post('/api/auth/register', { username: 'alice', password: 'x' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('USERNAME_TAKEN');
    expect(dup.body.error.message).toContain('用户名已被占用');
    const l = await c.post('/api/auth/login', { username: 'alice', password: 'secret1' });
    expect(l.status).toBe(200);
    const me = await c.get('/api/me');
    expect(me.status).toBe(200);
    expect(me.body.username).toBe('alice');
    expect(JSON.stringify(me.body)).not.toContain('secret1');
  });

  it('错误密码登录失败；未登录访问需登录接口返回 401', async () => {
    const c = new Client(h.base);
    await c.post('/api/auth/register', { username: 'bob', password: 'right' });
    const l = await c.post('/api/auth/login', { username: 'bob', password: 'wrong' });
    expect(l.status).toBe(401);
    expect(l.body.error.code).toBe('INVALID_CREDENTIALS');
    const nobody = await c.post('/api/auth/login', { username: 'nobody_here', password: 'wrong' });
    expect(nobody.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await c.get('/api/me')).status).toBe(401);
    expect((await c.get('/api/rooms?game=xiangqi')).status).toBe(401);
  });

  it('空用户名/密码被校验；非 JSON 请求 415；健康检查', async () => {
    const c = new Client(h.base);
    const r = await c.post('/api/auth/register', { username: '   ', password: 'x' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatchObject({ code: 'VALIDATION_FAILED', field: 'username' });
    const t = await c.req('POST', '/api/auth/login', undefined, { 'content-type': 'text/plain' });
    expect(t.status).toBe(415);
    expect((await c.get('/healthz')).body).toEqual({ status: 'ok' });
  });

  it('造数入口须带正确令牌，否则 404', async () => {
    const c = new Client(h.base);
    expect((await c.req('PUT', '/api/test/rng-seed', { seed: 1 })).status).toBe(404);
    expect((await c.req('PUT', '/api/test/rng-seed', { seed: 1 }, { 'x-test-hooks-token': 'nope' })).status).toBe(404);
    expect((await c.req('PUT', '/api/test/rng-seed', { seed: null }, { 'x-test-hooks-token': h.token })).status).toBe(204);
  });
});
