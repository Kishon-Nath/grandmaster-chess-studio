import {
  BK_PIECE,
  BP,
  CASTLE_BK,
  CASTLE_BQ,
  CASTLE_WK,
  CASTLE_WQ,
  CASTLING_MASK,
  CODE_TO_FEN,
  COLOR_BIT,
  EMPTY,
  FEN_TO_CODE,
  FLAG_CASTLE_K,
  FLAG_CASTLE_Q,
  FLAG_EP,
  PT_KING,
  PT_PAWN,
  SQ88_A1,
  SQ88_A8,
  SQ88_D1,
  SQ88_D8,
  SQ88_E1,
  SQ88_E8,
  SQ88_F1,
  SQ88_F8,
  SQ88_H1,
  SQ88_H8,
  STARTING_FEN,
  WK_PIECE,
  WP,
  WR,
  BR,
  codeToPieceType,
  isValid88,
  makeSq88,
  moveCaptured,
  moveFlags,
  moveFrom88,
  movePiece,
  movePromo,
  moveTo88,
  packMove,
  parseSquareName,
  pieceColorBit,
  pieceColorFromCode,
  pieceTypeToCode,
  promoCodeToType,
  promoTypeToCode,
  sq64To88,
  sq88To64,
  squareName,
  KNIGHT_OFFSETS,
  BISHOP_OFFSETS,
  ROOK_OFFSETS,
  KING_OFFSETS,
} from './constants';
import {
  ZOBRIST_CASTLING,
  ZOBRIST_EP_FILE,
  ZOBRIST_PIECE,
  ZOBRIST_SIDE,
  computeZobristHash,
  hasLegalEnPassantCapture,
} from './zobrist';
import type { BoardState, Color, FenValidationResult, Move, Piece, UndoEntry } from './types';

export function createEmptyBoard(): BoardState {
  return {
    board: new Int8Array(128),
    turn: 'w',
    castling: 0,
    enPassant: -1,
    halfmoveClock: 0,
    fullmoveNumber: 1,
    whiteKing88: -1,
    blackKing88: -1,
    hash: 0n,
    positionHistory: [],
    undoStack: [],
  };
}

/**
 * Checks if `sq88` is attacked by any piece of `byColor` ('w' | 'b').
 */
export function isSquareAttacked(state: BoardState, sq88: number, byColor: Color): boolean {
  const b = state.board;
  const enemyBit = byColor === 'w' ? 0 : COLOR_BIT;
  const enemyPawn = enemyBit | 1;
  const enemyKnight = enemyBit | 2;
  const enemyBishop = enemyBit | 3;
  const enemyRook = enemyBit | 4;
  const enemyQueen = enemyBit | 5;
  const enemyKing = enemyBit | 6;

  // Pawn attacks
  // Black pawns attack downward (decrease rank), so a black pawn attacking sq88 sits on rank+1 (sq88 + 16 +/- 1)
  // White pawns attack upward (increase rank), so a white pawn attacking sq88 sits on rank-1 (sq88 - 16 +/- 1)
  const pawnOffset = byColor === 'b' ? 16 : -16;
  const pLeft = sq88 + pawnOffset - 1;
  const pRight = sq88 + pawnOffset + 1;
  if (isValid88(pLeft) && b[pLeft] === enemyPawn) return true;
  if (isValid88(pRight) && b[pRight] === enemyPawn) return true;

  // Knight attacks
  for (let i = 0; i < 8; i++) {
    const t = sq88 + KNIGHT_OFFSETS[i];
    if (isValid88(t) && b[t] === enemyKnight) return true;
  }

  // Diagonal sliders (Bishop / Queen)
  for (let i = 0; i < 4; i++) {
    const dir = BISHOP_OFFSETS[i];
    let t = sq88 + dir;
    while (isValid88(t)) {
      const p = b[t];
      if (p !== EMPTY) {
        if (p === enemyBishop || p === enemyQueen) return true;
        break;
      }
      t += dir;
    }
  }

  // Orthogonal sliders (Rook / Queen)
  for (let i = 0; i < 4; i++) {
    const dir = ROOK_OFFSETS[i];
    let t = sq88 + dir;
    while (isValid88(t)) {
      const p = b[t];
      if (p !== EMPTY) {
        if (p === enemyRook || p === enemyQueen) return true;
        break;
      }
      t += dir;
    }
  }

  // King attacks
  for (let i = 0; i < 8; i++) {
    const t = sq88 + KING_OFFSETS[i];
    if (isValid88(t) && b[t] === enemyKing) return true;
  }

  return false;
}

