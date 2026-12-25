import {
  BISHOP_OFFSETS,
  CASTLE_BK,
  CASTLE_BQ,
  CASTLE_WK,
  CASTLE_WQ,
  COLOR_BIT,
  EMPTY,
  FLAG_CASTLE_K,
  FLAG_CASTLE_Q,
  FLAG_DOUBLE_PUSH,
  FLAG_EP,
  FLAG_NONE,
  KING_OFFSETS,
  KNIGHT_OFFSETS,
  PT_BISHOP,
  PT_KING,
  PT_KNIGHT,
  PT_PAWN,
  PT_QUEEN,
  PT_ROOK,
  ROOK_OFFSETS,
  SQ88_B1,
  SQ88_B8,
  SQ88_C1,
  SQ88_C8,
  SQ88_D1,
  SQ88_D8,
  SQ88_E1,
  SQ88_E8,
  SQ88_F1,
  SQ88_F8,
  SQ88_G1,
  SQ88_G8,
  isValid88,
  makeSq88,
  packMove,
  pieceColorBit,
  sq64To88,
} from './constants';
import {
  isKingInCheck,
  isSquareAttacked,
  makePackedMove,
  unmakePackedMove,
  unpackMove,
} from './board';
import type { BoardState, Move } from './types';

const PROMO_CODES = [PT_QUEEN, PT_ROOK, PT_BISHOP, PT_KNIGHT] as const;

/**
 * Generates pseudo-legal packed moves for the active side into `out`.
 * If `capturesOnly` is true, generates captures (including EP) and pawn promotions only.
 */
