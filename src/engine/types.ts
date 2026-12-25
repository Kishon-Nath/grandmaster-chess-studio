export type Color = 'w' | 'b';

export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type PromotionPieceType = 'q' | 'r' | 'b' | 'n';

export type PieceSymbol =
  | 'P' | 'N' | 'B' | 'R' | 'Q' | 'K'
  | 'p' | 'n' | 'b' | 'r' | 'q' | 'k';

export type SquareName = string; // e.g. 'e4'

export interface Piece {
  type: PieceType;
  color: Color;
}

/**
 * Castling rights bitmask:
 * WK = 1 (White kingside)
 * WQ = 2 (White queenside)
 * BK = 4 (Black kingside)
 * BQ = 8 (Black queenside)
 */
export type CastlingRights = number;

export interface Move {
  from: number; // 0..63 (a1=0, h1=7, a8=56, h8=63)
  to: number;   // 0..63
  piece: PieceType;
  color: Color;
  captured?: PieceType;
  promotion?: PromotionPieceType;
  isEnPassant?: boolean;
  isCastle?: 'K' | 'Q';
  isDoublePush?: boolean;
  san?: string;
}

export interface MoveHistoryEntry {
  move: Move;
  san: string;
  fenBefore: string;
  fenAfter: string;
  hashAfter: bigint;
  capturedPiece?: Piece;
}

export interface UndoEntry {
  from88: number;
  to88: number;
  pieceCode: number;
  capturedCode: number;
  promotionCode: number;
  flags: number;
  prevCastling: CastlingRights;
  prevEnPassant: number; // 0..63 or -1
  prevHalfmove: number;
  prevFullmove: number;
  prevHash: bigint;
  prevWhiteKing88: number;
  prevBlackKing88: number;
}

export interface BoardState {
  /** 0x88 board array (length 128). Valid indices satisfy (sq & 0x88) === 0. */
  board: Int8Array;
  /** Active color to move. */
  turn: Color;
  /** Castling bitmask: WK=1, WQ=2, BK=4, BQ=8. */
  castling: CastlingRights;
  /** En passant target square in 0..63 notation, or -1 if none. */
  enPassant: number;
  /** Halfmove clock for 50-move draw rule. */
  halfmoveClock: number;
  /** Fullmove number (starts at 1, increments after Black moves). */
  fullmoveNumber: number;
  /** Cached 0x88 square of White king. */
  whiteKing88: number;
  /** Cached 0x88 square of Black king. */
  blackKing88: number;
  /** Current 64-bit Zobrist hash (BigInt). */
  hash: bigint;
  /** Zobrist hash history for threefold repetition detection (includes initial position). */
  positionHistory: bigint[];
  /** Undo stack for fast make/unmake. */
  undoStack: UndoEntry[];
}

export type GameStatusKind =
  | 'playing'
  | 'check'
  | 'checkmate'
  | 'stalemate'
  | 'draw_threefold'
  | 'draw_fifty_move'
  | 'draw_insufficient'
  | 'draw_agreement'
  | 'timeout_win'
  | 'draw_timeout_insufficient'
  | 'resignation';

export interface GameStatus {
  kind: GameStatusKind;
  isGameOver: boolean;
  isCheck: boolean;
  winner?: Color;
  reason?: string;
}

export type DifficultyLevel = 'beginner' | 'club' | 'advanced' | 'master';

export type GameMode = 'vs_ai' | 'local_2p' | 'ai_vs_ai';

export interface EvalInfo {
  bestMove: Move | null;
  scoreCp: number;         // From side-to-move or white perspective? Always normalized to WHITE's perspective in UI, side-to-move in search. Here EvalInfo uses White's perspective!
  mateIn: number | null;   // Positive = White mates in N, Negative = Black mates in N
  depth: number;
  nodes: number;
  nps: number;
  pvSan: string[];
  timeMs: number;
  fromBook: boolean;
  openingName?: string;
}

export interface FenValidationResult {
  valid: boolean;
  error?: string;
}