export function isKingInCheck(state: BoardState, color: Color): boolean {
  const king88 = color === 'w' ? state.whiteKing88 : state.blackKing88;
  if (king88 < 0) return false;
  return isSquareAttacked(state, king88, color === 'w' ? 'b' : 'w');
}

/**
 * Validates a FEN string strictly according to FIDE legality constraints.
 */
export function validateFen(fen: string): FenValidationResult {
  if (typeof fen !== 'string') {
    return { valid: false, error: 'FEN must be a string.' };
  }
  const trimmed = fen.trim();
  if (!trimmed) {
    return { valid: false, error: 'FEN string is empty.' };
  }

  const parts = trimmed.split(/\s+/);
  if (parts.length !== 6) {
    return { valid: false, error: `FEN must have 6 space-separated fields (found ${parts.length}).` };
  }

  const [placement, activeColor, castlingStr, epStr, halfStr, fullStr] = parts;

  // 1. Piece placement
  const ranks = placement.split('/');
  if (ranks.length !== 8) {
    return { valid: false, error: `FEN piece placement must have 8 ranks (found ${ranks.length}).` };
  }

  const state = createEmptyBoard();
  let whiteKings = 0;
  let blackKings = 0;

  for (let fenRank = 0; fenRank < 8; fenRank++) {
    const rankStr = ranks[fenRank];
    const boardRank = 7 - fenRank;
    let file = 0;
    let lastWasDigit = false;

    for (let i = 0; i < rankStr.length; i++) {
      const ch = rankStr[i];
      if (ch >= '1' && ch <= '8') {
        if (lastWasDigit) {
          return { valid: false, error: `Consecutive digits in rank ${boardRank + 1}: "${rankStr}".` };
        }
        file += ch.charCodeAt(0) - 48;
        lastWasDigit = true;
      } else {
        const code = FEN_TO_CODE[ch];
        if (!code) {
          return { valid: false, error: `Invalid piece character "${ch}" in rank ${boardRank + 1}.` };
        }
        if (file > 7) {
          return { valid: false, error: `Rank ${boardRank + 1} has more than 8 squares.` };
        }
        if ((code === WP || code === BP) && (boardRank === 0 || boardRank === 7)) {
          return { valid: false, error: `Pawns cannot be placed on rank ${boardRank + 1}.` };
        }
        const sq88 = makeSq88(boardRank, file);
        state.board[sq88] = code;
        if (code === WK_PIECE) {
          whiteKings++;
          state.whiteKing88 = sq88;
        } else if (code === BK_PIECE) {
          blackKings++;
          state.blackKing88 = sq88;
        }
        file++;
        lastWasDigit = false;
      }
    }

    if (file !== 8) {
      return { valid: false, error: `Rank ${boardRank + 1} has ${file} squares (expected 8).` };
    }
  }

  if (whiteKings !== 1) {
    return { valid: false, error: `Expected exactly 1 White king (found ${whiteKings}).` };
  }
  if (blackKings !== 1) {
    return { valid: false, error: `Expected exactly 1 Black king (found ${blackKings}).` };
  }

  // Kings must not be adjacent
  const wkR = state.whiteKing88 >> 4;
  const wkF = state.whiteKing88 & 7;
  const bkR = state.blackKing88 >> 4;
  const bkF = state.blackKing88 & 7;
  if (Math.abs(wkR - bkR) <= 1 && Math.abs(wkF - bkF) <= 1) {
    return { valid: false, error: 'Kings cannot occupy adjacent squares.' };
  }

  // 2. Active color
  if (activeColor !== 'w' && activeColor !== 'b') {
    return { valid: false, error: `Invalid active color "${activeColor}" (must be "w" or "b").` };
  }
  state.turn = activeColor;

  // 3. Castling availability
  if (castlingStr !== '-') {
    if (!/^[KQkq]{1,4}$/.test(castlingStr)) {
      return { valid: false, error: `Invalid castling rights "${castlingStr}".` };
    }
    const seen = new Set<string>();
    for (const ch of castlingStr) {
      if (seen.has(ch)) {
        return { valid: false, error: `Duplicate castling right "${ch}".` };
      }
      seen.add(ch);
      if (ch === 'K') {
        if (state.board[SQ88_E1] !== WK_PIECE || state.board[SQ88_H1] !== WR) {
          return { valid: false, error: 'Castling right K requires White king on e1 and rook on h1.' };
        }
        state.castling |= CASTLE_WK;
      } else if (ch === 'Q') {
        if (state.board[SQ88_E1] !== WK_PIECE || state.board[SQ88_A1] !== WR) {
          return { valid: false, error: 'Castling right Q requires White king on e1 and rook on a1.' };
        }
        state.castling |= CASTLE_WQ;
      } else if (ch === 'k') {
        if (state.board[SQ88_E8] !== BK_PIECE || state.board[SQ88_H8] !== BR) {
          return { valid: false, error: 'Castling right k requires Black king on e8 and rook on h8.' };
        }
        state.castling |= CASTLE_BK;
      } else if (ch === 'q') {
        if (state.board[SQ88_E8] !== BK_PIECE || state.board[SQ88_A8] !== BR) {
          return { valid: false, error: 'Castling right q requires Black king on e8 and rook on a8.' };
        }
        state.castling |= CASTLE_BQ;
      }
    }
  }

  // 4. En passant target square
  if (epStr !== '-') {
    const epSq64 = parseSquareName(epStr);
    if (epSq64 < 0) {
      return { valid: false, error: `Invalid en passant square "${epStr}".` };
    }
    const epRank = epSq64 >> 3;
    const epFile = epSq64 & 7;
    if (activeColor === 'w' && epRank !== 5) {
      return { valid: false, error: `En passant square "${epStr}" must be on rank 6 when White is to move.` };
    }
    if (activeColor === 'b' && epRank !== 2) {
      return { valid: false, error: `En passant square "${epStr}" must be on rank 3 when Black is to move.` };
    }
    const target88 = makeSq88(epRank, epFile);
    const origin88 = makeSq88(activeColor === 'w' ? 6 : 1, epFile);
    const pawn88 = makeSq88(activeColor === 'w' ? 4 : 3, epFile);
    const expectedPawn = activeColor === 'w' ? BP : WP;
    if (state.board[target88] !== EMPTY || state.board[origin88] !== EMPTY) {
      return { valid: false, error: `En passant square "${epStr}" and origin square must be empty.` };
    }
    if (state.board[pawn88] !== expectedPawn) {
      return { valid: false, error: `En passant square "${epStr}" requires an opposing pawn on ${squareName(sq88To64(pawn88))}.` };
    }
    state.enPassant = epSq64;
  }

  // 5. Halfmove clock
  if (!/^\d+$/.test(halfStr)) {
    return { valid: false, error: `Invalid halfmove clock "${halfStr}".` };
  }
  const halfmove = Number(halfStr);
  if (!Number.isSafeInteger(halfmove) || halfmove < 0) {
    return { valid: false, error: `Halfmove clock must be a non-negative integer.` };
  }

  // 6. Fullmove number
  if (!/^\d+$/.test(fullStr)) {
    return { valid: false, error: `Invalid fullmove number "${fullStr}".` };
  }
  const fullmove = Number(fullStr);
  if (!Number.isSafeInteger(fullmove) || fullmove < 1) {
    return { valid: false, error: `Fullmove number must be >= 1.` };
  }

  // 7. Impossible check state: non-moving side MUST NOT be in check
  const nonMovingColor: Color = activeColor === 'w' ? 'b' : 'w';
  if (isKingInCheck(state, nonMovingColor)) {
    return {
      valid: false,
      error: `Impossible position: ${nonMovingColor === 'w' ? 'White' : 'Black'} king is in check while it is ${activeColor === 'w' ? 'White' : 'Black'}'s turn.`,
    };
  }

  return { valid: true };
}

