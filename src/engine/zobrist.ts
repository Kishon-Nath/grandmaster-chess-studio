import {
  COLOR_BIT,
  EMPTY,
  PT_PAWN,
  sq88To64,
  makeSq88,
  isValid88,
} from './constants';
import type { BoardState } from './types';

/**
 * Deterministic 64-bit SplitMix64 PRNG for collision-free Zobrist keys.
 * Uses BigInt masked strictly to 64 unsigned bits.
 */
const MASK_64 = 0xffffffffffffffffn;

let seedState = 0x9e3779b97f4a7c15n;

function nextU64(): bigint {
  seedState = (seedState + 0x9e3779b97f4a7c15n) & MASK_64;
  let z = seedState;
  z = ((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n) & MASK_64;
  z = ((z ^ (z >> 27n)) * 0x94d049bb133111ebn) & MASK_64;
  z = z ^ (z >> 31n);
  return z & MASK_64;
}

/**
 * Piece keys indexed by [pieceCode][sq64]
 * pieceCode: 1..6 (White P,N,B,R,Q,K), 9..14 (Black p,n,b,r,q,k)
 */
export const ZOBRIST_PIECE: bigint[][] = Array.from({ length: 16 }, () =>
  Array.from({ length: 64 }, () => 0n)
);

for (let p = 1; p <= 6; p++) {
  for (let sq = 0; sq < 64; sq++) {
    ZOBRIST_PIECE[p][sq] = nextU64();
    ZOBRIST_PIECE[COLOR_BIT | p][sq] = nextU64();
  }
}

export const ZOBRIST_SIDE: bigint = nextU64();

export const ZOBRIST_CASTLING: bigint[] = Array.from({ length: 16 }, () => nextU64());

export const ZOBRIST_EP_FILE: bigint[] = Array.from({ length: 8 }, () => nextU64());

/**
 * Returns true if the active side can legally perform an en passant capture
 * onto `epSq64`. Used strictly for FIDE-accurate Zobrist hashing (Article 9.2.2)
 * without circular imports by checking horizontal pins directly.
 */
export function hasLegalEnPassantCapture(
  board: Int8Array,
  turn: 'w' | 'b',
  epSq64: number,
  ownKing88: number
): boolean {
  if (epSq64 < 0) return false;
  const epFile = epSq64 & 7;
  const epRank = epSq64 >> 3;
  const isWhite = turn === 'w';
  const attackerPawn = isWhite ? PT_PAWN : (COLOR_BIT | PT_PAWN);
  const victimPawn = isWhite ? (COLOR_BIT | PT_PAWN) : PT_PAWN;
  const srcRank = isWhite ? epRank - 1 : epRank + 1;
  const capSq88 = makeSq88(srcRank, epFile);

  if (board[capSq88] !== victimPawn) return false;

  const enemyColorBit = isWhite ? COLOR_BIT : 0;
  const enemyRook = enemyColorBit | 4;
  const enemyQueen = enemyColorBit | 5;
  const enemyBishop = enemyColorBit | 3;
  const enemyKnight = enemyColorBit | 2;
  const enemyKing = enemyColorBit | 6;
  const enemyPawn = enemyColorBit | 1;

  for (const df of [-1, 1]) {
    const srcFile = epFile + df;
    if (srcFile < 0 || srcFile > 7) continue;
    const from88 = makeSq88(srcRank, srcFile);
    if (board[from88] !== attackerPawn) continue;

    // Temporarily execute EP on board and check if ownKing88 is attacked
    const to88 = makeSq88(epRank, epFile);
    const savedTo = board[to88];
    const savedCap = board[capSq88];
    board[from88] = EMPTY;
    board[capSq88] = EMPTY;
    board[to88] = attackerPawn;

    const inCheck = isKingAttackedRaw(
      board,
      ownKing88,
      enemyColorBit,
      enemyPawn,
      enemyKnight,
      enemyBishop,
      enemyRook,
      enemyQueen,
      enemyKing
    );

    board[from88] = attackerPawn;
    board[capSq88] = savedCap;
    board[to88] = savedTo;

    if (!inCheck) return true;
  }

  return false;
}

const RAW_KNIGHT = [-33, -31, -18, -14, 14, 18, 31, 33];
const RAW_BISHOP = [-17, -15, 15, 17];
const RAW_ROOK = [-16, -1, 1, 16];
const RAW_KING = [-17, -16, -15, -1, 1, 15, 16, 17];

function isKingAttackedRaw(
  board: Int8Array,
  sq88: number,
  enemyColorBit: number,
  enemyPawn: number,
  enemyKnight: number,
  enemyBishop: number,
  enemyRook: number,
  enemyQueen: number,
  enemyKing: number
): boolean {
  // Pawn attacks: if enemy is black (colorBit === 8), enemy pawns attack downward (from sq+15, sq+17)
  // if enemy is white (colorBit === 0), enemy pawns attack upward (from sq-15, sq-17)
  const pawnDir = enemyColorBit === COLOR_BIT ? 16 : -16;
  const p1 = sq88 + pawnDir - 1;
  const p2 = sq88 + pawnDir + 1;
  if (isValid88(p1) && board[p1] === enemyPawn) return true;
  if (isValid88(p2) && board[p2] === enemyPawn) return true;

  for (let i = 0; i < 8; i++) {
    const t = sq88 + RAW_KNIGHT[i];
    if (isValid88(t) && board[t] === enemyKnight) return true;
  }

  for (let i = 0; i < 4; i++) {
    const dir = RAW_BISHOP[i];
    let t = sq88 + dir;
    while (isValid88(t)) {
      const p = board[t];
      if (p !== EMPTY) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
      t += dir;
    }
  }

  for (let i = 0; i < 4; i++) {
    const dir = RAW_ROOK[i];
    let t = sq88 + dir;
    while (isValid88(t)) {
      const p = board[t];
      if (p !== EMPTY) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
      t += dir;
    }
  }

  for (let i = 0; i < 8; i++) {
    const t = sq88 + RAW_KING[i];
    if (isValid88(t) && board[t] === enemyKing) return true;
  }

  return false;
}

/**
 * Computes the complete 64-bit Zobrist hash of a board state from scratch.
 */
export function computeZobristHash(state: BoardState): bigint {
  let h = 0n;
  const b = state.board;
  for (let r = 0; r < 8; r++) {
    const base = r << 4;
    for (let f = 0; f < 8; f++) {
      const sq88 = base | f;
      const p = b[sq88];
      if (p !== EMPTY) {
        h ^= ZOBRIST_PIECE[p][sq88To64(sq88)];
      }
    }
  }
  if (state.turn === 'b') {
    h ^= ZOBRIST_SIDE;
  }
  h ^= ZOBRIST_CASTLING[state.castling & 0x0f];

  if (state.enPassant >= 0) {
    const ownKing88 = state.turn === 'w' ? state.whiteKing88 : state.blackKing88;
    if (hasLegalEnPassantCapture(b, state.turn, state.enPassant, ownKing88)) {
      h ^= ZOBRIST_EP_FILE[state.enPassant & 7];
    }
  }

  return h & MASK_64;
}