export function generatePseudoLegalPacked(
  state: BoardState,
  out: number[] = [],
  capturesOnly = false
): number[] {
  const b = state.board;
  const isWhite = state.turn === 'w';
  const myBit = isWhite ? 0 : COLOR_BIT;
  const enemyBit = isWhite ? COLOR_BIT : 0;
  const enemyColor = isWhite ? 'b' : 'w';
  const pawnDir = isWhite ? 16 : -16;
  const startRank = isWhite ? 1 : 6;
  const promoRank = isWhite ? 6 : 1; // Moving FROM rank 7 (6) for White or rank 2 (1) for Black
  const epTarget88 = state.enPassant >= 0 ? sq64To88(state.enPassant) : -1;

  for (let r = 0; r < 8; r++) {
    const base = r << 4;
    for (let f = 0; f < 8; f++) {
      const sq88 = base | f;
      const p = b[sq88];
      if (p === EMPTY || pieceColorBit(p) !== myBit) continue;

      const pt = p & 7;

      if (pt === PT_PAWN) {
        const isPromoMove = r === promoRank;

        // Forward pushes
        const one = sq88 + pawnDir;
        if (isValid88(one) && b[one] === EMPTY) {
          if (isPromoMove) {
            for (let k = 0; k < 4; k++) {
              out.push(packMove(sq88, one, p, EMPTY, PROMO_CODES[k], FLAG_NONE));
            }
          } else if (!capturesOnly) {
            out.push(packMove(sq88, one, p, EMPTY, 0, FLAG_NONE));
            if (r === startRank) {
              const two = one + pawnDir;
              if (b[two] === EMPTY) {
                out.push(packMove(sq88, two, p, EMPTY, 0, FLAG_DOUBLE_PUSH));
              }
            }
          }
        }

        // Diagonal captures (including en passant)
        const capOffsets = [pawnDir - 1, pawnDir + 1];
        for (let k = 0; k < 2; k++) {
          const to88 = sq88 + capOffsets[k];
          if (!isValid88(to88)) continue;
          const target = b[to88];
          if (target !== EMPTY && pieceColorBit(target) === enemyBit) {
            if (isPromoMove) {
              for (let pr = 0; pr < 4; pr++) {
                out.push(packMove(sq88, to88, p, target, PROMO_CODES[pr], FLAG_NONE));
              }
            } else {
              out.push(packMove(sq88, to88, p, target, 0, FLAG_NONE));
            }
          } else if (to88 === epTarget88) {
            const victimPawn = enemyBit | PT_PAWN;
            const victimSq88 = isWhite ? to88 - 16 : to88 + 16;
            if (b[victimSq88] === victimPawn) {
              out.push(packMove(sq88, to88, p, victimPawn, 0, FLAG_EP));
            }
          }
        }
      } else if (pt === PT_KNIGHT) {
        for (let k = 0; k < 8; k++) {
          const to88 = sq88 + KNIGHT_OFFSETS[k];
          if (!isValid88(to88)) continue;
          const target = b[to88];
          if (target === EMPTY) {
            if (!capturesOnly) out.push(packMove(sq88, to88, p, EMPTY, 0, FLAG_NONE));
          } else if (pieceColorBit(target) === enemyBit) {
            out.push(packMove(sq88, to88, p, target, 0, FLAG_NONE));
          }
        }
      } else if (pt === PT_BISHOP || pt === PT_ROOK || pt === PT_QUEEN) {
        const dirs =
          pt === PT_BISHOP
            ? BISHOP_OFFSETS
            : pt === PT_ROOK
              ? ROOK_OFFSETS
              : KING_OFFSETS;
        for (let k = 0; k < dirs.length; k++) {
          const dir = dirs[k];
          let to88 = sq88 + dir;
          while (isValid88(to88)) {
            const target = b[to88];
            if (target === EMPTY) {
              if (!capturesOnly) out.push(packMove(sq88, to88, p, EMPTY, 0, FLAG_NONE));
            } else {
              if (pieceColorBit(target) === enemyBit) {
                out.push(packMove(sq88, to88, p, target, 0, FLAG_NONE));
              }
              break;
            }
            to88 += dir;
          }
        }
      } else if (pt === PT_KING) {
        for (let k = 0; k < 8; k++) {
          const to88 = sq88 + KING_OFFSETS[k];
          if (!isValid88(to88)) continue;
          const target = b[to88];
          if (target === EMPTY) {
            if (!capturesOnly) out.push(packMove(sq88, to88, p, EMPTY, 0, FLAG_NONE));
          } else if (pieceColorBit(target) === enemyBit) {
            out.push(packMove(sq88, to88, p, target, 0, FLAG_NONE));
          }
        }

        // Castling (only when not capturesOnly)
        if (!capturesOnly) {
          if (isWhite && sq88 === SQ88_E1) {
            const canK = (state.castling & CASTLE_WK) !== 0;
            const canQ = (state.castling & CASTLE_WQ) !== 0;
            if ((canK || canQ) && !isSquareAttacked(state, SQ88_E1, enemyColor)) {
              if (
                canK &&
                b[SQ88_F1] === EMPTY &&
                b[SQ88_G1] === EMPTY &&
                !isSquareAttacked(state, SQ88_F1, enemyColor) &&
                !isSquareAttacked(state, SQ88_G1, enemyColor)
              ) {
                out.push(packMove(SQ88_E1, SQ88_G1, p, EMPTY, 0, FLAG_CASTLE_K));
              }
              if (
                canQ &&
                b[SQ88_B1] === EMPTY &&
                b[SQ88_C1] === EMPTY &&
                b[SQ88_D1] === EMPTY &&
                !isSquareAttacked(state, SQ88_D1, enemyColor) &&
                !isSquareAttacked(state, SQ88_C1, enemyColor)
              ) {
                out.push(packMove(SQ88_E1, SQ88_C1, p, EMPTY, 0, FLAG_CASTLE_Q));
              }
            }
          } else if (!isWhite && sq88 === SQ88_E8) {
            const canK = (state.castling & CASTLE_BK) !== 0;
            const canQ = (state.castling & CASTLE_BQ) !== 0;
            if ((canK || canQ) && !isSquareAttacked(state, SQ88_E8, enemyColor)) {
              if (
                canK &&
                b[SQ88_F8] === EMPTY &&
                b[SQ88_G8] === EMPTY &&
                !isSquareAttacked(state, SQ88_F8, enemyColor) &&
                !isSquareAttacked(state, SQ88_G8, enemyColor)
              ) {
                out.push(packMove(SQ88_E8, SQ88_G8, p, EMPTY, 0, FLAG_CASTLE_K));
              }
              if (
                canQ &&
                b[SQ88_B8] === EMPTY &&
                b[SQ88_C8] === EMPTY &&
                b[SQ88_D8] === EMPTY &&
                !isSquareAttacked(state, SQ88_D8, enemyColor) &&
                !isSquareAttacked(state, SQ88_C8, enemyColor)
              ) {
                out.push(packMove(SQ88_E8, SQ88_C8, p, EMPTY, 0, FLAG_CASTLE_Q));
              }
            }
          }
        }
      }
    }
  }

  return out;
}

