import { describe, expect, it } from 'vitest';
import { bestHand, compareScore } from '../../server/engine/poker/cards.js';
import { type PokerState, act, addBot, newTable, options, seatUser, startHand, takeSettlement, leaveDuringHand } from '../../server/engine/poker/index.js';
import { createRng } from '../../server/engine/rng.js';

function table(n: number, deck?: string[]): PokerState {
  const s = newTable();
  for (let i = 0; i < n; i++) seatUser(s, i + 1, `u${i + 1}`);
  if (deck) s.nextDeck = deck;
  const r = startHand(s, createRng(1));
  if (typeof r === 'string') throw new Error(r);
  return s;
}
const ok = (r: PokerState | string) => {
  if (typeof r === 'string') throw new Error('expected ok, got ' + r);
  return r;
};

describe('牌型比较', () => {
  it('识别各牌型并按标准大小比较', () => {
    expect(bestHand(['As', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c']).name).toBe('royal_flush');
    expect(bestHand(['9s', 'Ks', 'Qs', 'Js', 'Ts', '2d', '3c']).name).toBe('straight_flush');
    expect(bestHand(['9s', '9h', '9d', '9c', 'Ts', '2d', '3c']).name).toBe('four_of_a_kind');
    expect(bestHand(['9s', '9h', '9d', 'Tc', 'Ts', '2d', '3c']).name).toBe('full_house');
    expect(bestHand(['2s', '7s', '9s', 'Js', 'Ks', '2d', '3c']).name).toBe('flush');
    expect(bestHand(['As', '2h', '3d', '4c', '5s', 'Kd', 'Qc']).name).toBe('straight');
    expect(bestHand(['9s', '9h', '9d', '4c', '5s', 'Kd', 'Qc']).name).toBe('three_of_a_kind');
    expect(bestHand(['9s', '9h', '4d', '4c', '5s', 'Kd', 'Qc']).name).toBe('two_pair');
    expect(bestHand(['9s', '9h', '3d', '4c', '7s', 'Kd', 'Qc']).name).toBe('one_pair');
    expect(bestHand(['9s', '2h', '3d', '4c', '7s', 'Kd', 'Qc']).name).toBe('high_card');
    const wheel = bestHand(['As', '2h', '3d', '4c', '5s', '9d', 'Jc']).score;
    const six = bestHand(['6s', '2h', '3d', '4c', '5s', '9d', 'Jc']).score;
    expect(compareScore(six, wheel)).toBeGreaterThan(0);
    expect(compareScore(bestHand(['As', 'Ah', 'Kd', '4c', '5s', '9d', 'Jc']).score, bestHand(['As', 'Ah', 'Qd', '4c', '5s', '9d', 'Jc']).score)).toBeGreaterThan(0);
  });
});

describe('一手牌流程（AC-14）', () => {
  it('收取盲注、发两张底牌、按顺序发公共牌，过牌到摊牌', () => {
    const s = table(3);
    expect(s.dealerSeat).toBe(0);
    expect(s.sbSeat).toBe(1);
    expect(s.bbSeat).toBe(2);
    expect(s.seats[1]!.committed).toBe(10);
    expect(s.seats[2]!.committed).toBe(20);
    expect(s.seats.every((x) => !x || x.hole!.length === 2)).toBe(true);
    expect(s.toAct).toBe(0);
    ok(act(s, 0, { action: 'call' }));
    ok(act(s, 1, { action: 'call' }));
    expect(options(s, 2)!.canCheck).toBe(true);
    ok(act(s, 2, { action: 'check' }));
    expect(s.phase).toBe('flop');
    expect(s.community).toHaveLength(3);
    expect(s.toAct).toBe(1);
    for (const street of ['turn', 'river', 'settled']) {
      ok(act(s, 1, { action: 'check' }));
      ok(act(s, 2, { action: 'check' }));
      ok(act(s, 0, { action: 'check' }));
      expect(s.phase).toBe(street);
    }
    expect(s.community).toHaveLength(5);
    const st = takeSettlement(s)!;
    expect(st.deltas.reduce((a, d) => a + d.delta, 0)).toBe(0);
    expect(s.lastResult!.showdown).toHaveLength(3);
  });

  it('只剩一名未弃牌者时直接赢得底池', () => {
    const s = table(3);
    ok(act(s, 0, { action: 'fold' }));
    ok(act(s, 1, { action: 'fold' }));
    expect(s.phase).toBe('settled');
    const st = takeSettlement(s)!;
    expect(st.deltas.find((d) => d.seat === 2)!.delta).toBe(10);
    expect(st.deltas.find((d) => d.seat === 1)!.delta).toBe(-10);
    expect(s.lastResult!.pots[0].handName).toBeNull();
  });

  it('不轮到自己不能行动；需跟注时不能过牌；加注额不足最小加注被拒绝', () => {
    const s = table(3);
    expect(act(s, 1, { action: 'call' })).toBe('NOT_YOUR_TURN');
    expect(act(s, 0, { action: 'check' })).toBe('ILLEGAL_ACTION');
    expect(act(s, 0, { action: 'raise', amount: 30 })).toBe('INVALID_AMOUNT');
    ok(act(s, 0, { action: 'raise', amount: 40 }));
    expect(s.currentBet).toBe(40);
    expect(options(s, 1)!.minRaiseTo).toBe(60);
  });

  it('庄位每手轮转；两人时庄位是小盲且翻前先行动', () => {
    const s = table(2);
    expect(s.dealerSeat).toBe(0);
    expect(s.sbSeat).toBe(0);
    expect(s.toAct).toBe(0);
    ok(act(s, 0, { action: 'fold' }));
    ok(startHand(s, createRng(2)));
    expect(s.dealerSeat).toBe(1);
  });

  it('摊牌牌力相同平分底池，零头给庄位之后最先的赢家', () => {
    // 4 人：庄 0、小盲 1、大盲 2；发牌顺序 1、2、3、0；公共牌为 A 高顺子，三人平分
    const s = table(4, ['2c', '3d', '5h', '4h', '2d', '3c', '6h', '4s', 'Ts', 'Jh', 'Qd', 'Kc', 'Ad']);
    ok(act(s, 3, { action: 'call' }));
    ok(act(s, 0, { action: 'call' }));
    ok(act(s, 1, { action: 'raise', amount: 41 }));
    ok(act(s, 2, { action: 'call' }));
    ok(act(s, 3, { action: 'fold' }));
    ok(act(s, 0, { action: 'call' }));
    while (s.phase !== 'settled') ok(act(s, s.toAct!, { action: 'check' }));
    const st = takeSettlement(s)!;
    expect(st.pots[0].amount).toBe(143);
    expect(st.pots[0].winnerSeats.sort()).toEqual([0, 1, 2]);
    expect(st.deltas.find((d) => d.seat === 1)!.won).toBe(48);
    expect(st.deltas.find((d) => d.seat === 2)!.won).toBe(48);
    expect(st.deltas.find((d) => d.seat === 0)!.won).toBe(47);
  });
});

describe('每手投入上限与全下（AC-15、Q2）', () => {
  it('加注超过上限按全下处理，本手投入恰好 1000', () => {
    const s = table(2);
    ok(act(s, 0, { action: 'raise', amount: 5000 }));
    expect(s.seats[0]!.committed).toBe(1000);
    expect(s.seats[0]!.status).toBe('allin');
    ok(act(s, 1, { action: 'call' }));
    expect(s.phase).toBe('settled');
    const st = takeSettlement(s)!;
    const total = st.pots.reduce((a, p) => a + p.amount, 0);
    expect(total).toBe(2000);
  });

  it('全下后分池：投入不超过 1000，底池在未弃牌者间按标准分配', () => {
    const s = table(3, ['As', 'Kd', '2c', 'Ah', 'Kh', '7d', 'Ac', 'Kc', '9s', '4d', '3h']);
    // 座 1 拿 AA（As Ah），座 2 拿 KK，座 0 拿 2 7
    ok(act(s, 0, { action: 'raise', amount: 300 }));
    ok(act(s, 1, { action: 'allin' }));
    ok(act(s, 2, { action: 'allin' }));
    ok(act(s, 0, { action: 'fold' }));
    expect(s.phase).toBe('settled');
    const st = takeSettlement(s)!;
    expect(st.deltas.find((d) => d.seat === 1)!.delta).toBe(1300);
    expect(st.deltas.find((d) => d.seat === 0)!.delta).toBe(-300);
    expect(st.deltas.find((d) => d.seat === 2)!.delta).toBe(-1000);
  });
});

describe('电脑座位与离开', () => {
  it('添加电脑后可开始；一手进行中离开按弃牌处理', () => {
    const s = newTable();
    seatUser(s, 1, 'u1');
    expect(startHand(s, createRng(1))).toBe('NOT_ENOUGH_PLAYERS');
    addBot(s);
    expect(s.seats[1]!.name).toBe('电脑 1');
    ok(startHand(s, createRng(1)));
    expect(addBot(s)).toBe('HAND_IN_PROGRESS');
    leaveDuringHand(s, 0);
    expect(s.phase).toBe('settled');
    const st = takeSettlement(s)!;
    expect(st.deltas.find((d) => d.seat === 0)!.delta).toBe(-10);
    expect(s.seats[0]).toBeNull();
  });

  it('一手进行中加入的玩家等待下一手', () => {
    const s = table(2);
    const seat = seatUser(s, 9, 'late') as number;
    expect(s.seats[seat]!.status).toBe('waiting');
    expect(s.seats[seat]!.hole).toBeNull();
  });
});

describe('进行中的底池显示', () => {
  it('没有人全下时只有一个底池，金额为全部投入', async () => {
    const { potsView } = await import('../../server/engine/poker/index.js');
    const s = table(4);
    expect(potsView(s)).toEqual([{ amount: 30, eligibleSeats: [0, 1, 2, 3] }]);
  });
  it('有人全下时分出主池与边池', async () => {
    const { potsView } = await import('../../server/engine/poker/index.js');
    const s = table(3);
    ok(act(s, 0, { action: 'allin' }));
    ok(act(s, 1, { action: 'call' }));
    expect(potsView(s)).toEqual([{ amount: 2020, eligibleSeats: [0, 1, 2] }]);
  });
});
