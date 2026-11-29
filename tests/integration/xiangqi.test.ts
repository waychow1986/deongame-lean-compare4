import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as ioc } from 'socket.io-client';
import { type Harness, newUser, startHarness } from './harness.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.close(); });

const hook = (method: string, path: string, body?: unknown) =>
  fetch(h.base + path, { method, headers: { 'content-type': 'application/json', 'x-test-hooks-token': h.token }, body: body ? JSON.stringify(body) : undefined });

const MATE_SETUP = [
  { pos: 'e0', side: 'red', type: 'king', hidden: false },
  { pos: 'f9', side: 'black', type: 'king', hidden: false },
  { pos: 'b8', side: 'red', type: 'rook', hidden: false },
  { pos: 'a0', side: 'red', type: 'rook', hidden: false },
];

describe('象棋联机房间（AC-4、AC-10、AC-12）', () => {
  it('A 建房、B 在列表中找到并加入后开局；第三人加入被拒绝；不轮到自己不能走', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const c = await newUser(h.base, 'xc');
    const cr = await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' });
    expect(cr.status).toBe(201);
    const id = cr.body.room.id;
    expect(cr.body.room.status).toBe('waiting');
    const list = await b.c.get('/api/rooms?game=xiangqi');
    expect(list.body.rooms.find((r: any) => r.id === id)).toMatchObject({ ownerUsername: a.name, playerCount: 1, capacity: 2, status: 'waiting' });
    const j = await b.c.post(`/api/rooms/${id}/join`);
    expect(j.status).toBe(200);
    expect(j.body.room.status).toBe('playing');
    expect(j.body.room.xiangqi.mySide).toBe('black');
    const full = await c.c.post(`/api/rooms/${id}/join`);
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('ROOM_FULL');
    const nt = await b.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'b9', to: 'c7' });
    expect(nt.body.error.code).toBe('NOT_YOUR_TURN');
    // 暗子不泄露身份
    const view = (await a.c.get(`/api/rooms/${id}`)).body.room.xiangqi;
    expect(view.board.filter((x: any) => x.hidden)).toHaveLength(30);
    expect(view.board.filter((x: any) => x.hidden).every((x: any) => x.type === null)).toBe(true);
    const c2 = await c.c.post('/api/rooms', { game: 'poker' });
    expect(c2.status).toBe(201);
    const busy = await c.c.post('/api/rooms', { game: 'xiangqi', mode: 'ai' });
    expect(busy.body.error.code).toBe('ALREADY_IN_ROOM');
    expect(busy.body.error.currentRoom.id).toBe(c2.body.room.id);
  });

  it('走子后对方 5 秒内收到推送（含翻开身份）；将死后积分 +10/-10，扣到 0 为止', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    const sock = ioc(h.base, { extraHeaders: { cookie: b.c.cookie }, transports: ['polling'] });
    const got = new Promise<any>((resolve) => sock.on('room:state', (v) => { if (v.xiangqi.lastMove) resolve(v); }));
    await new Promise((r) => sock.on('connect', () => r(null)));
    const mv = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'b0', to: 'c2' });
    expect(mv.status).toBe(200);
    const t0 = Date.now();
    const pushed = await got;
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(pushed.xiangqi.lastMove.revealed).not.toBeNull();
    expect(pushed.xiangqi.board.find((x: any) => x.pos === 'c2')).toMatchObject({ hidden: false });
    sock.close();

    await hook('PUT', `/api/test/users/${b.name}/balances`, { xiangqiRating: 5 });
    const pos = await hook('PUT', `/api/test/rooms/${id}/xiangqi/position`, { turn: 'red', pieces: MATE_SETUP });
    expect(pos.status).toBe(200);
    const mate = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a0', to: 'a9' });
    expect(mate.body.room.status).toBe('finished');
    expect(mate.body.room.xiangqi.result).toEqual({ outcome: 'red_win', reason: 'checkmate', ratingChanges: { red: 10, black: -5 } });
    expect((await a.c.get('/api/me')).body.xiangqiRating).toBe(1010);
    expect((await b.c.get('/api/me')).body.xiangqiRating).toBe(0);
    const bv = (await b.c.get(`/api/rooms/${id}`)).body.room.xiangqi.result;
    expect(bv.outcome).toBe('red_win');
    // 结束后可直接开新房间（自动离开已结束的房间）
    expect((await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'ai' })).status).toBe(201);
  });

  it('认输判对方胜；对局中离开（对手在线）按认输；等待中离开关闭房间', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    const r = await b.c.post(`/api/rooms/${id}/xiangqi/resign`);
    expect(r.body.room.xiangqi.result).toMatchObject({ outcome: 'red_win', reason: 'resign' });
    const w = await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' });
    const wid = w.body.room.id;
    await a.c.post(`/api/rooms/${wid}/leave`);
    expect((await b.c.post(`/api/rooms/${wid}/join`)).body.error.code).toBe('ROOM_NOT_FOUND');
  });

  it('对局结束后再认输、走子或离开，积分只结算一次，对局记录只有一条（AC-12）', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    expect((await hook('PUT', `/api/test/rooms/${id}/xiangqi/position`, { turn: 'red', pieces: MATE_SETUP })).status).toBe(200);
    const mate = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a0', to: 'a9' });
    expect(mate.body.room.xiangqi.result).toMatchObject({ outcome: 'red_win', ratingChanges: { red: 10, black: -10 } });
    const after = async () => [(await a.c.get('/api/me')).body.xiangqiRating, (await b.c.get('/api/me')).body.xiangqiRating];
    expect(await after()).toEqual([1010, 990]);

    const r1 = await b.c.post(`/api/rooms/${id}/xiangqi/resign`);
    expect(r1.status).toBeGreaterThanOrEqual(400);
    const r2 = await a.c.post(`/api/rooms/${id}/xiangqi/resign`);
    expect(r2.status).toBeGreaterThanOrEqual(400);
    const m = await b.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'f9', to: 'f8' });
    expect(m.status).toBeGreaterThanOrEqual(400);
    expect(await after()).toEqual([1010, 990]);
    await b.c.post(`/api/rooms/${id}/leave`);
    expect(await after()).toEqual([1010, 990]);
    await a.c.post(`/api/rooms/${id}/leave`);
    expect(await after()).toEqual([1010, 990]);
    const { rows } = await h.db.query('SELECT count(*)::int AS n FROM xiangqi_games WHERE room_id=$1', [id]);
    expect(rows[0].n).toBe(1);
  });

  it('对手断线时离开对局作废，积分不变，断线方下次 /api/me 收到通知', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    const r = await a.c.post(`/api/rooms/${id}/leave`);
    expect(r.body.room.xiangqi.result).toMatchObject({ outcome: 'void', reason: 'opponent_left', ratingChanges: { red: 0, black: 0 } });
    const me = (await b.c.get('/api/me')).body;
    expect(me.xiangqiRating).toBe(1000);
    expect(me.currentRoom).toBeNull();
    expect(me.lastNotice).toEqual({ kind: 'xiangqi_void_opponent_left', roomId: id });
    expect((await b.c.get('/api/me')).body.lastNotice).toBeNull();
  });

  it('S13 复现：断线方重新登录后进入大厅（GET /api/me）仍能收到“对方离开”通知', async () => {
    const a = await newUser(h.base, 'xa');
    const b = await newUser(h.base, 'xb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    await a.c.post(`/api/rooms/${id}/leave`);
    const relogin = await b.c.post('/api/auth/login', { username: b.name, password: 'pw-123456' });
    expect(relogin.status).toBe(200);
    const me = (await b.c.get('/api/me')).body;
    expect(me.lastNotice).toEqual({ kind: 'xiangqi_void_opponent_left', roomId: id });
    expect((await b.c.get('/api/me')).body.lastNotice).toBeNull();
  });
});

