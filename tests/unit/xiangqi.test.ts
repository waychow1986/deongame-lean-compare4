import { describe, expect, it } from 'vitest';
import {
  type Piece, type XqState, allLegalMoves, applyMove, emptyState, newGame, posToIdx, projectBoard,
  originTypeAt, positionKey, legalMovesFrom, resign,
} from '../../server/engine/xiangqi/index.js';
import { createRng } from '../../server/engine/rng.js';
import type { PieceType, Side } from '../../shared/types.js';

function place(s: XqState, pos: string, side: Side, type: PieceType, hidden = false) {
  const origin = hidden ? originTypeAt(side, pos) : type;
  if (hidden && !origin) throw new Error('hidden piece must be on start square');
  s.board[posToIdx(pos)] = { side, type, hidden, originType: origin ?? type } as Piece;
}

function setup(pieces: [string, Side, PieceType, boolean?][], turn: Side = 'red'): XqState {
  const s = emptyState();
  for (const [p, side, t, h] of pieces) place(s, p, side, t, h ?? false);
  s.turn = turn;
  s.positions[positionKey(s)] = 1;
  return s;
}

const ok = (r: XqState | string): XqState => {
  if (typeof r === 'string') throw new Error('expected move to succeed, got ' + r);
  return r;
};

describe('开局（AC-5）', () => {
  it('将帅明子在原位，其余 30 枚为暗子位于开局点位，且每方只有本方棋子', () => {
    const s = newGame(createRng(1));
    const cells = projectBoard(s);
    expect(cells).toHaveLength(32);
    expect(cells.find((c) => c.pos === 'e0')).toMatchObject({ side: 'red', hidden: false, type: 'king' });
    expect(cells.find((c) => c.pos === 'e9')).toMatchObject({ side: 'black', hidden: false, type: 'king' });
    const hidden = cells.filter((c) => c.hidden);
    expect(hidden).toHaveLength(30);
    for (const c of hidden) {
      expect(c.type).toBeNull();
      expect(c.positionType).toBe(originTypeAt(c.side, c.pos));
    }
    const redTypes = s.board.filter((p) => p && p.side === 'red' && p.type !== 'king').map((p) => p!.type).sort();
    expect(redTypes).toEqual(['advisor', 'advisor', 'cannon', 'cannon', 'elephant', 'elephant', 'horse', 'horse', 'pawn', 'pawn', 'pawn', 'pawn', 'pawn', 'rook', 'rook']);
  });

  it('10 局的暗子排布不完全相同', () => {
    const keys = new Set<string>();
    for (let i = 0; i < 10; i++) {
      const s = newGame(createRng(1000 + i));
      keys.add(s.board.map((p) => (p ? p.type : '.')).join(','));
    }
    expect(keys.size).toBeGreaterThan(1);
  });
});

describe('暗子按位置身份走（AC-6）', () => {
  it('马位暗子只能走马步且受蹩马腿限制', () => {
    const s = newGame(createRng(3));
    const fromB0 = legalMovesFrom(s.board, posToIdx('b0')).sort();
    expect(fromB0).toEqual([posToIdx('a2'), posToIdx('c2')].sort());
    expect(applyMove(s, 'red', 'b0', 'b1')).toBe('ILLEGAL_MOVE');
    // 蹩马腿：b1 有子时 b0 不能走 a2/c2
    const t = setup([['e0', 'red', 'king'], ['e9', 'black', 'king'], ['b0', 'red', 'rook', true], ['b1', 'red', 'pawn']]);
    expect(applyMove(t, 'red', 'b0', 'c2')).toBe('ILLEGAL_MOVE');
  });

  it('炮位暗子按炮走：直走不吃子、隔子吃子', () => {
    const s = newGame(createRng(4));
    expect(typeof applyMove(s, 'red', 'b2', 'b9')).toBe('object'); // 隔 b7 吃 b9
    expect(applyMove(s, 'red', 'b2', 'b7')).toBe('ILLEGAL_MOVE'); // 不能直接吃
    expect(typeof applyMove(s, 'red', 'b2', 'e2')).toBe('object');
    expect(applyMove(s, 'red', 'b2', 'c3')).toBe('ILLEGAL_MOVE');
  });

  it('兵位暗子只能向前一格；相位暗子不能过河；仕位暗子不出九宫', () => {
    const s = setup([
      ['e0', 'red', 'king'], ['f9', 'black', 'king'],
      ['c3', 'red', 'rook', true], ['c0', 'red', 'rook', true], ['d0', 'red', 'rook', true],
    ]);
    expect(legalMovesFrom(s.board, posToIdx('c3'))).toEqual([posToIdx('c4')]);
    expect(legalMovesFrom(s.board, posToIdx('c0')).sort()).toEqual([posToIdx('a2'), posToIdx('e2')].sort());
    expect(legalMovesFrom(s.board, posToIdx('d0'))).toEqual([posToIdx('e1')]);
  });
});

