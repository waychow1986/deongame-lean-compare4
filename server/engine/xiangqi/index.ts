// 揭棋规则引擎：纯函数，无 I/O。
import type { PieceType, Side, XiangqiBoardCell, XiangqiOutcome, XiangqiReason } from '../../../shared/types.js';
import { MOVE_LIMIT } from '../../../shared/types.js';
import { type RngState, shuffle } from '../rng.js';

export interface Piece {
  side: Side;
  type: PieceType; // 真实身份
  hidden: boolean;
  originType: PieceType; // 所在开局点位的位置身份（暗子按它走）
}

export interface CapturedPiece {
  side: Side;
  type: PieceType;
  wasHidden: boolean;
}

export interface LastMove {
  from: string;
  to: string;
  side: Side;
  revealed: PieceType | null;
  captured: PieceType | null;
}

export interface XqState {
  board: (Piece | null)[]; // 90 个点位，索引 = 列 + 行 * 9
  turn: Side;
  plyCount: number;
  positions: Record<string, number>;
  captured: CapturedPiece[];
  lastMove: LastMove | null;
  result: { outcome: XiangqiOutcome; reason: XiangqiReason } | null;
}

const COLS = 'abcdefghi';

export function idx(col: number, row: number): number {
  return col + row * 9;
}

export function posToIdx(pos: string): number {
  if (!/^[a-i][0-9]$/.test(pos)) return -1;
  return idx(COLS.indexOf(pos[0]), Number(pos[1]));
}

export function idxToPos(i: number): string {
  return COLS[i % 9] + String(Math.floor(i / 9));
}

export const other = (s: Side): Side => (s === 'red' ? 'black' : 'red');

// 红方开局点位（行 0～3）；黑方镜像到行 9～6。
const RED_START: [string, PieceType][] = [
  ['a0', 'rook'], ['b0', 'horse'], ['c0', 'elephant'], ['d0', 'advisor'], ['f0', 'advisor'],
  ['g0', 'elephant'], ['h0', 'horse'], ['i0', 'rook'], ['b2', 'cannon'], ['h2', 'cannon'],
  ['a3', 'pawn'], ['c3', 'pawn'], ['e3', 'pawn'], ['g3', 'pawn'], ['i3', 'pawn'],
];

function mirror(pos: string): string {
  return pos[0] + String(9 - Number(pos[1]));
}

/** 返回某方的开局点位与位置身份（不含将帅）。 */
export function startSquares(side: Side): [string, PieceType][] {
  return side === 'red' ? RED_START : RED_START.map(([p, t]) => [mirror(p), t]);
}

/** 某点位对某方来说的位置身份（不是开局点位时返回 null）。 */
export function originTypeAt(side: Side, pos: string): PieceType | null {
  const f = startSquares(side).find(([p]) => p === pos);
  return f ? f[1] : null;
}

export function emptyState(): XqState {
  return { board: new Array(90).fill(null), turn: 'red', plyCount: 0, positions: {}, captured: [], lastMove: null, result: null };
}

export function newGame(rng: RngState): XqState {
  const s = emptyState();
  for (const side of ['red', 'black'] as Side[]) {
    const squares = startSquares(side);
    const identities = shuffle(rng, squares.map(([, t]) => t));
    squares.forEach(([pos, originType], k) => {
      s.board[posToIdx(pos)] = { side, type: identities[k], hidden: true, originType };
    });
    const kingPos = side === 'red' ? 'e0' : 'e9';
    s.board[posToIdx(kingPos)] = { side, type: 'king', hidden: false, originType: 'king' };
  }
  s.positions[positionKey(s)] = 1;
  return s;
}

export function positionKey(s: XqState): string {
  let k = s.turn[0];
  for (const p of s.board) {
    if (!p) k += '.';
    else k += (p.side === 'red' ? 'R' : 'B') + (p.hidden ? 'h' : p.type[0] + p.type[1]);
  }
  return k;
}

const inPalace = (side: Side, col: number, row: number) =>
  col >= 3 && col <= 5 && (side === 'red' ? row <= 2 : row >= 7);
