import { evaluatePosition } from '../engine/ai';
import { AiEngineClient } from '../engine/ai.worker';
import {
  getPieceAt,
  makeMove,
  parseFen,
  toFen,
  unmakeMove,
  validateFen,
} from '../engine/board';
import {
  STARTING_FEN,
  oppositeColor,
} from '../engine/constants';
import { getLegalMoves, getLegalMovesFrom } from '../engine/movegen';
import { lookupOpeningName } from '../engine/openingBook';
import {
  buildPgn,
  findMoveByUci,
  getGameStatus,
  getKingSquare64,
  getTimeoutStatus,
  moveToSan,
  moveToUci,
} from '../engine/rules';
import type {
  BoardState,
  Color,
  EvalInfo,
  GameStatus,
  Move,
  MoveHistoryEntry,
  PieceType,
  PromotionPieceType,
} from '../engine/types';
import { ChessAudio } from '../ui/audio';
import { BoardView } from '../ui/boardView';
import { ModalsView } from '../ui/modalsView';
import {
  PanelsView,
  TIME_CONTROLS,
  type StudioSettings,
  type TimeControl,
} from '../ui/panelsView';

const STORAGE_KEY = 'grandmaster-chess-studio:v1';

const DEFAULT_SETTINGS: StudioSettings = {
  mode: 'vs_ai',
  sideChoice: 'w',
  difficulty: 'master',
  timeControlId: '10+0',
  theme: 'green',
  soundEnabled: true,
  showCoordinates: true,
  showLegalHints: true,
  autoFlip2P: false,
};

interface PersistedState {
  settings: StudioSettings;
  humanColor: Color;
  flipped: boolean;
  initialFen: string;
  historyUci: string[];
  whiteClockMs: number;
  blackClockMs: number;
  terminalStatus?: GameStatus | null;
}

const MATERIAL_ORDER: readonly PieceType[] = ['q', 'r', 'b', 'n', 'p'];
const MATERIAL_POINTS: Record<PieceType, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const STARTING_COUNTS: Record<PieceType, number> = { p: 8, n: 2, b: 2, r: 2, q: 1, k: 1 };

export class GameController {
  private rootEl: HTMLElement;
  private settings: StudioSettings;
  private humanColor: Color = 'w';
  private flipped = false;
  private initialFen: string = STARTING_FEN;
  private liveState: BoardState;
  private history: MoveHistoryEntry[] = [];
  private viewPly = 0;
  private selectedSq: number | null = null;
  private selectedLegalMoves: Move[] = [];
  private pendingPromotion: { from: number; to: number; color: Color } | null = null;
  private hintArrow: { from: number; to: number } | null = null;
  private lastEval: EvalInfo | null = null;
  private terminalStatus: GameStatus | null = null;
  private isAiThinking = false;
  private pendingAnimateMove: { from: number; to: number; color: Color; piece: PieceType } | null = null;

  private whiteClockMs = 600_000;
  private blackClockMs = 600_000;
  private clockTimerId: number | null = null;
  private lastClockTickAt = 0;
  private aiLoopTimerId: number | null = null;
  private activeAiRequestToken = 0;

  private audio: ChessAudio;
  private aiClient: AiEngineClient;
  private boardView: BoardView;
  private panelsView: PanelsView;
  private modalsView: ModalsView;

  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundResize: () => void;

  constructor(rootEl: HTMLElement) {
    this.rootEl = rootEl;
    this.settings = { ...DEFAULT_SETTINGS };
    this.liveState = parseFen(STARTING_FEN);
    this.audio = new ChessAudio();
    this.aiClient = new AiEngineClient();

    this.boardView = new BoardView({
      onSquareSelect: (sq) => this.handleSquareSelect(sq),
      onMoveAttempt: (from, to, viaDrag) => this.handleMoveAttempt(from, to, viaDrag),
      onPromotionSelect: (promo) => this.handlePromotionSelect(promo),
      onPromotionCancel: () => this.cancelPromotion(),
      onIllegalDrop: () => this.audio.play('illegal'),
      onUserPointerAction: () => this.audio.unlock(),
    });

    this.panelsView = new PanelsView(
      {
        onSettingChange: (k, v) => this.handleSettingChange(k, v),
        onNewGame: () => this.requestNewGame(),
        onFlipBoard: () => this.flipBoard(),
        onJumpToPly: (ply) => this.jumpToPly(ply),
        onUndo: () => this.handleUndo(),
        onHint: () => void this.handleHint(),
        onDrawOffer: () => this.handleDrawOffer(),
        onResign: () => this.handleResign(),
        onCopyFen: () => void this.copyFen(),
        onLoadFen: (fen) => this.loadFen(fen),
        onCopyPgn: () => void this.copyPgn(),
        onDownloadPgn: () => this.downloadPgn(),
        onTabChange: () => {
          this.panelsView.renderEval(this.lastEval, this.flipped);
        },
      },
      this.boardView.frameEl
    );

    this.rootEl.appendChild(this.panelsView.shellEl);
    this.modalsView = new ModalsView(document.body);

    this.boundKeyDown = (e: KeyboardEvent) => this.handleKeyDown(e);
    this.boundResize = () => this.panelsView.renderEval(this.lastEval, this.flipped);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('resize', this.boundResize);

    // Restore saved session if present
    const restored = this.restoreFromStorage();
    if (!restored) {
      this.resetClocks();
      this.refreshStaticEval();
    }

    this.audio.setEnabled(this.settings.soundEnabled);
    this.renderAll();
    this.startClockLoop();
    this.maybeTriggerAiTurn();
  }

