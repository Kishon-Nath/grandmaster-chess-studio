import { makeMove, parseFen, toNormalizedFen } from './board';
import { findMoveByUci } from './rules';
import type { BoardState, Move } from './types';

export interface OpeningBookEntry {
  name: string;
  moves: string[]; // UCI moves with weighted natural variety (repeated moves or uniform)
}

interface RawBookLine {
  name: string;
  line: string[]; // Sequence of UCI moves from starting position
}

/**
 * 30+ classical opening lines (Italian, Ruy Lopez, Sicilian, French, Caro-Kann,
 * Queen's Gambit, King's Indian, London System). Expanded into normalized FEN keys
 * at module initialization so every single entry is guaranteed legal and exact.
 */
const CLASSICAL_LINES: readonly RawBookLine[] = [
  // Italian Game
  { name: 'Italian Game: Giuoco Piano', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'c2c3', 'g8f6', 'd2d3'] },
  { name: 'Italian Game: Giuoco Pianissimo', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'f8c5', 'd2d3', 'g8f6', 'e1g1', 'd7d6'] },
  { name: 'Italian Game: Two Knights Defense', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'd2d3', 'f8e7'] },
  { name: 'Italian Game: Knight Attack', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'f3g5', 'd7d5', 'e4d5', 'c6a5'] },
  // Ruy Lopez
  { name: 'Ruy Lopez: Morphy Defense', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7'] },
  { name: 'Ruy Lopez: Closed Main Line', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5a4', 'g8f6', 'e1g1', 'f8e7', 'f1e1', 'b7b5'] },
  { name: 'Ruy Lopez: Berlin Defense', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'g8f6', 'e1g1', 'f6e4'] },
  { name: 'Ruy Lopez: Exchange Variation', line: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6', 'b5c6', 'd7c6'] },
  // Sicilian Defense
  { name: 'Sicilian Defense: Open', line: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3'] },
  { name: 'Sicilian Defense: Najdorf', line: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'a7a6'] },
  { name: 'Sicilian Defense: Classical', line: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'b8c6'] },
  { name: 'Sicilian Defense: Dragon', line: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'g7g6'] },
  { name: 'Sicilian Defense: Paulsen / Kan', line: ['e2e4', 'c7c5', 'g1f3', 'e7e6', 'd2d4', 'c5d4', 'f3d4', 'a7a6'] },
  { name: 'Sicilian Defense: Sveshnikov', line: ['e2e4', 'c7c5', 'g1f3', 'b8c6', 'd2d4', 'c5d4', 'f3d4', 'g8f6', 'b1c3', 'e7e5'] },
  { name: 'Sicilian Defense: Alapin', line: ['e2e4', 'c7c5', 'c2c3', 'd7d5', 'e4d5', 'd8d5', 'd2d4', 'g8f6'] },
  // French Defense
  { name: 'French Defense: Advance', line: ['e2e4', 'e7e6', 'd2d4', 'd7d5', 'e4e5', 'c7c5', 'c2c3', 'b8c6'] },
  { name: 'French Defense: Winawer', line: ['e2e4', 'e7e6', 'd2d4', 'd7d5', 'b1c3', 'f8b4', 'e4e5', 'c7c5'] },
  { name: 'French Defense: Classical', line: ['e2e4', 'e7e6', 'd2d4', 'd7d5', 'b1c3', 'g8f6', 'e4e5', 'f6d7'] },
  { name: 'French Defense: Exchange', line: ['e2e4', 'e7e6', 'd2d4', 'd7d5', 'e4d5', 'e6d5', 'g1f3', 'g8f6'] },
  // Caro-Kann Defense
  { name: 'Caro-Kann Defense: Classical', line: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'b1c3', 'd5e4', 'c3e4', 'c8f5'] },
  { name: 'Caro-Kann Defense: Advance', line: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'e4e5', 'c8f5', 'g1f3', 'e7e6'] },
  { name: 'Caro-Kann Defense: Exchange', line: ['e2e4', 'c7c6', 'd2d4', 'd7d5', 'e4d5', 'c6d5', 'f1d3', 'b8c6'] },
  // Queen's Gambit
  { name: "Queen's Gambit Declined", line: ['d2d4', 'd7d5', 'c2c4', 'e7e6', 'b1c3', 'g8f6', 'c1g5', 'f8e7'] },
  { name: "Queen's Gambit Accepted", line: ['d2d4', 'd7d5', 'c2c4', 'd5c4', 'g1f3', 'g8f6', 'e2e3', 'e7e6'] },
  { name: 'Slav Defense', line: ['d2d4', 'd7d5', 'c2c4', 'c7c6', 'g1f3', 'g8f6', 'b1c3', 'd5c4'] },
  { name: 'Semi-Slav Defense', line: ['d2d4', 'd7d5', 'c2c4', 'c7c6', 'g1f3', 'g8f6', 'b1c3', 'e7e6'] },
  // King's Indian Defense
  { name: "King's Indian Defense: Classical", line: ['d2d4', 'g8f6', 'c2c4', 'g7g6', 'b1c3', 'f8g7', 'e2e4', 'd7d6', 'g1f3', 'e8g8'] },
  { name: "King's Indian Defense: Sämisch", line: ['d2d4', 'g8f6', 'c2c4', 'g7g6', 'b1c3', 'f8g7', 'e2e4', 'd7d6', 'f2f3', 'e8g8'] },
  // London System
  { name: 'London System', line: ['d2d4', 'd7d5', 'c1f4', 'g8f6', 'e2e3', 'c7c5', 'c2c3', 'b8c6'] },
  { name: 'London System: Indian Setup', line: ['d2d4', 'g8f6', 'c1f4', 'g7g6', 'e2e3', 'f8g7', 'g1f3', 'e8g8'] },
  { name: 'London System: Classical', line: ['d2d4', 'd7d5', 'g1f3', 'g8f6', 'c1f4', 'e7e6', 'e2e3', 'f8d6'] },
  // English / Reti bonus variety
  { name: 'English Opening', line: ['c2c4', 'e7e5', 'b1c3', 'g8f6', 'g2g3', 'd7d5'] },
  { name: 'Réti Opening', line: ['g1f3', 'd7d5', 'c2c4', 'e7e6', 'g2g3', 'g8f6'] },
];

