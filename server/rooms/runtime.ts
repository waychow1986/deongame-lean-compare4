// 房间运行时：内存房间表、每房间串行命令队列、快照写透、启动恢复、电脑定时行动（TD-007）。
import { randomInt, randomUUID } from 'node:crypto';
import type pg from 'pg';
import type { GameKind, RoomMode, Side } from '../../shared/types.js';
import { RATING_STEP } from '../../shared/types.js';
import { createRng } from '../engine/rng.js';
import * as XQ from '../engine/xiangqi/index.js';
import * as PK from '../engine/poker/index.js';
import { chooseXiangqiMove } from '../bots/xiangqi.js';
import { choosePokerAction } from '../bots/poker.js';
import { AppError, type PokerRoomState, type Room, type RoomState, type XqRoomState } from './types.js';
import { roomSummary, roomView } from './views.js';

export interface Emitter {
  toUser(userId: number, event: string, payload: unknown): void;
  toLobby(event: string, payload: unknown): void;
}

export interface UserRef {
  id: number;
  username: string;
}

interface Draft {
  state: RoomState;
  status: string;
  ownerUserId: number | null;
  ownerUsername: string;
  members: Map<number, number>;
  closed: boolean;
  ops: ((c: pg.PoolClient) => Promise<void>)[];
  touchedUsers: Set<number>;
}

const XQ_AI_DELAY = 600;
const POKER_BOT_DELAY = 700;
const BOT_RETRY_BASE = 1000;
const BOT_RETRY_MAX = 15000;

export class RoomRuntime {
  rooms = new Map<string, Room>();
  online = new Map<number, number>();
  chips = new Map<number, number>();
  globalSeed: number | null = null;
  emitter: Emitter = { toUser: () => undefined, toLobby: () => undefined };
  onError: (err: unknown) => void = () => undefined;
  private stopped = false;
  private botFailures = new WeakMap<Room, number>();

  constructor(private db: pg.Pool) {}

  // ---------- 在线状态 ----------
  isOnline = (userId: number) => (this.online.get(userId) ?? 0) > 0;

  setOnline(userId: number, delta: 1 | -1): void {
    const before = this.isOnline(userId);
    this.online.set(userId, Math.max(0, (this.online.get(userId) ?? 0) + delta));
    if (before !== this.isOnline(userId)) {
      for (const room of this.rooms.values()) if (room.members.has(userId)) this.push(room);
    }
  }

  // ---------- 加载与持久化 ----------
  async load(): Promise<void> {
    const { rows } = await this.db.query(
      `SELECT r.id, r.game, r.mode, r.status, r.owner_user_id, r.state, r.version, r.created_at, u.username AS owner_username
         FROM rooms r LEFT JOIN users u ON u.id = r.owner_user_id WHERE r.closed_at IS NULL`,
    );
    const members = await this.db.query('SELECT room_id, user_id, seat FROM room_members');
    for (const r of rows) {
      const room: Room = {
        id: r.id, game: r.game, mode: r.mode, status: r.status, ownerUserId: r.owner_user_id === null ? null : Number(r.owner_user_id),
        ownerUsername: r.owner_username ?? '', version: r.version, createdAt: new Date(r.created_at).getTime(), state: r.state,
        members: new Map(), queue: Promise.resolve(), botTimer: null,
      };
      this.rooms.set(room.id, room);
    }
    for (const m of members.rows) this.rooms.get(m.room_id)?.members.set(Number(m.user_id), m.seat);
    const userIds = [...new Set(members.rows.map((m) => Number(m.user_id)))];
    if (userIds.length) {
      const u = await this.db.query('SELECT id, chips FROM users WHERE id = ANY($1)', [userIds]);
      for (const x of u.rows) this.chips.set(Number(x.id), Number(x.chips));
    }
    for (const room of this.rooms.values()) this.scheduleBot(room);
  }

  stop(): void {
    this.stopped = true;
    for (const r of this.rooms.values()) if (r.botTimer) clearTimeout(r.botTimer);
  }

  private newRng() {
    return createRng(this.globalSeed ?? randomInt(0, 2 ** 31));
  }

  private ctx(room: Room) {
    return { isOnline: this.isOnline, chipsOf: (id: number) => this.chips.get(id) ?? 0, botPending: room.botTimer !== null };
  }

  view(room: Room, userId: number) {
    return roomView(room, userId, this.ctx(room));
  }