  public dispose(): void {
    this.aiClient.dispose();
    this.boardView.dispose();
    if (this.clockTimerId !== null) window.clearInterval(this.clockTimerId);
    if (this.aiLoopTimerId !== null) window.clearTimeout(this.aiLoopTimerId);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('resize', this.boundResize);
  }

  private getTimeControl(): TimeControl {
    return (
      TIME_CONTROLS.find((tc) => tc.id === this.settings.timeControlId) ??
      TIME_CONTROLS[3]
    );
  }

  private resetClocks(): void {
    const tc = this.getTimeControl();
    this.whiteClockMs = tc.initialMs;
    this.blackClockMs = tc.initialMs;
    this.lastClockTickAt = performance.now();
  }

  private getEffectiveStatus(): GameStatus {
    if (this.terminalStatus) return this.terminalStatus;
    return getGameStatus(this.liveState);
  }

  private getViewedState(): BoardState {
    if (this.viewPly >= this.history.length) {
      return this.liveState;
    }
    if (this.viewPly === 0) {
      return parseFen(this.initialFen);
    }
    // Replay from initialFen to preserve exact repetition context cleanly
    const s = parseFen(this.initialFen);
    for (let i = 0; i < this.viewPly; i++) {
      makeMove(s, this.history[i].move);
    }
    return s;
  }

  private isHumanTurn(): boolean {
    if (this.viewPly < this.history.length) return false;
    if (this.getEffectiveStatus().isGameOver) return false;
    if (this.settings.mode === 'ai_vs_ai') return false;
    if (this.settings.mode === 'local_2p') return true;
    return this.liveState.turn === this.humanColor && !this.isAiThinking;
  }

  private handleSettingChange<K extends keyof StudioSettings>(
    key: K,
    value: StudioSettings[K]
  ): void {
    this.settings[key] = value;

    if (key === 'soundEnabled') {
      this.audio.setEnabled(value as boolean);
    }
    if (key === 'timeControlId' && this.history.length === 0) {
      this.resetClocks();
    }
    if (key === 'mode' || key === 'sideChoice') {
      // Prompt clean start only if game is already in progress; otherwise start immediately
      if (this.history.length === 0) {
        this.startNewGame(this.initialFen);
        return;
      }
      this.panelsView.renderSettings(this.settings);
      this.saveToStorage();
      this.modalsView.showToast('Start a New Game to apply match setup changes.', 'info', 2400);
      return;
    }

    if (key === 'difficulty' && this.settings.mode === 'vs_ai') {
      this.panelsView.renderSettings(this.settings);
      this.renderPlayerBars();
      this.saveToStorage();
      return;
    }

    this.saveToStorage();
    this.renderAll();
  }

  private requestNewGame(): void {
    const status = this.getEffectiveStatus();
    if (this.history.length > 0 && !status.isGameOver) {
      this.modalsView.showConfirm({
        title: 'Start a New Game?',
        message: 'Your current game in progress will be reset.',
        confirmLabel: 'Start New Game',
        onConfirm: () => this.startNewGame(STARTING_FEN),
      });
      return;
    }
    this.startNewGame(STARTING_FEN);
  }

