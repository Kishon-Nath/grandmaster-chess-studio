import { describe, expect, it } from 'vitest';
import {
  makeMove,
  parseFen,
  toFen,
  unmakeMove,
  validateFen,
} from '../src/engine/board';
import { parseSquareName, squareName } from '../src/engine/constants';
import { getLegalMoves } from '../src/engine/movegen';
import {
  buildPgn,
  findMoveByUci,
  getGameStatus,
  getTimeoutStatus,
  isInsufficientMaterial,
  moveToSan,
} from '../src/engine/rules';
import { computeZobristHash } from '../src/engine/zobrist';
import type { MoveHistoryEntry } from '../src/engine/types';

function playUci(state: ReturnType<typeof parseFen>, uci: string): string {
  const move = findMoveByUci(state, uci);
  if (!move) throw new Error(`Illegal move ${uci} in position ${toFen(state)}`);
  const san = moveToSan(state, move);
  makeMove(state, move);
  return san;
}

describe('FIDE Rules & Edge-Case Verification', () => {
  it('detects Fool\'s Mate checkmate and exact SAN', () => {
    const state = parseFen();
    expect(playUci(state, 'f2f3')).toBe('f3');
    expect(playUci(state, 'e7e5')).toBe('e5');
    expect(playUci(state, 'g2g4')).toBe('g4');
    expect(playUci(state, 'd8h4')).toBe('Qh4#');
    const status = getGameStatus(state);
    expect(status.kind).toBe('checkmate');
    expect(status.isGameOver).toBe(true);
    expect(status.winner).toBe('b');
  });

  it('detects Stalemate', () => {
    const state = parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    const status = getGameStatus(state);
    expect(status.kind).toBe('stalemate');
    expect(status.isGameOver).toBe(true);
    expect(status.winner).toBeUndefined();
  });

  it('detects Threefold Repetition using 64-bit BigInt Zobrist hash', () => {
    const state = parseFen();
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
    for (let i = 0; i < cycle.length; i++) {
      playUci(state, cycle[i]);
      expect(state.hash).toBe(computeZobristHash(state));
      const status = getGameStatus(state);
      if (i < 7) {
        expect(status.kind).not.toBe('draw_threefold');
      } else {
        expect(status.kind).toBe('draw_threefold');
        expect(status.isGameOver).toBe(true);
      }
    }
  });

  it('detects 50-Move Rule draw at halfmoveClock >= 100', () => {
    const state = parseFen('4k3/8/8/8/8/8/R7/4K3 w - - 100 60');
    const status = getGameStatus(state);
    expect(status.kind).toBe('draw_fifty_move');
    expect(status.isGameOver).toBe(true);
  });

  it('detects all 4 Insufficient Mating Material draws', () => {
    // K vs K
    expect(isInsufficientMaterial(parseFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1'))).toBe(true);
    // K+N vs K
    expect(isInsufficientMaterial(parseFen('4k3/8/8/8/8/8/3N4/4K3 w - - 0 1'))).toBe(true);
    // K+B vs K
    expect(isInsufficientMaterial(parseFen('4k3/8/8/8/8/8/3B4/4K3 w - - 0 1'))).toBe(true);
    // K+B vs K+B same color squares (c1 is dark: rank 0+file 2=2, c8 is light: 7+2=9, d8 is dark: 7+3=10)
    expect(isInsufficientMaterial(parseFen('3bk3/8/8/8/8/8/8/2B1K3 w - - 0 1'))).toBe(true);
    // Opposite color bishops are NOT insufficient material
    expect(isInsufficientMaterial(parseFen('2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1'))).toBe(false);
    // K+N+N vs K is NOT automatic insufficient material draw
    expect(isInsufficientMaterial(parseFen('4k3/8/8/8/8/8/2NN4/4K3 w - - 0 1'))).toBe(false);
  });

  it('enforces FIDE Timeout vs Insufficient Material rule', () => {
    // White has only K, Black flags -> Draw by timeout vs insufficient material
    const onlyKing = parseFen('4k3/8/8/8/8/8/8/4K3 b - - 0 1');
    expect(getTimeoutStatus(onlyKing, 'b').kind).toBe('draw_timeout_insufficient');

    // White has K+B only, Black flags -> Draw
    const singleBishop = parseFen('4k3/8/8/8/8/8/3B4/4K3 b - - 0 1');
    expect(getTimeoutStatus(singleBishop, 'b').kind).toBe('draw_timeout_insufficient');

    // White has K+N only, Black flags -> Draw
    const singleKnight = parseFen('4k3/8/8/8/8/8/3N4/4K3 b - - 0 1');
    expect(getTimeoutStatus(singleKnight, 'b').kind).toBe('draw_timeout_insufficient');

    // White has K+P, Black flags -> White wins on time
    const withPawn = parseFen('4k3/8/8/8/8/8/4P3/4K3 b - - 0 1');
    const winPawn = getTimeoutStatus(withPawn, 'b');
    expect(winPawn.kind).toBe('timeout_win');
    expect(winPawn.winner).toBe('w');

    // White has K+N+N, Black flags -> White wins on time (mate is theoretically possible)
    const twoKnights = parseFen('4k3/8/8/8/8/8/2NN4/4K3 b - - 0 1');
    expect(getTimeoutStatus(twoKnights, 'b').kind).toBe('timeout_win');
  });

  it('rejects castling out of, through, or into check', () => {
    // Out of check (rook on e8 checking e1)
    const outOfCheck = parseFen('1k2r3/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    const moves1 = getLegalMoves(outOfCheck).filter((m) => m.isCastle);
    expect(moves1).toHaveLength(0);

    // Through check (rook on f8 attacks f1, so O-O forbidden, O-O-O allowed)
    const throughCheck = parseFen('1k3r2/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    const moves2 = getLegalMoves(throughCheck).filter((m) => m.isCastle);
    expect(moves2.map((m) => m.isCastle)).toEqual(['Q']);

    // Into check (rook on g8 attacks g1, so O-O forbidden, O-O-O allowed)
    const intoCheck = parseFen('1k4r1/8/8/8/8/8/8/R3K2R w KQ - 0 1');
    const moves3 = getLegalMoves(intoCheck).filter((m) => m.isCastle);
    expect(moves3.map((m) => m.isCastle)).toEqual(['Q']);
  });

  it('allows queenside castling when b1 is attacked and when rook is attacked', () => {
    // Black rook on b8 attacks b1 (and rook on a1 can be attacked by bishop on g7)
    const state = parseFen('1r2k3/6b1/8/8/8/8/8/R3K3 w Q - 0 1');
    const castleMove = getLegalMoves(state).find((m) => m.isCastle === 'Q');
    expect(castleMove).toBeDefined();
    expect(moveToSan(state, castleMove!)).toBe('O-O-O');
  });

  it('clears exact castling right when a rook is captured on its home square', () => {
    // Black bishop on g2 can capture White rook on h1, clearing WK right while keeping WQ
    const state = parseFen('4k3/8/8/8/8/8/6b1/R3K2R b KQ - 0 1');
    playUci(state, 'g2h1');
    expect(state.castling).toBe(2); // WQ only
    expect(toFen(state)).toContain(' Q ');
    expect(state.hash).toBe(computeZobristHash(state));
  });

  it('excludes en passant horizontal pin trap', () => {
    // White king a5, White pawn b5, Black pawn c5 (just pushed c7-c5), Black rook h5
    const state = parseFen('4k3/8/8/KPp4r/8/8/8/8 w - c6 0 1');
    const epMoves = getLegalMoves(state).filter((m) => m.isEnPassant);
    expect(epMoves).toHaveLength(0);

    // Ensure Zobrist hash matches fresh computation (EP file not hashed when illegal)
    expect(state.hash).toBe(computeZobristHash(state));
  });

  it('allows legal en passant when no pin exists and updates hash cleanly', () => {
    const state = parseFen('4k3/8/8/KPp5/8/8/8/8 w - c6 0 1');
    const epMoves = getLegalMoves(state).filter((m) => m.isEnPassant);
    expect(epMoves).toHaveLength(1);
    expect(moveToSan(state, epMoves[0])).toBe('bxc6');
    const beforeFen = toFen(state);
    const beforeHash = state.hash;
    makeMove(state, epMoves[0]);
    expect(state.hash).toBe(computeZobristHash(state));
    // Captured pawn on c5 must be gone
    expect(toFen(state)).not.toContain('p');
    unmakeMove(state);
    expect(toFen(state)).toBe(beforeFen);
    expect(state.hash).toBe(beforeHash);
  });

  it('produces exact SAN disambiguation (file, rank, and both)', () => {
    // File disambiguation: Nbd2 (knights on b1 and f3 can both reach d2)
    const fileDis = parseFen('4k3/8/8/8/8/5N2/8/1N2K3 w - - 0 1');
    const nb1d2 = findMoveByUci(fileDis, 'b1d2')!;
    const nf3d2 = findMoveByUci(fileDis, 'f3d2')!;
    expect(moveToSan(fileDis, nb1d2)).toBe('Nbd2');
    expect(moveToSan(fileDis, nf3d2)).toBe('Nfd2');

    // Rank disambiguation: R1e2 (rooks on e1 and e3 can both reach e2)
    const rankDis = parseFen('1k6/8/8/8/8/4R3/8/4RK2 w - - 0 1');
    const r1e2 = findMoveByUci(rankDis, 'e1e2')!;
    const r3e2 = findMoveByUci(rankDis, 'e3e2')!;
    expect(moveToSan(rankDis, r1e2)).toBe('R1e2');
    expect(moveToSan(rankDis, r3e2)).toBe('R3e2');

    // Both file and rank disambiguation: Qh4e1 (queens on h4, h1, e4 can all reach e1)
    const bothDis = parseFen('1k6/8/8/8/4Q2Q/8/8/K6Q w - - 0 1');
    const move = findMoveByUci(bothDis, 'h4e1')!;
    expect(moveToSan(bothDis, move)).toBe('Qh4e1');
  });

  it('validates and rejects malformed FEN strings strictly', () => {
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').valid).toBe(true);
    // Missing White king
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQ1BNR w KQkq - 0 1').valid).toBe(false);
    // Invalid rank count
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1').valid).toBe(false);
    // Invalid square sum in rank
    expect(validateFen('rnbqkbnr/ppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1').valid).toBe(false);
    // Pawn on rank 1
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPP1/RNBQKBNP w KQkq - 0 1').valid).toBe(false);
    // Impossible check (White king attacked by Black queen while it is Black's turn)
    expect(validateFen('4k3/8/8/8/8/8/4q3/4K3 b - - 0 1').valid).toBe(false);
    // Adjacent kings
    expect(validateFen('8/8/8/3kK3/8/8/8/8 w - - 0 1').valid).toBe(false);
    // Bad active color
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1').valid).toBe(false);
    // Wrong castling pieces
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN1 w KQkq - 0 1').valid).toBe(false);
    // Truncated FEN
    expect(validateFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w').valid).toBe(false);
  });

  it('generates valid PGN with headers and square helpers', () => {
    expect(squareName(parseSquareName('e4'))).toBe('e4');
    const state = parseFen();
    const history: MoveHistoryEntry[] = [];
    for (const uci of ['e2e4', 'e7e5', 'g1f3', 'b8c6']) {
      const fenBefore = toFen(state);
      const move = findMoveByUci(state, uci)!;
      const san = moveToSan(state, move);
      makeMove(state, move);
      history.push({ move, san, fenBefore, fenAfter: toFen(state), hashAfter: state.hash });
    }
    const pgn = buildPgn(history, { white: 'Human', black: 'AI · Master', result: '*' });
    expect(pgn).toContain('[White "Human"]');
    expect(pgn).toContain('[Black "AI · Master"]');
    expect(pgn).toContain('1. e4 e5 2. Nf3 Nc6 *');
  });
});
