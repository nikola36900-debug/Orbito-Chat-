// =====================================================================
// ORBITO — THEME MANAGER (js/themes.js)
// Themes: coral (default), mono, insta, midnight, ocean, sage
// Persisted in localStorage and applied via <html data-theme="...">
// =====================================================================

import { THEME_STORAGE_KEY } from './config.js';

export const THEMES = [
  {
    id: 'coral',
    name: 'Coral',
    desc: 'Warm peach & orange',
    swatch: 'linear-gradient(135deg, #F0471F, #F8A084)',
    metaColor: '#FFFFFF',
  },
  {
    id: 'mono',
    name: 'Mono',
    desc: 'Minimal black & white',
    swatch: 'linear-gradient(135deg, #111111, #777777)',
    metaColor: '#FFFFFF',
  },
  {
    id: 'insta',
    name: 'Insta',
    desc: 'Vibrant sunset gradient',
    swatch: 'linear-gradient(45deg, #FCAF45, #E1306C, #833AB4)',
    metaColor: '#FFFFFF',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    desc: 'Sleek dark mode',
    swatch: 'linear-gradient(135deg, #0B0B0F, #FF5A36)',
    metaColor: '#0B0B0F',
  },
  {
    id: 'ocean',
    name: 'Ocean',
    desc: 'Cool blue & teal',
    swatch: 'linear-gradient(135deg, #0284C7, #14B8A6)',
    metaColor: '#FFFFFF',
  },
  {
    id: 'sage',
    name: 'Sage',
    desc: 'Calm forest green',
    swatch: 'linear-gradient(135deg, #2F6F4E, #84B898)',
    metaColor: '#FCFDFB',
  },
];

export function getActiveTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && THEMES.some((t) => t.id === saved)) return saved;
  } catch { /* ignore */ }
  return 'coral';
}

export function applyTheme(themeId) {
  const valid = THEMES.find((t) => t.id === themeId) || THEMES[0];
  document.documentElement.setAttribute('data-theme', valid.id);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', valid.metaColor);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, valid.id);
  } catch { /* ignore */ }
  return valid.id;
}