  push(room: Room): void {
    for (const uid of room.members.keys()) this.emitter.toUser(uid, 'room:state', this.view(room, uid));
  }

  listRooms(game: GameKind) {
    return [...this.rooms.values()]
      .filter((r) => r.game === game && (r.game === 'poker' || r.mode === 'pvp') && r.status !== 'closed')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map(roomSummary);
  }

  getRoom(id: string): Room {
    const r = this.rooms.get(id);
    if (!r || r.status === 'closed') throw new AppError(404, 'ROOM_NOT_FOUND', '房间已不存在');
    return r;
  }

  roomOfUser(userId: number): Room | null {
    for (const r of this.rooms.values()) if (r.members.has(userId)) return r;
    return null;
  }

  async refreshChips(userId: number): Promise<number> {
    const { rows } = await this.db.query('SELECT chips FROM users WHERE id=$1', [userId]);
    const v = rows.length ? Number(rows[0].chips) : 0;
    this.chips.set(userId, v);
    return v;
  }

  // ---------- 串行命令 ----------
  private enqueue<T>(room: Room, fn: () => Promise<T>): Promise<T> {
    const p = room.queue.then(fn, fn);
    room.queue = p.catch(() => undefined);
    return p;
  }

  private async commit(room: Room, mutate: (d: Draft) => void): Promise<void> {
    // 排队期间房间可能已被前一条命令关闭（如最后一名真人离开）：不再写入任何状态或成员。
    if (room.status === 'closed') throw new AppError(404, 'ROOM_NOT_FOUND', '房间已不存在');
    const d: Draft = {
      state: structuredClone(room.state), status: room.status, ownerUserId: room.ownerUserId, ownerUsername: room.ownerUsername,
      members: new Map(room.members), closed: false, ops: [], touchedUsers: new Set(),
    };
    mutate(d);
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      for (const op of d.ops) await op(client);
      const status = d.closed ? 'closed' : d.status;
      await client.query(
        `UPDATE rooms SET state=$2, version=version+1, status=$3, owner_user_id=$4, updated_at=now(),
                closed_at = CASE WHEN $5 THEN now() ELSE closed_at END WHERE id=$1`,
        [room.id, JSON.stringify(d.state), status, d.ownerUserId, d.closed],
      );
      for (const uid of room.members.keys()) if (!d.members.has(uid)) await client.query('DELETE FROM room_members WHERE user_id=$1 AND room_id=$2', [uid, room.id]);
      for (const [uid, seat] of d.members) if (!room.members.has(uid)) await client.query('INSERT INTO room_members(room_id, user_id, seat) VALUES ($1,$2,$3)', [room.id, uid, seat]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      if ((e as { code?: string }).code === '23505') throw new AppError(409, 'ALREADY_IN_ROOM', '你已在其他房间中，请先回到或离开当前房间');
      throw e;
    } finally {
      client.release();
    }
    const removed = [...room.members.keys()].filter((u) => !d.members.has(u));
    room.state = d.state;
    room.status = d.closed ? 'closed' : d.status;
    room.ownerUserId = d.ownerUserId;
    room.ownerUsername = d.ownerUsername;
    room.members = d.members;
    room.version += 1;
    if (d.closed) {
      if (room.botTimer) clearTimeout(room.botTimer);
      room.botTimer = null;
      this.rooms.delete(room.id);
    }
    for (const uid of d.touchedUsers) await this.refreshChips(uid).catch(() => undefined);
    this.scheduleBot(room);
    this.push(room);
    for (const uid of removed) this.emitter.toUser(uid, 'room:state', this.view(room, uid));
    this.emitter.toLobby('lobby:changed', { game: room.game });
    for (const uid of d.touchedUsers) this.emitter.toUser(uid, 'me:changed', { userId: uid });
  }

  // ---------- 房间生命周期 ----------
  private async ensureFree(user: UserRef): Promise<void> {
    const cur = this.roomOfUser(user.id);
    if (!cur) return;
    if (cur.game === 'xiangqi' && cur.status === 'finished') {
      await this.leave(user, cur.id);
      return;
    }
    throw new AppError(409, 'ALREADY_IN_ROOM', '你已在其他房间中，请先回到或离开当前房间', {
      currentRoom: { id: cur.id, game: cur.game, mode: cur.mode },
    });
  }