  private startNewGame(fen: string): void {
    this.cancelActiveAi();
    this.modalsView.closeModal();

    this.initialFen = fen;
    this.liveState = parseFen(fen);
    this.history = [];
    this.viewPly = 0;
    this.selectedSq = null;
    this.selectedLegalMoves = [];
    this.pendingPromotion = null;
    this.hintArrow = null;
    this.terminalStatus = null;
    this.pendingAnimateMove = null;
    this.boardView.clearAnnotations();

    if (this.settings.mode === 'vs_ai') {
      if (this.settings.sideChoice === 'random') {
        this.humanColor = Math.random() < 0.5 ? 'w' : 'b';
      } else {
        this.humanColor = this.settings.sideChoice;
      }
      this.flipped = this.humanColor === 'b';
    } else if (this.settings.mode === 'local_2p') {
      this.humanColor = 'w';
      this.flipped = this.settings.autoFlip2P ? this.liveState.turn === 'b' : false;
    } else {
      this.humanColor = 'w';
      this.flipped = false;
    }

    this.resetClocks();
    this.refreshStaticEval();
    this.saveToStorage();
    this.renderAll();
    this.maybeTriggerAiTurn();
  }

  private flipBoard(): void {
    this.flipped = !this.flipped;
    this.saveToStorage();
    this.renderAll();
  }

  private jumpToPly(ply: number): void {
    const clamped = Math.max(0, Math.min(this.history.length, ply));
    if (clamped === this.viewPly) return;
    this.viewPly = clamped;
    this.selectedSq = null;
    this.selectedLegalMoves = [];
    this.pendingPromotion = null;
    this.hintArrow = null;
    this.pendingAnimateMove = null;
    this.renderAll();
  }

  private handleSquareSelect(sq64: number): void {
    if (!this.isHumanTurn()) return;
    const piece = getPieceAt(this.liveState, sq64);
    if (piece && piece.color === this.liveState.turn) {
      if (this.selectedSq === sq64) {
        this.selectedSq = null;
        this.selectedLegalMoves = [];
      } else {
        this.selectedSq = sq64;
        this.selectedLegalMoves = getLegalMovesFrom(this.liveState, sq64);
      }
    } else {
      this.selectedSq = null;
      this.selectedLegalMoves = [];
    }
    this.renderBoardOnly();
  }

  private handleMoveAttempt(from: number, to: number, viaDrag: boolean): void {
    if (!this.isHumanTurn()) return;
    const candidates = getLegalMovesFrom(this.liveState, from).filter((m) => m.to === to);
    if (candidates.length === 0) {
      this.selectedSq = null;
      this.selectedLegalMoves = [];
      this.audio.play('illegal');
      this.renderBoardOnly();
      return;
    }

    // Check if this is a pawn promotion (4 moves generated)
    if (candidates.length > 1 && candidates[0].promotion) {
      this.pendingPromotion = {
        from,
        to,
        color: this.liveState.turn,
      };
      this.selectedSq = null;
      this.selectedLegalMoves = [];
      this.renderBoardOnly();
      return;
    }

    this.commitMove(candidates[0], !viaDrag);
  }

  private handlePromotionSelect(promo: PromotionPieceType): void {
    if (!this.pendingPromotion) return;
    const { from, to } = this.pendingPromotion;
    this.pendingPromotion = null;
    const move = getLegalMovesFrom(this.liveState, from).find(
      (m) => m.to === to && m.promotion === promo
    );
    if (move) {
      this.commitMove(move, false);
    } else {
      this.renderBoardOnly();
    }
  }

  private cancelPromotion(): void {
    if (!this.pendingPromotion) return;
    this.pendingPromotion = null;
    this.renderBoardOnly();
  }

