import {
  EMPTY,
  PT_BISHOP,
  PT_KING,
  PT_KNIGHT,
  PT_PAWN,
  PT_QUEEN,
  PT_ROOK,
  pieceColorFromCode,
  squareName,
  FILES,
  RANKS,
  oppositeColor,
} from './constants';
import {
  countPositionRepetitions,
  isKingInCheck,
  makeMove,
  unmakeMove,
} from './board';
import { getLegalMoves } from './movegen';
import type { BoardState, Color, GameStatus, Move, MoveHistoryEntry } from './types';

interface MaterialCounts {
  pawns: number;
  knights: number;
  bishops: number;
  bishopColors: Set<number>; // 0 = dark, 1 = light
  rooks: number;
  queens: number;
}

function getMaterialCounts(state: BoardState, color: Color): MaterialCounts {
  const counts: MaterialCounts = {
    pawns: 0,
    knights: 0,
    bishops: 0,
    bishopColors: new Set<number>(),
    rooks: 0,
    queens: 0,
  };
  const b = state.board;
  for (let r = 0; r < 8; r++) {
    const base = r << 4;
    for (let f = 0; f < 8; f++) {
      const code = b[base | f];
      if (code === EMPTY || pieceColorFromCode(code) !== color) continue;
      switch (code & 7) {
        case PT_PAWN: counts.pawns++; break;
        case PT_KNIGHT: counts.knights++; break;
        case PT_BISHOP:
          counts.bishops++;
          counts.bishopColors.add((r + f) & 1);
          break;
        case PT_ROOK: counts.rooks++; break;
        case PT_QUEEN: counts.queens++; break;
        case PT_KING: break;
      }
    }
  }
  return counts;
}

/**
 * Automatic Draw by Insufficient Mating Material (FIDE):
 * - K vs K
 * - K+N vs K
 * - K+B vs K
 * - K+B vs K+B where both bishops stand on squares of the same color
 */
export function isInsufficientMaterial(state: BoardState): boolean {
  const w = getMaterialCounts(state, 'w');
  const b = getMaterialCounts(state, 'b');

  if (w.pawns > 0 || b.pawns > 0 || w.rooks > 0 || b.rooks > 0 || w.queens > 0 || b.queens > 0) {
    return false;
  }

  const wMinors = w.knights + w.bishops;
  const bMinors = b.knights + b.bishops;

  // K vs K
  if (wMinors === 0 && bMinors === 0) return true;
  // K+N vs K or K+B vs K
  if ((wMinors === 1 && bMinors === 0) || (wMinors === 0 && bMinors === 1)) return true;
  // K+B vs K+B with same-color bishops
  if (w.bishops === 1 && b.bishops === 1 && w.knights === 0 && b.knights === 0) {
    const wColor = [...w.bishopColors][0];
    const bColor = [...b.bishopColors][0];
    if (wColor === bColor) return true;
  }

  return false;
}

/**
 * FIDE Timeout Material Rule:
 * Returns true if `color` has sufficient mating material to win on time:
 * at least one Pawn, Rook, Queen, two Bishops, Bishop+Knight, or two Knights.
 */
export function hasSufficientMatingMaterial(state: BoardState, color: Color): boolean {
  const c = getMaterialCounts(state, color);
  if (c.pawns > 0 || c.rooks > 0 || c.queens > 0) return true;
  if (c.bishops >= 2) return true;
  if (c.bishops >= 1 && c.knights >= 1) return true;
  if (c.knights >= 2) return true;
  return false;
}

/**
 * Resolves game outcome when `flaggedColor`'s clock hits 0.0s.
 */
export function getTimeoutStatus(state: BoardState, flaggedColor: Color): GameStatus {
  const opponent = oppositeColor(flaggedColor);
  if (hasSufficientMatingMaterial(state, opponent)) {
    return {
      kind: 'timeout_win',
      isGameOver: true,
      isCheck: isKingInCheck(state, state.turn),
      winner: opponent,
      reason: `${opponent === 'w' ? 'White' : 'Black'} wins on time`,
    };
  }
  return {
    kind: 'draw_timeout_insufficient',
    isGameOver: true,
    isCheck: isKingInCheck(state, state.turn),
    reason: 'Draw — timeout vs. insufficient mating material',
  };
}

/**
 * Computes the complete FIDE game status for the current position.
 */
export function getGameStatus(state: BoardState): GameStatus {
  const legalMoves = getLegalMoves(state);
  const inCheck = isKingInCheck(state, state.turn);

  if (legalMoves.length === 0) {
    if (inCheck) {
      const winner = oppositeColor(state.turn);
      return {
        kind: 'checkmate',
        isGameOver: true,
        isCheck: true,
        winner,
        reason: `Checkmate — ${winner === 'w' ? 'White' : 'Black'} wins`,
      };
    }
    return {
      kind: 'stalemate',
      isGameOver: true,
      isCheck: false,
      reason: 'Draw by stalemate',
    };
  }

  if (countPositionRepetitions(state) >= 3) {
    return {
      kind: 'draw_threefold',
      isGameOver: true,
      isCheck: inCheck,
      reason: 'Draw by threefold repetition',
    };
  }

  if (state.halfmoveClock >= 100) {
    return {
      kind: 'draw_fifty_move',
      isGameOver: true,
      isCheck: inCheck,
      reason: 'Draw by 50-move rule',
    };
  }

  if (isInsufficientMaterial(state)) {
    return {
      kind: 'draw_insufficient',
      isGameOver: true,
      isCheck: inCheck,
      reason: 'Draw by insufficient mating material',
    };
  }

  if (inCheck) {
    return {
      kind: 'check',
      isGameOver: false,
      isCheck: true,
      reason: `${state.turn === 'w' ? 'White' : 'Black'} is in check`,
    };
  }

  return {
    kind: 'playing',
    isGameOver: false,
    isCheck: false,
  };
}

