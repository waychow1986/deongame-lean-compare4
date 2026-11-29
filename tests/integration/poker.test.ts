import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, newUser, startHarness } from './harness.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.close(); });

const hook = (method: string, path: string, body?: unknown) =>
  fetch(h.base + path, { method, headers: { 'content-type': 'application/json', 'x-test-hooks-token': h.token }, body: body ? JSON.stringify(body) : undefined });

describe('德州扑克房间（AC-13～AC-16）', () => {
  it('建房、加入、不足 2 人不能开始；满 9 人后拒绝加入', async () => {
    const a = await newUser(h.base, 'pa');
    const id = (await a.c.post('/api/rooms', { game: 'poker' })).body.room.id;
    const s = await a.c.post(`/api/rooms/${id}/poker/start`);
    expect(s.body.error.code).toBe('NOT_ENOUGH_PLAYERS');
    for (let i = 0; i < 8; i++) expect((await a.c.post(`/api/rooms/${id}/poker/bots`)).status).toBe(201);
    const b = await newUser(h.base, 'pb');
    const full = await b.c.post(`/api/rooms/${id}/join`);
    expect(full.status).toBe(409);
    expect(full.body.error.code).toBe('ROOM_FULL');
    const v = (await a.c.get(`/api/rooms/${id}`)).body.room.poker;
    expect(v.seats).toHaveLength(9);
    expect(v.seats[1]).toMatchObject({ username: '电脑 1', isBot: true });
    const notOwner = await b.c.post('/api/rooms', { game: 'poker' });
    const bid = notOwner.body.room.id;
    await a.c.post(`/api/rooms/${id}/leave`);
    const a2 = await a.c.post(`/api/rooms/${bid}/join`);
    expect((await a.c.post(`/api/rooms/${bid}/poker/bots`)).body.error.code).toBe('NOT_OWNER');
    expect(a2.body.room.poker.seats.find((x: any) => x.username === a.name).isOwner).toBe(false);
  });

  it('底牌只给本人；输掉后余额变负、仍可下一手；结算写入账号并在离开后保留', async () => {
    const a = await newUser(h.base, 'pa');
    const b = await newUser(h.base, 'pb');
    const id = (await a.c.post('/api/rooms', { game: 'poker' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    await hook('PUT', `/api/test/users/${a.name}/balances`, { chips: 100 });
    // 两人：庄 0（A）为小盲；发牌 B、A、B、A → B: Ks Kd，A: 2c 7d；公共牌 Kh 9s 4c 3h 8d
    expect((await hook('PUT', `/api/test/rooms/${id}/poker/next-deck`, { cards: ['Ks', '2c', 'Kd', '7d', 'Kh', '9s', '4c', '3h', '8d'] })).status).toBe(204);
    const st = await a.c.post(`/api/rooms/${id}/poker/start`);
    expect(st.status).toBe(200);
    const pa = st.body.room.poker;
    expect(pa.seats.find((x: any) => x.seat === 0).holeCards).toEqual(['2c', '7d']);
    expect(pa.seats.find((x: any) => x.seat === 1).holeCards).toBeNull();
    expect(pa.dealerSeat).toBe(0);
    expect(pa.smallBlindSeat).toBe(0);
    // A 全下（余额只有 100，仍可押满 1000）
    const ai = await a.c.post(`/api/rooms/${id}/poker/action`, { action: 'raise', amount: 99999 });
    expect(ai.status).toBe(200);
    expect(ai.body.room.poker.seats.find((x: any) => x.seat === 0)).toMatchObject({ committedThisHand: 1000, status: 'allin' });
    const call = await b.c.post(`/api/rooms/${id}/poker/action`, { action: 'call' });
    const res = call.body.room.poker;
    expect(res.phase).toBe('settled');
    expect(res.lastResult.pots[0]).toMatchObject({ amount: 2000, winnerSeats: [1], handName: 'three_of_a_kind' });
    expect(res.lastResult.showdown).toHaveLength(2);
    expect(res.seats.find((x: any) => x.seat === 0).chips).toBe(-900);
    expect((await a.c.get('/api/me')).body.chips).toBe(-900);
    expect((await b.c.get('/api/me')).body.chips).toBe(2000);
    // 负余额仍可参加下一手并下注
    const s2 = await b.c.post(`/api/rooms/${id}/poker/start`);
    expect(s2.status).toBe(200);
    const p2 = s2.body.room.poker;
    expect(p2.dealerSeat).toBe(1);
    expect(p2.toActSeat).toBe(1);
    await b.c.post(`/api/rooms/${id}/poker/action`, { action: 'call' });
    const ar = await a.c.post(`/api/rooms/${id}/poker/action`, { action: 'raise', amount: 60 });
    expect(ar.status).toBe(200);
    // A 一手进行中离开：按弃牌处理，投入照扣
    await a.c.post(`/api/rooms/${id}/leave`);
    expect((await a.c.get('/api/me')).body.chips).toBe(-960);
    const bAfter = (await b.c.get(`/api/rooms/${id}`)).body.room.poker;
    expect(bAfter.phase).toBe('settled');
    // 再次进入看到的余额与离开前相同
    const back = await a.c.post(`/api/rooms/${id}/join`);
    expect(back.body.room.poker.seats.find((x: any) => x.username === a.name).chips).toBe(-960);
    const rows = await h.db.query('SELECT count(*)::int AS n FROM poker_hands WHERE room_id=$1', [id]);
    expect(rows.rows[0].n).toBe(2);
  });

  it('电脑座位自动行动，一手可以打完', async () => {
    const a = await newUser(h.base, 'pa');
    const id = (await a.c.post('/api/rooms', { game: 'poker' })).body.room.id;
    await a.c.post(`/api/rooms/${id}/poker/bots`);
    await a.c.post(`/api/rooms/${id}/poker/start`);
    let v: any;
    for (let i = 0; i < 80; i++) {
      v = (await a.c.get(`/api/rooms/${id}`)).body.room.poker;
      if (v.phase === 'settled') break;
      if (v.toActSeat === 0) {
        const o = v.myOptions;
        await a.c.post(`/api/rooms/${id}/poker/action`, { action: o.canCheck ? 'check' : 'call' });
      } else await new Promise((r) => setTimeout(r, 150));
    }
    expect(v.phase).toBe('settled');
    expect(v.lastResult.deltas).toHaveLength(2);
  });
});

describe('加入与最后一名真人离开同时发生（S10 缺陷）', () => {
  for (const game of ['poker', 'xiangqi'] as const) {
    it(`${game}：加入排在关闭房间的离开之后时返回 ROOM_NOT_FOUND，加入者不被卡住`, async () => {
      const a = await newUser(h.base, 'ra');
      const b = await newUser(h.base, 'rb');
      const id = (await a.c.post('/api/rooms', { game, mode: 'pvp' })).body.room.id;
      // leave 同步入队；join 先通过 getRoom，再经过若干 await 后入队，排在 leave 之后
      const leaving = h.runtime.leave({ id: a.id, username: a.name }, id);
      const joining = h.runtime.join({ id: b.id, username: b.name }, id);
      await leaving;
      await expect(joining).rejects.toMatchObject({ status: 404, code: 'ROOM_NOT_FOUND' });
      const { rows } = await h.db.query('SELECT count(*)::int AS n FROM room_members WHERE user_id=$1', [b.id]);
      expect(rows[0].n).toBe(0);
      expect((await b.c.get('/api/me')).body.currentRoom).toBeNull();
      const again = await b.c.post('/api/rooms', { game, mode: 'pvp' });
      expect(again.status).toBe(201);
      await b.c.post(`/api/rooms/${again.body.room.id}/leave`);
    });
  }
});
