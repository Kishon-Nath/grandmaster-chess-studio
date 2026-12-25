import {
  COLOR_BIT,
  EG_PST,
  EMPTY,
  INF_SCORE,
  MATE_SCORE,
  MATE_THRESHOLD,
  MAX_PHASE,
  MG_PST,
  PASSED_PAWN_EG,
  PASSED_PAWN_MG,
  PHASE_WEIGHT,
  PIECE_VALUE,
  PT_BISHOP,
  PT_PAWN,
  moveCaptured,
  moveFrom88,
  movePromo,
  moveTo88,
} from './constants';
import {
  cloneBoardState,
  countPositionRepetitions,
  isKingInCheck,
  makePackedMove,
  unmakePackedMove,
  unpackMove,
} from './board';
import { generatePseudoLegalPacked } from './movegen';
import { lookupBookMove, lookupOpeningName } from './openingBook';
import { isInsufficientMaterial, moveToSan } from './rules';
import type { BoardState, DifficultyLevel, EvalInfo } from './types';

const MAX_PLY = 64;
const TT_MAX_SIZE = 150_000;

const TT_EXACT = 0;
const TT_LOWER = 1; // beta cutoff (fail-high)
const TT_UPPER = 2; // alpha not improved (fail-low)

interface TTEntry {
  depth: number;
  score: number;
  flag: number;
  bestMove: number;
}

class SearchAbortedError extends Error {
  constructor() {
    super('Search aborted');
    this.name = 'SearchAbortedError';
  }
}

export interface SearchOptions {
  difficulty?: DifficultyLevel;
  maxTimeMs?: number;
  maxDepth?: number;
  useBook?: boolean;
  isAborted?: () => boolean;
}

/**
 * Evaluates a position statically from the SIDE TO MOVE's perspective (in centipawns).
 * Combines:
 * - Material + Tapered Middlegame/Endgame PeSTO Piece-Square Tables
 * - Bishop Pair (+30 cp)
 * - Doubled Pawn penalty (-12 cp mg / -18 cp eg)
 * - Isolated Pawn penalty (-14 cp mg / -16 cp eg)
 * - Passed Pawn bonus scaled by relative rank
 */
