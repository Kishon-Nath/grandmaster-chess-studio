import type { Color, PieceType, PromotionPieceType } from './types';

// Internal piece codes (0x88 board)
// Empty = 0
// White pieces: 1..6 (color bit 0)
// Black pieces: 9..14 (color bit 8)
export const EMPTY = 0;
export const COLOR_BIT = 8;

export const PT_NONE = 0;
export const PT_PAWN = 1;
export const PT_KNIGHT = 2;
export const PT_BISHOP = 3;
export const PT_ROOK = 4;
export const PT_QUEEN = 5;
export const PT_KING = 6;

export const WP = 1;
export const WN = 2;
export const WB = 3;
export const WR = 4;
export const WQ = 5;
export const WK_PIECE = 6;

export const BP = 9;
export const BN = 10;
export const BB = 11;
export const BR = 12;
export const BQ = 13;
export const BK_PIECE = 14;

// Castling rights bitmask
export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

// Move encoding flags
export const FLAG_NONE = 0;
export const FLAG_EP = 1;
export const FLAG_CASTLE_K = 2;
export const FLAG_CASTLE_Q = 4;
export const FLAG_DOUBLE_PUSH = 8;

// Standard FEN
export const STARTING_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

// Mate score constants
export const MATE_SCORE = 30000;
export const MATE_THRESHOLD = 29000;
export const INF_SCORE = 32000;

// 0x88 coordinate helpers
export function sq64To88(sq64: number): number {
  return ((sq64 & ~7) << 1) | (sq64 & 7);
}

export function sq88To64(sq88: number): number {
  return ((sq88 >> 1) & ~7) | (sq88 & 7);
}

export function isValid88(sq88: number): boolean {
  return (sq88 & 0x88) === 0;
}

export function rankOf88(sq88: number): number {
  return sq88 >> 4;
}

export function fileOf88(sq88: number): number {
  return sq88 & 7;
}

export function rankOf64(sq64: number): number {
  return sq64 >> 3;
}

export function fileOf64(sq64: number): number {
  return sq64 & 7;
}

export function makeSq88(rank: number, file: number): number {
  return (rank << 4) | file;
}

export function makeSq64(rank: number, file: number): number {
  return (rank << 3) | file;
}

export function pieceColorBit(code: number): number {
  return code & COLOR_BIT;
}

export function pieceTypeCode(code: number): number {
  return code & 7;
}

export function pieceColorFromCode(code: number): Color {
  return (code & COLOR_BIT) === 0 ? 'w' : 'b';
}

export function colorToBit(color: Color): number {
  return color === 'w' ? 0 : COLOR_BIT;
}

export function oppositeColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}

export function codeToPieceType(code: number): PieceType {
  switch (code & 7) {
    case PT_PAWN: return 'p';
    case PT_KNIGHT: return 'n';
    case PT_BISHOP: return 'b';
    case PT_ROOK: return 'r';
    case PT_QUEEN: return 'q';
    case PT_KING: return 'k';
    default: throw new Error(`Invalid piece code: ${code}`);
  }
}

export function pieceTypeToCode(type: PieceType, color: Color): number {
  const c = color === 'w' ? 0 : COLOR_BIT;
  switch (type) {
    case 'p': return c | PT_PAWN;
    case 'n': return c | PT_KNIGHT;
    case 'b': return c | PT_BISHOP;
    case 'r': return c | PT_ROOK;
    case 'q': return c | PT_QUEEN;
    case 'k': return c | PT_KING;
  }
}

export function promoTypeToCode(promo: PromotionPieceType | undefined): number {
  switch (promo) {
    case 'n': return PT_KNIGHT;
    case 'b': return PT_BISHOP;
    case 'r': return PT_ROOK;
    case 'q': return PT_QUEEN;
    default: return PT_NONE;
  }
}

export function promoCodeToType(code: number): PromotionPieceType | undefined {
  switch (code) {
    case PT_KNIGHT: return 'n';
    case PT_BISHOP: return 'b';
    case PT_ROOK: return 'r';
    case PT_QUEEN: return 'q';
    default: return undefined;
  }
}

export function squareName(sq64: number): string {
  return FILES[sq64 & 7] + RANKS[sq64 >> 3];
}

export function parseSquareName(name: string): number {
  if (name.length !== 2) return -1;
  const f = name.charCodeAt(0) - 97;
  const r = name.charCodeAt(1) - 49;
  if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
  return (r << 3) | f;
}

export const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'] as const;
export const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'] as const;

