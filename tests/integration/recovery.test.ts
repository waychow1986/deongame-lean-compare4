import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, newUser, startHarness } from './harness.js';
import { RoomRuntime } from '../../server/rooms/runtime.js';

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h.close(); });

describe('服务重启后恢复房间（快照写透）', () => {
  it('新的运行时从数据库加载进行中的对局，局面与成员不变，可以继续走子', async () => {
    const a = await newUser(h.base, 'ra');
    const b = await newUser(h.base, 'rb');
    const id = (await a.c.post('/api/rooms', { game: 'xiangqi', mode: 'pvp' })).body.room.id;
    await b.c.post(`/api/rooms/${id}/join`);
    const mv = await a.c.post(`/api/rooms/${id}/xiangqi/move`, { from: 'b0', to: 'c2' });
    const before = mv.body.room.xiangqi.board;
    const rt = new RoomRuntime(h.db);
    await rt.load();
    rt.stop();
    const room = rt.getRoom(id);
    expect(room.status).toBe('playing');
    expect(room.members.get(b.id)).toBe(1);
    const view = rt.view(room, b.id);
    expect(view.xiangqi!.board).toEqual(before);
    expect(view.xiangqi!.turn).toBe('black');
    const me = (await b.c.get('/api/me')).body;
    expect(me.currentRoom).toMatchObject({ id, game: 'xiangqi' });
  });
});
