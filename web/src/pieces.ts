import type { PieceType, Side } from '../../shared/types';

const RED: Record<PieceType, string> = { king: '帅', advisor: '仕', elephant: '相', horse: '马', rook: '车', cannon: '炮', pawn: '兵' };
const BLACK: Record<PieceType, string> = { king: '将', advisor: '士', elephant: '象', horse: '马', rook: '车', cannon: '炮', pawn: '卒' };

export const glyph = (side: Side, t: PieceType) => (side === 'red' ? RED[t] : BLACK[t]);
export const pieceName = (side: Side, t: PieceType) => (side === 'red' ? '红' : '黑') + glyph(side, t);
export const sideName = (s: Side) => (s === 'red' ? '红方' : '黑方');

const SUIT: Record<string, [string, string]> = { s: ['黑桃', '♠'], h: ['红桃', '♥'], d: ['方块', '♦'], c: ['梅花', '♣'] };
export const rankText = (r: string) => (r === 'T' ? '10' : r);
export const cardName = (c: string) => SUIT[c[1]][0] + rankText(c[0]);
export const suitGlyph = (c: string) => SUIT[c[1]][1];
export const isRedSuit = (c: string) => c[1] === 'h' || c[1] === 'd';

export const HAND_NAMES: Record<string, string> = {
  royal_flush: '皇家同花顺', straight_flush: '同花顺', four_of_a_kind: '四条', full_house: '葫芦', flush: '同花',
  straight: '顺子', three_of_a_kind: '三条', two_pair: '两对', one_pair: '一对', high_card: '高牌',
};
