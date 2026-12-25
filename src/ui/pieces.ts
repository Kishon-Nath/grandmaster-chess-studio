import type { Color, PieceType } from '../engine/types';

/**
 * Custom inline SVG Staunton chess piece set (all 12 pieces, viewBox 0 0 45 45).
 * High-contrast crisp silhouettes designed for clarity on Tournament Green,
 * Classic Walnut, and Midnight Slate boards with zero Unicode glyphs or external assets.
 */

const WHITE_FILL = '#FFFDF7';
const WHITE_STROKE = '#1A1F2B';
const WHITE_DETAIL = '#2A3140';

const BLACK_FILL = '#202633';
const BLACK_STROKE = '#0C1018';
const BLACK_DETAIL = '#E2E8F0';

export function getPieceSvg(color: Color, type: PieceType): string {
  const isWhite = color === 'w';
  const fill = isWhite ? WHITE_FILL : BLACK_FILL;
  const stroke = isWhite ? WHITE_STROKE : BLACK_STROKE;
  const detail = isWhite ? WHITE_DETAIL : BLACK_DETAIL;

  let inner = '';
  switch (type) {
    case 'p':
      inner = `
        <path d="M22.5 9.2c-2.2 0-4 1.8-4 4 0 1 .4 2 1.1 2.7-1.9 1.1-3.1 3.1-3.1 5.4 0 2 1 3.8 2.5 4.9-3.1 1.1-6.5 4.6-6.5 11.3h20c0-6.7-3.4-10.2-6.5-11.3 1.5-1.1 2.5-2.9 2.5-4.9 0-2.3-1.2-4.3-3.1-5.4.7-.7 1.1-1.7 1.1-2.7 0-2.2-1.8-4-4-4z" fill="${fill}" stroke="${stroke}" stroke-width="1.65" stroke-linejoin="round"/>
        <path d="M16.5 25.6h12" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M11 37.5h23c.8 0 1.4.6 1.4 1.4s-.6 1.4-1.4 1.4H11c-.8 0-1.4-.6-1.4-1.4s.6-1.4 1.4-1.4z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
      break;

    case 'r':
      inner = `
        <path d="M11.5 14h22v20.2h-22z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M9.5 34.2h26v3.3h-26z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M11 9.2h4.2v3.3h4.8V9.2h5v3.3h4.8V9.2H34v6.2l-2.8 2.4H13.8L11 15.4z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M14 18.2h17M14.2 30.8h16.6" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M10.5 37.5h24v2.6h-24z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
      break;

    case 'n':
      inner = `
        <path d="M22.2 9.8c-1.8 0-3.2.7-4.5 1.9l-1.5-2-.9 2.9c-2.6 1.6-4.7 5-5.7 9.1l-.4 2.1c-.2 1.1.4 2.2 1.5 2.5l2.7.8c1 .3 2-.1 2.7-.9l2.4-2.8c.2 1.7-.4 3.4-1.9 5.1-2.5 2.8-5.1 4.8-5.6 9h23.8c-.1-8.7-1.6-15.6-4.8-20.8-2-3.3-4.6-6.9-7.8-6.9z" fill="${fill}" stroke="${stroke}" stroke-width="1.65" stroke-linejoin="round"/>
        <circle cx="15.8" cy="17.2" r="1.25" fill="${detail}"/>
        <path d="M11.6 23.2c.6-.3 1.2-.2 1.7.2" fill="none" stroke="${detail}" stroke-width="1.3" stroke-linecap="round"/>
        <path d="M24.2 11.4c4.5 4.2 7.2 12.2 7.6 22.8" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M10.4 37.5h24.6v2.6H10.4z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
      break;

    case 'b':
      inner = `
        <path d="M22.5 7.4c1.3 0 2.3 1 2.3 2.3 0 .8-.4 1.5-1 1.9 4.5 2.1 7.6 6.8 7.6 12.1 0 3.2-1.4 6.2-3.7 8.2h-10.4c-2.3-2-3.7-5-3.7-8.2 0-5.3 3.1-10 7.6-12.1-.6-.4-1-1.1-1-1.9 0-1.3 1-2.3 2.3-2.3z" fill="${fill}" stroke="${stroke}" stroke-width="1.65" stroke-linejoin="round"/>
        <path d="M22.5 17v7.4M18.8 20.7h7.4" fill="none" stroke="${detail}" stroke-width="1.55" stroke-linecap="round"/>
        <path d="M15 31.8h15l1.5 3.1h-18z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M9 38.6c3.8-1.6 7.5-2.1 10.7-.6 1.8.8 3.8.8 5.6 0 3.2-1.5 6.9-1 10.7.6" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round"/>
        <path d="M12.5 35.5h20v2.4h-20z" fill="${fill}" stroke="${stroke}" stroke-width="1.45" stroke-linejoin="round"/>
      `;
      break;

    case 'q':
      inner = `
        <circle cx="8.2" cy="13.2" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="15.2" cy="9.6" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="22.5" cy="8.2" r="2.3" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="29.8" cy="9.6" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <circle cx="36.8" cy="13.2" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
        <path d="M9 15.2l3.8 17.5h19.4l3.8-17.5-6.5 9.2-7-13.8-7 13.8z" fill="${fill}" stroke="${stroke}" stroke-width="1.65" stroke-linejoin="round"/>
        <path d="M12.4 32.8h20.2c1 0 1.8.8 1.8 1.8v2.7H10.6v-2.7c0-1 .8-1.8 1.8-1.8z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M13.5 35.2h18M12 29.8c6.2-1.5 14.8-1.5 21 0" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M9.8 37.5h25.4v2.6H9.8z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
      break;

    case 'k':
      inner = `
        <path d="M22.5 5.8v7.6M18.8 9.2h7.4" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
        <path d="M22.5 13.4c-3.2 0-5.4 2.4-5.4 5.5 0 1.1.3 2.1.8 3 0 0-7.7-2.6-10 3.7-2 5.4 4.1 8.8 7.5 9.2h14.2c3.4-.4 9.5-3.8 7.5-9.2-2.3-6.3-10-3.7-10-3.7.5-.9.8-1.9.8-3 0-3.1-2.2-5.5-5.4-5.5z" fill="${fill}" stroke="${stroke}" stroke-width="1.65" stroke-linejoin="round"/>
        <path d="M22.5 18.6v12.2" fill="none" stroke="${detail}" stroke-width="1.4" stroke-linecap="round"/>
        <path d="M14.2 31.8c5.2-1.8 11.4-1.8 16.6 0M13 35h19" fill="none" stroke="${detail}" stroke-width="1.35" stroke-linecap="round"/>
        <path d="M11.6 34.4h21.8v3.1H11.6z" fill="${fill}" stroke="${stroke}" stroke-width="1.6" stroke-linejoin="round"/>
        <path d="M9.8 37.5h25.4v2.6H9.8z" fill="${fill}" stroke="${stroke}" stroke-width="1.5" stroke-linejoin="round"/>
      `;
      break;
  }

  return `<svg viewBox="0 0 45 45" aria-hidden="true" focusable="false">${inner}</svg>`;
}

