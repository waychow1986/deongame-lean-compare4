// 前后端共享的契约类型（技术方案“Interface 与契约”一节的代码形式）。

export type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'rook' | 'cannon' | 'pawn';
export type Side = 'red' | 'black';
export type GameKind = 'xiangqi' | 'poker';
export type RoomMode = 'pvp' | 'ai' | 'table';

export interface CurrentRoomRef {
  id: string;
  game: GameKind;
  mode: RoomMode;
  status: string;
}

export interface Me {
  id: number;
  username: string;
  xiangqiRating: number;
  chips: number;
  currentRoom: CurrentRoomRef | null;
  lastNotice: { kind: 'xiangqi_void_opponent_left'; roomId: string } | null;
}

export interface RoomSummary {
  id: string;
  game: GameKind;
  mode: RoomMode;
  ownerUsername: string;
  playerCount: number;
  capacity: 2 | 9;
  status: 'waiting' | 'playing';
}

export interface XiangqiBoardCell {
  pos: string;
  side: Side;
  hidden: boolean;
  type: PieceType | null;
  positionType: PieceType | null;
}

export type XiangqiOutcome = 'red_win' | 'black_win' | 'draw' | 'void';
export type XiangqiReason =
  | 'checkmate'
  | 'stalemate'
  | 'resign'
  | 'left'
  | 'repetition'
  | 'move_limit'
  | 'opponent_left';

export interface XiangqiResult {
  outcome: XiangqiOutcome;
  reason: XiangqiReason;
  ratingChanges: { red: number | null; black: number | null };
}

export interface XiangqiView {
  mySide: Side;
  players: { side: Side; username: string | null; isAi: boolean; connected: boolean }[];
  turn: Side;
  plyCount: number;
  inCheck: Side | null;
  board: XiangqiBoardCell[];
  captured: { side: Side; type: PieceType; wasHidden: boolean }[];
  lastMove: { from: string; to: string; side: Side; revealed: PieceType | null; captured: PieceType | null } | null;
  aiThinking: boolean;
  result: XiangqiResult | null;
}

export type PokerPhase = 'idle' | 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | 'settled';
export type SeatStatus = 'waiting' | 'active' | 'folded' | 'allin' | 'left';
export type HandName =
  | 'royal_flush'
  | 'straight_flush'
  | 'four_of_a_kind'
  | 'full_house'
  | 'flush'
  | 'straight'
  | 'three_of_a_kind'
  | 'two_pair'
  | 'one_pair'
  | 'high_card';

export interface PokerOptions {
  canFold: boolean;
  canCheck: boolean;
  canCall: boolean;
  callAmount: number;
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;
  canAllIn: boolean;
}

export interface PokerSeatView {
  seat: number;
  username: string;
  isBot: boolean;
  isOwner: boolean;
  connected: boolean;
  chips: number;
  committedThisHand: number;
  betThisStreet: number;
  status: SeatStatus;
  holeCards: string[] | null;
}

export interface PokerLastResult {
  handNo: number;
  pots: { amount: number; winnerSeats: number[]; handName: HandName | null }[];
  deltas: { seat: number; username: string; delta: number }[];
  showdown: { seat: number; holeCards: string[]; handName: HandName }[];
}

export interface PokerView {
  handNo: number;
  phase: PokerPhase;
  dealerSeat: number | null;
  smallBlindSeat: number | null;
  bigBlindSeat: number | null;
  toActSeat: number | null;
  community: string[];
  currentBet: number;
  pots: { amount: number; eligibleSeats: number[] }[];
  handCap: number;
  smallBlind: number;
  bigBlind: number;
  seats: PokerSeatView[];
  myOptions: PokerOptions | null;
  botThinking: boolean;
  lastResult: PokerLastResult | null;
}

export interface RoomView {
  id: string;
  game: GameKind;
  mode: RoomMode;
  status: string;
  version: number;
  ownerUsername: string;
  me: { userId: number; seat: number | null };
  xiangqi?: XiangqiView;
  poker?: PokerView;
}

export interface ApiError {
  error: { code: string; message: string; field?: string; currentRoom?: { id: string; game: GameKind; mode: RoomMode } };
}

export const HAND_CAP = 1000;
export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const INITIAL_RATING = 1000;
export const INITIAL_CHIPS = 1000;
export const RATING_STEP = 10;
export const MOVE_LIMIT = 300;