export function evaluatePosition(state: BoardState): number {
  const b = state.board;
  let mgScore = 0;
  let egScore = 0;
  let phase = 0;

  let wBishops = 0;
  let bBishops = 0;
  const wPawnsOnFile = new Uint8Array(8);
  const bPawnsOnFile = new Uint8Array(8);
  const wPawnMaxRank = new Int8Array(8).fill(-1);
  const bPawnMinRank = new Int8Array(8).fill(8);
  const wPawnSq: number[] = [];
  const bPawnSq: number[] = [];

  for (let r = 0; r < 8; r++) {
    const base = r << 4;
    for (let f = 0; f < 8; f++) {
      const sq88 = base | f;
      const p = b[sq88];
      if (p === EMPTY) continue;

      const isBlack = (p & COLOR_BIT) !== 0;
      const pt = p & 7;
      phase += PHASE_WEIGHT[pt];

      if (isBlack) {
        mgScore -= MG_PST[p][sq88];
        egScore -= EG_PST[p][sq88];
        if (pt === PT_BISHOP) bBishops++;
        else if (pt === PT_PAWN) {
          bPawnsOnFile[f]++;
          if (r < bPawnMinRank[f]) bPawnMinRank[f] = r;
          bPawnSq.push(sq88);
        }
      } else {
        mgScore += MG_PST[p][sq88];
        egScore += EG_PST[p][sq88];
        if (pt === PT_BISHOP) wBishops++;
        else if (pt === PT_PAWN) {
          wPawnsOnFile[f]++;
          if (r > wPawnMaxRank[f]) wPawnMaxRank[f] = r;
          wPawnSq.push(sq88);
        }
      }
    }
  }

  // Bishop pair bonus (+30 cp)
  if (wBishops >= 2) {
    mgScore += 30;
    egScore += 35;
  }
  if (bBishops >= 2) {
    mgScore -= 30;
    egScore -= 35;
  }

  // Doubled & isolated pawn penalties
  for (let f = 0; f < 8; f++) {
    const wc = wPawnsOnFile[f];
    if (wc > 1) {
      mgScore -= 12 * (wc - 1);
      egScore -= 18 * (wc - 1);
    }
    if (wc > 0) {
      const hasNeighbor = (f > 0 && wPawnsOnFile[f - 1] > 0) || (f < 7 && wPawnsOnFile[f + 1] > 0);
      if (!hasNeighbor) {
        mgScore -= 14;
        egScore -= 16;
      }
    }

    const bc = bPawnsOnFile[f];
    if (bc > 1) {
      mgScore += 12 * (bc - 1);
      egScore += 18 * (bc - 1);
    }
    if (bc > 0) {
      const hasNeighbor = (f > 0 && bPawnsOnFile[f - 1] > 0) || (f < 7 && bPawnsOnFile[f + 1] > 0);
      if (!hasNeighbor) {
        mgScore += 14;
        egScore += 16;
      }
    }
  }

  // Passed pawn bonus scaled by rank
  for (let i = 0; i < wPawnSq.length; i++) {
    const sq = wPawnSq[i];
    const r = sq >> 4;
    const f = sq & 7;
    let passed = true;
    for (let df = -1; df <= 1; df++) {
      const nf = f + df;
      if (nf < 0 || nf > 7) continue;
      // If there is a black pawn on nf at rank > r, it blocks/attacks this white pawn
      for (let br = r + 1; br < 7; br++) {
        if (b[(br << 4) | nf] === (COLOR_BIT | PT_PAWN)) {
          passed = false;
          break;
        }
      }
      if (!passed) break;
    }
    if (passed) {
      mgScore += PASSED_PAWN_MG[r];
      egScore += PASSED_PAWN_EG[r];
    }
  }

  for (let i = 0; i < bPawnSq.length; i++) {
    const sq = bPawnSq[i];
    const r = sq >> 4;
    const f = sq & 7;
    let passed = true;
    for (let df = -1; df <= 1; df++) {
      const nf = f + df;
      if (nf < 0 || nf > 7) continue;
      for (let wr = r - 1; wr > 0; wr--) {
        if (b[(wr << 4) | nf] === PT_PAWN) {
          passed = false;
          break;
        }
      }
      if (!passed) break;
    }
    if (passed) {
      const relRank = 7 - r;
      mgScore -= PASSED_PAWN_MG[relRank];
      egScore -= PASSED_PAWN_EG[relRank];
    }
  }

  // Smooth phase interpolation between MG and EG
  const mgPhase = phase > MAX_PHASE ? MAX_PHASE : phase;
  const egPhase = MAX_PHASE - mgPhase;
  const whiteEval = Math.round((mgScore * mgPhase + egScore * egPhase) / MAX_PHASE);
  return state.turn === 'w' ? whiteEval : -whiteEval;
}

class ChessSearcher {
  private tt = new Map<bigint, TTEntry>();
  private killers: Int32Array = new Int32Array(MAX_PLY * 2);
  private history: Int32Array = new Int32Array(128 * 128);
  private nodes = 0;
  private deadline = Infinity;
  private externalAbort?: () => boolean;
  private useTT = true;
  private useQuiescence = true;
  private useKillers = true;

  private checkTime(): void {
    if ((this.nodes & 2047) === 0) {
      if (this.externalAbort?.() || performance.now() >= this.deadline) {
        throw new SearchAbortedError();
      }
    }
  }

