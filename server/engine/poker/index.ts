// 德州扑克（无限注）规则引擎：纯函数（调用方传入副本），无 I/O。
import type { HandName, PokerLastResult, PokerOptions, PokerPhase, SeatStatus } from '../../../shared/types.js';
import { BIG_BLIND, HAND_CAP, SMALL_BLIND } from '../../../shared/types.js';
import { type RngState, shuffle } from '../rng.js';
import { bestHand, compareScore, fullDeck } from './cards.js';

export interface SeatState {
  seat: number;
  kind: 'user' | 'bot';
  userId: number | null;
  name: string; // 真人为用户名，电脑为“电脑 N”
  botChips: number; // 只对电脑有意义（房内筹码）
  status: SeatStatus;
  hole: string[] | null;
  committed: number;
  bet: number;
  acted: boolean;
  mayRaise: boolean;
}

export interface PokerState {
  seats: (SeatState | null)[];
  handNo: number;
  phase: PokerPhase;
  dealerSeat: number | null;
  sbSeat: number | null;
  bbSeat: number | null;
  toAct: number | null;
  deck: string[];
  community: string[];
  currentBet: number;
  lastRaiseSize: number;
  nextDeck: string[] | null;
  nextBotNo: number;
  lastResult: PokerLastResult | null;
  pendingSettlement?: Settlement;
}

export interface Settlement {
  handNo: number;
  pots: { amount: number; eligibleSeats: number[]; winnerSeats: number[]; handName: HandName | null }[];
  deltas: { seat: number; userId: number | null; name: string; committed: number; won: number; delta: number }[];
}

export type PokerError = 'NOT_ENOUGH_PLAYERS' | 'HAND_IN_PROGRESS' | 'NO_HAND_IN_PROGRESS' | 'NOT_YOUR_TURN' | 'ILLEGAL_ACTION' | 'INVALID_AMOUNT' | 'ROOM_FULL';

export function newTable(): PokerState {
  return {
    seats: new Array(9).fill(null), handNo: 0, phase: 'idle', dealerSeat: null, sbSeat: null, bbSeat: null, toAct: null,
    deck: [], community: [], currentBet: 0, lastRaiseSize: BIG_BLIND, nextDeck: null, nextBotNo: 1, lastResult: null,
  };
}

export const handInProgress = (s: PokerState) => ['preflop', 'flop', 'turn', 'river'].includes(s.phase);

function blankSeat(seat: number, kind: 'user' | 'bot', userId: number | null, name: string, inHand: boolean): SeatState {
  return { seat, kind, userId, name, botChips: 1000, status: inHand ? 'waiting' : 'active', hole: null, committed: 0, bet: 0, acted: false, mayRaise: true };
}

export function seatUser(s: PokerState, userId: number, username: string): number | PokerError {
  const free = s.seats.findIndex((x) => x === null);
  if (free < 0) return 'ROOM_FULL';
  s.seats[free] = blankSeat(free, 'user', userId, username, handInProgress(s));
  return free;
}

export function addBot(s: PokerState): number | PokerError {
  if (handInProgress(s)) return 'HAND_IN_PROGRESS';
  const free = s.seats.findIndex((x) => x === null);
  if (free < 0) return 'ROOM_FULL';
  s.seats[free] = blankSeat(free, 'bot', null, `电脑 ${s.nextBotNo++}`, false);
  return free;
}

export function removeSeat(s: PokerState, seat: number): void {
  s.seats[seat] = null;
}

const inHand = (x: SeatState | null): x is SeatState => !!x && (x.status === 'active' || x.status === 'allin' || x.status === 'folded' || x.status === 'left') && x.hole !== null;
const live = (x: SeatState | null): x is SeatState => !!x && (x.status === 'active' || x.status === 'allin') && x.hole !== null;
const canAct = (x: SeatState | null): x is SeatState => !!x && x.status === 'active' && x.hole !== null;

function nextSeat(s: PokerState, from: number, pred: (x: SeatState | null) => boolean): number | null {
  for (let k = 1; k <= 9; k++) {
    const i = (from + k) % 9;
    if (pred(s.seats[i])) return i;
  }
  return null;
}

function put(seat: SeatState, amount: number): void {
  const room = HAND_CAP - seat.committed;
  const a = Math.min(amount, room);
  seat.committed += a;
  seat.bet += a;
  if (seat.committed >= HAND_CAP) seat.status = 'allin';
}

