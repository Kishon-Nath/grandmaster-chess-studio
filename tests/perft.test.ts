import { describe, expect, it } from 'vitest';
import { parseFen } from '../src/engine/board';
import { perft } from '../src/engine/movegen';

describe('FIDE Perft Mathematical Verification', () => {
  it('Start Position (D1=20, D2=400, D3=8902, D4=197281)', () => {
    const state = parseFen('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(perft(state, 1)).toBe(20);
    expect(perft(state, 2)).toBe(400);
    expect(perft(state, 3)).toBe(8902);
    expect(perft(state, 4)).toBe(197281);
  });

  it('Kiwipete (D1=48, D2=2039, D3=97862)', () => {
    const state = parseFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1');
    expect(perft(state, 1)).toBe(48);
    expect(perft(state, 2)).toBe(2039);
    expect(perft(state, 3)).toBe(97862);
  });

  it('En Passant Pin Position (D1=14, D2=191, D3=2812, D4=43238)', () => {
    const state = parseFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1');
    expect(perft(state, 1)).toBe(14);
    expect(perft(state, 2)).toBe(191);
    expect(perft(state, 3)).toBe(2812);
    expect(perft(state, 4)).toBe(43238);
  });

  it('Castling & Promotion Trap (D1=44, D2=1486, D3=62379)', () => {
    const state = parseFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8');
    expect(perft(state, 1)).toBe(44);
    expect(perft(state, 2)).toBe(1486);
    expect(perft(state, 3)).toBe(62379);
  });

  it('Mirrored Position 4 (D1=6, D2=264, D3=9467)', () => {
    const state = parseFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1');
    expect(perft(state, 1)).toBe(6);
    expect(perft(state, 2)).toBe(264);
    expect(perft(state, 3)).toBe(9467);
  });
});
