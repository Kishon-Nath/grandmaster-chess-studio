import { evalToWhitePercent, formatEvalScore } from '../engine/ai';
import type {
  Color,
  DifficultyLevel,
  EvalInfo,
  GameMode,
  GameStatus,
  MoveHistoryEntry,
  PieceType,
} from '../engine/types';
import { getPieceSvg, UI_ICONS } from './pieces';

export type BoardTheme = 'green' | 'walnut' | 'slate';
export type SideChoice = 'w' | 'b' | 'random';
export type RightTab = 'moves' | 'analysis' | 'setup';

export interface TimeControl {
  id: string;
  label: string;
  initialMs: number; // 0 = unlimited
  incrementMs: number;
}

export const TIME_CONTROLS: readonly TimeControl[] = [
  { id: '1+0', label: '1+0', initialMs: 60_000, incrementMs: 0 },
  { id: '3+2', label: '3+2', initialMs: 180_000, incrementMs: 2_000 },
  { id: '5+0', label: '5+0', initialMs: 300_000, incrementMs: 0 },
  { id: '10+0', label: '10+0', initialMs: 600_000, incrementMs: 0 },
  { id: '15+10', label: '15+10', initialMs: 900_000, incrementMs: 10_000 },
  { id: 'unlimited', label: '∞', initialMs: 0, incrementMs: 0 },
];

export interface StudioSettings {
  mode: GameMode;
  sideChoice: SideChoice;
  difficulty: DifficultyLevel;
  timeControlId: string;
  theme: BoardTheme;
  soundEnabled: boolean;
  showCoordinates: boolean;
  showLegalHints: boolean;
  autoFlip2P: boolean;
}

export interface PlayerBarData {
  color: Color;
  label: string;
  capturedPieces: PieceType[];
  materialAdv: number;
  clockMs: number;
  unlimited: boolean;
  isActive: boolean;
  isThinking: boolean;
}

export interface PanelsCallbacks {
  onSettingChange: <K extends keyof StudioSettings>(key: K, value: StudioSettings[K]) => void;
  onNewGame: () => void;
  onFlipBoard: () => void;
  onJumpToPly: (plyIndex: number) => void; // 0 = initial, history.length = live
  onUndo: () => void;
  onHint: () => void;
  onDrawOffer: () => void;
  onResign: () => void;
  onCopyFen: () => void;
  onLoadFen: (fen: string) => void;
  onCopyPgn: () => void;
  onDownloadPgn: () => void;
  onTabChange: (tab: RightTab) => void;
}