/**
 * Parses a FEN string into a new BoardState. Throws an Error if invalid.
 */
export function parseFen(fen: string = STARTING_FEN): BoardState {
  const validation = validateFen(fen);
  if (!validation.valid) {
    throw new Error(validation.error ?? 'Invalid FEN');
  }

  const [placement, activeColor, castlingStr, epStr, halfStr, fullStr] = fen.trim().split(/\s+/);
  const state = createEmptyBoard();

  const ranks = placement.split('/');
  for (let fenRank = 0; fenRank < 8; fenRank++) {
    const boardRank = 7 - fenRank;
    let file = 0;
    for (const ch of ranks[fenRank]) {
      if (ch >= '1' && ch <= '8') {
        file += ch.charCodeAt(0) - 48;
      } else {
        const code = FEN_TO_CODE[ch];
        const sq88 = makeSq88(boardRank, file);
        state.board[sq88] = code;
        if (code === WK_PIECE) state.whiteKing88 = sq88;
        else if (code === BK_PIECE) state.blackKing88 = sq88;
        file++;
      }
    }
  }

  state.turn = activeColor as Color;

  if (castlingStr !== '-') {
    if (castlingStr.includes('K')) state.castling |= CASTLE_WK;
    if (castlingStr.includes('Q')) state.castling |= CASTLE_WQ;
    if (castlingStr.includes('k')) state.castling |= CASTLE_BK;
    if (castlingStr.includes('q')) state.castling |= CASTLE_BQ;
  }

  state.enPassant = epStr === '-' ? -1 : parseSquareName(epStr);
  state.halfmoveClock = Number(halfStr);
  state.fullmoveNumber = Number(fullStr);
  state.hash = computeZobristHash(state);
  state.positionHistory = [state.hash];
  return state;
}