describe('翻开与之后的走法（AC-7）', () => {
  it('走完即翻开，之后按真实身份走；符合原位置身份但不符合真实身份的走法被拒绝', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['b2', 'red', 'horse', true], ['h2', 'red', 'rook', true]], 'red');
    const a = ok(applyMove(s, 'red', 'b2', 'b4'));
    const cell = projectBoard(a).find((c) => c.pos === 'b4')!;
    expect(cell).toMatchObject({ hidden: false, type: 'horse' });
    expect(a.lastMove).toMatchObject({ revealed: 'horse' });
    expect(projectBoard(a).find((c) => c.pos === 'h2')).toMatchObject({ hidden: true, type: null });
    const b = ok(applyMove(a, 'black', 'f9', 'f8'));
    expect(applyMove(b, 'red', 'b4', 'b6')).toBe('ILLEGAL_MOVE'); // 炮的直走，不再允许
    expect(typeof applyMove(b, 'red', 'b4', 'c6')).toBe('object');
  });

  it('炮位翻成车后直走两格不吃子按车允许', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['b2', 'red', 'rook', true]]);
    const a = ok(applyMove(s, 'red', 'b2', 'b3'));
    const b = ok(applyMove(a, 'black', 'f9', 'f8'));
    expect(typeof applyMove(b, 'red', 'b3', 'b8')).toBe('object');
  });
});

describe('翻开后的象士可过河（AC-8）', () => {
  it('翻开为相的棋子可走到河对面，仍塞象眼；翻开为仕的棋子可出九宫斜走一格', () => {
    let s = setup([['e0', 'red', 'king'], ['d9', 'black', 'king'], ['a3', 'red', 'elephant', true], ['c3', 'red', 'advisor', true]]);
    s = ok(applyMove(s, 'red', 'a3', 'a4'));
    s = ok(applyMove(s, 'black', 'd9', 'd8'));
    s = ok(applyMove(s, 'red', 'a4', 'c6')); // 相过河
    s = ok(applyMove(s, 'black', 'd8', 'd9'));
    s = ok(applyMove(s, 'red', 'c3', 'c4')); // 兵位暗子按兵走一格，翻开为仕
    s = ok(applyMove(s, 'black', 'd9', 'd8'));
    s = ok(applyMove(s, 'red', 'c4', 'b5')); // 仕出九宫并过河
    s = ok(applyMove(s, 'black', 'd8', 'd9'));
    expect(legalMovesFrom(s.board, posToIdx('c6')).sort()).toEqual([posToIdx('a8'), posToIdx('e4'), posToIdx('e8')].sort());
    s.board[posToIdx('d7')] = { side: 'black', type: 'pawn', hidden: false, originType: 'pawn' };
    expect(applyMove(s, 'red', 'c6', 'e8')).toBe('ILLEGAL_MOVE'); // 塞象眼
    expect(applyMove(s, 'red', 'c6', 'c8')).toBe('ILLEGAL_MOVE');
    expect(applyMove(s, 'red', 'b5', 'b6')).toBe('ILLEGAL_MOVE');
  });
});

