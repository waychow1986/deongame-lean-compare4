// 视角投影：引擎完整状态 → 接口/推送使用的 RoomView（暗子身份、他人底牌不外泄，TD-011）。
import type { PokerSeatView, RoomSummary, RoomView, Side, XiangqiView } from '../../shared/types.js';
import { BIG_BLIND, HAND_CAP, SMALL_BLIND } from '../../shared/types.js';
import { handInProgress, options, potsView } from '../engine/poker/index.js';
import { inCheckSide, projectBoard } from '../engine/xiangqi/index.js';
import type { PokerRoomState, Room, XqRoomState } from './types.js';

export interface ViewContext {
  isOnline: (userId: number) => boolean;
  chipsOf: (userId: number) => number;
  botPending: boolean;
}

function xiangqiView(st: XqRoomState, seat: number | null, ctx: ViewContext): XiangqiView {
  const mySide: Side = seat === 1 ? 'black' : 'red';
  const players = (['red', 'black'] as Side[]).map((side) => {
    const p = st.players[side];
    return {
      side,
      username: p ? (p.isAi ? '电脑' : p.username) : null,
      isAi: !!p?.isAi,
      connected: p ? p.isAi || (p.userId !== null && ctx.isOnline(p.userId)) : false,
    };
  });
  const r = st.xq.result;
  return {
    mySide,
    players,
    turn: st.xq.turn,
    plyCount: st.xq.plyCount,
    inCheck: inCheckSide(st.xq),
    board: projectBoard(st.xq),
    captured: st.xq.captured.map((c) => ({ side: c.side, type: c.type, wasHidden: c.wasHidden })),
    lastMove: st.xq.lastMove,
    aiThinking: ctx.botPending,
    result: r ? { outcome: r.outcome, reason: r.reason, ratingChanges: st.ratingChanges ?? { red: 0, black: 0 } } : null,
  };
}

function pokerView(room: Room, st: PokerRoomState, seat: number | null, ctx: ViewContext) {
  const s = st.pk;
  const showdownSeats = new Set(s.phase === 'settled' ? (s.lastResult?.showdown ?? []).map((x) => x.seat) : []);
  const seats: PokerSeatView[] = [];
  for (const x of s.seats) {
    if (!x) continue;
    const mine = seat !== null && x.seat === seat;
    seats.push({
      seat: x.seat,
      username: x.name,
      isBot: x.kind === 'bot',
      isOwner: x.kind === 'user' && x.userId === room.ownerUserId,
      connected: x.kind === 'bot' || (x.userId !== null && ctx.isOnline(x.userId)),
      chips: x.kind === 'bot' ? x.botChips : ctx.chipsOf(x.userId!),
      committedThisHand: handInProgress(s) ? x.committed : 0,
      betThisStreet: handInProgress(s) ? x.bet : 0,
      status: x.status,
      holeCards: x.hole && x.hole.length && (mine || showdownSeats.has(x.seat)) ? x.hole : null,
    });
  }
  return {
    handNo: s.handNo,
    phase: s.phase,
    dealerSeat: s.dealerSeat,
    smallBlindSeat: s.sbSeat,
    bigBlindSeat: s.bbSeat,
    toActSeat: s.toAct,
    community: s.community,
    currentBet: s.currentBet,
    pots: potsView(s),
    handCap: HAND_CAP,
    smallBlind: SMALL_BLIND,
    bigBlind: BIG_BLIND,
    seats,
    myOptions: seat === null ? null : options(s, seat),
    botThinking: ctx.botPending,
    lastResult: s.lastResult,
  };
}

export function roomView(room: Room, userId: number, ctx: ViewContext): RoomView {
  const seat = room.members.get(userId) ?? null;
  const v: RoomView = {
    id: room.id,
    game: room.game,
    mode: room.mode,
    status: room.status,
    version: room.version,
    ownerUsername: room.ownerUsername,
    me: { userId, seat },
  };
  if (room.state.kind === 'xiangqi') v.xiangqi = xiangqiView(room.state, seat, ctx);
  else v.poker = pokerView(room, room.state, seat, ctx);
  return v;
}

export function roomSummary(room: Room): RoomSummary {
  let playerCount: number;
  if (room.state.kind === 'xiangqi') playerCount = (['red', 'black'] as Side[]).filter((s) => {
    const p = (room.state as XqRoomState).players[s];
    return p && !p.isAi;
  }).length;
  else playerCount = room.state.pk.seats.filter((x) => x && x.status !== 'left').length;
  const playing = room.status === 'playing' || room.status === 'in_hand';
  return {
    id: room.id,
    game: room.game,
    mode: room.mode,
    ownerUsername: room.ownerUsername,
    playerCount,
    capacity: room.game === 'xiangqi' ? 2 : 9,
    status: playing ? 'playing' : 'waiting',
  };
}
