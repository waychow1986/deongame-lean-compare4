// 房间运行时的内部类型与错误。
import type { GameKind, RoomMode, Side } from '../../shared/types.js';
import type { RngState } from '../engine/rng.js';
import type { XqState } from '../engine/xiangqi/index.js';
import type { PokerState } from '../engine/poker/index.js';

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export interface XqPlayer {
  userId: number | null; // 电脑为 null
  username: string | null;
  isAi: boolean;
}

export interface XqRoomState {
  kind: 'xiangqi';
  xq: XqState;
  players: Record<Side, XqPlayer | null>;
  ratingChanges: { red: number | null; black: number | null } | null;
  voidResult: boolean;
  startedAt: string | null;
  rng: RngState;
}

export interface PokerRoomState {
  kind: 'poker';
  pk: PokerState;
  rng: RngState;
}

export type RoomState = XqRoomState | PokerRoomState;

export interface Room {
  id: string;
  game: GameKind;
  mode: RoomMode;
  status: string;
  ownerUserId: number | null;
  ownerUsername: string;
  version: number;
  createdAt: number;
  state: RoomState;
  members: Map<number, number>; // userId → seat
  queue: Promise<unknown>;
  botTimer: NodeJS.Timeout | null;
}