export function startHand(s: PokerState, rng: RngState): PokerState | PokerError {
  if (handInProgress(s)) return 'HAND_IN_PROGRESS';
  const seated = s.seats.filter((x): x is SeatState => !!x && x.status !== 'left');
  if (seated.length < 2 || !seated.some((x) => x.kind === 'user')) return 'NOT_ENOUGH_PLAYERS';
  for (let i = 0; i < 9; i++) {
    const x = s.seats[i];
    if (!x) continue;
    if (x.status === 'left') { s.seats[i] = null; continue; }
    Object.assign(x, { status: 'active', hole: [], committed: 0, bet: 0, acted: false, mayRaise: true });
  }
  const participants = (x: SeatState | null) => !!x && x.status === 'active';
  s.handNo += 1;
  s.dealerSeat = s.dealerSeat === null ? s.seats.findIndex(participants) : nextSeat(s, s.dealerSeat, participants)!;
  const count = s.seats.filter(participants).length;
  if (count === 2) {
    s.sbSeat = s.dealerSeat;
    s.bbSeat = nextSeat(s, s.dealerSeat, participants)!;
  } else {
    s.sbSeat = nextSeat(s, s.dealerSeat, participants)!;
    s.bbSeat = nextSeat(s, s.sbSeat, participants)!;
  }
  // 牌堆：测试造数入口指定的前缀 + 其余随机
  const preset = s.nextDeck ?? [];
  s.nextDeck = null;
  const rest = shuffle(rng, fullDeck().filter((c) => !preset.includes(c)));
  const deck = [...preset, ...rest];
  const order: number[] = [];
  let p = s.dealerSeat;
  for (let k = 0; k < count; k++) {
    p = nextSeat(s, p, participants)!;
    order.push(p);
  }
  order.sort((a, b) => a - b);
  // 从庄位后第一个参与者起按座号递增
  const firstAfterDealer = nextSeat(s, s.dealerSeat, participants)!;
  const start = order.indexOf(firstAfterDealer);
  const dealOrder = [...order.slice(start), ...order.slice(0, start)];
  for (let round = 0; round < 2; round++) for (const i of dealOrder) s.seats[i]!.hole!.push(deck.shift()!);
  s.deck = deck;
  s.community = [];
  s.phase = 'preflop';
  s.lastResult = null;
  put(s.seats[s.sbSeat]!, SMALL_BLIND);
  put(s.seats[s.bbSeat]!, BIG_BLIND);
  s.currentBet = BIG_BLIND;
  s.lastRaiseSize = BIG_BLIND;
  s.toAct = nextSeat(s, s.bbSeat, canAct);
  return s;
}

export function options(s: PokerState, seat: number): PokerOptions | null {
  if (!handInProgress(s) || s.toAct !== seat) return null;
  const x = s.seats[seat]!;
  const toCall = Math.max(0, s.currentBet - x.bet);
  const capTo = x.bet + (HAND_CAP - x.committed);
  const minRaiseTo = Math.min(s.currentBet + Math.max(s.lastRaiseSize, BIG_BLIND), capTo);
  const canRaise = x.mayRaise && capTo > s.currentBet;
  return {
    canFold: true,
    canCheck: toCall === 0,
    canCall: toCall > 0,
    callAmount: Math.min(toCall, HAND_CAP - x.committed),
    canRaise,
    minRaiseTo,
    maxRaiseTo: capTo,
    canAllIn: capTo > x.bet && (canRaise || capTo <= s.currentBet),
  };
}

export type PokerAction = { action: 'fold' | 'check' | 'call' | 'raise' | 'allin'; amount?: number };

function raiseTo(s: PokerState, x: SeatState, target: number): void {
  const prevBet = s.currentBet;
  put(x, target - x.bet);
  if (x.bet > prevBet) {
    const size = x.bet - prevBet;
    const full = size >= s.lastRaiseSize;
    if (full) s.lastRaiseSize = size;
    s.currentBet = x.bet;
    for (const o of s.seats) {
      if (!o || o === x || !canAct(o)) continue;
      if (full) o.mayRaise = true;
      else if (o.acted) o.mayRaise = false;
      o.acted = false;
    }
  }
}

