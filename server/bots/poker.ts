// 扑克电脑（TD-015）：只看自己的底牌与公共牌，从当前允许的动作中做简单决策。
import type { PokerOptions } from '../../shared/types.js';
import { bestHand, RANKS } from '../engine/poker/cards.js';
import { type RngState, nextFloat } from '../engine/rng.js';
import type { PokerAction } from '../engine/poker/index.js';

export function choosePokerAction(hole: string[], community: string[], opt: PokerOptions, rng: RngState): PokerAction {
  let strength: number;
  if (community.length === 0) {
    const [a, b] = hole.map((c) => RANKS.indexOf(c[0]) + 2);
    strength = a === b ? 3 : Math.max(a, b) >= 12 || hole[0][1] === hole[1][1] ? 2 : 1;
  } else {
    const cat = bestHand([...hole, ...community]).score[0];
    strength = cat >= 3 ? 3 : cat >= 1 ? 2 : 1;
  }
  const r = nextFloat(rng);
  if (strength === 3 && opt.canRaise && r < 0.5) return { action: 'raise', amount: opt.minRaiseTo };
  if (opt.canCheck) return { action: 'check' };
  if (strength >= 2 || opt.callAmount <= 20 || r < 0.15) return opt.canCall ? { action: 'call' } : { action: 'fold' };
  return { action: 'fold' };
}