const ownHalf = (side: Side, row: number) => (side === 'red' ? row <= 4 : row >= 5);
const onBoard = (c: number, r: number) => c >= 0 && c < 9 && r >= 0 && r < 10;

/** 伪合法着法（不检查走后被将军与照面）：暗子按位置身份且受河界/九宫限制；明子按真实身份，象/士不受限制。 */
export function pseudoMoves(board: (Piece | null)[], from: number): number[] {
  const p = board[from];
  if (!p) return [];
  const col = from % 9;
  const row = Math.floor(from / 9);
  const t = p.hidden ? p.originType : p.type;
  const res: number[] = [];
  const canLand = (c: number, r: number) => {
    const q = board[idx(c, r)];
    return !q || q.side !== p.side;
  };
  const push = (c: number, r: number) => {
    if (onBoard(c, r) && canLand(c, r)) res.push(idx(c, r));
  };
  const fwd = p.side === 'red' ? 1 : -1;
  switch (t) {
    case 'king':
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const c = col + dc, r = row + dr;
        if (onBoard(c, r) && inPalace(p.side, c, r)) push(c, r);
      }
      break;
    case 'advisor':
      for (const [dc, dr] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const c = col + dc, r = row + dr;
        if (!onBoard(c, r)) continue;
        if (p.hidden && !inPalace(p.side, c, r)) continue;
        push(c, r);
      }
      break;
    case 'elephant':
      for (const [dc, dr] of [[2, 2], [2, -2], [-2, 2], [-2, -2]]) {
        const c = col + dc, r = row + dr;
        if (!onBoard(c, r)) continue;
        if (board[idx(col + dc / 2, row + dr / 2)]) continue; // 塞象眼
        if (p.hidden && !ownHalf(p.side, r)) continue;
        push(c, r);
      }
      break;
    case 'horse':
      for (const [dc, dr, lc, lr] of [
        [1, 2, 0, 1], [-1, 2, 0, 1], [1, -2, 0, -1], [-1, -2, 0, -1],
        [2, 1, 1, 0], [2, -1, 1, 0], [-2, 1, -1, 0], [-2, -1, -1, 0],
      ]) {
        const c = col + dc, r = row + dr;
        if (!onBoard(c, r)) continue;
        if (board[idx(col + lc, row + lr)]) continue; // 蹩马腿
        push(c, r);
      }
      break;
    case 'rook':
    case 'cannon':
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let c = col + dc, r = row + dr;
        let screened = false;
        while (onBoard(c, r)) {
          const q = board[idx(c, r)];
          if (t === 'rook') {
            if (!q) res.push(idx(c, r));
            else {
              if (q.side !== p.side) res.push(idx(c, r));
              break;
            }
          } else if (!screened) {
            if (!q) res.push(idx(c, r));
            else screened = true;
          } else if (q) {
            if (q.side !== p.side) res.push(idx(c, r));
            break;
          }
          c += dc;
          r += dr;
        }
      }
      break;
    case 'pawn': {
      push(col, row + fwd);
      if (!ownHalf(p.side, row)) {
        push(col + 1, row);
        push(col - 1, row);
      }
      break;
    }
  }
  return res;
}

function findKing(board: (Piece | null)[], side: Side): number {
  return board.findIndex((p) => p !== null && p.side === side && p.type === 'king');
}

function kingsFacing(board: (Piece | null)[]): boolean {
  const r = findKing(board, 'red');
  const b = findKing(board, 'black');
  if (r < 0 || b < 0 || r % 9 !== b % 9) return false;
  for (let i = r + 9; i < b; i += 9) if (board[i]) return false;
  return true;
}

export function isInCheck(board: (Piece | null)[], side: Side): boolean {
  const k = findKing(board, side);
  if (k < 0) return true;
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p && p.side !== side && pseudoMoves(board, i).includes(k)) return true;
  }
  return kingsFacing(board);
}

function applyBoard(board: (Piece | null)[], from: number, to: number): (Piece | null)[] {
  const nb = board.slice();
  nb[to] = nb[from];
  nb[from] = null;
  return nb;
}

/** 合法着法：伪合法且走后本方不被将军、将帅不照面。 */
export function legalMovesFrom(board: (Piece | null)[], from: number): number[] {
  const p = board[from];
  if (!p) return [];
  return pseudoMoves(board, from).filter((to) => !isInCheck(applyBoard(board, from, to), p.side));
}