export function act(s: PokerState, seat: number, a: PokerAction): PokerState | PokerError {
  if (!handInProgress(s)) return 'NO_HAND_IN_PROGRESS';
  if (s.toAct !== seat) return 'NOT_YOUR_TURN';
  const x = s.seats[seat]!;
  const opt = options(s, seat)!;
  switch (a.action) {
    case 'fold':
      x.status = 'folded';
      break;
    case 'check':
      if (!opt.canCheck) return 'ILLEGAL_ACTION';
      break;
    case 'call':
      if (!opt.canCall) return 'ILLEGAL_ACTION';
      put(x, opt.callAmount);
      break;
    case 'raise': {
      if (!opt.canRaise) return 'ILLEGAL_ACTION';
      const amt = a.amount;
      if (amt === undefined || !Number.isInteger(amt) || amt <= 0) return 'INVALID_AMOUNT';
      if (amt >= opt.maxRaiseTo) raiseTo(s, x, opt.maxRaiseTo);
      else if (amt < opt.minRaiseTo) return 'INVALID_AMOUNT';
      else raiseTo(s, x, amt);
      break;
    }
    case 'allin':
      if (!opt.canAllIn) return 'ILLEGAL_ACTION';
      raiseTo(s, x, opt.maxRaiseTo);
      break;
  }
  x.acted = true;
  advance(s);
  return s;
}

/** 玩家在一手进行中离开：按弃牌处理，座位保留到结算。 */
export function leaveDuringHand(s: PokerState, seat: number): void {
  const x = s.seats[seat];
  if (!x) return;
  if (!handInProgress(s) || !inHand(x)) {
    s.seats[seat] = null;
    return;
  }
  const wasTurn = s.toAct === seat;
  x.status = 'left';
  if (wasTurn || s.seats.filter(live).length <= 1) advance(s);
  else if (roundComplete(s)) advance(s);
}

function roundComplete(s: PokerState): boolean {
  return s.seats.filter(canAct).every((o) => o.acted && o.bet === s.currentBet);
}

function advance(s: PokerState): void {
  const contenders = s.seats.filter(live);
  if (contenders.length <= 1) {
    settle(s);
    return;
  }
  if (!roundComplete(s)) {
    s.toAct = nextSeat(s, s.toAct ?? s.dealerSeat!, (o) => canAct(o) && (!o.acted || o.bet !== s.currentBet));
    return;
  }
  // 进入下一阶段
  const actors = s.seats.filter(canAct);
  for (const o of s.seats) if (o) { o.bet = 0; o.acted = false; o.mayRaise = true; }
  s.currentBet = 0;
  s.lastRaiseSize = BIG_BLIND;
  const deal = () => {
    if (s.phase === 'preflop') { s.community.push(...s.deck.splice(0, 3)); s.phase = 'flop'; }
    else if (s.phase === 'flop') { s.community.push(s.deck.shift()!); s.phase = 'turn'; }
    else if (s.phase === 'turn') { s.community.push(s.deck.shift()!); s.phase = 'river'; }
    else s.phase = 'showdown';
  };
  deal();
  if (actors.length <= 1) {
    while (s.phase !== 'showdown') deal();
  }
  if (s.phase === 'showdown') {
    settle(s);
    return;
  }
  s.toAct = nextSeat(s, s.dealerSeat!, canAct);
}