export const CODE_TO_FEN: Record<number, string> = {
  [WP]: 'P', [WN]: 'N', [WB]: 'B', [WR]: 'R', [WQ]: 'Q', [WK_PIECE]: 'K',
  [BP]: 'p', [BN]: 'n', [BB]: 'b', [BR]: 'r', [BQ]: 'q', [BK_PIECE]: 'k',
};

export const FEN_TO_CODE: Record<string, number> = {
  P: WP, N: WN, B: WB, R: WR, Q: WQ, K: WK_PIECE,
  p: BP, n: BN, b: BB, r: BR, q: BQ, k: BK_PIECE,
};

// 0x88 directional offsets
export const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33] as const;
export const BISHOP_OFFSETS = [-17, -15, 15, 17] as const;
export const ROOK_OFFSETS = [-16, -1, 1, 16] as const;
export const KING_OFFSETS = [-17, -16, -15, -1, 1, 15, 16, 17] as const;

// 0x88 key squares
export const SQ88_A1 = 0x00;
export const SQ88_B1 = 0x01;
export const SQ88_C1 = 0x02;
export const SQ88_D1 = 0x03;
export const SQ88_E1 = 0x04;
export const SQ88_F1 = 0x05;
export const SQ88_G1 = 0x06;
export const SQ88_H1 = 0x07;

export const SQ88_A8 = 0x70;
export const SQ88_B8 = 0x71;
export const SQ88_C8 = 0x72;
export const SQ88_D8 = 0x73;
export const SQ88_E8 = 0x74;
export const SQ88_F8 = 0x75;
export const SQ88_G8 = 0x76;
export const SQ88_H8 = 0x77;

// Castling rights mask update table (indexed by 0x88 square)
export const CASTLING_MASK = new Uint8Array(128);
CASTLING_MASK.fill(0x0f);
CASTLING_MASK[SQ88_A1] &= ~CASTLE_WQ;
CASTLING_MASK[SQ88_E1] &= ~(CASTLE_WK | CASTLE_WQ);
CASTLING_MASK[SQ88_H1] &= ~CASTLE_WK;
CASTLING_MASK[SQ88_A8] &= ~CASTLE_BQ;
CASTLING_MASK[SQ88_E8] &= ~(CASTLE_BK | CASTLE_BQ);
CASTLING_MASK[SQ88_H8] &= ~CASTLE_BK;

// Base material values (for MVV-LVA and reporting)
export const PIECE_VALUE: readonly number[] = [0, 100, 320, 330, 500, 900, 20000];

// Game phase weights for tapered PeSTO evaluation (sum = 24 at start)
export const PHASE_WEIGHT: readonly number[] = [0, 0, 1, 1, 2, 4, 0];
export const MAX_PHASE = 24;

// Tapered PeSTO values (Rofchade/PeSTO tuned)
// Indexed by pieceType (1..6), table order is White perspective from rank 8 down to rank 1
// (so index 0 = a8, index 7 = h8, ..., index 56 = a1, index 63 = h1)
export const MG_VALUE: readonly number[] = [0, 82, 337, 365, 477, 1025, 0];
export const EG_VALUE: readonly number[] = [0, 94, 281, 297, 512, 936, 0];

// Material values aligned with spec (used in eval combining material + PST)
export const SPEC_MG_VALUE: readonly number[] = [0, 100, 320, 330, 500, 900, 20000];
export const SPEC_EG_VALUE: readonly number[] = [0, 100, 310, 325, 500, 900, 20000];

const MG_PAWN_TABLE = [
   0,   0,   0,   0,   0,   0,   0,   0,
  98, 134,  61,  95,  68, 126,  34, -11,
  -6,   7,  26,  31,  65,  56,  25, -20,
 -14,  13,   6,  21,  23,  12,  17, -23,
 -27,  -2,  -5,  12,  17,   6,  10, -25,
 -26,  -4,  -4, -10,   3,   3,  33, -12,
 -35,  -1, -20, -23, -15,  24,  38, -22,
   0,   0,   0,   0,   0,   0,   0,   0,
];

const EG_PAWN_TABLE = [
   0,   0,   0,   0,   0,   0,   0,   0,
 178, 173, 158, 134, 147, 132, 165, 187,
  94, 100,  85,  67,  56,  53,  82,  84,
  32,  24,  13,   5,  -2,   4,  17,  17,
  13,   9,  -3,  -7,  -7,  -8,   3,  -1,
   4,   7,  -6,   1,   0,  -5,  -1,  -8,
  13,   8,   8,  10,  13,   0,   2,  -7,
   0,   0,   0,   0,   0,   0,   0,   0,
];