describe('结束判定（AC-9）', () => {
  it('将死判胜', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['b8', 'red', 'rook'], ['a0', 'red', 'rook']]);
    const a = ok(applyMove(s, 'red', 'a0', 'a9'));
    expect(a.result).toEqual({ outcome: 'red_win', reason: 'checkmate' });
  });

  it('困毙：黑方无合法着法且未被将军，判红方胜', () => {
    const s = setup([['d0', 'red', 'king'], ['f9', 'black', 'king'], ['e5', 'red', 'rook'], ['a8', 'red', 'rook'], ['i0', 'red', 'rook']]);
    const a = ok(applyMove(s, 'red', 'i0', 'i1'));
    expect(a.result).toEqual({ outcome: 'red_win', reason: 'stalemate' });
  });

  it('认输判对方胜', () => {
    const s = newGame(createRng(5));
    expect(resign(s, 'red')).toMatchObject({ result: { outcome: 'black_win', reason: 'resign' } });
  });

  it('同一局面第 3 次出现判和', () => {
    let s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['a0', 'red', 'rook'], ['i9', 'black', 'rook']]);
    for (let i = 0; i < 2; i++) {
      s = ok(applyMove(s, 'red', 'a0', 'a1'));
      s = ok(applyMove(s, 'black', 'i9', 'i8'));
      s = ok(applyMove(s, 'red', 'a1', 'a0'));
      if (i === 1) break;
      s = ok(applyMove(s, 'black', 'i8', 'i9'));
    }
    expect(s.result).toBeNull();
    s = ok(applyMove(s, 'black', 'i8', 'i9'));
    expect(s.result).toEqual({ outcome: 'draw', reason: 'repetition' });
  });

  it('走满 300 步判和', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['a0', 'red', 'rook'], ['i9', 'black', 'rook']]);
    s.plyCount = 299;
    const a = ok(applyMove(s, 'red', 'a0', 'a5'));
    expect(a.result).toEqual({ outcome: 'draw', reason: 'move_limit' });
  });

  it('走到第 299 步（未满 300）不判和', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['a0', 'red', 'rook'], ['i9', 'black', 'rook']]);
    s.plyCount = 298;
    const a = ok(applyMove(s, 'red', 'a0', 'a5'));
    expect(a.plyCount).toBe(299);
    expect(a.result).toBeNull();
  });

  it('第 300 步走出将死判胜，不判和', () => {
    const s = setup([['e0', 'red', 'king'], ['f9', 'black', 'king'], ['b8', 'red', 'rook'], ['a0', 'red', 'rook']]);
    s.plyCount = 299;
    const a = ok(applyMove(s, 'red', 'a0', 'a9'));
    expect(a.plyCount).toBe(300);
    expect(a.result).toEqual({ outcome: 'red_win', reason: 'checkmate' });
  });

  it('第 300 步走成困毙判胜，不判和', () => {
    const s = setup([['d0', 'red', 'king'], ['f9', 'black', 'king'], ['e5', 'red', 'rook'], ['a8', 'red', 'rook'], ['i0', 'red', 'rook']]);
    s.plyCount = 299;
    const a = ok(applyMove(s, 'red', 'i0', 'i1'));
    expect(a.result).toEqual({ outcome: 'red_win', reason: 'stalemate' });
  });

  it('帅/将站在九宫边上，走出九宫被拒绝（翻开后的仕相可过河，帅将不行）', () => {
    const s = setup([['f1', 'red', 'king'], ['d8', 'black', 'king'], ['a0', 'red', 'rook'], ['i9', 'black', 'rook']]);
    expect(applyMove(s, 'red', 'f1', 'g1')).toBe('ILLEGAL_MOVE');
    expect(legalMovesFrom(s.board, posToIdx('f1'))).not.toContain(posToIdx('g1'));
    const up = setup([['e2', 'red', 'king'], ['d8', 'black', 'king'], ['a0', 'red', 'rook']]);
    expect(applyMove(up, 'red', 'e2', 'e3')).toBe('ILLEGAL_MOVE');
    expect(ok(applyMove(up, 'red', 'e2', 'e1')).board[posToIdx('e1')]).toMatchObject({ type: 'king' });
    const b = setup([['f1', 'red', 'king'], ['d7', 'black', 'king'], ['a0', 'red', 'rook']], 'black');
    expect(applyMove(b, 'black', 'd7', 'd6')).toBe('ILLEGAL_MOVE');
    expect(applyMove(b, 'black', 'd7', 'c7')).toBe('ILLEGAL_MOVE');
    expect(ok(applyMove(b, 'black', 'd7', 'd8')).board[posToIdx('d8')]).toMatchObject({ type: 'king' });
  });

  it('不能走成将帅照面，也不能走后被将军', () => {
    const s = setup([['e0', 'red', 'king'], ['d9', 'black', 'king'], ['e5', 'red', 'rook']]);
    const moves = allLegalMoves(s.board, 'red').map(([f, t]) => `${f}-${t}`);
    expect(moves).not.toContain(`${posToIdx('e0')}-${posToIdx('d0')}`); // 照面
    expect(applyMove(s, 'red', 'e0', 'd0')).toBe('ILLEGAL_MOVE');
  });

  it('不轮到自己时走子被拒绝', () => {
    const s = newGame(createRng(6));
    expect(applyMove(s, 'black', 'b9', 'c7')).toBe('NOT_YOUR_TURN');
  });

  it('被吃暗子记录真实身份', () => {
    const s = newGame(createRng(7));
    const a = ok(applyMove(s, 'red', 'b2', 'b9'));
    expect(a.captured).toHaveLength(1);
    expect(a.captured[0].wasHidden).toBe(true);
    expect(a.captured[0].type).toBe(s.board[posToIdx('b9')]!.type);
  });
});
