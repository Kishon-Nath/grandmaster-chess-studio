import { FILES, RANKS, squareName } from '../engine/constants';
import type { BoardState, Color, Move, PromotionPieceType } from '../engine/types';
import { getPieceAt } from '../engine/board';
import { getPieceSvg } from './pieces';

export interface BoardArrow {
  from: number; // 0..63
  to: number;   // 0..63
  kind: 'hint' | 'user';
}

export interface BoardRenderState {
  state: BoardState;
  flipped: boolean;
  showCoordinates: boolean;
  showLegalHints: boolean;
  interactive: boolean;
  selectedSq: number | null;
  legalTargets: Move[];
  lastMove: { from: number; to: number } | null;
  checkSq: number | null;
  hintArrow: { from: number; to: number } | null;
  pendingPromotion: { from: number; to: number; color: Color } | null;
  animateMove?: { from: number; to: number; color: Color; piece: Move['piece'] } | null;
}

export interface BoardCallbacks {
  onSquareSelect: (sq64: number) => void;
  onMoveAttempt: (from: number, to: number, viaDrag: boolean) => void;
  onPromotionSelect: (promo: PromotionPieceType) => void;
  onPromotionCancel: () => void;
  onIllegalDrop: () => void;
  onUserPointerAction: () => void;
}

interface DragState {
  fromSq: number;
  startX: number;
  startY: number;
  isDragging: boolean;
  pointerId: number;
  floatingEl: HTMLDivElement | null;
  color: Color;
  pieceType: Move['piece'];
  button: number;
}

export class BoardView {
  public readonly frameEl: HTMLDivElement;
  private gridEl: HTMLDivElement;
  private svgEl: SVGSVGElement;
  private animLayerEl: HTMLDivElement;
  private squareEls: HTMLDivElement[] = new Array(64);
  private callbacks: BoardCallbacks;
  private userHighlights = new Set<number>();
  private userArrows: BoardArrow[] = [];
  private currentRender: BoardRenderState | null = null;
  private drag: DragState | null = null;
  private rightDragFrom: number | null = null;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: (e: PointerEvent) => void;

  constructor(callbacks: BoardCallbacks) {
    this.callbacks = callbacks;

    this.frameEl = document.createElement('div');
    this.frameEl.className = 'board-frame';

    this.gridEl = document.createElement('div');
    this.gridEl.className = 'board-grid';
    this.gridEl.setAttribute('role', 'grid');
    this.gridEl.setAttribute('aria-label', 'Chessboard');

    this.svgEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    this.svgEl.setAttribute('viewBox', '0 0 100 100');
    this.svgEl.classList.add('arrows-svg');

    this.animLayerEl = document.createElement('div');
    this.animLayerEl.className = 'piece-anim-layer';

    this.frameEl.append(this.gridEl, this.svgEl, this.animLayerEl);

    this.gridEl.addEventListener('contextmenu', (e) => e.preventDefault());
    this.gridEl.addEventListener('pointerdown', (e) => this.handlePointerDown(e));

    this.boundPointerMove = (e: PointerEvent) => this.handlePointerMove(e);
    this.boundPointerUp = (e: PointerEvent) => this.handlePointerUp(e);
    window.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    window.addEventListener('pointercancel', this.boundPointerUp);
  }

  public clearAnnotations(): void {
    this.userHighlights.clear();
    this.userArrows = [];
    if (this.currentRender) {
      this.updateHighlightsAndArrows(this.currentRender);
    }
  }

  public dispose(): void {
    this.cleanupFloatingDrag();
    window.removeEventListener('pointermove', this.boundPointerMove);
    window.removeEventListener('pointerup', this.boundPointerUp);
    window.removeEventListener('pointercancel', this.boundPointerUp);
  }

  private sqToGridCoords(sq64: number, flipped: boolean): { row: number; col: number } {
    const rank = sq64 >> 3;
    const file = sq64 & 7;
    if (flipped) {
      return { row: rank, col: 7 - file };
    }
    return { row: 7 - rank, col: file };
  }