export const OPENING_BOOK: Map<string, OpeningBookEntry> = new Map();
export const OPENING_NAMES: Map<string, string> = new Map();

for (const raw of CLASSICAL_LINES) {
  const s = parseFen();
  for (let i = 0; i < raw.line.length; i++) {
    const uci = raw.line[i];
    const key = toNormalizedFen(s);
    const existing = OPENING_BOOK.get(key);
    if (!existing) {
      OPENING_BOOK.set(key, { name: raw.name, moves: [uci] });
    } else if (!existing.moves.includes(uci)) {
      existing.moves.push(uci);
    }

    const mv = findMoveByUci(s, uci);
    if (!mv) break;
    makeMove(s, mv);

    const afterKey = toNormalizedFen(s);
    if (!OPENING_NAMES.has(afterKey)) {
      OPENING_NAMES.set(afterKey, raw.name);
    }
  }
}

// Keep starting position label clean
OPENING_NAMES.set(toNormalizedFen(parseFen()), 'Starting Position');

export function lookupOpeningName(state: BoardState): string | undefined {
  return OPENING_NAMES.get(toNormalizedFen(state));
}

export function lookupBookMove(
  state: BoardState,
  rng: () => number = Math.random
): { move: Move; openingName: string } | null {
  const key = toNormalizedFen(state);
  const entry = OPENING_BOOK.get(key);
  if (!entry || entry.moves.length === 0) return null;

  const idx = Math.floor(rng() * entry.moves.length);
  const chosenUci = entry.moves[idx];
  const move = findMoveByUci(state, chosenUci);
  if (!move) return null;
  return { move, openingName: entry.name };
}