const MG_KNIGHT_TABLE = [
 -167, -89, -34, -49,  61, -97, -15,-107,
  -73, -41,  72,  36,  23,  62,   7, -17,
  -47,  60,  37,  65,  84, 129,  73,  44,
   -9,  17,  19,  53,  37,  69,  18,  22,
  -13,   4,  16,  13,  28,  19,  21,  -8,
  -23,  -9,  12,  10,  19,  17,  25, -16,
  -29, -53, -12,  -3,  -1,  18, -14, -19,
 -105, -21, -58, -33, -17, -28, -19, -23,
];

const EG_KNIGHT_TABLE = [
 -58, -38, -13, -28, -31, -27, -63, -99,
 -25,  -8, -25,  -2,  -9, -25, -24, -52,
 -24, -20,  10,   9,  -1,  -9, -19, -41,
 -17,   3,  22,  22,  22,  11,   8, -18,
 -18,  -6,  16,  25,  16,  17,   4, -18,
 -23,  -3,  -1,  15,  10,  -3, -20, -22,
 -42, -20, -10,  -5,  -2, -20, -23, -44,
 -29, -51, -23, -15, -22, -18, -50, -64,
];

const MG_BISHOP_TABLE = [
 -29,   4, -82, -37, -25, -42,   7,  -8,
 -26,  16, -18, -13,  30,  59,  18, -47,
 -16,  37,  43,  40,  35,  50,  37,  -2,
  -4,   5,  19,  50,  37,  37,   7,  -2,
  -6,  13,  13,  26,  34,  12,  10,   4,
   0,  15,  15,  15,  14,  27,  18,  10,
   4,  15,  16,   0,   7,  21,  33,   1,
 -33,  -3, -14, -21, -13, -12, -39, -21,
];

const EG_BISHOP_TABLE = [
 -14, -21, -11,  -8,  -7,  -9, -17, -24,
  -8,  -4,   7, -12,  -3, -13,  -4, -14,
   2,  -8,   0,  -1,  -2,   6,   0,   4,
  -3,   9,  12,   9,  14,  10,   3,   2,
  -6,   3,  13,  19,   7,  10,  -3,  -9,
 -12,  -3,   8,  10,  13,   3,  -7, -15,
 -14, -18,  -7,  -1,   4,  -9, -15, -27,
 -23,  -9, -23,  -5,  -9, -16,  -5, -17,
];

const MG_ROOK_TABLE = [
  32,  42,  32,  51,  63,   9,  31,  43,
  27,  32,  58,  62,  80,  67,  26,  44,
  -5,  19,  26,  36,  17,  45,  61,  16,
 -24, -11,   7,  26,  24,  35,  -8, -20,
 -36, -26, -12,  -1,   9,  -7,   6, -23,
 -45, -25, -16, -17,   3,   0,  -5, -33,
 -44, -16, -20,  -9,  -1,  11,  -6, -71,
 -19, -13,   1,  17,  16,   7, -37, -26,
];

const EG_ROOK_TABLE = [
  13,  10,  18,  15,  12,  12,   8,   5,
  11,  13,  13,  11,  -3,   3,   8,   3,
   7,   7,   7,   5,   4,  -3,  -5,  -3,
   4,   3,  13,   1,   2,   1,  -1,   2,
   3,   5,   8,   4,  -5,  -6,  -8, -11,
  -4,   0,  -5,  -1,  -7, -12,  -8, -16,
  -6,  -6,   0,   2,  -9,  -9, -11,  -3,
  -9,   2,   3,  -1,  -5, -13,   4, -20,
];

const MG_QUEEN_TABLE = [
 -28,   0,  29,  12,  59,  44,  43,  45,
 -24, -39,  -5,   1, -16,  57,  28,  54,
 -13, -17,   7,   8,  29,  56,  47,  57,
 -27, -27, -16, -16,  -1,  17,  -2,   1,
  -9, -26,  -9, -10,  -2,  -4,   3,  -3,
 -14,   2, -11,  -2,  -5,   2,  14,   5,
 -35,  -8,  11,   2,   8,  15,  -3,   1,
  -1, -18,  -9,  10, -15, -25, -31, -50,
];

const EG_QUEEN_TABLE = [
  -9,  22,  22,  27,  27,  19,  10,  20,
 -17,  20,  32,  41,  58,  25,  30,   0,
 -20,   6,   9,  49,  47,  35,  19,   9,
   3,  22,  24,  45,  57,  40,  57,  36,
 -18,  28,  19,  47,  31,  34,  39,  23,
 -16, -27,  15,   6,   9,  17,  10,   5,
 -22, -23, -30, -16, -16, -23, -36, -32,
 -33, -28, -22, -43,  -5, -32, -20, -41,
];