export function allLegalMoves(board: (Piece | null)[], side: Side): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p && p.side === side) for (const to of legalMovesFrom(board, i)) out.push([i, to]);
  }
  return out;
}

export type MoveError = 'GAME_NOT_ACTIVE' | 'NOT_YOUR_TURN' | 'ILLEGAL_MOVE';

/** 执行一步走子（不修改入参）。返回新状态或错误码。 */
export function applyMove(s: XqState, side: Side, fromPos: string, toPos: string): XqState | MoveError {
  if (s.result) return 'GAME_NOT_ACTIVE';
  if (s.turn !== side) return 'NOT_YOUR_TURN';
  const from = posToIdx(fromPos);
  const to = posToIdx(toPos);
  if (from < 0 || to < 0) return 'ILLEGAL_MOVE';
  const p = s.board[from];
  if (!p || p.side !== side) return 'ILLEGAL_MOVE';
  if (!legalMovesFrom(s.board, from).includes(to)) return 'ILLEGAL_MOVE';
  const target = s.board[to];
  const board = applyBoard(s.board, from, to);
  const wasHidden = p.hidden;
  board[to] = { ...p, hidden: false };
  const captured = s.captured.slice();
  if (target) captured.push({ side: target.side, type: target.type, wasHidden: target.hidden });
  const ns: XqState = {
    board,
    turn: other(side),
    plyCount: s.plyCount + 1,
    positions: { ...s.positions },
    captured,
    lastMove: { from: fromPos, to: toPos, side, revealed: wasHidden ? p.type : null, captured: target ? target.type : null },
    result: null,
  };
  const key = positionKey(ns);
  ns.positions[key] = (ns.positions[key] ?? 0) + 1;
  const winner: XiangqiOutcome = side === 'red' ? 'red_win' : 'black_win';
  if (allLegalMoves(board, ns.turn).length === 0) {
    ns.result = { outcome: winner, reason: isInCheck(board, ns.turn) ? 'checkmate' : 'stalemate' };
  } else if (ns.positions[key] >= 3) {
    ns.result = { outcome: 'draw', reason: 'repetition' };
  } else if (ns.plyCount >= MOVE_LIMIT) {
    ns.result = { outcome: 'draw', reason: 'move_limit' };
  }
  return ns;
}

export function resign(s: XqState, side: Side, reason: 'resign' | 'left' = 'resign'): XqState | MoveError {
  if (s.result) return 'GAME_NOT_ACTIVE';
  return { ...s, result: { outcome: side === 'red' ? 'black_win' : 'red_win', reason } };
}

/** 视角投影：暗子不给出真实身份（对双方相同）。 */
export function projectBoard(s: XqState): XiangqiBoardCell[] {
  const cells: XiangqiBoardCell[] = [];
  s.board.forEach((p, i) => {
    if (!p) return;
    cells.push({
      pos: idxToPos(i),
      side: p.side,
      hidden: p.hidden,
      type: p.hidden ? null : p.type,
      positionType: p.hidden ? p.originType : null,
    });
  });
  return cells;
}

/** 公开视图下的“棋盘”：暗子的真实身份被抹掉（电脑只能用它，TD-011）。 */
export interface PublicPiece {
  side: Side;
  hidden: boolean;
  type: PieceType | null;
  originType: PieceType;
}

export function publicBoard(s: XqState): (PublicPiece | null)[] {
  return s.board.map((p) => (p ? { side: p.side, hidden: p.hidden, type: p.hidden ? null : p.type, originType: p.originType } : null));
}

/** 从公开棋盘构造一个可供走法生成的棋盘（暗子的 type 用 originType 占位，走法生成不读暗子的 type）。 */
export function boardFromPublic(pb: (PublicPiece | null)[]): (Piece | null)[] {
  return pb.map((p) => (p ? { side: p.side, hidden: p.hidden, type: p.type ?? p.originType, originType: p.originType } : null));
}

export function inCheckSide(s: XqState): Side | null {
  if (s.result) return null;
  return isInCheck(s.board, s.turn) ? s.turn : null;
}