/**
 * Generates strictly legal packed moves by verifying King safety on every candidate.
 * Note: For ultra-fast perft & AI search, callers can also test legality inline after makePackedMove.
 */
export function generateLegalPackedMoves(
  state: BoardState,
  capturesOnly = false
): number[] {
  const pseudo = generatePseudoLegalPacked(state, [], capturesOnly);
  const legal: number[] = [];
  const movingColor = state.turn;

  for (let i = 0; i < pseudo.length; i++) {
    const m = pseudo[i];
    makePackedMove(state, m, false);
    const inCheck = isKingInCheck(state, movingColor);
    unmakePackedMove(state, false);
    if (!inCheck) {
      legal.push(m);
    }
  }

  return legal;
}

/**
 * Returns strictly legal Move objects for the current position.
 */
export function getLegalMoves(state: BoardState): Move[] {
  return generateLegalPackedMoves(state, false).map(unpackMove);
}

/**
 * Returns strictly legal Move objects originating from a specific 0..63 square.
 */
export function getLegalMovesFrom(state: BoardState, from64: number): Move[] {
  if (from64 < 0 || from64 > 63) return [];
  const from88 = makeSq88(from64 >> 3, from64 & 7);
  const pseudo = generateLegalPackedMoves(state, false);
  const result: Move[] = [];
  for (let i = 0; i < pseudo.length; i++) {
    if ((pseudo[i] & 0x7f) === from88) {
      result.push(unpackMove(pseudo[i]));
    }
  }
  return result;
}

/**
 * Fast Perft node counter for mathematical move-generation verification.
 */
export function perft(state: BoardState, depth: number): number {
  if (depth === 0) return 1;
  const pseudo = generatePseudoLegalPacked(state, [], false);
  const movingColor = state.turn;

  if (depth === 1) {
    let count = 0;
    for (let i = 0; i < pseudo.length; i++) {
      makePackedMove(state, pseudo[i], false);
      if (!isKingInCheck(state, movingColor)) count++;
      unmakePackedMove(state, false);
    }
    return count;
  }

  let nodes = 0;
  for (let i = 0; i < pseudo.length; i++) {
    makePackedMove(state, pseudo[i], false);
    if (!isKingInCheck(state, movingColor)) {
      nodes += perft(state, depth - 1);
    }
    unmakePackedMove(state, false);
  }
  return nodes;
}

/**
 * Perft divide helper for debugging (maps UCI move string -> node count).
 */
export function perftDivide(state: BoardState, depth: number): Record<string, number> {
  const result: Record<string, number> = {};
  const moves = generateLegalPackedMoves(state, false);
  for (const m of moves) {
    const mv = unpackMove(m);
    const key =
      'abcdefgh'[mv.from & 7] +
      '12345678'[mv.from >> 3] +
      'abcdefgh'[mv.to & 7] +
      '12345678'[mv.to >> 3] +
      (mv.promotion ?? '');
    makePackedMove(state, m, false);
    result[key] = depth <= 1 ? 1 : perft(state, depth - 1);
    unmakePackedMove(state, false);
  }
  return result;
}
