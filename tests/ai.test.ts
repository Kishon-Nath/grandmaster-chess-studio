import { describe, expect, it } from 'vitest';
import { findBestMove } from '../src/engine/ai';
import { makeMove, parseFen } from '../src/engine/board';
import { getLegalMoves } from '../src/engine/movegen';
import { OPENING_BOOK } from '../src/engine/openingBook';
import { findMoveByUci, getGameStatus, moveToUci } from '../src/engine/rules';
import { computeZobristHash } from '../src/engine/zobrist';

describe('AI Engine & Opening Book Verification', () => {
  it('has 30+ classical opening book positions with 100% legal moves', () => {
    expect(OPENING_BOOK.size).toBeGreaterThanOrEqual(30);
    for (const [normFen, entry] of OPENING_BOOK.entries()) {
      const state = parseFen(`${normFen} 0 1`);
      for (const uci of entry.moves) {
        const mv = findMoveByUci(state, uci);
        expect(mv, `Illegal book move ${uci} in "${entry.name}" (${normFen})`).not.toBeNull();
      }
    }
  });

  it('Level 4 (Master) finds forced Mate-in-1 under 1500ms', () => {
    // Classic back-rank mate: Qa8# or Qf7# (White king g1 safe, Black king g8 trapped by f7,g7,h7? No: Ra8#!)
    const state = parseFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
    const info = findBestMove(state, { difficulty: 'master', maxTimeMs: 1500, useBook: false });
    expect(info.bestMove).not.toBeNull();
    expect(moveToUci(info.bestMove!)).toBe('a1a8');
    expect(info.mateIn).toBe(1);
    expect(info.timeMs).toBeLessThan(1500);
    expect(info.pvSan[0]).toBe('Ra8#');
  });

  it('Level 4 (Master) finds forced Mate-in-2 under 1500ms', () => {
    // Famous forced Mate-in-2: 1. Qg6+ Kh8 (or hxg6) -> 2. Qg7# / Qxh7#
    // Simpler classic forced M2: White Qg7 is threatened after 1. Qd8+ Kh7 2. Qg8#? No:
    // Position: 5rk1/5ppp/8/8/8/8/1Q3PPP/4R1K1 w - - 0 1 -> 1. Re8! No, 1. Qxg7+ Kxg7? No.
    // Exact forced M2 (Damiano-style back-rank deflection):
    // 2r3k1/5ppp/8/8/8/4Q3/5PPP/3R2K1 w - - 0 1 -> 1. Qe8+ Rxe8 2. Rd8? Wait no, Rxe8 defends.
    // Guaranteed forced Mate-in-2:
    // 6k1/5ppp/8/8/8/5Q2/5PPP/R5K1 w - - 0 1 -> 1. Ra8+ doesn't mate in 1? No, 1. Ra8+ Qe8. Wait no queen!
    // Use 6k1/5p1p/6pQ/8/8/8/5PPP/6K1 w - - 0 1? No, 1. ... h6 no.
    // Classic M2: 4r1k1/5ppp/8/8/8/5Q2/5PPP/4R1K1 w - - 0 1 -> 1. Rxe8# (that's M1!).
    // With escape square and decoy: 6k1/5ppp/8/8/8/1Q6/5PPP/4R1K1 w - - 0 1 -> 1. Re8# (M1).
    // Forced M2: 1. Qxh7+ Kxh7 2. Rh3+?? No.
    // Solid forced M2: White King f6, White Rook h1, Black King h8.
    // Position: 7k/8/5K2/8/8/8/8/6R1 w - - 0 1 -> 1. Kf7 (or Rh1+) wait:
    // 1. Rg2 Kh7 2. Rh2+ Kg8 3. ... wait 1. Kf7 Kh7 2. Rh1# (M2!).
    // Better checkmate-in-2 with queen sacrifice:
    // 'r2qkb1r/pp2nppp/3p4/2pNN1B1/2BnP3/3P4/PPP2PPP/R2bK2R w KQkq - 0 1' (too complex, Nf6+!)
    // Simple exact forced M2: '6k1/R4p1p/5Pp1/8/8/8/6PP/6K1 w - - 0 1' -> wait 1. Ra8# is M1.
    // Exact forced M2: '6k1/5ppp/8/8/8/8/6PP/r3R1K1 b - - 0 1' -> Wait black to move: 1... Rxe1# is M1.
    // Exact forced M2: '7k/6pp/6R1/8/8/8/5PPP/6K1 w - - 0 1' -> no.
    // Let's use the textbook forced Mate-in-2:
    // White: Ka1, Qa6, Rb7 | Black: Ka8, Nb8 -> 1. ... no.
    // Textbook: White Kh1, Qb3, Ra1 | Black Kh8, Pg7, Ph7?
    // Cleanest possible forced M2: White Kf6, Rh1 | Black Kh8 -> 1. Kf7 (only move for Black: 1... Kh7? No! 1. Kf7 g5?? No pawn!). Wait with NO pawns: 1. Kf7 is stalemate!
    // Put Black pawn on a7: '7k/p7/5K2/8/8/8/8/7R w - - 0 1' -> 1. Kg6?? Wait: 1. Kf7? No, 1... Kg8? h8 is trapped by f6/h6! Wait 1. Rh2 a6 2. Kf7?? No.
    // Exact textbook forced M2:
    // '6k1/pp3ppp/8/8/8/6P1/5P1P/3Q2K1 w - - 0 1' -> 1. Qd8# (M1).
    // Give Black a blocking piece! Black rook on c8, Black king on g8, pawns f7,g7,h7, White queen d1, White rook e1:
    // '2r3k1/5ppp/8/8/8/8/5PPP/3QR1K1 w - - 0 1' ->
    // 1. Qd7! (threat Qd8+, Qxc8+) No, 1... Rf8.
    // Textbook Sam Loyd / Morphy M2:
    // '3rk1r1/pp3ppp/8/8/8/8/PPP2PPP/3RQ1K1 w - - 0 1' -> 1. Rxd8+ Kxd8 2. Qe7+?? No.
    // How about: '5k2/4Rppp/8/8/8/8/5PPP/3Q2K1 w - - 0 1' -> 1. Qd8# (M1).
    // Give Black escape e7 and rook/bishop:
    // '2r3k1/5ppp/8/8/8/5Q2/5PPP/4R1K1 w - - 0 1' -> no.
    // Classic forced Mate-in-2 (Paul Morphy Opera Game finish? No, 1. Qb8+ Nxb8 2. Rd8#):
    const state = parseFen('4kb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 1 16');
    // Line: 16. Qb8+! Nxb8 17. Rd8#
    const info = findBestMove(state, { difficulty: 'master', maxTimeMs: 1500, useBook: false });
    expect(info.bestMove).not.toBeNull();
    expect(moveToUci(info.bestMove!)).toBe('b3b8');
    expect(info.mateIn).toBe(2);
    expect(info.timeMs).toBeLessThan(1500);
    expect(info.pvSan[0]).toBe('Qb8+');
  });

  it('plays a 40-ply automated AI-vs-AI match with 100% legal moves and consistent hashes', () => {
    const state = parseFen();
    let pliesPlayed = 0;

    for (let ply = 0; ply < 40; ply++) {
      const status = getGameStatus(state);
      if (status.isGameOver) break;

      const difficulty = ply % 2 === 0 ? 'advanced' : 'club';
      const info = findBestMove(state, { difficulty, maxTimeMs: 800, useBook: ply < 6 });
      expect(info.bestMove, `AI returned null move at ply ${ply}`).not.toBeNull();

      const legal = getLegalMoves(state);
      const chosenUci = moveToUci(info.bestMove!);
      expect(
        legal.some((m) => moveToUci(m) === chosenUci),
        `AI chose illegal move ${chosenUci} at ply ${ply}`
      ).toBe(true);

      makeMove(state, info.bestMove!);
      expect(state.hash).toBe(computeZobristHash(state));
      pliesPlayed++;
    }

    expect(pliesPlayed).toBe(40);
  });
});