  private commitMove(move: Move, animate: boolean): void {
    const fenBefore = toFen(this.liveState);
    const legal = getLegalMoves(this.liveState);
    const san = moveToSan(this.liveState, move, legal);
    const capturedPiece = move.captured
      ? { type: move.captured, color: oppositeColor(move.color) }
      : undefined;

    // Apply time increment to moving player (only if game clocks are active and unlimited is off)
    const tc = this.getTimeControl();
    if (tc.initialMs > 0 && this.history.length > 0) {
      if (move.color === 'w') this.whiteClockMs += tc.incrementMs;
      else this.blackClockMs += tc.incrementMs;
    }
    this.lastClockTickAt = performance.now();

    makeMove(this.liveState, move);
    const fenAfter = toFen(this.liveState);

    this.history.push({
      move,
      san,
      fenBefore,
      fenAfter,
      hashAfter: this.liveState.hash,
      capturedPiece,
    });
    this.viewPly = this.history.length;
    this.selectedSq = null;
    this.selectedLegalMoves = [];
    this.hintArrow = null;
    this.pendingPromotion = null;
    this.pendingAnimateMove = animate
      ? { from: move.from, to: move.to, color: move.color, piece: move.piece }
      : null;

    if (this.settings.mode === 'local_2p' && this.settings.autoFlip2P) {
      this.flipped = this.liveState.turn === 'b';
    }

    const status = this.getEffectiveStatus();

    // Play appropriate tactile audio
    if (status.isGameOver) {
      this.audio.play('gameOver');
    } else if (status.isCheck) {
      this.audio.play('check');
    } else if (move.promotion) {
      this.audio.play('promote');
    } else if (move.isCastle) {
      this.audio.play('castle');
    } else if (move.captured || move.isEnPassant) {
      this.audio.play('capture');
    } else {
      this.audio.play('move');
    }

    // Update static eval immediately if we didn't just receive an AI eval for this ply
    if (!this.isAiThinking) {
      this.refreshStaticEval();
    }

    this.saveToStorage();
    this.renderAll();
    this.pendingAnimateMove = null;

    if (status.isGameOver) {
      this.presentGameOver(status);
    } else {
      this.maybeTriggerAiTurn();
    }
  }

  private refreshStaticEval(): void {
    const scoreSide = evaluatePosition(this.liveState);
    const whiteScore = this.liveState.turn === 'w' ? scoreSide : -scoreSide;
    this.lastEval = {
      bestMove: null,
      scoreCp: whiteScore,
      mateIn: null,
      depth: 0,
      nodes: 0,
      nps: 0,
      pvSan: [],
      timeMs: 0,
      fromBook: false,
      openingName: lookupOpeningName(this.liveState),
    };
  }

  private cancelActiveAi(): void {
    this.activeAiRequestToken++;
    if (this.aiLoopTimerId !== null) {
      window.clearTimeout(this.aiLoopTimerId);
      this.aiLoopTimerId = null;
    }
    this.aiClient.abortAll();
    this.isAiThinking = false;
  }

  private maybeTriggerAiTurn(): void {
    if (this.getEffectiveStatus().isGameOver) return;
    if (this.viewPly < this.history.length) return;
    if (this.settings.mode === 'local_2p') return;
    if (this.settings.mode === 'vs_ai' && this.liveState.turn === this.humanColor) return;
    if (this.isAiThinking) return;

    const token = ++this.activeAiRequestToken;
    this.isAiThinking = true;
    this.renderPlayerBars();
    this.panelsView.renderStatusAndMoves({
      status: this.getEffectiveStatus(),
      turn: this.liveState.turn,
      history: this.history,
      viewPly: this.viewPly,
      canUndo: this.canUndo(),
      isAiThinking: true,
      mode: this.settings.mode,
    });

    const delayMs = this.settings.mode === 'ai_vs_ai' ? 280 : 120;
    const fen = toFen(this.liveState);
    const historyUci = this.history.map((h) => moveToUci(h.move));

    this.aiLoopTimerId = window.setTimeout(() => {
      this.aiLoopTimerId = null;
      if (token !== this.activeAiRequestToken) return;

      void this.aiClient
        .requestMove(fen, {
          initialFen: this.initialFen,
          historyUci,
          difficulty: this.settings.difficulty,
          useBook: this.settings.difficulty !== 'beginner',
        })
        .then((evalInfo) => {
          if (token !== this.activeAiRequestToken) return;
          this.isAiThinking = false;
          this.lastEval = evalInfo;

          if (evalInfo.bestMove) {
            // Re-verify legality against live state
            const uci = moveToUci(evalInfo.bestMove);
            const verified = findMoveByUci(this.liveState, uci);
            if (verified) {
              this.commitMove(verified, true);
              return;
            }
          }
          this.renderAll();
        })
        .catch((err: unknown) => {
          if (token !== this.activeAiRequestToken) return;
          this.isAiThinking = false;
          if (err instanceof Error && err.message === 'AI_ABORTED') return;
          this.modalsView.showToast('AI search interrupted. Try again.', 'warning');
          this.renderAll();
        });
    }, delayMs);
  }

  private canUndo(): boolean {
    if (this.history.length === 0) return false;
    return true;
  }