  private storeTT(hash: bigint, depth: number, score: number, flag: number, bestMove: number): void {
    if (!this.useTT) return;
    const existing = this.tt.get(hash);
    if (!existing || depth >= existing.depth) {
      if (!existing && this.tt.size >= TT_MAX_SIZE) {
        // Evict oldest ~25% entries efficiently when cap hit
        const targetDelete = Math.floor(TT_MAX_SIZE * 0.25);
        let removed = 0;
        for (const k of this.tt.keys()) {
          this.tt.delete(k);
          if (++removed >= targetDelete) break;
        }
      }
      this.tt.set(hash, { depth, score, flag, bestMove });
    }
  }

  private scoreMove(move: number, ttMove: number, ply: number, state: BoardState): number {
    if (move === ttMove) return 2_000_000;

    const captured = moveCaptured(move);
    const promo = movePromo(move);
    if (captured !== EMPTY || promo !== 0) {
      const attacker = state.board[moveFrom88(move)] & 7;
      const victim = captured & 7;
      // MVV-LVA: prioritize capturing high-value victims with low-value attackers
      return 1_000_000 + PIECE_VALUE[victim] * 10 - PIECE_VALUE[attacker] + PIECE_VALUE[promo] * 10;
    }

    if (this.useKillers && ply < MAX_PLY) {
      if (move === this.killers[ply * 2]) return 900_000;
      if (move === this.killers[ply * 2 + 1]) return 850_000;
    }

    return this.history[(moveFrom88(move) << 7) | moveTo88(move)];
  }

  private orderMoves(moves: number[], ttMove: number, ply: number, state: BoardState): number[] {
    const scores = new Int32Array(moves.length);
    for (let i = 0; i < moves.length; i++) {
      scores[i] = this.scoreMove(moves[i], ttMove, ply, state);
    }
    // Insertion sort is very fast for chess move lists (typically 25-40 moves)
    for (let i = 1; i < moves.length; i++) {
      const m = moves[i];
      const s = scores[i];
      let j = i - 1;
      while (j >= 0 && scores[j] < s) {
        moves[j + 1] = moves[j];
        scores[j + 1] = scores[j];
        j--;
      }
      moves[j + 1] = m;
      scores[j + 1] = s;
    }
    return moves;
  }

  private quiescence(state: BoardState, alpha: number, beta: number, ply: number): number {
    this.nodes++;
    this.checkTime();

    if (ply >= MAX_PLY) {
      return evaluatePosition(state);
    }

    const inCheck = isKingInCheck(state, state.turn);
    let standPat = -INF_SCORE;
    if (!inCheck) {
      standPat = evaluatePosition(state);
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    }

    const moves = generatePseudoLegalPacked(state, [], !inCheck);
    this.orderMoves(moves, 0, ply, state);

    const movingColor = state.turn;
    let legalCount = 0;

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      makePackedMove(state, m, false);
      if (isKingInCheck(state, movingColor)) {
        unmakePackedMove(state, false);
        continue;
      }
      legalCount++;

      const score = -this.quiescence(state, -beta, -alpha, ply + 1);
      unmakePackedMove(state, false);

      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }

    if (inCheck && legalCount === 0) {
      return -MATE_SCORE + ply;
    }