  private getSquareFromPoint(clientX: number, clientY: number): number {
    const rect = this.gridEl.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX >= rect.right ||
      clientY < rect.top ||
      clientY >= rect.bottom
    ) {
      return -1;
    }
    const col = Math.floor(((clientX - rect.left) / rect.width) * 8);
    const row = Math.floor(((clientY - rect.top) / rect.height) * 8);
    if (col < 0 || col > 7 || row < 0 || row > 7) return -1;
    const flipped = this.currentRender?.flipped ?? false;
    const rank = flipped ? row : 7 - row;
    const file = flipped ? 7 - col : col;
    return (rank << 3) | file;
  }

  private handlePointerDown(e: PointerEvent): void {
    this.callbacks.onUserPointerAction();
    if (!this.currentRender) return;
    if (this.currentRender.pendingPromotion) return;

    const sq = this.getSquareFromPoint(e.clientX, e.clientY);
    if (sq < 0) return;

    // Right click: start arrow or highlight toggle
    if (e.button === 2) {
      this.rightDragFrom = sq;
      return;
    }

    if (e.button !== 0) return;

    // Left click clears user annotations
    if (this.userHighlights.size > 0 || this.userArrows.length > 0) {
      this.userHighlights.clear();
      this.userArrows = [];
    }

    if (!this.currentRender.interactive) {
      this.updateHighlightsAndArrows(this.currentRender);
      return;
    }

    const { state, selectedSq, legalTargets } = this.currentRender;

    // If clicking a legal target of the currently selected piece, commit immediately
    if (selectedSq !== null && legalTargets.some((m) => m.to === sq)) {
      this.callbacks.onMoveAttempt(selectedSq, sq, false);
      return;
    }

    const piece = getPieceAt(state, sq);
    if (piece && piece.color === state.turn) {
      this.callbacks.onSquareSelect(sq);

      // Prepare potential drag
      this.drag = {
        fromSq: sq,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        pointerId: e.pointerId,
        floatingEl: null,
        color: piece.color,
        pieceType: piece.type,
        button: e.button,
      };
      e.preventDefault();
    } else {
      this.callbacks.onSquareSelect(sq);
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.drag || e.pointerId !== this.drag.pointerId) return;

    const dx = e.clientX - this.drag.startX;
    const dy = e.clientY - this.drag.startY;
    const dist = Math.hypot(dx, dy);

    if (!this.drag.isDragging && dist > 4) {
      this.drag.isDragging = true;
      const sqSize = this.gridEl.getBoundingClientRect().width / 8;

      const floating = document.createElement('div');
      floating.className = 'drag-floating-piece';
      floating.style.width = `${sqSize}px`;
      floating.style.height = `${sqSize}px`;
      floating.innerHTML = getPieceSvg(this.drag.color, this.drag.pieceType);
      document.body.appendChild(floating);
      this.drag.floatingEl = floating;

      // Dim origin piece to 0.35
      const originPiece = this.squareEls[this.drag.fromSq]?.querySelector('.piece');
      originPiece?.classList.add('drag-origin');
    }

    if (this.drag.isDragging && this.drag.floatingEl) {
      this.drag.floatingEl.style.left = `${e.clientX}px`;
      this.drag.floatingEl.style.top = `${e.clientY}px`;
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    // Handle right-click release (arrow or square highlight)
    if (e.button === 2 && this.rightDragFrom !== null && this.currentRender) {
      const fromSq = this.rightDragFrom;
      this.rightDragFrom = null;
      const toSq = this.getSquareFromPoint(e.clientX, e.clientY);
      if (toSq < 0) return;

      if (toSq === fromSq) {
        if (this.userHighlights.has(toSq)) this.userHighlights.delete(toSq);
        else this.userHighlights.add(toSq);
      } else {
        const existingIdx = this.userArrows.findIndex(
          (a) => a.from === fromSq && a.to === toSq && a.kind === 'user'
        );
        if (existingIdx >= 0) {
          this.userArrows.splice(existingIdx, 1);
        } else {
          this.userArrows.push({ from: fromSq, to: toSq, kind: 'user' });
        }
      }
      this.updateHighlightsAndArrows(this.currentRender);
      return;
    }

    if (!this.drag || e.pointerId !== this.drag.pointerId) return;

    const drag = this.drag;
    this.drag = null;

    if (!drag.isDragging) {
      return;
    }

    this.cleanupFloatingElement(drag.floatingEl);
    const originPiece = this.squareEls[drag.fromSq]?.querySelector('.piece');
    originPiece?.classList.remove('drag-origin');

    const dropSq = this.getSquareFromPoint(e.clientX, e.clientY);
    if (dropSq < 0 || dropSq === drag.fromSq) {
      return;
    }

    const legal = this.currentRender?.legalTargets ?? [];
    if (legal.some((m) => m.from === drag.fromSq && m.to === dropSq)) {
      this.callbacks.onMoveAttempt(drag.fromSq, dropSq, true);
    } else {
      this.callbacks.onIllegalDrop();
    }
  }

  private cleanupFloatingElement(el: HTMLDivElement | null): void {
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  private cleanupFloatingDrag(): void {
    if (this.drag) {
      this.cleanupFloatingElement(this.drag.floatingEl);
      this.drag = null;
    }
  }

  public render(rs: BoardRenderState): void {
    this.currentRender = rs;
    const { state, flipped, showCoordinates, showLegalHints, animateMove } = rs;

    // Clear previous promotion picker if any
    this.frameEl.querySelectorAll('.promo-backdrop, .promo-picker').forEach((el) => el.remove());

    // Build 8x8 squares cleanly
    this.gridEl.innerHTML = '';
    const legalByDest = new Map<number, Move>();
    if (showLegalHints && rs.selectedSq !== null) {
      for (const m of rs.legalTargets) {
        if (!legalByDest.has(m.to)) {
          legalByDest.set(m.to, m);
        }
      }
    }

    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 8; col++) {
        const rank = flipped ? row : 7 - row;
        const file = flipped ? 7 - col : col;
        const sq64 = (rank << 3) | file;
        const isLight = (rank + file) % 2 === 1;

        const sqEl = document.createElement('div');
        sqEl.className = `square ${isLight ? 'light' : 'dark'}`;
        sqEl.dataset.square = squareName(sq64);
        sqEl.dataset.sq64 = String(sq64);
        sqEl.setAttribute('role', 'gridcell');
        sqEl.setAttribute('aria-label', squareName(sq64));

        const overlay = document.createElement('div');
        overlay.className = 'square-overlay';
        sqEl.appendChild(overlay);

        if (showCoordinates) {
          if (col === 0) {
            const rankCoord = document.createElement('span');
            rankCoord.className = 'coord coord-rank';
            rankCoord.textContent = RANKS[rank];
            sqEl.appendChild(rankCoord);
          }
          if (row === 7) {
            const fileCoord = document.createElement('span');
            fileCoord.className = 'coord coord-file';
            fileCoord.textContent = FILES[file];
            sqEl.appendChild(fileCoord);
          }
        }

        const piece = getPieceAt(state, sq64);
        if (piece) {
          const pieceEl = document.createElement('div');
          pieceEl.className = 'piece';
          pieceEl.dataset.piece = `${piece.color}${piece.type}`;
          pieceEl.innerHTML = getPieceSvg(piece.color, piece.type);
          if (animateMove && animateMove.to === sq64) {
            pieceEl.style.visibility = 'hidden';
          }
          sqEl.appendChild(pieceEl);
        }

        const hintMove = legalByDest.get(sq64);
        if (hintMove) {
          const hintEl = document.createElement('div');
          const isCapture = Boolean(hintMove.captured) || Boolean(hintMove.isEnPassant) || piece !== null;
          hintEl.className = `legal-hint ${isCapture ? 'capture' : 'quiet'}`;
          sqEl.appendChild(hintEl);
        }

        this.squareEls[sq64] = sqEl;
        this.gridEl.appendChild(sqEl);
      }
    }

    this.updateHighlightsAndArrows(rs);

    // Smooth slide animation for click-to-move / AI moves
    if (animateMove) {
      this.playSlideAnimation(animateMove, flipped);
    }

    // Anchored 4-piece promotion picker
    if (rs.pendingPromotion) {
      this.renderPromotionPicker(rs.pendingPromotion, flipped);
    }
  }

  private updateHighlightsAndArrows(rs: BoardRenderState): void {
    for (let sq = 0; sq < 64; sq++) {
      const el = this.squareEls[sq];
      if (!el) continue;
      el.classList.toggle(
        'last-move',
        rs.lastMove !== null && (rs.lastMove.from === sq || rs.lastMove.to === sq)
      );
      el.classList.toggle('selected', rs.selectedSq === sq);
      el.classList.toggle('in-check', rs.checkSq === sq);
      el.classList.toggle('user-highlight', this.userHighlights.has(sq));
    }

    const arrows: BoardArrow[] = [...this.userArrows];
    if (rs.hintArrow) {
      arrows.push({ from: rs.hintArrow.from, to: rs.hintArrow.to, kind: 'hint' });
    }
    this.renderArrows(arrows, rs.flipped);
  }

  private renderArrows(arrows: BoardArrow[], flipped: boolean): void {
    this.svgEl.innerHTML = '';
    if (arrows.length === 0) return;

    const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
    for (const [id, color] of [
      ['arrow-head-hint', '#38BDF8'],
      ['arrow-head-user', '#F59E0B'],
    ] as const) {
      const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
      marker.setAttribute('id', id);
      marker.setAttribute('markerWidth', '2.9');
      marker.setAttribute('markerHeight', '2.9');
      marker.setAttribute('refX', '1.45');
      marker.setAttribute('refY', '1.45');
      marker.setAttribute('orient', 'auto');
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', 'M0,0.2 L2.9,1.45 L0,2.7 Z');
      path.setAttribute('fill', color);
      marker.appendChild(path);
      defs.appendChild(marker);
    }
    this.svgEl.appendChild(defs);

    for (const arrow of arrows) {
      const fromC = this.sqToGridCoords(arrow.from, flipped);
      const toC = this.sqToGridCoords(arrow.to, flipped);
      const x1 = fromC.col * 12.5 + 6.25;
      const y1 = fromC.row * 12.5 + 6.25;
      const x2 = toC.col * 12.5 + 6.25;
      const y2 = toC.row * 12.5 + 6.25;

      const dx = x2 - x1;
      const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const startTrim = 2.0;
      const endTrim = 2.6;
      const sx = x1 + (dx / len) * startTrim;
      const sy = y1 + (dy / len) * startTrim;
      const tx = x2 - (dx / len) * endTrim;
      const ty = y2 - (dy / len) * endTrim;

      const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      line.setAttribute('x1', sx.toFixed(2));
      line.setAttribute('y1', sy.toFixed(2));
      line.setAttribute('x2', tx.toFixed(2));
      line.setAttribute('y2', ty.toFixed(2));
      line.setAttribute('stroke', arrow.kind === 'hint' ? '#38BDF8' : '#F59E0B');
      line.setAttribute('stroke-opacity', arrow.kind === 'hint' ? '0.78' : '0.82');
      line.setAttribute('stroke-width', '2.0');
      line.setAttribute('stroke-linecap', 'butt');
      line.setAttribute(
        'marker-end',
        arrow.kind === 'hint' ? 'url(#arrow-head-hint)' : 'url(#arrow-head-user)'
      );
      line.setAttribute('data-arrow-kind', arrow.kind);
      this.svgEl.appendChild(line);
    }
  }

  private playSlideAnimation(
    move: { from: number; to: number; color: Color; piece: Move['piece'] },
    flipped: boolean
  ): void {
    this.animLayerEl.innerHTML = '';
    const fromC = this.sqToGridCoords(move.from, flipped);
    const toC = this.sqToGridCoords(move.to, flipped);

    const flying = document.createElement('div');
    flying.className = 'piece-flying';
    flying.innerHTML = getPieceSvg(move.color, move.piece);
    flying.style.transform = `translate(${fromC.col * 100}%, ${fromC.row * 100}%)`;
    this.animLayerEl.appendChild(flying);

    // Force layout flush then animate to destination
    void flying.offsetWidth;
    flying.style.transform = `translate(${toC.col * 100}%, ${toC.row * 100}%)`;

    window.setTimeout(() => {
      flying.remove();
      const destPiece = this.squareEls[move.to]?.querySelector('.piece') as HTMLElement | null;
      if (destPiece) destPiece.style.visibility = 'visible';
    }, 170);
  }

  private renderPromotionPicker(
    promo: { from: number; to: number; color: Color },
    flipped: boolean
  ): void {
    const backdrop = document.createElement('div');
    backdrop.className = 'promo-backdrop';
    backdrop.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      this.callbacks.onPromotionCancel();
    });

    const picker = document.createElement('div');
    picker.className = 'promo-picker';
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', 'Choose promotion piece');

    const destCoords = this.sqToGridCoords(promo.to, flipped);
    picker.style.left = `${destCoords.col * 12.5}%`;

    // Extend downward from top edge or upward from bottom edge cleanly
    const extendsDown = destCoords.row === 0;
    if (extendsDown) {
      picker.style.top = '0%';
    } else {
      picker.style.bottom = '0%';
    }

    const order: PromotionPieceType[] = extendsDown
      ? ['q', 'r', 'b', 'n']
      : ['n', 'b', 'r', 'q'];

    for (const pt of order) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-choice';
      btn.dataset.promo = pt;
      btn.setAttribute('aria-label', `Promote to ${pt}`);
      btn.innerHTML = getPieceSvg(promo.color, pt);
      btn.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
      });
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onPromotionSelect(pt);
      });
      picker.appendChild(btn);
    }

    this.frameEl.append(backdrop, picker);
  }
}
