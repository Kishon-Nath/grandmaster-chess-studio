import { parseFen, makeMove } from './board';
import { findBestMove, type SearchOptions } from './ai';
import { findMoveByUci } from './rules';
import type { BoardState, DifficultyLevel, EvalInfo } from './types';

export interface AiWorkerRequest {
  id: number;
  fen: string;
  historyUci: string[];
  initialFen?: string;
  difficulty: DifficultyLevel;
  maxTimeMs?: number;
  maxDepth?: number;
  useBook?: boolean;
}

export interface AiWorkerResponse {
  id: number;
  ok: boolean;
  result?: EvalInfo;
  error?: string;
}

function reconstructState(req: AiWorkerRequest): BoardState {
  if (req.initialFen && req.historyUci.length > 0) {
    const state = parseFen(req.initialFen);
    for (const uci of req.historyUci) {
      const mv = findMoveByUci(state, uci);
      if (!mv) break;
      makeMove(state, mv);
    }
    return state;
  }
  return parseFen(req.fen);
}

// Web Worker message listener (runs only in Worker global scope)
const isWorkerContext =
  typeof self !== 'undefined' &&
  typeof (self as unknown as { document?: unknown }).document === 'undefined' &&
  typeof (self as unknown as { postMessage?: unknown }).postMessage === 'function';

if (isWorkerContext) {
  let activeId = -1;

  self.addEventListener('message', (event: MessageEvent<AiWorkerRequest | { type: 'abort'; id: number }>) => {
    const data = event.data;
    if ('type' in data && data.type === 'abort') {
      if (data.id === activeId) activeId = -1;
      return;
    }

    const req = data as AiWorkerRequest;
    activeId = req.id;

    try {
      const state = reconstructState(req);
      const result = findBestMove(state, {
        difficulty: req.difficulty,
        maxTimeMs: req.maxTimeMs,
        maxDepth: req.maxDepth,
        useBook: req.useBook,
        isAborted: () => activeId !== req.id,
      });

      if (activeId !== req.id) return;
      const response: AiWorkerResponse = { id: req.id, ok: true, result };
      self.postMessage(response);
    } catch (err) {
      const response: AiWorkerResponse = {
        id: req.id,
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      };
      self.postMessage(response);
    }
  });
}

/**
 * Main-thread AI client managing the Vite Web Worker with clean abort support
 * and transparent async main-thread fallback if Worker creation fails.
 */
export class AiEngineClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<
    number,
    { resolve: (res: EvalInfo) => void; reject: (err: Error) => void }
  >();
  private workerFailed = false;
  private fallbackTimer: number | null = null;

  private ensureWorker(): Worker | null {
    if (this.workerFailed) return null;
    if (this.worker) return this.worker;

    try {
      this.worker = new Worker(new URL('./ai.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.addEventListener('message', (event: MessageEvent<AiWorkerResponse>) => {
        const res = event.data;
        const entry = this.pending.get(res.id);
        if (!entry) return;
        this.pending.delete(res.id);
        if (res.ok && res.result) {
          entry.resolve(res.result);
        } else {
          entry.reject(new Error(res.error ?? 'AI search failed'));
        }
      });
      this.worker.addEventListener('error', () => {
        this.workerFailed = true;
        this.worker?.terminate();
        this.worker = null;
      });
      return this.worker;
    } catch {
      this.workerFailed = true;
      return null;
    }
  }

  public abortAll(): void {
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.worker) {
      for (const id of this.pending.keys()) {
        this.worker.postMessage({ type: 'abort', id });
      }
      // Terminate and recreate on next request for instant hard cancellation
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, entry] of this.pending) {
      entry.reject(new Error('AI_ABORTED'));
    }
    this.pending.clear();
  }

  public requestMove(
    fen: string,
    options: SearchOptions & { initialFen?: string; historyUci?: string[] }
  ): Promise<EvalInfo> {
    const id = this.nextId++;
    const req: AiWorkerRequest = {
      id,
      fen,
      initialFen: options.initialFen,
      historyUci: options.historyUci ?? [],
      difficulty: options.difficulty ?? 'master',
      maxTimeMs: options.maxTimeMs,
      maxDepth: options.maxDepth,
      useBook: options.useBook,
    };

    const worker = this.ensureWorker();
    if (worker) {
      return new Promise<EvalInfo>((resolve, reject) => {
        this.pending.set(id, { resolve, reject });
        worker.postMessage(req);
      });
    }

    // Transparent async main-thread fallback
    return new Promise<EvalInfo>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.fallbackTimer = window.setTimeout(() => {
        this.fallbackTimer = null;
        if (!this.pending.has(id)) return;
        this.pending.delete(id);
        try {
          const state = reconstructState(req);
          const result = findBestMove(state, {
            difficulty: req.difficulty,
            maxTimeMs: req.maxTimeMs,
            maxDepth: req.maxDepth,
            useBook: req.useBook,
          });
          resolve(result);
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      }, 16);
    });
  }

  public dispose(): void {
    this.abortAll();
    this.worker?.terminate();
    this.worker = null;
  }
}