  private handleUndo(): void {
    if (this.history.length === 0) return;
    const wasAiThinking = this.isAiThinking;
    this.cancelActiveAi();
    this.modalsView.closeModal();

    const wasGameOver = this.getEffectiveStatus().isGameOver;
    this.terminalStatus = null;

    let pliesToRevert = 1;
    if (this.settings.mode === 'vs_ai') {
      // If it's currently the human's turn (and AI has moved), revert 2 plies (AI + Human)
      // If the game ended on the human's move or AI hasn't moved yet (AI's turn / thinking), revert 1 ply
      if (
        !wasAiThinking &&
        this.liveState.turn === this.humanColor &&
        this.history.length >= 2 &&
        !(wasGameOver && this.history[this.history.length - 1].move.color === this.humanColor)
      ) {
        pliesToRevert = 2;
      } else {
        pliesToRevert = 1;
      }
    }

    const actual = Math.min(pliesToRevert, this.history.length);
    for (let i = 0; i < actual; i++) {
      this.history.pop();
      unmakeMove(this.liveState);
    }

    this.viewPly = this.history.length;
    this.selectedSq = null;
    this.selectedLegalMoves = [];
    this.pendingPromotion = null;
    this.hintArrow = null;
    this.pendingAnimateMove = null;
    if (this.history.length === 0) {
      this.resetClocks();
    } else {
      this.lastClockTickAt = performance.now();
    }

    if (this.settings.mode === 'local_2p' && this.settings.autoFlip2P) {
      this.flipped = this.liveState.turn === 'b';
    }

    this.refreshStaticEval();
    this.saveToStorage();
    this.renderAll();
    this.modalsView.showToast(
      `Undid ${actual} ${actual === 1 ? 'move' : 'plies'}.`,
      'info',
      1600
    );
  }

  private async handleHint(): Promise<void> {
    if (this.getEffectiveStatus().isGameOver || this.viewPly < this.history.length) return;
    if (this.isAiThinking) {
      this.modalsView.showToast('Wait for AI move to finish.', 'info', 1800);
      return;
    }

    const token = ++this.activeAiRequestToken;
    this.isAiThinking = true;
    this.renderPlayerBars();
    this.modalsView.showToast('Analyzing best move...', 'info', 1400);

    try {
      const fen = toFen(this.liveState);
      const historyUci = this.history.map((h) => moveToUci(h.move));
      const evalInfo = await this.aiClient.requestMove(fen, {
        initialFen: this.initialFen,
        historyUci,
        difficulty: 'master',
        maxTimeMs: 1200,
        useBook: true,
      });

      if (token !== this.activeAiRequestToken) return;
      this.isAiThinking = false;
      this.lastEval = evalInfo;

      if (evalInfo.bestMove) {
        this.hintArrow = { from: evalInfo.bestMove.from, to: evalInfo.bestMove.to };
        const san = evalInfo.pvSan[0] ?? moveToSan(this.liveState, evalInfo.bestMove);
        this.modalsView.showToast(
          `Hint: ${san} (${evalInfo.fromBook ? 'Book' : `Depth ${evalInfo.depth}`})`,
          'success',
          2600
        );
      }
      this.renderAll();
    } catch (err) {
      if (token !== this.activeAiRequestToken) return;
      this.isAiThinking = false;
      if (!(err instanceof Error && err.message === 'AI_ABORTED')) {
        this.modalsView.showToast('Hint calculation failed.', 'error');
      }
      this.renderAll();
    }
  }

  private handleDrawOffer(): void {
    if (this.getEffectiveStatus().isGameOver) return;
    this.modalsView.showConfirm({
      title: 'Agree to a Draw?',
      message: 'This will end the current game as a draw by mutual agreement.',
      confirmLabel: 'Accept Draw',
      onConfirm: () => {
        this.cancelActiveAi();
        this.terminalStatus = {
          kind: 'draw_agreement',
          isGameOver: true,
          isCheck: false,
          reason: 'Draw by mutual agreement',
        };
        this.audio.play('gameOver');
        this.saveToStorage();
        this.renderAll();
        this.presentGameOver(this.terminalStatus);
      },
    });
  }

  private handleResign(): void {
    if (this.getEffectiveStatus().isGameOver) return;
    const loser = this.settings.mode === 'vs_ai' ? this.humanColor : this.liveState.turn;
    const winner = oppositeColor(loser);

    this.modalsView.showConfirm({
      title: `Resign as ${loser === 'w' ? 'White' : 'Black'}?`,
      message: `${winner === 'w' ? 'White' : 'Black'} will win this game by resignation.`,
      confirmLabel: 'Resign',
      danger: true,
      onConfirm: () => {
        this.cancelActiveAi();
        this.terminalStatus = {
          kind: 'resignation',
          isGameOver: true,
          isCheck: false,
          winner,
          reason: `${winner === 'w' ? 'White' : 'Black'} wins by resignation`,
        };
        this.audio.play('gameOver');
        this.saveToStorage();
        this.renderAll();
        this.presentGameOver(this.terminalStatus);
      },
    });
  }