const MG_KING_TABLE = [
 -65,  23,  16, -15, -56, -34,   2,  13,
  29,  -1, -20,  -7,  -8,  -4, -38, -29,
  -9,  24,   2, -16, -20,   6,  22, -22,
 -17, -20, -12, -27, -30, -25, -14, -36,
 -49,  -1, -27, -39, -46, -44, -33, -51,
 -14, -14, -22, -46, -44, -30, -15, -27,
   1,   7,  -8, -64, -43, -16,   9,   8,
 -15,  36,  12, -54,   8, -28,  24,  14,
];

const EG_KING_TABLE = [
 -74, -35, -18, -18, -11,  15,   4, -17,
 -12,  17,  14,  17,  17,  38,  23,  11,
  10,  17,  23,  15,  20,  45,  44,  13,
  -8,  22,  24,  27,  26,  33,  26,   3,
 -18,  -4,  21,  24,  27,  23,   9, -11,
 -19,  -3,  11,  21,  23,  16,   7,  -9,
 -27, -11,   4,  13,  14,   4,  -5, -17,
 -53, -34, -21, -11, -28, -14, -24, -43,
];

const MG_TABLES: readonly (readonly number[])[] = [
  [],
  MG_PAWN_TABLE,
  MG_KNIGHT_TABLE,
  MG_BISHOP_TABLE,
  MG_ROOK_TABLE,
  MG_QUEEN_TABLE,
  MG_KING_TABLE,
];

const EG_TABLES: readonly (readonly number[])[] = [
  [],
  EG_PAWN_TABLE,
  EG_KNIGHT_TABLE,
  EG_BISHOP_TABLE,
  EG_ROOK_TABLE,
  EG_QUEEN_TABLE,
  EG_KING_TABLE,
];

// Precomputed PeSTO tables indexed by [pieceCode][sq88]
// White pawn on rank 1 (index 0 in 0x88) maps to table index (7 - rank) * 8 + file.
// Black piece on (rank, file) maps to table index rank * 8 + file.
export const MG_PST: Int16Array[] = Array.from({ length: 16 }, () => new Int16Array(128));
export const EG_PST: Int16Array[] = Array.from({ length: 16 }, () => new Int16Array(128));

for (let pt = 1; pt <= 6; pt++) {
  const mgTbl = MG_TABLES[pt];
  const egTbl = EG_TABLES[pt];
  for (let r = 0; r < 8; r++) {
    for (let f = 0; f < 8; f++) {
      const sq88 = (r << 4) | f;
      const whiteIdx = ((7 - r) << 3) | f;
      const blackIdx = (r << 3) | f;
      MG_PST[pt][sq88] = SPEC_MG_VALUE[pt] + mgTbl[whiteIdx];
      EG_PST[pt][sq88] = SPEC_EG_VALUE[pt] + egTbl[whiteIdx];
      MG_PST[COLOR_BIT | pt][sq88] = SPEC_MG_VALUE[pt] + mgTbl[blackIdx];
      EG_PST[COLOR_BIT | pt][sq88] = SPEC_EG_VALUE[pt] + egTbl[blackIdx];
    }
  }
}

// Passed pawn bonus by relative rank (0..7)
export const PASSED_PAWN_MG: readonly number[] = [0, 5, 10, 20, 40, 70, 120, 0];
export const PASSED_PAWN_EG: readonly number[] = [0, 10, 20, 40, 70, 120, 190, 0];

// Compact integer move packing helpers
// Bits 0..6: from88 (7 bits)
// Bits 7..13: to88 (7 bits)
// Bits 14..17: pieceCode (4 bits)
// Bits 18..21: capturedCode (4 bits)
// Bits 22..24: promotionTypeCode (3 bits: 0,2,3,4,5)
// Bits 25..28: flags (4 bits)
export function packMove(
  from88: number,
  to88: number,
  pieceCode: number,
  capturedCode: number,
  promoType: number,
  flags: number
): number {
  return (
    from88 |
    (to88 << 7) |
    (pieceCode << 14) |
    (capturedCode << 18) |
    (promoType << 22) |
    (flags << 25)
  );
}

export function moveFrom88(m: number): number { return m & 0x7f; }
export function moveTo88(m: number): number { return (m >>> 7) & 0x7f; }
export function movePiece(m: number): number { return (m >>> 14) & 0x0f; }
export function moveCaptured(m: number): number { return (m >>> 18) & 0x0f; }
export function movePromo(m: number): number { return (m >>> 22) & 0x07; }
export function moveFlags(m: number): number { return (m >>> 25) & 0x0f; }
