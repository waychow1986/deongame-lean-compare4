// 牌面编码与 7 选 5 牌型比较。
import type { HandName } from '../../../shared/types.js';

export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';

export function fullDeck(): string[] {
  const d: string[] = [];
  for (const r of RANKS) for (const s of SUITS) d.push(r + s);
  return d;
}

export const isCard = (c: string) => /^[2-9TJQKA][shdc]$/.test(c);
const rankOf = (c: string) => RANKS.indexOf(c[0]) + 2;

const CATEGORY: HandName[] = [
  'high_card', 'one_pair', 'two_pair', 'three_of_a_kind', 'straight', 'flush', 'full_house', 'four_of_a_kind', 'straight_flush', 'royal_flush',
];

/** 5 张牌的分值：[类别, 比较用点数...]，按字典序比较。 */
export function score5(cards: string[]): number[] {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 14 && ranks[1] === 5) straightHigh = 5; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  if (straightHigh && flush) return [straightHigh === 14 ? 9 : 8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...ranks];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...ranks];
}

export function compareScore(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** 从 5～7 张牌中取最好的 5 张。 */
export function bestHand(cards: string[]): { score: number[]; name: HandName } {
  let best: number[] | null = null;
  const n = cards.length;
  const pick = (start: number, chosen: string[]) => {
    if (chosen.length === 5) {
      const s = score5(chosen);
      if (!best || compareScore(s, best) > 0) best = s;
      return;
    }
    for (let i = start; i < n; i++) pick(i + 1, [...chosen, cards[i]]);
  };
  pick(0, []);
  const s = best as unknown as number[];
  return { score: s, name: CATEGORY[s[0]] };
}