/**
 * Builds an exact Standard Algebraic Notation (SAN) string for a legal move in `state`.
 * Handles castling, captures, en passant, promotions, exact disambiguation (file -> rank -> both),
 * check (`+`), and checkmate (`#`).
 */
export function moveToSan(state: BoardState, move: Move, precomputedLegal?: Move[]): string {
  const legal = precomputedLegal ?? getLegalMoves(state);
  let san = '';

  if (move.isCastle === 'K') {
    san = 'O-O';
  } else if (move.isCastle === 'Q') {
    san = 'O-O-O';
  } else if (move.piece === 'p') {
    if (move.captured || move.isEnPassant) {
      san += FILES[move.from & 7] + 'x';
    }
    san += squareName(move.to);
    if (move.promotion) {
      san += '=' + move.promotion.toUpperCase();
    }
  } else {
    san += move.piece.toUpperCase();

    // Disambiguation among other legal moves of the same piece type to the same destination
    const ambiguous = legal.filter(
      (m) =>
        m.from !== move.from &&
        m.to === move.to &&
        m.piece === move.piece
    );
    if (ambiguous.length > 0) {
      const fromFile = move.from & 7;
      const fromRank = move.from >> 3;
      const sameFile = ambiguous.some((m) => (m.from & 7) === fromFile);
      const sameRank = ambiguous.some((m) => (m.from >> 3) === fromRank);
      if (!sameFile) {
        san += FILES[fromFile];
      } else if (!sameRank) {
        san += RANKS[fromRank];
      } else {
        san += FILES[fromFile] + RANKS[fromRank];
      }
    }

    if (move.captured) {
      san += 'x';
    }
    san += squareName(move.to);
  }

  // Test check / checkmate suffix
  makeMove(state, move);
  const enemyInCheck = isKingInCheck(state, state.turn);
  if (enemyInCheck) {
    const enemyReplies = getLegalMoves(state);
    san += enemyReplies.length === 0 ? '#' : '+';
  }
  unmakeMove(state);

  return san;
}

export function moveToUci(move: Move): string {
  return squareName(move.from) + squareName(move.to) + (move.promotion ?? '');
}

export function findMoveByUci(state: BoardState, uci: string): Move | null {
  const clean = uci.trim().toLowerCase();
  if (clean.length < 4 || clean.length > 5) return null;
  const legal = getLegalMoves(state);
  return legal.find((m) => moveToUci(m) === clean) ?? null;
}

export interface PgnMetadata {
  event?: string;
  site?: string;
  date?: string;
  round?: string;
  white?: string;
  black?: string;
  result?: '1-0' | '0-1' | '1/2-1/2' | '*';
  initialFen?: string;
}

/**
 * Generates a standard PGN export string with headers and numbered SAN movetext.
 */
export function buildPgn(history: MoveHistoryEntry[], meta: PgnMetadata = {}): string {
  const today = new Date();
  const dateStr = `${today.getUTCFullYear()}.${String(today.getUTCMonth() + 1).padStart(2, '0')}.${String(today.getUTCDate()).padStart(2, '0')}`;

  const headers = [
    `[Event "${meta.event ?? 'Grandmaster Chess Studio'}"]`,
    `[Site "${meta.site ?? 'Local Studio'}"]`,
    `[Date "${meta.date ?? dateStr}"]`,
    `[Round "${meta.round ?? '1'}"]`,
    `[White "${meta.white ?? 'White'}"]`,
    `[Black "${meta.black ?? 'Black'}"]`,
    `[Result "${meta.result ?? '*'}"]`,
  ];

  const defaultStart = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  if (meta.initialFen && meta.initialFen !== defaultStart) {
    headers.push(`[SetUp "1"]`);
    headers.push(`[FEN "${meta.initialFen}"]`);
  }

  const tokens: string[] = [];
  for (let i = 0; i < history.length; i++) {
    const entry = history[i];
    const parts = entry.fenBefore.split(' ');
    const moveNum = Number(parts[5] ?? '1');
    const isWhite = entry.move.color === 'w';

    if (isWhite) {
      tokens.push(`${moveNum}. ${entry.san}`);
    } else if (i === 0) {
      tokens.push(`${moveNum}... ${entry.san}`);
    } else {
      tokens.push(entry.san);
    }
  }

  const result = meta.result ?? '*';
  tokens.push(result);

  // Soft-wrap movetext at ~80 columns for clean PGN formatting
  const lines: string[] = [];
  let current = '';
  for (const tok of tokens) {
    if (!current) {
      current = tok;
    } else if (current.length + 1 + tok.length <= 80) {
      current += ' ' + tok;
    } else {
      lines.push(current);
      current = tok;
    }
  }
  if (current) lines.push(current);

  return `${headers.join('\n')}\n\n${lines.join('\n')}\n`;
}

/**
 * Returns the square index (0..63) of `color`'s king.
 */
export function getKingSquare64(state: BoardState, color: Color): number {
  const k88 = color === 'w' ? state.whiteKing88 : state.blackKing88;
  if (k88 < 0) return -1;
  return ((k88 >> 1) & ~7) | (k88 & 7);
}
