import { describe, expect, it } from 'vitest';
import { chooseXiangqiMove } from '../../server/bots/xiangqi.js';
import { choosePokerAction } from '../../server/bots/poker.js';
import { applyMove, newGame, publicBoard, resign } from '../../server/engine/xiangqi/index.js';
import { act, newTable, options, seatUser, addBot, startHand, handInProgress } from '../../server/engine/poker/index.js';
import { createRng } from '../../server/engine/rng.js';

describe('象棋电脑（AC-11）', () => {
  it('只用公开视图也能一直走合法着法直到对局结束', () => {
    let s = newGame(createRng(11));
    const rng = createRng(12);
    let guard = 0;
    while (!s.result && guard++ < 400) {
      const mv = chooseXiangqiMove({ board: publicBoard(s), turn: s.turn, captured: s.captured }, rng);
      expect(mv).not.toBeNull();
      const n = applyMove(s, s.turn, mv!.from, mv!.to);
      expect(typeof n).toBe('object');
      s = n as typeof s;
    }
    if (!s.result) s = resign(s, 'red') as typeof s;
    expect(s.result).not.toBeNull();
  });

  it('公开视图中暗子没有真实身份', () => {
    const s = newGame(createRng(13));
    expect(publicBoard(s).filter((p) => p && p.hidden).every((p) => p!.type === null)).toBe(true);
  });
});

describe('扑克电脑', () => {
  it('只选当前允许的动作，可以把一手牌打完', () => {
    const s = newTable();
    seatUser(s, 1, 'u1');
    addBot(s);
    addBot(s);
    startHand(s, createRng(5));
    const rng = createRng(6);
    let guard = 0;
    while (handInProgress(s) && guard++ < 100) {
      const seat = s.toAct!;
      const a = choosePokerAction(s.seats[seat]!.hole!, s.community, options(s, seat)!, rng);
      expect(typeof act(s, seat, a)).toBe('object');
    }
    expect(s.phase).toBe('settled');
  });
});