  private presentGameOver(status: GameStatus): void {
    let badge = 'DRAW';
    let badgeKind: 'win' | 'draw' = 'draw';
    let title = 'Game Drawn';

    if (status.winner) {
      badge = status.winner === 'w' ? '1 - 0' : '0 - 1';
      badgeKind = 'win';
      title = `${status.winner === 'w' ? 'White' : 'Black'} Wins`;
    } else {
      badge = '½ - ½';
    }

    this.modalsView.showGameOver({
      badge,
      badgeKind,
      title,
      reason: status.reason ?? 'Game ended.',
      onNewGame: () => this.startNewGame(STARTING_FEN),
      onReview: () => {
        this.panelsView.setActiveTab('moves');
      },
      onExportPgn: () => this.downloadPgn(),
    });
  }

  private startClockLoop(): void {
    if (this.clockTimerId !== null) window.clearInterval(this.clockTimerId);
    this.lastClockTickAt = performance.now();

    this.clockTimerId = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.max(0, now - this.lastClockTickAt);
      this.lastClockTickAt = now;

      const tc = this.getTimeControl();
      if (tc.initialMs === 0) return;

      const status = this.getEffectiveStatus();
      if (status.isGameOver || this.pendingPromotion) return;

      // Start clock after first ply is played (or immediately in AI vs AI)
      if (this.history.length === 0 && this.settings.mode !== 'ai_vs_ai') return;

      if (this.liveState.turn === 'w') {
        this.whiteClockMs = Math.max(0, this.whiteClockMs - dt);
        if (this.whiteClockMs <= 0) {
          this.handleTimeout('w');
          return;
        }
      } else {
        this.blackClockMs = Math.max(0, this.blackClockMs - dt);
        if (this.blackClockMs <= 0) {
          this.handleTimeout('b');
          return;
        }
      }

      const topColor: Color = this.flipped ? 'w' : 'b';
      const bottomColor: Color = this.flipped ? 'b' : 'w';
      const activeTurn = this.liveState.turn;
      this.panelsView.renderClocksOnly(
        topColor,
        topColor === 'w' ? this.whiteClockMs : this.blackClockMs,
        activeTurn === topColor && !status.isGameOver,
        bottomColor,
        bottomColor === 'w' ? this.whiteClockMs : this.blackClockMs,
        activeTurn === bottomColor && !status.isGameOver,
        false
      );
    }, 100);
  }

  private handleTimeout(flaggedColor: Color): void {
    this.cancelActiveAi();
    const timeoutStatus = getTimeoutStatus(this.liveState, flaggedColor);
    this.terminalStatus = timeoutStatus;
    this.audio.play('gameOver');
    this.saveToStorage();
    this.renderAll();
    this.presentGameOver(timeoutStatus);
  }

  private loadFen(rawFen: string): void {
    const trimmed = rawFen.trim();
    const validation = validateFen(trimmed);
    if (!validation.valid) {
      this.modalsView.showToast(`Invalid FEN: ${validation.error}`, 'error', 4000);
      return;
    }
    this.startNewGame(trimmed);
    this.modalsView.showToast('Custom FEN position loaded.', 'success', 2200);
  }

  private async copyFen(): Promise<void> {
    const fen = toFen(this.getViewedState());
    try {
      await navigator.clipboard.writeText(fen);
      this.modalsView.showToast('FEN copied to clipboard.', 'success', 1800);
    } catch {
      this.modalsView.showToast('Clipboard unavailable — copy manually from box.', 'warning', 2400);
    }
  }

  private buildCurrentPgn(): string {
    const status = this.getEffectiveStatus();
    let result: '1-0' | '0-1' | '1/2-1/2' | '*' = '*';
    if (status.isGameOver) {
      if (status.winner === 'w') result = '1-0';
      else if (status.winner === 'b') result = '0-1';
      else result = '1/2-1/2';
    }

    const diffLabel =
      this.settings.difficulty.charAt(0).toUpperCase() + this.settings.difficulty.slice(1);
    const whiteName =
      this.settings.mode === 'vs_ai'
        ? this.humanColor === 'w'
          ? 'Player'
          : `AI · ${diffLabel}`
        : this.settings.mode === 'ai_vs_ai'
          ? `AI · ${diffLabel}`
          : 'White';
    const blackName =
      this.settings.mode === 'vs_ai'
        ? this.humanColor === 'b'
          ? 'Player'
          : `AI · ${diffLabel}`
        : this.settings.mode === 'ai_vs_ai'
          ? `AI · ${diffLabel}`
          : 'Black';

    return buildPgn(this.history, {
      white: whiteName,
      black: blackName,
      result,
      initialFen: this.initialFen,
    });
  }

  private async copyPgn(): Promise<void> {
    const pgn = this.buildCurrentPgn();
    try {
      await navigator.clipboard.writeText(pgn);
      this.modalsView.showToast('PGN copied to clipboard.', 'success', 1800);
    } catch {
      this.modalsView.showToast('Clipboard unavailable — copy manually from box.', 'warning', 2400);
    }
  }

  private downloadPgn(): void {
    const pgn = this.buildCurrentPgn();
    const blob = new Blob([pgn], { type: 'application/x-chess-pgn;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `grandmaster-chess-${new Date().toISOString().slice(0, 10)}.pgn`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    this.modalsView.showToast('PGN downloaded.', 'success', 1800);
  }

  private computeCapturedAndMaterial(state: BoardState): {
    whiteCaptured: PieceType[];
    blackCaptured: PieceType[];
    whiteAdv: number;
    blackAdv: number;
  } {
    const wPresent: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    const bPresent: Record<PieceType, number> = { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 };
    let wPts = 0;
    let bPts = 0;

    for (let sq = 0; sq < 64; sq++) {
      const p = getPieceAt(state, sq);
      if (!p) continue;
      if (p.color === 'w') {
        wPresent[p.type]++;
        wPts += MATERIAL_POINTS[p.type];
      } else {
        bPresent[p.type]++;
        bPts += MATERIAL_POINTS[p.type];
      }
    }

    const whiteCaptured: PieceType[] = [];
    const blackCaptured: PieceType[] = [];
    for (const pt of MATERIAL_ORDER) {
      const missingBlack = Math.max(0, STARTING_COUNTS[pt] - bPresent[pt]);
      for (let i = 0; i < missingBlack; i++) whiteCaptured.push(pt);
      const missingWhite = Math.max(0, STARTING_COUNTS[pt] - wPresent[pt]);
      for (let i = 0; i < missingWhite; i++) blackCaptured.push(pt);
    }

    const diff = wPts - bPts;
    return {
      whiteCaptured,
      blackCaptured,
      whiteAdv: diff > 0 ? diff : 0,
      blackAdv: diff < 0 ? -diff : 0,
    };
  }

  private getPlayerLabel(color: Color): string {
    const diffLabel =
      this.settings.difficulty.charAt(0).toUpperCase() + this.settings.difficulty.slice(1);
    if (this.settings.mode === 'local_2p') {
      return color === 'w' ? 'White Player' : 'Black Player';
    }
    if (this.settings.mode === 'ai_vs_ai') {
      return `AI · ${diffLabel} (${color === 'w' ? 'W' : 'B'})`;
    }
    if (color === this.humanColor) {
      return `You (${color === 'w' ? 'White' : 'Black'})`;
    }
    return `AI · ${diffLabel}`;
  }

  private renderPlayerBars(): void {
    const viewed = this.getViewedState();
    const mat = this.computeCapturedAndMaterial(viewed);
    const tc = this.getTimeControl();
    const status = this.getEffectiveStatus();
    const isLive = this.viewPly >= this.history.length;

    const topColor: Color = this.flipped ? 'w' : 'b';
    const bottomColor: Color = this.flipped ? 'b' : 'w';

    const makeData = (c: Color) => ({
      color: c,
      label: this.getPlayerLabel(c),
      capturedPieces: c === 'w' ? mat.whiteCaptured : mat.blackCaptured,
      materialAdv: c === 'w' ? mat.whiteAdv : mat.blackAdv,
      clockMs: c === 'w' ? this.whiteClockMs : this.blackClockMs,
      unlimited: tc.initialMs === 0,
      isActive: isLive && !status.isGameOver && this.liveState.turn === c,
      isThinking: isLive && this.isAiThinking && this.liveState.turn === c,
    });

    this.panelsView.renderPlayerBars(makeData(topColor), makeData(bottomColor));
  }

  private renderBoardOnly(): void {
    const viewed = this.getViewedState();
    const lastEntry = this.viewPly > 0 ? this.history[this.viewPly - 1] : null;
    const status = this.viewPly < this.history.length ? getGameStatus(viewed) : this.getEffectiveStatus();
    const checkSq = status.isCheck ? getKingSquare64(viewed, viewed.turn) : null;

    this.boardView.render({
      state: viewed,
      flipped: this.flipped,
      showCoordinates: this.settings.showCoordinates,
      showLegalHints: this.settings.showLegalHints,
      interactive: this.isHumanTurn(),
      selectedSq: this.selectedSq,
      legalTargets: this.selectedLegalMoves,
      lastMove: lastEntry ? { from: lastEntry.move.from, to: lastEntry.move.to } : null,
      checkSq,
      hintArrow: this.hintArrow,
      pendingPromotion: this.pendingPromotion,
      animateMove: this.pendingAnimateMove,
    });
  }

  private renderAll(): void {
    const viewed = this.getViewedState();
    const status = this.getEffectiveStatus();
    const opening = lookupOpeningName(viewed) ?? this.lastEval?.openingName;

    this.panelsView.renderSettings(this.settings);
    this.renderPlayerBars();
    this.renderBoardOnly();
    this.panelsView.renderEval(this.lastEval, this.flipped);
    this.panelsView.renderStatusAndMoves({
      status,
      turn: this.liveState.turn,
      history: this.history,
      viewPly: this.viewPly,
      canUndo: this.canUndo(),
      isAiThinking: this.isAiThinking,
      mode: this.settings.mode,
    });
    this.panelsView.renderAnalysis(
      this.lastEval,
      opening,
      toFen(viewed),
      this.buildCurrentPgn()
    );
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    const tag = target?.tagName?.toLowerCase();
    const isEditing =
      tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable;

    if (e.key === 'Escape') {
      if (this.pendingPromotion) {
        this.cancelPromotion();
        return;
      }
      if (this.modalsView.hasOpenModal()) {
        this.modalsView.closeModal();
        return;
      }
      this.selectedSq = null;
      this.selectedLegalMoves = [];
      this.hintArrow = null;
      this.boardView.clearAnnotations();
      this.renderBoardOnly();
      return;
    }

    if (isEditing) return;

    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      this.jumpToPly(this.viewPly - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      this.jumpToPly(this.viewPly + 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      this.jumpToPly(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      this.jumpToPly(this.history.length);
    } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      this.flipBoard();
    } else if (
      (e.key.toLowerCase() === 'z' && (e.ctrlKey || e.metaKey)) ||
      (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.metaKey && !e.altKey)
    ) {
      e.preventDefault();
      this.handleUndo();
    }
  }

  private saveToStorage(): void {
    try {
      const payload: PersistedState = {
        settings: this.settings,
        humanColor: this.humanColor,
        flipped: this.flipped,
        initialFen: this.initialFen,
        historyUci: this.history.map((h) => moveToUci(h.move)),
        whiteClockMs: this.whiteClockMs,
        blackClockMs: this.blackClockMs,
        terminalStatus: this.terminalStatus,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or private-mode failures
    }
  }

  private restoreFromStorage(): boolean {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw) as Partial<PersistedState>;
      if (!parsed.settings || !parsed.initialFen || !Array.isArray(parsed.historyUci)) {
        return false;
      }
      if (!validateFen(parsed.initialFen).valid) return false;

      const state = parseFen(parsed.initialFen);
      const history: MoveHistoryEntry[] = [];
      for (const uci of parsed.historyUci) {
        const mv = findMoveByUci(state, uci);
        if (!mv) break;
        const fenBefore = toFen(state);
        const san = moveToSan(state, mv);
        const capturedPiece = mv.captured
          ? { type: mv.captured, color: oppositeColor(mv.color) }
          : undefined;
        makeMove(state, mv);
        history.push({
          move: mv,
          san,
          fenBefore,
          fenAfter: toFen(state),
          hashAfter: state.hash,
          capturedPiece,
        });
      }

      this.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
      this.humanColor = parsed.humanColor === 'b' ? 'b' : 'w';
      this.flipped = Boolean(parsed.flipped);
      this.initialFen = parsed.initialFen;
      this.liveState = state;
      this.history = history;
      this.viewPly = history.length;
      const tc = this.getTimeControl();
      this.whiteClockMs =
        typeof parsed.whiteClockMs === 'number' ? parsed.whiteClockMs : tc.initialMs;
      this.blackClockMs =
        typeof parsed.blackClockMs === 'number' ? parsed.blackClockMs : tc.initialMs;
      this.terminalStatus = parsed.terminalStatus ?? null;
      this.lastClockTickAt = performance.now();
      this.refreshStaticEval();
      return true;
    } catch {
      return false;
    }
  }
}