/**
 * Minimal crisp inline SVG UI icons (zero third-party icon libraries).
 */
export const UI_ICONS = {
  logo: `<svg viewBox="0 0 45 45" class="brand-logo" aria-hidden="true"><rect width="45" height="45" rx="10" fill="#1E293B" stroke="#38BDF8" stroke-width="2"/><path d="M22.5 9c-2 0-3.5 1.5-3.5 3.3 0 1 .4 1.9 1.1 2.5L13 26.5h19l-7.1-11.7c.7-.6 1.1-1.5 1.1-2.5C26 10.5 24.5 9 22.5 9z" fill="#38BDF8"/><path d="M11.5 32.5h22v3.5h-22zM13.5 28h18l1.2 3.2H12.3z" fill="#F8FAFC"/></svg>`,
  flip: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 16V4m0 0L3 8m4-4l4 4M17 8v12m0 0l4-4m-4 4l-4-4"/></svg>`,
  soundOn: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
  soundOff: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`,
  newGame: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  undo: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-9-9 9 9 0 0 0-6 2.3L3 13"/></svg>`,
  hint: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.7.6 1 1.4 1 2.3h6c0-.9.3-1.7 1-2.3A7 7 0 0 0 12 2z"/></svg>`,
  draw: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="5" y1="9" x2="19" y2="9"/><line x1="5" y1="15" x2="19" y2="15"/></svg>`,
  resign: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/></svg>`,
  copy: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`,
  download: `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`,
  first: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" y1="5" x2="6" y2="19"/><polyline points="18 6 12 12 18 18"/></svg>`,
  prev: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 6 9 12 15 18"/></svg>`,
  next: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 6 15 12 9 18"/></svg>`,
  last: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 6 12 12 6 18"/><line x1="18" y1="5" x2="18" y2="19"/></svg>`,
} as const;