function formatClock(ms: number, unlimited: boolean): string {
  if (unlimited) return '∞';
  const clamped = Math.max(0, ms);
  if (clamped < 20_000) {
    const secs = Math.floor(clamped / 1000);
    const tenths = Math.floor((clamped % 1000) / 100);
    return `${String(secs).padStart(2, '0')}.${tenths}s`;
  }
  const totalSec = Math.ceil(clamped / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export class PanelsView {
  public readonly shellEl: HTMLDivElement;
  public readonly centerArenaEl: HTMLElement;
  public readonly boardSlotEl: HTMLDivElement;

  private leftRailEl: HTMLElement;
  private setupContentEl: HTMLDivElement;
  private rightRailEl: HTMLElement;
  private evalBarEl: HTMLDivElement;
  private evalFillEl: HTMLDivElement;
  private evalWhiteLabelEl: HTMLSpanElement;
  private evalBlackLabelEl: HTMLSpanElement;
  private topPlayerBarEl: HTMLDivElement;
  private bottomPlayerBarEl: HTMLDivElement;
  private statusBannerEl: HTMLDivElement;
  private moveListBodyEl: HTMLTableSectionElement;
  private moveListContainerEl: HTMLDivElement;
  private mobileMoveStripEl: HTMLDivElement;
  private modePillTextEl: HTMLSpanElement;
  private telemetryDepthEl: HTMLDivElement;
  private telemetryEvalEl: HTMLDivElement;
  private telemetryNpsEl: HTMLDivElement;
  private telemetryOpeningEl: HTMLDivElement;
  private pvBoxEl: HTMLDivElement;
  private fenInputEl: HTMLTextAreaElement;
  private pgnOutputEl: HTMLTextAreaElement;
  private setupTabContainerEl: HTMLDivElement;
  private movesTabBodyEl: HTMLDivElement;
  private analysisTabBodyEl: HTMLDivElement;
  private tabButtons: Record<RightTab, HTMLButtonElement>;
  private transportBtns: {
    first: HTMLButtonElement;
    prev: HTMLButtonElement;
    next: HTMLButtonElement;
    last: HTMLButtonElement;
  };
  private actionBtns: {
    undo: HTMLButtonElement;
    hint: HTMLButtonElement;
    draw: HTMLButtonElement;
    resign: HTMLButtonElement;
  };
  private mobileSoundBtn: HTMLButtonElement;
  private mobileQuickUndo: HTMLButtonElement;
  private mobileQuickHint: HTMLButtonElement;
  private mobileQuickPrev: HTMLButtonElement;
  private mobileQuickNext: HTMLButtonElement;
  private mobileQuickDraw: HTMLButtonElement;
  private mobileQuickResign: HTMLButtonElement;

  private settingsRefs: {
    modeBtns: Map<GameMode, HTMLButtonElement>;
    sideBtns: Map<SideChoice, HTMLButtonElement>;
    difficultySelect: HTMLSelectElement;
    timeBtns: Map<string, HTMLButtonElement>;
    themeBtns: Map<BoardTheme, HTMLButtonElement>;
    soundToggle: HTMLButtonElement;
    coordsToggle: HTMLButtonElement;
    hintsToggle: HTMLButtonElement;
    autoFlipToggle: HTMLButtonElement;
    sideGroup: HTMLDivElement;
    difficultyGroup: HTMLDivElement;
  };

  private callbacks: PanelsCallbacks;
  private activeTab: RightTab = 'moves';
  private mediaQuery: MediaQueryList;
  private fenUserEditing = false;

  constructor(callbacks: PanelsCallbacks, boardFrameEl: HTMLElement) {
    this.callbacks = callbacks;
    this.shellEl = document.createElement('div');
    this.shellEl.className = 'studio-shell';

    // 1. Mobile sticky top header
    const mobileHeader = document.createElement('header');
    mobileHeader.className = 'mobile-header';
    mobileHeader.innerHTML = `<div class="mobile-brand">${UI_ICONS.logo}<span>GRANDMASTER</span></div>`;
    const mActions = document.createElement('div');
    mActions.className = 'mobile-header-actions';

    const mNewBtn = document.createElement('button');
    mNewBtn.type = 'button';
    mNewBtn.className = 'mobile-icon-btn accent';
    mNewBtn.title = 'New Game';
    mNewBtn.setAttribute('aria-label', 'New Game');
    mNewBtn.innerHTML = UI_ICONS.newGame;
    mNewBtn.addEventListener('click', () => this.callbacks.onNewGame());

    const mFlipBtn = document.createElement('button');
    mFlipBtn.type = 'button';
    mFlipBtn.className = 'mobile-icon-btn';
    mFlipBtn.title = 'Flip Board';
    mFlipBtn.setAttribute('aria-label', 'Flip Board');
    mFlipBtn.innerHTML = UI_ICONS.flip;
    mFlipBtn.addEventListener('click', () => this.callbacks.onFlipBoard());

    this.mobileSoundBtn = document.createElement('button');
    this.mobileSoundBtn.type = 'button';
    this.mobileSoundBtn.className = 'mobile-icon-btn';
    this.mobileSoundBtn.title = 'Toggle Sound';
    this.mobileSoundBtn.setAttribute('aria-label', 'Toggle Sound');
    this.mobileSoundBtn.innerHTML = UI_ICONS.soundOn;
    this.mobileSoundBtn.addEventListener('click', () => {
      const next = !this.settingsRefs.soundToggle.classList.contains('on');
      this.callbacks.onSettingChange('soundEnabled', next);
    });

    mActions.append(mNewBtn, mFlipBtn, this.mobileSoundBtn);
    mobileHeader.appendChild(mActions);

    // 2. Left Rail (Setup + Preferences)
    this.leftRailEl = document.createElement('aside');
    this.leftRailEl.className = 'left-rail';
    this.setupContentEl = document.createElement('div');
    this.setupContentEl.style.display = 'flex';
    this.setupContentEl.style.flexDirection = 'column';
    this.setupContentEl.style.gap = '10px';

    // Brand Header
    const brand = document.createElement('div');
    brand.className = 'brand-header';
    brand.innerHTML = `
      <div class="brand-title-row">
        ${UI_ICONS.logo}
        <h1 class="brand-title">GRANDMASTER STUDIO</h1>
      </div>
    `;
    const pillRow = document.createElement('div');
    pillRow.className = 'brand-pill-row';
    const modePill = document.createElement('span');
    modePill.className = 'mode-pill';
    const dot = document.createElement('span');
    dot.className = 'status-dot';
    this.modePillTextEl = document.createElement('span');
    this.modePillTextEl.textContent = 'vs AI · Master';
    modePill.append(dot, this.modePillTextEl);
    pillRow.appendChild(modePill);
    brand.appendChild(pillRow);
    this.leftRailEl.appendChild(brand);

    // Match Setup Card
    const setupCard = document.createElement('section');
    setupCard.className = 'panel-card';
    setupCard.innerHTML = `<h2 class="card-title">Match Setup</h2>`;

    // Mode selector
    const modeGroup = document.createElement('div');
    modeGroup.className = 'control-group';
    modeGroup.innerHTML = `<span class="control-label">Mode</span>`;
    const modeSeg = document.createElement('div');
    modeSeg.className = 'segmented';
    const modeBtns = new Map<GameMode, HTMLButtonElement>();
    for (const [val, label] of [
      ['vs_ai', 'vs AI'],
      ['local_2p', '2P Local'],
      ['ai_vs_ai', 'AI vs AI'],
    ] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => this.callbacks.onSettingChange('mode', val));
      modeBtns.set(val, btn);
      modeSeg.appendChild(btn);
    }
    modeGroup.appendChild(modeSeg);
    setupCard.appendChild(modeGroup);

    // Side selector
    const sideGroup = document.createElement('div');
    sideGroup.className = 'control-group';
    sideGroup.innerHTML = `<span class="control-label">Play As</span>`;
    const sideSeg = document.createElement('div');
    sideSeg.className = 'segmented';
    const sideBtns = new Map<SideChoice, HTMLButtonElement>();
    for (const [val, label] of [
      ['w', 'White'],
      ['b', 'Black'],
      ['random', 'Random'],
    ] as const) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'seg-btn';
      btn.textContent = label;
      btn.addEventListener('click', () => this.callbacks.onSettingChange('sideChoice', val));
      sideBtns.set(val, btn);
      sideSeg.appendChild(btn);
    }
    sideGroup.appendChild(sideSeg);
    setupCard.appendChild(sideGroup);

    // Difficulty selector
    const difficultyGroup = document.createElement('div');
    difficultyGroup.className = 'control-group';
    difficultyGroup.innerHTML = `<label class="control-label" for="ai-difficulty-select">AI Difficulty</label>`;
    const difficultySelect = document.createElement('select');
    difficultySelect.id = 'ai-difficulty-select';
    difficultySelect.className = 'studio-select';
    for (const [val, label] of [
      ['beginner', 'Beginner (~800)'],
      ['club', 'Club (~1300)'],
      ['advanced', 'Advanced (~1700)'],
      ['master', 'Master (~2000+)'],
    ] as const) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = label;
      difficultySelect.appendChild(opt);
    }
    difficultySelect.addEventListener('change', () => {
      this.callbacks.onSettingChange('difficulty', difficultySelect.value as DifficultyLevel);
    });
    difficultyGroup.appendChild(difficultySelect);
    setupCard.appendChild(difficultyGroup);

    // Time control selector
    const timeGroup = document.createElement('div');
    timeGroup.className = 'control-group';
    timeGroup.innerHTML = `<span class="control-label">Time Control</span>`;
    const timeGrid = document.createElement('div');
    timeGrid.className = 'time-grid';
    const timeBtns = new Map<string, HTMLButtonElement>();
    for (const tc of TIME_CONTROLS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'time-btn';
      btn.textContent = tc.label;
      btn.title = tc.id === 'unlimited' ? 'Unlimited time' : `${tc.label} clock`;
      btn.addEventListener('click', () => this.callbacks.onSettingChange('timeControlId', tc.id));
      timeBtns.set(tc.id, btn);
      timeGrid.appendChild(btn);
    }
    timeGroup.appendChild(timeGrid);
    setupCard.appendChild(timeGroup);

    // Primary New Game button
    const newGameBtn = document.createElement('button');
    newGameBtn.type = 'button';
    newGameBtn.className = 'btn-primary';
    newGameBtn.dataset.action = 'new-game';
    newGameBtn.innerHTML = `${UI_ICONS.newGame}<span>New Game</span>`;
    newGameBtn.addEventListener('click', () => this.callbacks.onNewGame());
    setupCard.appendChild(newGameBtn);

    // Preferences Card
    const prefsCard = document.createElement('section');
    prefsCard.className = 'panel-card';
    prefsCard.innerHTML = `<h2 class="card-title">Preferences</h2>`;

    // Board Theme Swatches
    const themeGroup = document.createElement('div');
    themeGroup.className = 'control-group';
    themeGroup.innerHTML = `<span class="control-label">Board Palette</span>`;
    const themeSwatches = document.createElement('div');
    themeSwatches.className = 'theme-swatches';
    const themeBtns = new Map<BoardTheme, HTMLButtonElement>();
    const themeDefs: Array<{ id: BoardTheme; name: string; light: string; dark: string }> = [
      { id: 'green', name: 'Green', light: '#EEEED2', dark: '#769656' },
      { id: 'walnut', name: 'Walnut', light: '#F0D9B5', dark: '#B58863' },
      { id: 'slate', name: 'Slate', light: '#CBD5E1', dark: '#475569' },
    ];
    for (const td of themeDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'theme-swatch';
      btn.dataset.theme = td.id;
      btn.innerHTML = `
        <span class="swatch-grid">
          <span style="background:${td.light}"></span>
          <span style="background:${td.dark}"></span>
          <span style="background:${td.dark}"></span>
          <span style="background:${td.light}"></span>
        </span>
        <span>${td.name}</span>
      `;
      btn.addEventListener('click', () => this.callbacks.onSettingChange('theme', td.id));
      themeBtns.set(td.id, btn);
      themeSwatches.appendChild(btn);
    }
    themeGroup.appendChild(themeSwatches);
    prefsCard.appendChild(themeGroup);

    // Flip Board button
    const flipBtn = document.createElement('button');
    flipBtn.type = 'button';
    flipBtn.className = 'icon-btn-inline';
    flipBtn.dataset.action = 'flip-board';
    flipBtn.innerHTML = `${UI_ICONS.flip}<span>Flip Board</span><span class="kbd-hint">F</span>`;
    flipBtn.addEventListener('click', () => this.callbacks.onFlipBoard());
    prefsCard.appendChild(flipBtn);

    // Toggles
    const toggleList = document.createElement('div');
    toggleList.className = 'toggle-list';
    const makeToggle = (label: string, onClick: (next: boolean) => void) => {
      const row = document.createElement('label');
      row.className = 'toggle-row';
      const span = document.createElement('span');
      span.textContent = label;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toggle-btn';
      btn.setAttribute('role', 'switch');
      btn.setAttribute('aria-checked', 'false');
      btn.addEventListener('click', () => {
        onClick(!btn.classList.contains('on'));
      });
      row.append(span, btn);
      toggleList.appendChild(row);
      return btn;
    };

    const soundToggle = makeToggle('Sound Effects', (v) =>
      this.callbacks.onSettingChange('soundEnabled', v)
    );
    const coordsToggle = makeToggle('Coordinates', (v) =>
      this.callbacks.onSettingChange('showCoordinates', v)
    );
    const hintsToggle = makeToggle('Legal Move Hints', (v) =>
      this.callbacks.onSettingChange('showLegalHints', v)
    );
    const autoFlipToggle = makeToggle('Auto-Flip in 2P', (v) =>
      this.callbacks.onSettingChange('autoFlip2P', v)
    );
    prefsCard.appendChild(toggleList);

    this.setupContentEl.append(setupCard, prefsCard);
    this.leftRailEl.appendChild(this.setupContentEl);

    this.settingsRefs = {
      modeBtns,
      sideBtns,
      difficultySelect,
      timeBtns,
      themeBtns,
      soundToggle,
      coordsToggle,
      hintsToggle,
      autoFlipToggle,
      sideGroup,
      difficultyGroup,
    };

    // 3. Center Arena (Eval Bar + Player Bars + 8x8 Board)
    this.centerArenaEl = document.createElement('main');
    this.centerArenaEl.className = 'center-arena';

    const arenaRow = document.createElement('div');
    arenaRow.className = 'arena-row';

    this.evalBarEl = document.createElement('div');
    this.evalBarEl.className = 'eval-bar';
    this.evalBarEl.setAttribute('aria-label', 'Position evaluation');
    this.evalFillEl = document.createElement('div');
    this.evalFillEl.className = 'eval-fill-white';
    this.evalWhiteLabelEl = document.createElement('span');
    this.evalWhiteLabelEl.className = 'eval-label white-side';
    this.evalBlackLabelEl = document.createElement('span');
    this.evalBlackLabelEl.className = 'eval-label black-side';
    this.evalBarEl.append(this.evalFillEl, this.evalWhiteLabelEl, this.evalBlackLabelEl);

    const boardCol = document.createElement('div');
    boardCol.className = 'board-column';

    this.topPlayerBarEl = document.createElement('div');
    this.topPlayerBarEl.className = 'player-bar';
    this.bottomPlayerBarEl = document.createElement('div');
    this.bottomPlayerBarEl.className = 'player-bar';

    this.boardSlotEl = document.createElement('div');
    this.boardSlotEl.style.display = 'flex';
    this.boardSlotEl.style.justifyContent = 'center';
    this.boardSlotEl.appendChild(boardFrameEl);

    boardCol.append(this.topPlayerBarEl, this.boardSlotEl, this.bottomPlayerBarEl);
    arenaRow.append(this.evalBarEl, boardCol);
    this.centerArenaEl.appendChild(arenaRow);

    // 4. Mobile quick move pill strip + quick action row
    this.mobileMoveStripEl = document.createElement('div');
    this.mobileMoveStripEl.className = 'mobile-move-strip';

    const mobileQuickRow = document.createElement('div');
    mobileQuickRow.className = 'mobile-quick-actions';
    const makeMobileAction = (label: string, icon: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-secondary';
      b.innerHTML = `${icon}<span>${label}</span>`;
      b.addEventListener('click', onClick);
      mobileQuickRow.appendChild(b);
      return b;
    };
    this.mobileQuickUndo = makeMobileAction('Undo', UI_ICONS.undo, () => this.callbacks.onUndo());
    this.mobileQuickHint = makeMobileAction('Hint', UI_ICONS.hint, () => this.callbacks.onHint());
    this.mobileQuickPrev = makeMobileAction('Prev', UI_ICONS.prev, () =>
      this.callbacks.onJumpToPly(this.currentViewPly - 1)
    );
    this.mobileQuickNext = makeMobileAction('Next', UI_ICONS.next, () =>
      this.callbacks.onJumpToPly(this.currentViewPly + 1)
    );
    this.mobileQuickDraw = makeMobileAction('Draw', UI_ICONS.draw, () =>
      this.callbacks.onDrawOffer()
    );
    this.mobileQuickResign = makeMobileAction('Resign', UI_ICONS.resign, () =>
      this.callbacks.onResign()
    );

    // 5. Right Analysis Rail
    this.rightRailEl = document.createElement('aside');
    this.rightRailEl.className = 'right-rail';

    const tabsBar = document.createElement('div');
    tabsBar.className = 'rail-tabs';
    tabsBar.setAttribute('role', 'tablist');

    const makeTabBtn = (id: RightTab, label: string, extraClass = '') => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.className = `rail-tab ${extraClass}`.trim();
      btn.dataset.tab = id;
      btn.textContent = label;
      btn.addEventListener('click', () => this.setActiveTab(id));
      tabsBar.appendChild(btn);
      return btn;
    };

    this.tabButtons = {
      moves: makeTabBtn('moves', 'Moves'),
      analysis: makeTabBtn('analysis', 'Analysis & FEN/PGN'),
      setup: makeTabBtn('setup', 'Setup', 'setup-tab-btn'),
    };

    // Moves Tab Body
    this.movesTabBodyEl = document.createElement('div');
    this.movesTabBodyEl.className = 'rail-tab-body';

    this.statusBannerEl = document.createElement('div');
    this.statusBannerEl.className = 'status-banner';

    this.moveListContainerEl = document.createElement('div');
    this.moveListContainerEl.className = 'move-list-container';
    const table = document.createElement('table');
    table.className = 'move-table';
    this.moveListBodyEl = document.createElement('tbody');
    table.appendChild(this.moveListBodyEl);
    this.moveListContainerEl.appendChild(table);

    const transportBar = document.createElement('div');
    transportBar.className = 'transport-bar';
    const makeTransBtn = (label: string, icon: string, action: string, onClick: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-secondary';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.dataset.action = action;
      b.innerHTML = icon;
      b.addEventListener('click', onClick);
      transportBar.appendChild(b);
      return b;
    };
    this.transportBtns = {
      first: makeTransBtn('Start', UI_ICONS.first, 'nav-first', () => this.callbacks.onJumpToPly(0)),
      prev: makeTransBtn('Previous', UI_ICONS.prev, 'nav-prev', () =>
        this.callbacks.onJumpToPly(this.currentViewPly - 1)
      ),
      next: makeTransBtn('Next', UI_ICONS.next, 'nav-next', () =>
        this.callbacks.onJumpToPly(this.currentViewPly + 1)
      ),
      last: makeTransBtn('Live', UI_ICONS.last, 'nav-last', () =>
        this.callbacks.onJumpToPly(this.currentHistoryLen)
      ),
    };

    const matchActions = document.createElement('div');
    matchActions.className = 'match-actions';
    const makeActionBtn = (
      label: string,
      icon: string,
      action: string,
      extraClass: string,
      onClick: () => void
    ) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `btn-secondary ${extraClass}`.trim();
      b.dataset.action = action;
      b.innerHTML = `${icon}<span>${label}</span>`;
      b.addEventListener('click', onClick);
      matchActions.appendChild(b);
      return b;
    };
    this.actionBtns = {
      undo: makeActionBtn('Undo', UI_ICONS.undo, 'undo', '', () => this.callbacks.onUndo()),
      hint: makeActionBtn('Hint', UI_ICONS.hint, 'hint', '', () => this.callbacks.onHint()),
      draw: makeActionBtn('Draw', UI_ICONS.draw, 'draw', '', () => this.callbacks.onDrawOffer()),
      resign: makeActionBtn('Resign', UI_ICONS.resign, 'resign', 'btn-danger', () =>
        this.callbacks.onResign()
      ),
    };

    this.movesTabBodyEl.append(
      this.statusBannerEl,
      this.moveListContainerEl,
      transportBar,
      matchActions
    );

    // Analysis & FEN/PGN Tab Body
    this.analysisTabBodyEl = document.createElement('div');
    this.analysisTabBodyEl.className = 'rail-tab-body hidden';

    const telemCard = document.createElement('section');
    telemCard.className = 'panel-card';
    telemCard.innerHTML = `<h2 class="card-title">Engine Telemetry</h2>`;
    const telemGrid = document.createElement('div');
    telemGrid.className = 'telemetry-grid';
    const makeStat = (label: string) => {
      const box = document.createElement('div');
      box.className = 'telemetry-stat';
      const lbl = document.createElement('div');
      lbl.className = 'telemetry-label';
      lbl.textContent = label;
      const val = document.createElement('div');
      val.className = 'telemetry-value';
      val.textContent = '—';
      box.append(lbl, val);
      telemGrid.appendChild(box);
      return val;
    };
    this.telemetryDepthEl = makeStat('Depth');
    this.telemetryEvalEl = makeStat('Eval');
    this.telemetryNpsEl = makeStat('Nodes / sec');
    this.telemetryOpeningEl = makeStat('Opening');
    this.telemetryOpeningEl.style.fontSize = '11px';
    this.telemetryOpeningEl.style.fontFamily = 'var(--font-ui)';
    telemCard.appendChild(telemGrid);

    const pvLabel = document.createElement('span');
    pvLabel.className = 'control-label';
    pvLabel.textContent = 'Principal Variation (PV)';
    this.pvBoxEl = document.createElement('div');
    this.pvBoxEl.className = 'pv-box';
    this.pvBoxEl.textContent = 'Make a move or click Hint to compute PV.';
    telemCard.append(pvLabel, this.pvBoxEl);

    // FEN Panel
    const fenCard = document.createElement('section');
    fenCard.className = 'panel-card';
    fenCard.innerHTML = `<h2 class="card-title">FEN Position</h2>`;
    this.fenInputEl = document.createElement('textarea');
    this.fenInputEl.id = 'fen-position-input';
    this.fenInputEl.name = 'fen-position';
    this.fenInputEl.className = 'code-textarea';
    this.fenInputEl.rows = 2;
    this.fenInputEl.spellcheck = false;
    this.fenInputEl.setAttribute('aria-label', 'FEN position string');
    this.fenInputEl.addEventListener('focus', () => { this.fenUserEditing = true; });
    this.fenInputEl.addEventListener('blur', () => { this.fenUserEditing = false; });

    const fenBtns = document.createElement('div');
    fenBtns.className = 'btn-row';
    const copyFenBtn = document.createElement('button');
    copyFenBtn.type = 'button';
    copyFenBtn.className = 'btn-secondary';
    copyFenBtn.dataset.action = 'copy-fen';
    copyFenBtn.innerHTML = `${UI_ICONS.copy}<span>Copy FEN</span>`;
    copyFenBtn.addEventListener('click', () => this.callbacks.onCopyFen());

    const loadFenBtn = document.createElement('button');
    loadFenBtn.type = 'button';
    loadFenBtn.className = 'btn-primary';
    loadFenBtn.dataset.action = 'load-fen';
    loadFenBtn.style.padding = '6px 10px';
    loadFenBtn.style.fontSize = '11.5px';
    loadFenBtn.textContent = 'Load FEN';
    loadFenBtn.addEventListener('click', () => this.callbacks.onLoadFen(this.fenInputEl.value));
    fenBtns.append(copyFenBtn, loadFenBtn);
    fenCard.append(this.fenInputEl, fenBtns);

    // PGN Panel
    const pgnCard = document.createElement('section');
    pgnCard.className = 'panel-card';
    pgnCard.innerHTML = `<h2 class="card-title">PGN Export</h2>`;
    this.pgnOutputEl = document.createElement('textarea');
    this.pgnOutputEl.id = 'pgn-export-output';
    this.pgnOutputEl.name = 'pgn-export';
    this.pgnOutputEl.className = 'code-textarea';
    this.pgnOutputEl.rows = 6;
    this.pgnOutputEl.readOnly = true;
    this.pgnOutputEl.spellcheck = false;
    this.pgnOutputEl.setAttribute('aria-label', 'PGN export text');

    const pgnBtns = document.createElement('div');
    pgnBtns.className = 'btn-row';
    const copyPgnBtn = document.createElement('button');
    copyPgnBtn.type = 'button';
    copyPgnBtn.className = 'btn-secondary';
    copyPgnBtn.dataset.action = 'copy-pgn';
    copyPgnBtn.innerHTML = `${UI_ICONS.copy}<span>Copy PGN</span>`;
    copyPgnBtn.addEventListener('click', () => this.callbacks.onCopyPgn());

    const dlPgnBtn = document.createElement('button');
    dlPgnBtn.type = 'button';
    dlPgnBtn.className = 'btn-secondary';
    dlPgnBtn.dataset.action = 'download-pgn';
    dlPgnBtn.innerHTML = `${UI_ICONS.download}<span>Download .pgn</span>`;
    dlPgnBtn.addEventListener('click', () => this.callbacks.onDownloadPgn());
    pgnBtns.append(copyPgnBtn, dlPgnBtn);
    pgnCard.append(this.pgnOutputEl, pgnBtns);

    this.analysisTabBodyEl.append(telemCard, fenCard, pgnCard);

    // Setup Tab Body (used on Tablet/Mobile where left rail hides)
    this.setupTabContainerEl = document.createElement('div');
    this.setupTabContainerEl.className = 'rail-tab-body hidden';

    this.rightRailEl.append(
      tabsBar,
      this.movesTabBodyEl,
      this.analysisTabBodyEl,
      this.setupTabContainerEl
    );

    this.shellEl.append(
      mobileHeader,
      this.leftRailEl,
      this.centerArenaEl,
      this.mobileMoveStripEl,
      mobileQuickRow,
      this.rightRailEl
    );

    // Sync setup controls location cleanly across Desktop (>=1024px) vs Tablet/Mobile (<=1023px)
    this.mediaQuery = window.matchMedia('(max-width: 1023px)');
    this.syncResponsiveSetupSlot(this.mediaQuery.matches);
    this.mediaQuery.addEventListener('change', (e) => {
      this.syncResponsiveSetupSlot(e.matches);
    });

    this.setActiveTab('moves', true);
  }

  private currentViewPly = 0;
  private currentHistoryLen = 0;

  private syncResponsiveSetupSlot(isCompact: boolean): void {
    if (isCompact) {
      this.setupTabContainerEl.appendChild(this.setupContentEl);
    } else {
      this.leftRailEl.appendChild(this.setupContentEl);
      if (this.activeTab === 'setup') {
        this.setActiveTab('moves', true);
      }
    }
  }

  public setActiveTab(tab: RightTab, silent = false): void {
    this.activeTab = tab;
    for (const [k, btn] of Object.entries(this.tabButtons) as Array<[RightTab, HTMLButtonElement]>) {
      const isAct = k === tab;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-selected', String(isAct));
    }
    this.movesTabBodyEl.classList.toggle('hidden', tab !== 'moves');
    this.analysisTabBodyEl.classList.toggle('hidden', tab !== 'analysis');
    this.setupTabContainerEl.classList.toggle('hidden', tab !== 'setup');
    if (!silent) {
      this.callbacks.onTabChange(tab);
    }
  }

  public renderSettings(settings: StudioSettings): void {
    document.documentElement.setAttribute('data-board-theme', settings.theme);

    for (const [m, btn] of this.settingsRefs.modeBtns) {
      btn.classList.toggle('active', settings.mode === m);
    }
    for (const [s, btn] of this.settingsRefs.sideBtns) {
      btn.classList.toggle('active', settings.sideChoice === s);
    }
    this.settingsRefs.difficultySelect.value = settings.difficulty;
    for (const [t, btn] of this.settingsRefs.timeBtns) {
      btn.classList.toggle('active', settings.timeControlId === t);
    }
    for (const [th, btn] of this.settingsRefs.themeBtns) {
      btn.classList.toggle('active', settings.theme === th);
    }

    const setToggle = (btn: HTMLButtonElement, on: boolean) => {
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-checked', String(on));
    };
    setToggle(this.settingsRefs.soundToggle, settings.soundEnabled);
    setToggle(this.settingsRefs.coordsToggle, settings.showCoordinates);
    setToggle(this.settingsRefs.hintsToggle, settings.showLegalHints);
    setToggle(this.settingsRefs.autoFlipToggle, settings.autoFlip2P);
    this.mobileSoundBtn.innerHTML = settings.soundEnabled ? UI_ICONS.soundOn : UI_ICONS.soundOff;

    this.settingsRefs.sideGroup.classList.toggle('hidden', settings.mode !== 'vs_ai');
    this.settingsRefs.difficultyGroup.classList.toggle('hidden', settings.mode === 'local_2p');

    const diffLabel =
      settings.difficulty.charAt(0).toUpperCase() + settings.difficulty.slice(1);
    if (settings.mode === 'vs_ai') {
      this.modePillTextEl.textContent = `vs AI · ${diffLabel}`;
    } else if (settings.mode === 'local_2p') {
      this.modePillTextEl.textContent = '2P Local';
    } else {
      this.modePillTextEl.textContent = `AI vs AI · ${diffLabel}`;
    }
  }

  public renderPlayerBars(top: PlayerBarData, bottom: PlayerBarData): void {
    this.updatePlayerBar(this.topPlayerBarEl, top);
    this.updatePlayerBar(this.bottomPlayerBarEl, bottom);
  }

  private updatePlayerBar(el: HTMLDivElement, data: PlayerBarData): void {
    const capturedColor: Color = data.color === 'w' ? 'b' : 'w';
    const capturedHtml = data.capturedPieces
      .map((pt) => `<span class="captured-piece-svg">${getPieceSvg(capturedColor, pt)}</span>`)
      .join('');
    const advHtml = data.materialAdv > 0 ? `<span class="material-adv">+${data.materialAdv}</span>` : '';
    const dotsHtml = data.isThinking
      ? `<span class="thinking-dots" aria-label="AI thinking"><span></span><span></span><span></span></span>`
      : '';
    const lowTime = !data.unlimited && data.clockMs < 20_000 && data.clockMs > 0 && data.isActive;
    const expired = !data.unlimited && data.clockMs <= 0;

    el.innerHTML = `
      <div class="player-info">
        <div class="player-avatar ${data.color === 'w' ? 'white' : 'black'}">${data.color === 'w' ? 'W' : 'B'}</div>
        <div class="player-meta">
          <div class="player-name-row">
            <span class="player-name">${escapeHtml(data.label)}</span>
            ${dotsHtml}
          </div>
          <div class="captured-row">${capturedHtml}${advHtml}</div>
        </div>
      </div>
      <div class="clock-box ${data.isActive ? 'active' : ''} ${lowTime || expired ? 'low-time' : ''}" data-clock="${data.color}">
        ${formatClock(data.clockMs, data.unlimited)}
      </div>
    `;
  }

  public renderClocksOnly(
    topColor: Color,
    topMs: number,
    topActive: boolean,
    bottomColor: Color,
    bottomMs: number,
    bottomActive: boolean,
    unlimited: boolean
  ): void {
    const updateClock = (barEl: HTMLDivElement, ms: number, active: boolean, _color: Color) => {
      const box = barEl.querySelector('.clock-box') as HTMLElement | null;
      if (!box) return;
      box.textContent = formatClock(ms, unlimited);
      const low = !unlimited && ms < 20_000 && active;
      box.classList.toggle('active', active);
      box.classList.toggle('low-time', low || (!unlimited && ms <= 0));
    };
    updateClock(this.topPlayerBarEl, topMs, topActive, topColor);
    updateClock(this.bottomPlayerBarEl, bottomMs, bottomActive, bottomColor);
  }

  public renderEval(evalInfo: EvalInfo | null, flipped: boolean): void {
    const scoreCp = evalInfo?.scoreCp ?? 0;
    const mateIn = evalInfo?.mateIn ?? null;
    const pct = evalToWhitePercent(scoreCp, mateIn);
    const label = formatEvalScore(scoreCp, mateIn);
    const whiteWinning = mateIn !== null ? mateIn > 0 : scoreCp >= 0;

    this.evalBarEl.classList.toggle('flipped', flipped);
    const isMobile = window.innerWidth < 768;
    if (isMobile) {
      this.evalFillEl.style.width = `${pct.toFixed(1)}%`;
      this.evalFillEl.style.height = '100%';
    } else {
      this.evalFillEl.style.height = `${pct.toFixed(1)}%`;
      this.evalFillEl.style.width = '100%';
    }

    this.evalWhiteLabelEl.textContent = whiteWinning ? label : '';
    this.evalBlackLabelEl.textContent = !whiteWinning ? label : '';
  }

  public renderStatusAndMoves(opts: {
    status: GameStatus;
    turn: Color;
    history: MoveHistoryEntry[];
    viewPly: number;
    canUndo: boolean;
    isAiThinking: boolean;
    mode: GameMode;
  }): void {
    const { status, turn, history, viewPly, canUndo, isAiThinking, mode } = opts;
    this.currentViewPly = viewPly;
    this.currentHistoryLen = history.length;
    const isReviewing = viewPly < history.length;

    // Status banner
    this.statusBannerEl.className = 'status-banner';
    this.statusBannerEl.innerHTML = '';

    if (isReviewing) {
      this.statusBannerEl.classList.add('reviewing');
      const txt = document.createElement('span');
      txt.textContent = `Viewing ply ${viewPly} of ${history.length}`;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'return-live-btn';
      btn.textContent = 'Return to Live';
      btn.addEventListener('click', () => this.callbacks.onJumpToPly(history.length));
      this.statusBannerEl.append(txt, btn);
    } else if (status.isGameOver) {
      this.statusBannerEl.classList.add('gameover');
      this.statusBannerEl.textContent = status.reason ?? 'Game Over';
    } else if (status.isCheck) {
      this.statusBannerEl.classList.add('check');
      this.statusBannerEl.textContent = status.reason ?? 'Check!';
    } else if (isAiThinking) {
      this.statusBannerEl.textContent = `AI (${turn === 'w' ? 'White' : 'Black'}) is thinking...`;
    } else {
      this.statusBannerEl.textContent = `${turn === 'w' ? 'White' : 'Black'} to move`;
    }

    // Move table (2-column SAN)
    this.moveListBodyEl.innerHTML = '';
    if (history.length === 0) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td colspan="3" class="move-empty-state">No moves played yet. Make a move on the board to begin.</td>`;
      this.moveListBodyEl.appendChild(tr);
    } else {
      for (let i = 0; i < history.length; i += 2) {
        const whiteEntry = history[i];
        const blackEntry = history[i + 1];
        const moveNum = Math.floor(i / 2) + 1;

        const tr = document.createElement('tr');
        tr.className = 'move-row';

        const numTd = document.createElement('td');
        numTd.className = 'move-num';
        numTd.textContent = `${moveNum}.`;
        tr.appendChild(numTd);

        const wTd = document.createElement('td');
        wTd.className = 'move-cell';
        const wBtn = document.createElement('button');
        wBtn.type = 'button';
        wBtn.className = `move-btn ${viewPly === i + 1 ? 'active' : ''}`;
        wBtn.dataset.ply = String(i + 1);
        wBtn.textContent = whiteEntry.san;
        wBtn.addEventListener('click', () => this.callbacks.onJumpToPly(i + 1));
        wTd.appendChild(wBtn);
        tr.appendChild(wTd);

        const bTd = document.createElement('td');
        bTd.className = 'move-cell';
        if (blackEntry) {
          const bBtn = document.createElement('button');
          bBtn.type = 'button';
          bBtn.className = `move-btn ${viewPly === i + 2 ? 'active' : ''}`;
          bBtn.dataset.ply = String(i + 2);
          bBtn.textContent = blackEntry.san;
          bBtn.addEventListener('click', () => this.callbacks.onJumpToPly(i + 2));
          bTd.appendChild(bBtn);
        }
        tr.appendChild(bTd);

        this.moveListBodyEl.appendChild(tr);
      }

      // Auto-scroll active move into view
      const activeBtn = this.moveListBodyEl.querySelector('.move-btn.active') as HTMLElement | null;
      if (activeBtn) {
        activeBtn.scrollIntoView({ block: 'nearest' });
      } else {
        this.moveListContainerEl.scrollTop = this.moveListContainerEl.scrollHeight;
      }
    }

    // Mobile horizontal pill strip
    this.mobileMoveStripEl.innerHTML = '';
    if (history.length === 0) {
      const emptyChip = document.createElement('span');
      emptyChip.className = 'move-pill-chip';
      emptyChip.textContent = 'Start position — tap or drag to move';
      this.mobileMoveStripEl.appendChild(emptyChip);
    } else {
      for (let i = 0; i < history.length; i++) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `move-pill-chip ${viewPly === i + 1 ? 'active' : ''}`;
        const prefix = i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : '';
        chip.textContent = `${prefix}${history[i].san}`;
        chip.addEventListener('click', () => this.callbacks.onJumpToPly(i + 1));
        this.mobileMoveStripEl.appendChild(chip);
      }
      const activeChip = this.mobileMoveStripEl.querySelector('.move-pill-chip.active') as HTMLElement | null;
      activeChip?.scrollIntoView({ inline: 'end', block: 'nearest' });
    }

    // Transport buttons
    const atStart = viewPly <= 0;
    const atLive = viewPly >= history.length;
    this.transportBtns.first.disabled = atStart;
    this.transportBtns.prev.disabled = atStart;
    this.transportBtns.next.disabled = atLive;
    this.transportBtns.last.disabled = atLive;
    this.mobileQuickPrev.disabled = atStart;
    this.mobileQuickNext.disabled = atLive;

    // Match actions
    const gameOver = status.isGameOver;
    this.actionBtns.undo.disabled = !canUndo;
    this.mobileQuickUndo.disabled = !canUndo;
    this.actionBtns.hint.disabled = gameOver || isReviewing || mode === 'ai_vs_ai';
    this.mobileQuickHint.disabled = this.actionBtns.hint.disabled;
    this.actionBtns.draw.disabled = gameOver || isReviewing || mode === 'ai_vs_ai';
    this.mobileQuickDraw.disabled = this.actionBtns.draw.disabled;
    this.actionBtns.resign.disabled = gameOver || isReviewing || mode === 'ai_vs_ai';
    this.mobileQuickResign.disabled = this.actionBtns.resign.disabled;
  }

  public renderAnalysis(
    evalInfo: EvalInfo | null,
    openingName: string | undefined,
    fen: string,
    pgn: string
  ): void {
    if (evalInfo) {
      this.telemetryDepthEl.textContent = evalInfo.fromBook
        ? 'Book'
        : String(evalInfo.depth);
      this.telemetryEvalEl.textContent = formatEvalScore(evalInfo.scoreCp, evalInfo.mateIn);
      this.telemetryNpsEl.textContent = evalInfo.fromBook
        ? 'Instant'
        : `${evalInfo.nps.toLocaleString()}/s`;
      this.pvBoxEl.textContent =
        evalInfo.pvSan.length > 0
          ? evalInfo.pvSan.join(' ')
          : evalInfo.fromBook
            ? 'Opening book line'
            : '—';
    } else {
      this.telemetryDepthEl.textContent = '—';
      this.telemetryEvalEl.textContent = '0.0';
      this.telemetryNpsEl.textContent = '—';
      this.pvBoxEl.textContent = 'Make a move or click Hint to compute PV.';
    }

    this.telemetryOpeningEl.textContent = openingName ?? 'Custom / Middle Game';

    if (!this.fenUserEditing) {
      this.fenInputEl.value = fen;
    }
    this.pgnOutputEl.value = pgn;
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
