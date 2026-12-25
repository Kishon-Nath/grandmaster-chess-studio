export type ToastKind = 'info' | 'success' | 'warning' | 'error';

export class ModalsView {
  private toastStack: HTMLDivElement;
  private activeOverlay: HTMLDivElement | null = null;
  private onDismissModal: (() => void) | null = null;

  constructor(root: HTMLElement) {
    this.toastStack = document.createElement('div');
    this.toastStack.className = 'toast-stack';
    this.toastStack.setAttribute('aria-live', 'polite');
    root.appendChild(this.toastStack);
  }

  public showToast(message: string, kind: ToastKind = 'info', durationMs = 2800): void {
    const item = document.createElement('div');
    item.className = `toast-item ${kind}`;
    item.textContent = message;
    this.toastStack.appendChild(item);

    window.setTimeout(() => {
      item.style.opacity = '0';
      item.style.transition = 'opacity 180ms ease';
      window.setTimeout(() => item.remove(), 200);
    }, durationMs);
  }

  public hasOpenModal(): boolean {
    return this.activeOverlay !== null;
  }

  public closeModal(): void {
    if (this.activeOverlay) {
      this.activeOverlay.remove();
      this.activeOverlay = null;
    }
    if (this.onDismissModal) {
      const cb = this.onDismissModal;
      this.onDismissModal = null;
      cb();
    }
  }

  public showConfirm(opts: {
    title: string;
    message: string;
    confirmLabel: string;
    cancelLabel?: string;
    danger?: boolean;
    onConfirm: () => void;
  }): void {
    this.closeModal();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'modal-card';

    const titleEl = document.createElement('h2');
    titleEl.className = 'modal-title';
    titleEl.textContent = opts.title;

    const msgEl = document.createElement('p');
    msgEl.className = 'modal-subtitle';
    msgEl.textContent = opts.message;

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn-secondary';
    cancelBtn.textContent = opts.cancelLabel ?? 'Cancel';
    cancelBtn.addEventListener('click', () => this.closeModal());

    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'button';
    confirmBtn.className = opts.danger ? 'btn-secondary btn-danger' : 'btn-primary';
    confirmBtn.style.width = 'auto';
    confirmBtn.textContent = opts.confirmLabel;
    confirmBtn.addEventListener('click', () => {
      this.closeModal();
      opts.onConfirm();
    });

    actions.append(cancelBtn, confirmBtn);
    card.append(titleEl, msgEl, actions);
    overlay.appendChild(card);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) this.closeModal();
    });

    document.body.appendChild(overlay);
    this.activeOverlay = overlay;
    confirmBtn.focus();
  }

  public showGameOver(opts: {
    badge: string;
    badgeKind: 'win' | 'draw';
    title: string;
    reason: string;
    onNewGame: () => void;
    onReview: () => void;
    onExportPgn: () => void;
  }): void {
    this.closeModal();

    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');

    const card = document.createElement('div');
    card.className = 'modal-card';

    const badge = document.createElement('span');
    badge.className = `modal-badge ${opts.badgeKind}`;
    badge.textContent = opts.badge;

    const titleEl = document.createElement('h2');
    titleEl.className = 'modal-title';
    titleEl.textContent = opts.title;

    const reasonEl = document.createElement('p');
    reasonEl.className = 'modal-subtitle';
    reasonEl.textContent = opts.reason;

    const actions = document.createElement('div');
    actions.className = 'modal-actions';

    const pgnBtn = document.createElement('button');
    pgnBtn.type = 'button';
    pgnBtn.className = 'btn-secondary';
    pgnBtn.textContent = 'Export PGN';
    pgnBtn.addEventListener('click', () => opts.onExportPgn());

    const reviewBtn = document.createElement('button');
    reviewBtn.type = 'button';
    reviewBtn.className = 'btn-secondary';
    reviewBtn.textContent = 'Review Board';
    reviewBtn.addEventListener('click', () => {
      this.closeModal();
      opts.onReview();
    });

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'btn-primary';
    newBtn.style.width = 'auto';
    newBtn.textContent = 'New Game';
    newBtn.addEventListener('click', () => {
      this.closeModal();
      opts.onNewGame();
    });

    actions.append(pgnBtn, reviewBtn, newBtn);
    card.append(badge, titleEl, reasonEl, actions);
    overlay.appendChild(card);

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) this.closeModal();
    });

    document.body.appendChild(overlay);
    this.activeOverlay = overlay;
    newBtn.focus();
  }
}