  async create(user: UserRef, game: GameKind, mode: RoomMode): Promise<Room> {
    await this.ensureFree(user);
    const rng = this.newRng();
    let state: RoomState;
    let status: string;
    if (game === 'xiangqi') {
      const xq = XQ.newGame(rng);
      const ai = mode === 'ai';
      state = {
        kind: 'xiangqi', xq, rng, voidResult: false, ratingChanges: null, startedAt: ai ? new Date().toISOString() : null,
        players: { red: { userId: user.id, username: user.username, isAi: false }, black: ai ? { userId: null, username: null, isAi: true } : null },
      } satisfies XqRoomState;
      status = ai ? 'playing' : 'waiting';
    } else {
      const pk = PK.newTable();
      PK.seatUser(pk, user.id, user.username);
      state = { kind: 'poker', pk, rng } satisfies PokerRoomState;
      status = 'waiting';
    }
    const room: Room = {
      id: randomUUID(), game, mode, status, ownerUserId: user.id, ownerUsername: user.username, version: 1, createdAt: Date.now(),
      state, members: new Map([[user.id, 0]]), queue: Promise.resolve(), botTimer: null,
    };
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO rooms(id, game, mode, status, owner_user_id, state, version) VALUES ($1,$2,$3,$4,$5,$6,1)', [
        room.id, game, mode, status, user.id, JSON.stringify(state),
      ]);
      await client.query('INSERT INTO room_members(room_id, user_id, seat) VALUES ($1,$2,0)', [room.id, user.id]);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => undefined);
      if ((e as { code?: string }).code === '23505') throw new AppError(409, 'ALREADY_IN_ROOM', '你已在其他房间中，请先回到或离开当前房间');
      throw e;
    } finally {
      client.release();
    }
    await this.refreshChips(user.id);
    this.rooms.set(room.id, room);
    this.emitter.toLobby('lobby:changed', { game });
    this.scheduleBot(room);
    return room;
  }

  async join(user: UserRef, roomId: string): Promise<Room> {
    const room = this.getRoom(roomId);
    if (room.members.has(user.id)) return room;
    await this.ensureFree(user);
    await this.refreshChips(user.id);
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        if (d.state.kind === 'xiangqi') {
          const st = d.state;
          if (room.mode !== 'pvp' || st.players.black || d.status !== 'waiting') throw new AppError(409, 'ROOM_FULL', '房间已满');
          st.players.black = { userId: user.id, username: user.username, isAi: false };
          st.startedAt = new Date().toISOString();
          d.members.set(user.id, 1);
          d.status = 'playing';
        } else {
          const seat = PK.seatUser(d.state.pk, user.id, user.username);
          if (typeof seat === 'string') throw new AppError(409, 'ROOM_FULL', '牌桌已满（9 人）');
          d.members.set(user.id, seat);
        }
      }),
    );
    return room;
  }

  /** 离开房间。返回离开后仍需展示的房间（象棋结果），否则 null。 */
  async leave(user: UserRef, roomId: string): Promise<Room | null> {
    const room = this.getRoom(roomId);
    if (!room.members.has(user.id)) throw new AppError(403, 'NOT_A_MEMBER', '你不在这个房间中');
    let showResult = false;
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        d.members.delete(user.id);
        if (d.state.kind === 'xiangqi') {
          const st = d.state;
          if (d.status === 'waiting') {
            d.closed = true;
            return;
          }
          if (d.status === 'playing') {
            const side: Side = room.members.get(user.id) === 1 ? 'black' : 'red';
            const opp = st.players[XQ.other(side)];
            if (opp && !opp.isAi && opp.userId !== null && !this.isOnline(opp.userId)) {
              st.xq = { ...st.xq, result: { outcome: 'void', reason: 'opponent_left' } };
              st.voidResult = true;
              this.finishXq(room, d, opp.userId);
              d.members.delete(opp.userId);
            } else {
              const r = XQ.resign(st.xq, side, 'left');
              if (typeof r !== 'string') st.xq = r;
              this.finishXq(room, d, null);
            }
            showResult = true;
          }
          if (d.members.size === 0) d.closed = true;
        } else {
          const pk = d.state.pk;
          const seat = room.members.get(user.id)!;
          PK.leaveDuringHand(pk, seat);
          this.pokerAfter(room, d);
          const humans = [...d.members.keys()];
          if (humans.length === 0) d.closed = true;
          else if (d.ownerUserId === user.id) {
            const next = [...d.members.entries()].sort((a, b) => a[1] - b[1]).find(([, s]) => s > seat) ?? [...d.members.entries()].sort((a, b) => a[1] - b[1])[0];
            d.ownerUserId = next[0];
            d.ownerUsername = pk.seats[next[1]]?.name ?? '';
          }
        }
      }),
    );
    return showResult ? room : null;
  }

  // ---------- 象棋 ----------
  private finishXq(room: Room, d: Draft, noticeUserId: number | null): void {
    const st = d.state as XqRoomState;
    const r = st.xq.result!;
    d.status = 'finished';
    const red = st.players.red;
    const black = st.players.black;
    st.ratingChanges = { red: red?.isAi ? null : 0, black: black?.isAi ? null : 0 };
    const gameId = randomUUID();
    const winner: Side | null = r.outcome === 'red_win' ? 'red' : r.outcome === 'black_win' ? 'black' : null;
    d.ops.push(async (c) => {
      if (winner) {
        for (const side of ['red', 'black'] as Side[]) {
          const p = st.players[side];
          if (!p || p.isAi || p.userId === null) continue;
          const q =
            side === winner
              ? await c.query('UPDATE users SET xiangqi_rating = xiangqi_rating + $2 WHERE id=$1 RETURNING $2::int AS delta', [p.userId, RATING_STEP])
              : await c.query(
                  `WITH old AS (SELECT xiangqi_rating AS r FROM users WHERE id=$1 FOR UPDATE)
                   UPDATE users u SET xiangqi_rating = GREATEST(old.r - $2, 0) FROM old WHERE u.id=$1
                   RETURNING u.xiangqi_rating - old.r AS delta`,
                  [p.userId, RATING_STEP],
                );
          if (q.rows.length) st.ratingChanges![side] = Number(q.rows[0].delta);
        }
      }
      await c.query(
        `INSERT INTO xiangqi_games(id, room_id, mode, red_user_id, black_user_id, outcome, reason, red_rating_delta, black_rating_delta, ply_count, started_at, notice_pending_user_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [gameId, room.id, room.mode, red?.userId ?? null, black?.userId ?? null, r.outcome, r.reason, st.ratingChanges!.red, st.ratingChanges!.black,
          st.xq.plyCount, st.startedAt, noticeUserId],
      );
    });
    for (const p of [red, black]) if (p && p.userId !== null) d.touchedUsers.add(p.userId);
  }

  async xqMove(user: UserRef, roomId: string, from: string, to: string): Promise<Room> {
    const room = this.getRoom(roomId);
    const seat = room.members.get(user.id);
    if (seat === undefined) throw new AppError(403, 'NOT_A_MEMBER', '你不在这个房间中');
    if (room.game !== 'xiangqi') throw new AppError(409, 'GAME_NOT_ACTIVE', '这不是象棋房间');
    await this.enqueue(room, () => this.commit(room, (d) => this.applyXqMove(room, d, seat === 1 ? 'black' : 'red', from, to)));
    return room;
  }

  private applyXqMove(room: Room, d: Draft, side: Side, from: string, to: string): void {
    const st = d.state as XqRoomState;
    if (d.status !== 'playing') throw new AppError(409, 'GAME_NOT_ACTIVE', '对局未开始或已结束');
    const r = XQ.applyMove(st.xq, side, from, to);
    if (r === 'NOT_YOUR_TURN') throw new AppError(409, 'NOT_YOUR_TURN', '还没轮到你走');
    if (r === 'GAME_NOT_ACTIVE') throw new AppError(409, 'GAME_NOT_ACTIVE', '对局未开始或已结束');
    if (r === 'ILLEGAL_MOVE') throw new AppError(422, 'ILLEGAL_MOVE', '这步不符合揭棋规则');
    st.xq = r;
    if (r.result) this.finishXq(room, d, null);
  }

  async xqResign(user: UserRef, roomId: string): Promise<Room> {
    const room = this.getRoom(roomId);
    const seat = room.members.get(user.id);
    if (seat === undefined) throw new AppError(403, 'NOT_A_MEMBER', '你不在这个房间中');
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        const st = d.state as XqRoomState;
        if (d.status !== 'playing' || st.kind !== 'xiangqi') throw new AppError(409, 'GAME_NOT_ACTIVE', '对局未开始或已结束');
        const r = XQ.resign(st.xq, seat === 1 ? 'black' : 'red');
        if (typeof r === 'string') throw new AppError(409, 'GAME_NOT_ACTIVE', '对局未开始或已结束');
        st.xq = r;
        this.finishXq(room, d, null);
      }),
    );
    return room;
  }

  // ---------- 德州扑克 ----------
  private pokerAfter(room: Room, d: Draft): void {
    const st = d.state as PokerRoomState;
    const settlement = PK.takeSettlement(st.pk);
    d.status = PK.handInProgress(st.pk) ? 'in_hand' : st.pk.handNo > 0 ? 'between_hands' : 'waiting';
    if (!settlement) return;
    d.ops.push(async (c) => {
      for (const x of settlement.deltas) {
        if (x.userId === null) continue;
        await c.query('UPDATE users SET chips = chips + $2 WHERE id=$1', [x.userId, x.delta]);
      }
      await c.query('INSERT INTO poker_hands(room_id, hand_no, settlement) VALUES ($1,$2,$3)', [room.id, settlement.handNo, JSON.stringify(settlement)]);
    });
    for (const x of settlement.deltas) if (x.userId !== null) d.touchedUsers.add(x.userId);
  }

  private pokerMember(user: UserRef, roomId: string): { room: Room; seat: number } {
    const room = this.getRoom(roomId);
    const seat = room.members.get(user.id);
    if (seat === undefined) throw new AppError(403, 'NOT_A_MEMBER', '你不在这个房间中');
    if (room.state.kind !== 'poker') throw new AppError(409, 'NO_HAND_IN_PROGRESS', '这不是德州扑克房间');
    return { room, seat };
  }

  private pokerErr(e: string): never {
    const map: Record<string, [number, string]> = {
      NOT_ENOUGH_PLAYERS: [409, '至少需要 2 名入座玩家（可添加电脑补位）'],
      HAND_IN_PROGRESS: [409, '一手牌正在进行中'],
      NO_HAND_IN_PROGRESS: [409, '当前没有进行中的牌局'],
      NOT_YOUR_TURN: [409, '还没轮到你行动'],
      ILLEGAL_ACTION: [422, '当前不能这样操作'],
      INVALID_AMOUNT: [422, '加注金额无效'],
      ROOM_FULL: [409, '牌桌已满（9 人）'],
    };
    const [status, msg] = map[e] ?? [422, e];
    throw new AppError(status, e, msg);
  }

  async pokerStart(user: UserRef, roomId: string): Promise<Room> {
    const { room } = this.pokerMember(user, roomId);
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        const st = d.state as PokerRoomState;
        const r = PK.startHand(st.pk, st.rng);
        if (typeof r === 'string') this.pokerErr(r);
        this.pokerAfter(room, d);
      }),
    );
    return room;
  }

  async pokerAction(user: UserRef, roomId: string, a: PK.PokerAction): Promise<Room> {
    const { room, seat } = this.pokerMember(user, roomId);
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        const st = d.state as PokerRoomState;
        const r = PK.act(st.pk, seat, a);
        if (typeof r === 'string') this.pokerErr(r);
        this.pokerAfter(room, d);
      }),
    );
    return room;
  }

  async pokerAddBot(user: UserRef, roomId: string): Promise<Room> {
    const { room } = this.pokerMember(user, roomId);
    if (room.ownerUserId !== user.id) throw new AppError(403, 'NOT_OWNER', '只有房主可以添加电脑');
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        const r = PK.addBot((d.state as PokerRoomState).pk);
        if (typeof r === 'string') this.pokerErr(r);
      }),
    );
    return room;
  }

  async pokerRemoveBot(user: UserRef, roomId: string, seat: number): Promise<Room> {
    const { room } = this.pokerMember(user, roomId);
    if (room.ownerUserId !== user.id) throw new AppError(403, 'NOT_OWNER', '只有房主可以移除电脑');
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        const pk = (d.state as PokerRoomState).pk;
        if (PK.handInProgress(pk)) this.pokerErr('HAND_IN_PROGRESS');
        if (pk.seats[seat]?.kind !== 'bot') throw new AppError(404, 'NOT_FOUND', '该座位不是电脑');
        PK.removeSeat(pk, seat);
      }),
    );
    return room;
  }

  // ---------- 电脑 ----------
  private botDue(room: Room): boolean {
    if (room.status === 'closed') return false;
    const st = room.state;
    if (st.kind === 'xiangqi') return room.status === 'playing' && !st.xq.result && !!st.players[st.xq.turn]?.isAi;
    const pk = st.pk;
    return PK.handInProgress(pk) && pk.toAct !== null && pk.seats[pk.toAct]?.kind === 'bot';
  }

  private scheduleBot(room: Room): void {
    if (this.stopped || room.botTimer || !this.botDue(room)) return;
    const delay = room.state.kind === 'xiangqi' ? XQ_AI_DELAY : POKER_BOT_DELAY;
    room.botTimer = setTimeout(() => {
      this.enqueue(room, async () => {
        if (!this.botDue(room)) {
          room.botTimer = null;
          return;
        }
        await this.commit(room, (d) => {
          room.botTimer = null;
          if (d.state.kind === 'xiangqi') {
            const st = d.state;
            const mv = chooseXiangqiMove({ board: XQ.publicBoard(st.xq), turn: st.xq.turn, captured: st.xq.captured }, st.rng);
            if (mv) this.applyXqMove(room, d, st.xq.turn, mv.from, mv.to);
          } else {
            const st = d.state;
            const seat = st.pk.toAct!;
            const opt = PK.options(st.pk, seat)!;
            const r = PK.act(st.pk, seat, choosePokerAction(st.pk.seats[seat]!.hole!, st.pk.community, opt, st.rng));
            if (typeof r === 'string') PK.act(st.pk, seat, { action: 'fold' });
            this.pokerAfter(room, d);
          }
        });
      })
        .then(() => this.botFailures.delete(room))
        .catch((e) => {
          room.botTimer = null;
          this.onError(e);
          this.retryBot(room);
        });
    }, delay);
  }

  /** 电脑行动失败（如短暂的数据库错误）后延迟重试；没有真人会替电脑重试，不重试对局会停住。 */
  private retryBot(room: Room): void {
    if (this.stopped || room.botTimer || this.rooms.get(room.id) !== room || !this.botDue(room)) return;
    const n = (this.botFailures.get(room) ?? 0) + 1;
    this.botFailures.set(room, n);
    const wait = Math.min(BOT_RETRY_BASE * 2 ** (n - 1), BOT_RETRY_MAX);
    room.botTimer = setTimeout(() => {
      room.botTimer = null;
      this.scheduleBot(room);
    }, wait);
  }

  // ---------- 测试造数 ----------
  async testSetPosition(roomId: string, turn: Side, plyCount: number, pieces: { pos: string; side: Side; type: XQ.Piece['type']; hidden: boolean }[]): Promise<Room> {
    const room = this.getRoom(roomId);
    if (room.state.kind !== 'xiangqi' || room.status !== 'playing') throw new AppError(422, 'VALIDATION_FAILED', '房间没有进行中的象棋对局');
    const s = XQ.emptyState();
    const kings: Record<Side, number> = { red: 0, black: 0 };
    for (const p of pieces) {
      const i = XQ.posToIdx(p.pos);
      if (i < 0 || s.board[i]) throw new AppError(422, 'VALIDATION_FAILED', `点位无效或重复：${p.pos}`, { field: 'pieces' });
      if (p.type === 'king') {
        if (p.hidden) throw new AppError(422, 'VALIDATION_FAILED', '将帅必须为明子', { field: 'pieces' });
        kings[p.side]++;
      }
      let origin: XQ.Piece['type'] = p.type;
      if (p.hidden) {
        const o = XQ.originTypeAt(p.side, p.pos);
        if (!o) throw new AppError(422, 'VALIDATION_FAILED', `暗子必须位于本方开局点位：${p.pos}`, { field: 'pieces' });
        origin = o;
      }
      s.board[i] = { side: p.side, type: p.type, hidden: p.hidden, originType: origin };
    }
    if (kings.red !== 1 || kings.black !== 1) throw new AppError(422, 'VALIDATION_FAILED', '每方必须恰有一个将/帅', { field: 'pieces' });
    s.turn = turn;
    s.plyCount = plyCount;
    s.positions[XQ.positionKey(s)] = 1;
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        (d.state as XqRoomState).xq = s;
      }),
    );
    return room;
  }

  async testNextDeck(roomId: string, cards: string[]): Promise<void> {
    const room = this.getRoom(roomId);
    if (room.state.kind !== 'poker') throw new AppError(422, 'VALIDATION_FAILED', '不是德州扑克房间');
    await this.enqueue(room, () =>
      this.commit(room, (d) => {
        (d.state as PokerRoomState).pk.nextDeck = cards;
      }),
    );
  }
}