function settle(s: PokerState): void {
  const all = s.seats.filter(inHand);
  const contenders = all.filter((o) => o.status === 'active' || o.status === 'allin');
  const won = new Map<number, number>();
  const pots: Settlement['pots'] = [];
  const showdown = contenders.length > 1;
  const scores = new Map<number, { score: number[]; name: HandName }>();
  if (showdown) for (const o of contenders) scores.set(o.seat, bestHand([...o.hole!, ...s.community]));
  const levels = [...new Set(contenders.map((o) => o.committed))].sort((a, b) => a - b);
  let prev = 0;
  for (const lvl of levels) {
    let amount = 0;
    for (const o of all) amount += Math.max(0, Math.min(o.committed, lvl) - prev);
    const eligible = contenders.filter((o) => o.committed >= lvl).map((o) => o.seat);
    pots.push({ amount, eligibleSeats: eligible, winnerSeats: [], handName: null });
    prev = lvl;
  }
  // 弃牌者超出最高层的投入并入最后一个池
  let extra = 0;
  for (const o of all) extra += Math.max(0, o.committed - prev);
  if (extra && pots.length) pots[pots.length - 1].amount += extra;
  // 只剩一个池且其资格者唯一时自然由其获得；合并资格相同的相邻池
  const merged: typeof pots = [];
  for (const p of pots) {
    const last = merged[merged.length - 1];
    if (last && last.eligibleSeats.join() === p.eligibleSeats.join()) last.amount += p.amount;
    else merged.push(p);
  }
  for (const p of merged) {
    if (p.amount === 0) continue;
    let winners = p.eligibleSeats;
    if (showdown && winners.length > 1) {
      let best: number[] | null = null;
      for (const w of winners) {
        const sc = scores.get(w)!.score;
        if (!best || compareScore(sc, best) > 0) best = sc;
      }
      winners = winners.filter((w) => compareScore(scores.get(w)!.score, best!) === 0);
    }
    p.winnerSeats = winners;
    p.handName = showdown ? scores.get(winners[0])!.name : null;
    const share = Math.floor(p.amount / winners.length);
    let rem = p.amount - share * winners.length;
    for (const w of winners) won.set(w, (won.get(w) ?? 0) + share);
    // 零头：庄位之后最先的获胜者起逐一分配
    let i = s.dealerSeat!;
    while (rem > 0) {
      i = (i + 1) % 9;
      if (winners.includes(i)) { won.set(i, won.get(i)! + 1); rem--; }
    }
  }
  const deltas = all.map((o) => {
    const w = won.get(o.seat) ?? 0;
    return { seat: o.seat, userId: o.userId, name: o.name, committed: o.committed, won: w, delta: w - o.committed };
  });
  for (const d of deltas) {
    const o = s.seats[d.seat]!;
    if (o.kind === 'bot') o.botChips += d.delta;
  }
  const settlement: Settlement = { handNo: s.handNo, pots: merged.filter((p) => p.amount > 0), deltas };
  s.lastResult = {
    handNo: s.handNo,
    pots: settlement.pots.map((p) => ({ amount: p.amount, winnerSeats: p.winnerSeats, handName: p.handName })),
    deltas: deltas.map((d) => ({ seat: d.seat, username: d.name, delta: d.delta })),
    showdown: showdown ? contenders.map((o) => ({ seat: o.seat, holeCards: o.hole!, handName: scores.get(o.seat)!.name })) : [],
  };
  s.phase = 'settled';
  s.toAct = null;
  s.currentBet = 0;
  s.pendingSettlement = settlement;
  // 离开的座位在结算后释放
  for (let i = 0; i < 9; i++) if (s.seats[i]?.status === 'left') s.seats[i] = null;
}

/** 取出并清除本次动作产生的结算（供房间运行时在同一事务中写入账号筹码）。 */
export function takeSettlement(s: PokerState): Settlement | null {
  const v = s.pendingSettlement ?? null;
  delete s.pendingSettlement;
  return v;
}

export function potsView(s: PokerState): { amount: number; eligibleSeats: number[] }[] {
  if (!handInProgress(s)) return [];
  const all = s.seats.filter(inHand);
  const active = all.filter((o) => o.status === 'active');
  const allins = all.filter((o) => o.status === 'allin');
  const levels = [...new Set(allins.map((o) => o.committed))].sort((a, b) => a - b);
  const pots: { amount: number; eligibleSeats: number[] }[] = [];
  const add = (amount: number, eligibleSeats: number[]) => {
    const last = pots[pots.length - 1];
    if (last && last.eligibleSeats.join() === eligibleSeats.join()) last.amount += amount;
    else if (amount > 0) pots.push({ amount, eligibleSeats });
  };
  let prev = 0;
  for (const lvl of levels) {
    let amount = 0;
    for (const o of all) amount += Math.max(0, Math.min(o.committed, lvl) - prev);
    const eligible = [...active, ...allins.filter((o) => o.committed >= lvl)].map((o) => o.seat).sort((a, b) => a - b);
    add(amount, eligible);
    prev = lvl;
  }
  let rest = 0;
  for (const o of all) rest += Math.max(0, o.committed - prev);
  add(rest, active.map((o) => o.seat));
  return pots.length ? pots : [{ amount: 0, eligibleSeats: [...active, ...allins].map((o) => o.seat) }];
}