/**
 * Serializes a BoardState to standard 6-field FEN string.
 */
export function toFen(state: BoardState): string {
  const rankStrs: string[] = [];
  for (let r = 7; r >= 0; r--) {
    let empty = 0;
    let row = '';
    for (let f = 0; f < 8; f++) {
      const code = state.board[makeSq88(r, f)];
      if (code === EMPTY) {
        empty++;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += CODE_TO_FEN[code];
      }
    }
    if (empty > 0) row += String(empty);
    rankStrs.push(row);
  }

  let castling = '';
  if (state.castling & CASTLE_WK) castling += 'K';
  if (state.castling & CASTLE_WQ) castling += 'Q';
  if (state.castling & CASTLE_BK) castling += 'k';
  if (state.castling & CASTLE_BQ) castling += 'q';
  if (!castling) castling = '-';

  const ep = state.enPassant >= 0 ? squareName(state.enPassant) : '-';
  return `${rankStrs.join('/')} ${state.turn} ${castling} ${ep} ${state.halfmoveClock} ${state.fullmoveNumber}`;
}

/**
 * Returns the normalized FEN (placement + turn + castling + ep) for opening book keying.
 */
export function toNormalizedFen(state: BoardState): string {
  const parts = toFen(state).split(' ');
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

export function cloneBoardState(state: BoardState): BoardState {
  return {
    board: new Int8Array(state.board),
    turn: state.turn,
    castling: state.castling,
    enPassant: state.enPassant,
    halfmoveClock: state.halfmoveClock,
    fullmoveNumber: state.fullmoveNumber,
    whiteKing88: state.whiteKing88,
    blackKing88: state.blackKing88,
    hash: state.hash,
    positionHistory: state.positionHistory.slice(),
    undoStack: state.undoStack.slice(),
  };
}

export function getPieceAt(state: BoardState, sq64: number): Piece | null {
  if (sq64 < 0 || sq64 > 63) return null;
  const code = state.board[sq64To88(sq64)];
  if (code === EMPTY) return null;
  return {
    type: codeToPieceType(code),
    color: pieceColorFromCode(code),
  };
}

export function unpackMove(packed: number): Move {
  const from88 = moveFrom88(packed);
  const to88 = moveTo88(packed);
  const pieceCode = movePiece(packed);
  const capturedCode = moveCaptured(packed);
  const promoTypeCode = movePromo(packed);
  const flags = moveFlags(packed);

  const move: Move = {
    from: sq88To64(from88),
    to: sq88To64(to88),
    piece: codeToPieceType(pieceCode),
    color: pieceColorFromCode(pieceCode),
  };

  if (capturedCode !== EMPTY) {
    move.captured = codeToPieceType(capturedCode);
  }
  const promo = promoCodeToType(promoTypeCode);
  if (promo) {
    move.promotion = promo;
  }
  if (flags & FLAG_EP) move.isEnPassant = true;
  if (flags & FLAG_CASTLE_K) move.isCastle = 'K';
  else if (flags & FLAG_CASTLE_Q) move.isCastle = 'Q';
  if (flags & 8) move.isDoublePush = true;

  return move;
}

export function packPublicMove(state: BoardState, move: Move): number {
  const from88 = sq64To88(move.from);
  const to88 = sq64To88(move.to);
  const pieceCode = state.board[from88] || pieceTypeToCode(move.piece, move.color);
  let flags = 0;
  let capturedCode = EMPTY;

  if (move.isEnPassant) {
    flags |= FLAG_EP;
    capturedCode = move.color === 'w' ? BP : WP;
  } else {
    capturedCode = state.board[to88];
  }

  if (move.isCastle === 'K') flags |= FLAG_CASTLE_K;
  else if (move.isCastle === 'Q') flags |= FLAG_CASTLE_Q;

  if (move.isDoublePush || ((pieceCode & 7) === PT_PAWN && Math.abs((move.to >> 3) - (move.from >> 3)) === 2)) {
    flags |= 8;
  }

  const promoCode = promoTypeToCode(move.promotion);
  return packMove(from88, to88, pieceCode, capturedCode, promoCode, flags);
}

/**
 * Executes a packed move on `state` in place, updating Zobrist hash incrementally.
 * If `pushHistory` is true, appends the new hash to `positionHistory`.
 * Note: For raw perft speed, callers can pass `trackHash = false` or keep it true (still very fast!).
 */
export function makePackedMove(state: BoardState, packed: number, trackHistory = true): void {
  const b = state.board;
  const from88 = moveFrom88(packed);
  const to88 = moveTo88(packed);
  const pieceCode = movePiece(packed);
  const capturedCode = moveCaptured(packed);
  const promoCode = movePromo(packed);
  const flags = moveFlags(packed);
  const isWhite = (pieceCode & COLOR_BIT) === 0;

  const undo: UndoEntry = {
    from88,
    to88,
    pieceCode,
    capturedCode,
    promotionCode: promoCode,
    flags,
    prevCastling: state.castling,
    prevEnPassant: state.enPassant,
    prevHalfmove: state.halfmoveClock,
    prevFullmove: state.fullmoveNumber,
    prevHash: state.hash,
    prevWhiteKing88: state.whiteKing88,
    prevBlackKing88: state.blackKing88,
  };
  state.undoStack.push(undo);

  let hash = state.hash;

  // Remove old EP file hash if it had a legal EP capture
  if (state.enPassant >= 0) {
    const oldOwnKing = state.turn === 'w' ? state.whiteKing88 : state.blackKing88;
    if (hasLegalEnPassantCapture(b, state.turn, state.enPassant, oldOwnKing)) {
      hash ^= ZOBRIST_EP_FILE[state.enPassant & 7];
    }
  }

  // Remove old castling hash
  hash ^= ZOBRIST_CASTLING[state.castling & 0x0f];

  const from64 = sq88To64(from88);
  const to64 = sq88To64(to88);

  // Move piece off origin
  b[from88] = EMPTY;
  hash ^= ZOBRIST_PIECE[pieceCode][from64];

  // Handle capture
  if (flags & FLAG_EP) {
    const cap88 = isWhite ? to88 - 16 : to88 + 16;
    const cap64 = sq88To64(cap88);
    b[cap88] = EMPTY;
    hash ^= ZOBRIST_PIECE[capturedCode][cap64];
  } else if (capturedCode !== EMPTY) {
    hash ^= ZOBRIST_PIECE[capturedCode][to64];
  }

  // Place moving or promoted piece on destination
  const placedCode = promoCode !== 0 ? (pieceColorBit(pieceCode) | promoCode) : pieceCode;
  b[to88] = placedCode;
  hash ^= ZOBRIST_PIECE[placedCode][to64];

  // Handle castling rook movement
  if (flags & FLAG_CASTLE_K) {
    const rookFrom = isWhite ? SQ88_H1 : SQ88_H8;
    const rookTo = isWhite ? SQ88_F1 : SQ88_F8;
    const rookCode = isWhite ? WR : BR;
    b[rookFrom] = EMPTY;
    b[rookTo] = rookCode;
    hash ^= ZOBRIST_PIECE[rookCode][sq88To64(rookFrom)];
    hash ^= ZOBRIST_PIECE[rookCode][sq88To64(rookTo)];
  } else if (flags & FLAG_CASTLE_Q) {
    const rookFrom = isWhite ? SQ88_A1 : SQ88_A8;
    const rookTo = isWhite ? SQ88_D1 : SQ88_D8;
    const rookCode = isWhite ? WR : BR;
    b[rookFrom] = EMPTY;
    b[rookTo] = rookCode;
    hash ^= ZOBRIST_PIECE[rookCode][sq88To64(rookFrom)];
    hash ^= ZOBRIST_PIECE[rookCode][sq88To64(rookTo)];
  }

  // Update king position cache
  if ((pieceCode & 7) === PT_KING) {
    if (isWhite) state.whiteKing88 = to88;
    else state.blackKing88 = to88;
  }

  // Update castling rights (handles king moves, rook moves, AND rook captures on home square)
  state.castling &= CASTLING_MASK[from88] & CASTLING_MASK[to88];
  hash ^= ZOBRIST_CASTLING[state.castling & 0x0f];

  // Update en passant square
  if (flags & 8) {
    // Double pawn push
    const ep88 = isWhite ? from88 + 16 : from88 - 16;
    state.enPassant = sq88To64(ep88);
  } else {
    state.enPassant = -1;
  }

  // Halfmove clock
  if ((pieceCode & 7) === PT_PAWN || capturedCode !== EMPTY) {
    state.halfmoveClock = 0;
  } else {
    state.halfmoveClock++;
  }

  // Fullmove number
  if (!isWhite) {
    state.fullmoveNumber++;
  }

  // Switch side to move
  state.turn = isWhite ? 'b' : 'w';
  hash ^= ZOBRIST_SIDE;

  // Add new EP file hash ONLY if the new side to move actually has a legal EP capture
  if (state.enPassant >= 0) {
    const newOwnKing = state.turn === 'w' ? state.whiteKing88 : state.blackKing88;
    if (hasLegalEnPassantCapture(b, state.turn, state.enPassant, newOwnKing)) {
      hash ^= ZOBRIST_EP_FILE[state.enPassant & 7];
    }
  }

  state.hash = hash & 0xffffffffffffffffn;
  if (trackHistory) {
    state.positionHistory.push(state.hash);
  }
}

/**
 * Reverts the most recent packed move in O(1) time.
 */
export function unmakePackedMove(state: BoardState, popHistory = true): void {
  const undo = state.undoStack.pop();
  if (!undo) return;

  const b = state.board;
  const { from88, to88, pieceCode, capturedCode, flags } = undo;
  const isWhite = (pieceCode & COLOR_BIT) === 0;

  // Restore origin piece
  b[from88] = pieceCode;

  // Restore destination & captured piece
  if (flags & FLAG_EP) {
    b[to88] = EMPTY;
    const cap88 = isWhite ? to88 - 16 : to88 + 16;
    b[cap88] = capturedCode;
  } else {
    b[to88] = capturedCode;
  }

  // Restore castling rook
  if (flags & FLAG_CASTLE_K) {
    const rookFrom = isWhite ? SQ88_H1 : SQ88_H8;
    const rookTo = isWhite ? SQ88_F1 : SQ88_F8;
    b[rookFrom] = isWhite ? WR : BR;
    b[rookTo] = EMPTY;
  } else if (flags & FLAG_CASTLE_Q) {
    const rookFrom = isWhite ? SQ88_A1 : SQ88_A8;
    const rookTo = isWhite ? SQ88_D1 : SQ88_D8;
    b[rookFrom] = isWhite ? WR : BR;
    b[rookTo] = EMPTY;
  }

  state.turn = isWhite ? 'w' : 'b';
  state.castling = undo.prevCastling;
  state.enPassant = undo.prevEnPassant;
  state.halfmoveClock = undo.prevHalfmove;
  state.fullmoveNumber = undo.prevFullmove;
  state.hash = undo.prevHash;
  state.whiteKing88 = undo.prevWhiteKing88;
  state.blackKing88 = undo.prevBlackKing88;

  if (popHistory) {
    state.positionHistory.pop();
  }
}

export function makeMove(state: BoardState, move: Move): void {
  const packed = packPublicMove(state, move);
  makePackedMove(state, packed, true);
}

export function unmakeMove(state: BoardState): Move | null {
  const top = state.undoStack[state.undoStack.length - 1];
  if (!top) return null;
  const packed = packMove(
    top.from88,
    top.to88,
    top.pieceCode,
    top.capturedCode,
    top.promotionCode,
    top.flags
  );
  unmakePackedMove(state, true);
  return unpackMove(packed);
}

/**
 * Counts how many times the current position hash appears in positionHistory.
 */
export function countPositionRepetitions(state: BoardState): number {
  const target = state.hash;
  const history = state.positionHistory;
  let count = 0;
  // Walk backwards; could stop early after an irreversible move in future,
  // or scan full array (games are typically < 200 plies, extremely fast).
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i] === target) count++;
  }
  return count;
}