describe('人机对战（AC-11）', () => {
  it('创建即开局，玩家执红；电脑在轮到它时自动走合法的一步', async () => {
    const a = await newUser(h.base, 'xai');
    const cr = await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'ai' });
    expect(cr.body.room.status).toBe('playing');
    expect(cr.body.room.xiangqi.mySide).toBe('red');
    const id = cr.body.room.id;
    const mv = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a3', to: 'a4' });
    expect(mv.body.room.xiangqi.turn).toBe('black');
    expect(mv.body.room.xiangqi.aiThinking).toBe(true);
    let v: any;
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 100));
      v = (await a.c.get(`/api/rooms/${id}`)).body.room.xiangqi;
      if (v.turn === 'red' && !v.aiThinking) break;
    }
    expect(v.turn).toBe('red');
    expect(v.plyCount).toBe(2);
    expect(v.lastMove.side).toBe('black');
    const res = await a.c.post(`/api/rooms/${id}/xiangqi/resign`);
    expect(res.body.room.xiangqi.result).toMatchObject({ outcome: 'black_win', ratingChanges: { red: -10, black: null } });
  });

  it('电脑行动写库遇到一次短暂的数据库错误后仍会重试并走子（S10 缺陷）', async () => {
    const a = await newUser(h.base, 'xar');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'ai' })).body.room.id;
    const pool = h.db as unknown as { connect: (...x: unknown[]) => unknown };
    const orig = pool.connect;
    const mv = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'a3', to: 'a4' });
    expect(mv.body.room.xiangqi.turn).toBe('black');
    let failed = 0;
    pool.connect = function (this: unknown, ...x: unknown[]) {
      if (failed === 0 && x.length === 0) {
        failed++;
        return Promise.reject(new Error('connection terminated unexpectedly'));
      }
      return orig.apply(this, x);
    };
    let v: any;
    try {
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 100));
        v = (await a.c.get(`/api/rooms/${id}`)).body.room.xiangqi;
        if (v.turn === 'red') break;
      }
    } finally {
      pool.connect = orig;
    }
    expect(failed).toBe(1);
    expect(v.turn).toBe('red');
    expect(v.plyCount).toBe(2);
    expect(v.lastMove.side).toBe('black');
    await a.c.post(`/api/rooms/${id}/leave`);
  });
});
