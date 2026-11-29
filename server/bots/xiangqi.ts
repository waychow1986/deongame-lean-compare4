// 象棋电脑（TD-014）：只接收公开视图（暗子没有真实身份），做 2 层极小极大搜索。
import type { PieceType, Side } from '../../shared/types.js';
import { type PublicPiece, allLegalMoves, boardFromPublic, idxToPos, isInCheck, other, type Piece } from '../engine/xiangqi/index.js';
import { type RngState, nextFloat } from '../engine/rng.js';

const VALUE: Record<PieceType, number> = { king: 10000, rook: 90, cannon: 45, horse: 40, elephant: 20, advisor: 20, pawn: 10 };
const ALL: PieceType[] = ['rook', 'rook', 'horse', 'horse', 'elephant', 'elephant', 'advisor', 'advisor', 'cannon', 'cannon', 'pawn', 'pawn', 'pawn', 'pawn', 'pawn'];

export interface XiangqiPublicView {
  board: (PublicPiece | null)[];
  turn: Side;
  captured: { side: Side; type: PieceType }[];
}

function hiddenValue(view: XiangqiPublicView, side: Side): number {
  const known: PieceType[] = [];
  for (const p of view.board) if (p && p.side === side && !p.hidden && p.type !== 'king') known.push(p.type!);
  for (const c of view.captured) if (c.side === side) known.push(c.type);
  const remain = ALL.slice();
  for (const t of known) {
    const i = remain.indexOf(t);
    if (i >= 0) remain.splice(i, 1);
  }
  if (!remain.length) return 30;
  return remain.reduce((a, t) => a + VALUE[t], 0) / remain.length;
}

function evaluate(board: (Piece | null)[], hidden: Record<Side, number>, me: Side): number {
  let sc = 0;
  for (const p of board) {
    if (!p) continue;
    const v = p.hidden ? hidden[p.side] : VALUE[p.type];
    sc += p.side === me ? v : -v;
  }
  return sc;
}

function play(board: (Piece | null)[], from: number, to: number, hidden: Record<Side, number>): (Piece | null)[] {
  const nb = board.slice();
  const p = nb[from]!;
  // 走后暗子会翻开，但电脑不知道身份：保持“暗子估值”
  nb[to] = p;
  nb[from] = null;
  void hidden;
  return nb;
}

/** 选择一步合法着法；没有合法着法时返回 null。 */
export function chooseXiangqiMove(view: XiangqiPublicView, rng: RngState): { from: string; to: string } | null {
  const me = view.turn;
  const board = boardFromPublic(view.board);
  const hidden = { red: hiddenValue(view, 'red'), black: hiddenValue(view, 'black') };
  const moves = allLegalMoves(board, me);
  if (!moves.length) return null;
  let best = -Infinity;
  let bestMoves: [number, number][] = [];
  for (const [f, t] of moves) {
    const b1 = play(board, f, t, hidden);
    const replies = allLegalMoves(b1, other(me));
    let worst: number;
    if (!replies.length) worst = isInCheck(b1, other(me)) ? 100000 : 50000;
    else {
      worst = Infinity;
      for (const [f2, t2] of replies) {
        const v = evaluate(play(b1, f2, t2, hidden), hidden, me);
        if (v < worst) worst = v;
      }
    }
    if (worst > best + 1e-9) {
      best = worst;
      bestMoves = [[f, t]];
    } else if (Math.abs(worst - best) <= 1e-9) bestMoves.push([f, t]);
  }
  const [f, t] = bestMoves[Math.floor(nextFloat(rng) * bestMoves.length)];
  return { from: idxToPos(f), to: idxToPos(t) };
}