    return alpha;
  }

  private negamax(state: BoardState, depth: number, alpha: number, beta: number, ply: number): number {
    this.nodes++;
    this.checkTime();

    if (ply > 0) {
      if (state.halfmoveClock >= 100 || countPositionRepetitions(state) >= 3 || isInsufficientMaterial(state)) {
        return 0;
      }
    }

    const inCheck = isKingInCheck(state, state.turn);
    // Check extension (limited so it cannot explode)
    const effectiveDepth = inCheck && ply < MAX_PLY - 4 ? depth + 1 : depth;

    if (effectiveDepth <= 0 || ply >= MAX_PLY) {
      return this.useQuiescence
        ? this.quiescence(state, alpha, beta, ply)
        : evaluatePosition(state);
    }

    const origAlpha = alpha;
    let ttMove = 0;

    if (this.useTT) {
      const ttEntry = this.tt.get(state.hash);
      if (ttEntry) {
        ttMove = ttEntry.bestMove;
        if (ttEntry.depth >= effectiveDepth && ply > 0) {
          let ttScore = ttEntry.score;
          if (ttScore > MATE_THRESHOLD) ttScore -= ply;
          else if (ttScore < -MATE_THRESHOLD) ttScore += ply;

          if (ttEntry.flag === TT_EXACT) return ttScore;
          if (ttEntry.flag === TT_LOWER && ttScore >= beta) return ttScore;
          if (ttEntry.flag === TT_UPPER && ttScore <= alpha) return ttScore;
        }
      }
    }

    const moves = generatePseudoLegalPacked(state, [], false);
    this.orderMoves(moves, ttMove, ply, state);

    const movingColor = state.turn;
    let legalCount = 0;
    let bestScore = -INF_SCORE;
    let bestMove = 0;

    for (let i = 0; i < moves.length; i++) {
      const m = moves[i];
      makePackedMove(state, m, true);
      if (isKingInCheck(state, movingColor)) {
        unmakePackedMove(state, true);
        continue;
      }
      legalCount++;

      const score = -this.negamax(state, effectiveDepth - 1, -beta, -alpha, ply + 1);
      unmakePackedMove(state, true);

      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
      if (score > alpha) {
        alpha = score;
      }
      if (alpha >= beta) {
        // Cutoff: record quiet killer move & history
        if (moveCaptured(m) === EMPTY && movePromo(m) === 0 && ply < MAX_PLY) {
          if (this.useKillers && this.killers[ply * 2] !== m) {
            this.killers[ply * 2 + 1] = this.killers[ply * 2];
            this.killers[ply * 2] = m;
          }
          const idx = (moveFrom88(m) << 7) | moveTo88(m);
          this.history[idx] = Math.min(this.history[idx] + effectiveDepth * effectiveDepth, 800_000);
        }
        break;
      }
    }

    if (legalCount === 0) {
      return inCheck ? -MATE_SCORE + ply : 0;
    }

    // Store in TT with mate distance adjusted relative to node ply
    let storeScore = bestScore;
    if (storeScore > MATE_THRESHOLD) storeScore += ply;
    else if (storeScore < -MATE_THRESHOLD) storeScore -= ply;

    let flag = TT_EXACT;
    if (bestScore <= origAlpha) flag = TT_UPPER;
    else if (bestScore >= beta) flag = TT_LOWER;

    this.storeTT(state.hash, effectiveDepth, storeScore, flag, bestMove);
    return bestScore;
  }

  private extractPvSan(rootState: BoardState, firstMove: number, maxLen = 8): string[] {
    const pv: string[] = [];
    const seen = new Set<bigint>();
    const s = cloneBoardState(rootState);
    let current = firstMove;

    for (let i = 0; i < maxLen && current !== 0; i++) {
      if (seen.has(s.hash)) break;
      seen.add(s.hash);

      const legal = generatePseudoLegalPacked(s, [], false).filter((m) => {
        const mc = s.turn;
        makePackedMove(s, m, false);
        const ok = !isKingInCheck(s, mc);
        unmakePackedMove(s, false);
        return ok;
      });
      if (!legal.includes(current)) break;

      const mv = unpackMove(current);
      pv.push(moveToSan(s, mv));
      makePackedMove(s, current, true);

      const nextEntry = this.tt.get(s.hash);
      current = nextEntry ? nextEntry.bestMove : 0;
    }

    return pv;
  }

  public search(rootInput: BoardState, options: SearchOptions = {}): EvalInfo {
    const startTime = performance.now();
    const difficulty = options.difficulty ?? 'master';
    const useBook = options.useBook ?? difficulty !== 'beginner';
    this.externalAbort = options.isAborted;
    this.nodes = 0;
    this.killers.fill(0);
    this.history.fill(0);

    const root = cloneBoardState(rootInput);
    const openingName = lookupOpeningName(root);

    // Check opening book for Club (30% chance to vary out of book), Advanced, Master
    if (useBook) {
      const skipBook = difficulty === 'club' && Math.random() < 0.30;
      if (!skipBook) {
        const book = lookupBookMove(root);
        if (book) {
          const whiteScore = root.turn === 'w' ? evaluatePosition(root) : -evaluatePosition(root);
          const san = moveToSan(root, book.move);
          return {
            bestMove: book.move,
            scoreCp: whiteScore,
            mateIn: null,
            depth: 0,
            nodes: 1,
            nps: 1000,
            pvSan: [san],
            timeMs: Math.max(1, Math.round(performance.now() - startTime)),
            fromBook: true,
            openingName: book.openingName,
          };
        }
      }
    }

    // Configure search parameters per difficulty
    let targetDepth = 4;
    let timeCapMs = 1500;
    if (difficulty === 'beginner') {
      targetDepth = 1;
      timeCapMs = 300;
      this.useTT = false;
      this.useQuiescence = false;
      this.useKillers = false;
    } else if (difficulty === 'club') {
      targetDepth = 2;
      timeCapMs = 600;
      this.useTT = true;
      this.useQuiescence = false;
      this.useKillers = false;
    } else if (difficulty === 'advanced') {
      targetDepth = 3;
      timeCapMs = 1000;
      this.useTT = true;
      this.useQuiescence = true;
      this.useKillers = false;
    } else {
      // Master: Iterative Deepening Depth 4–5 with hard 1500ms cap
      targetDepth = options.maxDepth ?? 5;
      timeCapMs = options.maxTimeMs ?? 1500;
      this.useTT = true;
      this.useQuiescence = true;
      this.useKillers = true;
    }

    if (options.maxDepth !== undefined) targetDepth = options.maxDepth;
    if (options.maxTimeMs !== undefined) timeCapMs = options.maxTimeMs;
    this.deadline = startTime + timeCapMs;

    // Generate all strictly legal root moves
    const pseudo = generatePseudoLegalPacked(root, [], false);
    const rootMoves: number[] = [];
    const movingColor = root.turn;
    for (let i = 0; i < pseudo.length; i++) {
      makePackedMove(root, pseudo[i], false);
      if (!isKingInCheck(root, movingColor)) rootMoves.push(pseudo[i]);
      unmakePackedMove(root, false);
    }

    if (rootMoves.length === 0) {
      const inCheck = isKingInCheck(root, root.turn);
      const sideScore = inCheck ? -MATE_SCORE : 0;
      const whiteScore = root.turn === 'w' ? sideScore : -sideScore;
      return {
        bestMove: null,
        scoreCp: whiteScore,
        mateIn: inCheck ? (root.turn === 'w' ? -1 : 1) : null,
        depth: 0,
        nodes: 0,
        nps: 0,
        pvSan: [],
        timeMs: Math.max(0, Math.round(performance.now() - startTime)),
        fromBook: false,
        openingName,
      };
    }

    let bestMovePacked = rootMoves[0];
    let bestSideScore = -INF_SCORE;
    let completedDepth = 0;
    let rootScored: Array<{ move: number; score: number }> = [];

    for (let depth = 1; depth <= targetDepth; depth++) {
      const currentScored: Array<{ move: number; score: number }> = [];
      let iterBestMove = bestMovePacked;
      let iterBestScore = -INF_SCORE;
      let alpha = -INF_SCORE;
      const beta = INF_SCORE;

      // Order root moves with previous iteration's best first
      this.orderMoves(rootMoves, bestMovePacked, 0, root);

      try {
        for (let i = 0; i < rootMoves.length; i++) {
          const m = rootMoves[i];
          makePackedMove(root, m, true);
          const score = -this.negamax(root, depth - 1, -beta, -alpha, 1);
          unmakePackedMove(root, true);

          currentScored.push({ move: m, score });

          if (score > iterBestScore) {
            iterBestScore = score;
            iterBestMove = m;
          }
          if (score > alpha) {
            alpha = score;
          }
        }

        bestMovePacked = iterBestMove;
        bestSideScore = iterBestScore;
        completedDepth = depth;
        rootScored = currentScored;
        this.storeTT(root.hash, depth, bestSideScore, TT_EXACT, bestMovePacked);

        // Stop early if we found a forced mate at this depth
        if (Math.abs(bestSideScore) > MATE_THRESHOLD) {
          break;
        }

        // Stop starting a deeper iteration if we already used > 55% of time cap (for master)
        if (difficulty === 'master' && depth >= 4 && performance.now() - startTime > timeCapMs * 0.55) {
          break;
        }
      } catch (err) {
        if (err instanceof SearchAbortedError) {
          // Keep the last fully completed iteration's best move
          break;
        }
        throw err;
      }
    }

    // Beginner variety: select randomly among top 3 moves within 180 cp of best
    if (difficulty === 'beginner' && rootScored.length > 1) {
      rootScored.sort((a, b) => b.score - a.score);
      const topScore = rootScored[0].score;
      const candidates = rootScored
        .slice(0, 3)
        .filter((entry) => topScore - entry.score <= 180);
      if (candidates.length > 0) {
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        bestMovePacked = chosen.move;
        bestSideScore = chosen.score;
      }
    }

    const elapsedMs = Math.max(1, Math.round(performance.now() - startTime));
    const nps = Math.round((this.nodes / elapsedMs) * 1000);
    const bestMove = unpackMove(bestMovePacked);
    const pvSan = this.extractPvSan(root, bestMovePacked, Math.max(completedDepth, 4));
    if (pvSan.length === 0) {
      pvSan.push(moveToSan(root, bestMove));
    }

    // Convert score & mateIn to White's perspective
    const whiteScore = root.turn === 'w' ? bestSideScore : -bestSideScore;
    let mateIn: number | null = null;
    if (Math.abs(whiteScore) > MATE_THRESHOLD) {
      const pliesToMate = MATE_SCORE - Math.abs(whiteScore);
      const movesToMate = Math.max(1, Math.ceil(pliesToMate / 2));
      mateIn = whiteScore > 0 ? movesToMate : -movesToMate;
    }

    return {
      bestMove,
      scoreCp: whiteScore,
      mateIn,
      depth: Math.max(completedDepth, 1),
      nodes: this.nodes,
      nps,
      pvSan,
      timeMs: elapsedMs,
      fromBook: false,
      openingName,
    };
  }
}

/**
 * Computes the best move and full telemetry for a given BoardState.
 */
export function findBestMove(state: BoardState, options: SearchOptions = {}): EvalInfo {
  const searcher = new ChessSearcher();
  return searcher.search(state, options);
}

/**
 * Formats an EvalInfo score cleanly for the Eval bar and telemetry panels.
 */
export function formatEvalScore(scoreCp: number, mateIn: number | null): string {
  if (mateIn !== null) {
    return mateIn > 0 ? `M${mateIn}` : `-M${Math.abs(mateIn)}`;
  }
  const pawns = scoreCp / 100;
  if (Math.abs(pawns) < 0.05) return '0.0';
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(1)}`;
}

/**
 * Maps centipawns to White's eval bar fill percentage [4, 96] via smooth sigmoid.
 */
export function evalToWhitePercent(scoreCp: number, mateIn: number | null): number {
  if (mateIn !== null) {
    return mateIn > 0 ? 96 : 4;
  }
  const clamped = Math.max(-1500, Math.min(1500, scoreCp));
  const sigmoid = 1 / (1 + Math.exp(-clamped / 320));
  return Math.max(4, Math.min(96, sigmoid * 100));
}
