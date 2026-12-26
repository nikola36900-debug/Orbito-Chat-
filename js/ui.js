// =====================================================================
// ORBITO — UI HELPERS, ICONS, POST CARDS & SHEETS (js/ui.js)
// All user content is rendered safely via textContent (never raw
// innerHTML). Blog Markdown is parsed by marked + sanitized by DOMPurify.
// =====================================================================

import { marked } from 'https://esm.sh/marked@12';
import DOMPurify from 'https://esm.sh/dompurify@3';
import { getPostImageUrl, getStoryImageUrl, getStoryVideoUrl } from './images.js';
import { THEMES, getActiveTheme, applyTheme } from './themes.js';
import { getStoryBgCss, markStoryViewed, deleteStory } from './stories.js';

marked.setOptions({ breaks: true, gfm: true });

/**
 * Render Markdown safely for blogs and preview.
 */
export function renderSafeMarkdown(markdown) {
  const rawHtml = marked.parse(String(markdown || ''));
  return DOMPurify.sanitize(rawHtml, {
    USE_PROFILES: { html: true },
    ALLOWED_ATTR: ['href', 'src', 'alt', 'title', 'target', 'rel'],
    FORBID_TAGS: ['style', 'script', 'iframe', 'object', 'embed', 'form'],
  });
}

/**
 * Create a DOM element declaratively. Text children always use TextNode.
 */
export function el(tag, attrs = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (val == null || val === false) continue;
    if (key === 'className') {
      node.className = val;
    } else if (key === 'text') {
      node.textContent = String(val);
    } else if (key === 'dataset') {
      for (const [dk, dv] of Object.entries(val)) {
        node.dataset[dk] = String(dv);
      }
    } else if (key.startsWith('on') && typeof val === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), val);
    } else if (val === true) {
      node.setAttribute(key, '');
    } else {
      node.setAttribute(key, String(val));
    }
  }
  const list = Array.isArray(children) ? children : [children];
  for (const child of list) {
    if (child == null || child === false) continue;
    node.appendChild(
      typeof child === 'string' || typeof child === 'number'
        ? document.createTextNode(String(child))
        : child
    );
  }
  return node;
}

/**
 * Create an inline SVG element from a trusted static icon string.
 */
function svgEl(markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup.trim();
  return tpl.content.firstElementChild;
}

export const icons = {
  logo: (size = 42, ringColor = '#F0471F', bodyColor = '#FFFFFF') =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 120 120" fill="none" aria-hidden="true">
      <path d="M60 28c-18.8 0-34 14.3-34 32 0 7.2 2.5 13.8 6.8 19.2L26 92l15.4-4.8C46.9 90.2 53.2 92 60 92c18.8 0 34-14.3 34-32S78.8 28 60 28zm0 49c-9.9 0-18-7.6-18-17s8.1-17 18-17 18 7.6 18 17-8.1 17-18 17z" fill="${bodyColor}"/>
      <ellipse cx="60" cy="60" rx="46" ry="13.5" transform="rotate(-22 60 60)" stroke="${ringColor}" stroke-width="6.5" stroke-linecap="round"/>
      <circle cx="92" cy="36" r="7" fill="${bodyColor}"/>
    </svg>`),

  home: (filled = false) =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${filled ? '1.8' : '1.9'}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"/>
    </svg>`),

  search: (bold = false) =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${bold ? '2.4' : '1.9'}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7"/>
      <path d="m20 20-3.8-3.8"/>
    </svg>`),

  message: (filled = false) =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8z"/>
      <circle cx="9" cy="12" r=".8" fill="${filled ? '#fff' : 'currentColor'}"/>
      <circle cx="12.2" cy="12" r=".8" fill="${filled ? '#fff' : 'currentColor'}"/>
      <circle cx="15.4" cy="12" r=".8" fill="${filled ? '#fff' : 'currentColor'}"/>
    </svg>`),

  profile: (filled = false) =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${filled ? '1.8' : '1.9'}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4"/>
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>
    </svg>`),

  plus: (size = 24) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14"/>
    </svg>`),

  bell: () =>
    svgEl(`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/>
      <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
    </svg>`),

  back: () =>
    svgEl(`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m15 18-6-6 6-6"/>
    </svg>`),

  heart: (filled = false, size = 21) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>
    </svg>`),

  comment: (size = 20) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>
    </svg>`),

  bookmark: (filled = false, size = 20) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m19 21-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>
    </svg>`),

  share: (size = 20) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>
    </svg>`),

  more: () =>
    svgEl(`<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/>
    </svg>`),

  trash: () =>
    svgEl(`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
    </svg>`),

  close: (size = 18) =>
    svgEl(`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12"/>
    </svg>`),

  textDoc: () =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <path d="M4 7h16M4 12h12M4 17h8"/>
    </svg>`),

  camera: () =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="5" width="18" height="14" rx="3"/>
      <circle cx="12" cy="12" r="3.5"/>
    </svg>`),

  blog: () =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
      <path d="M14 2v6h6M8 13h8M8 17h5"/>
    </svg>`),

  send: () =>
    svgEl(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="m22 2-7 20-4-9-9-4zM22 2 11 13"/>
    </svg>`),

  refresh: () =>
    svgEl(`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5"/>
      <path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>
    </svg>`),

  palette: () =>
    svgEl(`<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/>
      <circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/>
      <circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/>
      <circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/>
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.93 0 1.65-.75 1.65-1.69 0-.44-.18-.84-.44-1.12-.29-.29-.44-.65-.44-1.13a1.64 1.64 0 0 1 1.67-1.67h2c3.05 0 5.55-2.5 5.55-5.55C21.97 6.01 17.46 2 12 2z"/>
    </svg>`),

  eye: () =>
    svgEl(`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>`),

  storyRing: () =>
    svgEl(`<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke-dasharray="14 4"/>
      <path d="M12 8v8M8 12h8"/>
    </svg>`),

  volumeOn: () =>
    svgEl(`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>
    </svg>`),

  volumeOff: () =>
    svgEl(`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/>
      <path d="m23 9-6 6M17 9l6 6"/>
    </svg>`),
};

/* ---- Formatting helpers ---- */
export function formatCount(n) {
  const num = Number(n || 0);
  if (num < 1000) return String(num);
  if (num < 1000000) return `${(num / 1000).toFixed(num >= 10000 ? 0 : 1).replace(/\.0$/, '')}k`;
  return `${(num / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function formatRelativeTime(iso) {
  if (!iso) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function estimateReadMinutes(text) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.ceil(words / 200));
}

export function stripMarkdownForExcerpt(md) {
  return String(md || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*\-\d.]+\s+/gm, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashTintIndex(id) {
  const str = String(id || '');
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return h % 3;
}

/* ---- Avatar Builder ---- */
export function renderAvatar({ url, name, username, size = 'md', ring = false, seen = false }) {
  const label = (name || username || 'O').trim();
  const initial = label.charAt(0).toUpperCase() || 'O';

  const avatarEl = el('span', { className: `avatar avatar-${size}` });
  if (url) {
    const img = el('img', {
      src: url,
      alt: `${label}'s avatar`,
      loading: 'lazy',
      decoding: 'async',
    });
    img.addEventListener('error', () => {
      img.remove();
      avatarEl.textContent = initial;
    });
    avatarEl.appendChild(img);
  } else {
    avatarEl.textContent = initial;
  }

  if (!ring) return avatarEl;
  return el('span', { className: `avatar-ring${seen ? ' seen' : ''}` }, avatarEl);
}

/* ---- Toasts ---- */
export function showToast(message, variant = 'default', duration = 2600) {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const toast = el('div', {
    className: `toast${variant !== 'default' ? ` toast-${variant}` : ''}`,
    text: message,
    role: 'status',
  });
  container.appendChild(toast);

  window.setTimeout(() => {
    toast.classList.add('toast-out');
    window.setTimeout(() => toast.remove(), 180);
  }, duration);
}

/* ---- Bottom Sheet Portal ---- */
let activeSheetEscape = null;

export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (!root) return;
  root.classList.add('hidden');
  root.setAttribute('aria-hidden', 'true');
  root.replaceChildren();
  if (activeSheetEscape) {
    document.removeEventListener('keydown', activeSheetEscape);
    activeSheetEscape = null;
  }
}

export function openSheet({ title, body }) {
  const root = document.getElementById('sheet-root');
  if (!root) return;

  closeSheet();

  const backdrop = el('div', { className: 'sheet-backdrop', onClick: closeSheet });
  const bodyWrap = el('div', { className: 'sheet-body' });
  if (Array.isArray(body)) {
    body.forEach((node) => node && bodyWrap.appendChild(node));
  } else if (body) {
    bodyWrap.appendChild(body);
  }

  const panel = el('div', { className: 'sheet-panel', role: 'dialog', 'aria-modal': 'true' }, [
    el('div', { className: 'sheet-handle', 'aria-hidden': 'true' }),
    title ? el('h2', { className: 'sheet-title', text: title }) : null,
    bodyWrap,
  ]);

  root.replaceChildren(backdrop, panel);
  root.classList.remove('hidden');
  root.setAttribute('aria-hidden', 'false');

  activeSheetEscape = (e) => {
    if (e.key === 'Escape') closeSheet();
  };
  document.addEventListener('keydown', activeSheetEscape);
}

export function openConfirmSheet({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm }) {
  const cancelBtn = el('button', {
    type: 'button',
    className: 'btn btn-surface btn-block',
    text: 'Cancel',
    onClick: closeSheet,
  });
  const confirmBtn = el('button', {
    type: 'button',
    className: `btn ${danger ? 'btn-danger' : 'btn-accent'} btn-block`,
    text: confirmLabel,
    onClick: async () => {
      confirmBtn.disabled = true;
      closeSheet();
      await onConfirm();
    },
  });

  openSheet({
    title,
    body: [
      message ? el('p', { className: 'text-muted', style: 'text-align:center;margin-bottom:8px;font-size:14px;', text: message }) : null,
      confirmBtn,
      cancelBtn,
    ],
  });
}

export function openCreatePostSheet(onChoose) {
  const makeOption = (iconNode, title, desc, route) =>
    el('button', {
      type: 'button',
      className: 'create-option',
      onClick: () => {
        closeSheet();
        onChoose(route);
      },
    }, [
      el('span', { className: 'create-option-icon' }, iconNode),
      el('span', {}, [
        el('div', { className: 'create-option-title', text: title }),
        el('div', { className: 'create-option-desc', text: desc }),
      ]),
    ]);

  openSheet({
    title: 'Create on Orbito',
    body: [
      makeOption(icons.storyRing(), 'Add a story', '24-hour photo, 30s video, or text story', '/new/story'),
      makeOption(icons.textDoc(), 'Write a text post', 'Share a quick thought up to 500 characters', '/new/text'),
      makeOption(icons.camera(), 'Share a photo', 'Upload any common photo up to 10 MB', '/new/photo'),
      makeOption(icons.blog(), 'Write a blog', 'Long-form Markdown article with optional cover', '/new/blog'),
      // FUTURE: video post option
    ],
  });
}

/* ---- Theme Picker Sheet ---- */
export function openThemePickerSheet() {
  const current = getActiveTheme();
  const grid = el('div', { className: 'theme-grid' });

  THEMES.forEach((t) => {
    const card = el('button', {
      type: 'button',
      className: `theme-card${t.id === current ? ' active' : ''}`,
      onClick: () => {
        applyTheme(t.id);
        grid.querySelectorAll('.theme-card').forEach((c) => c.classList.remove('active'));
        card.classList.add('active');
        showToast(`${t.name} theme applied`);
      },
    }, [
      el('span', { className: 'theme-swatch', style: `background:${t.swatch};`, 'aria-hidden': 'true' }),
      el('span', {}, [
        el('div', { className: 'theme-card-name', text: t.name }),
        el('div', { className: 'theme-card-desc', text: t.desc }),
      ]),
    ]);
    grid.appendChild(card);
  });

  openSheet({
    title: 'Choose theme',
    body: [grid],
  });
}

/* ---- Full-Screen Story Viewer ---- */
export function openStoryViewer({ groups, startGroupIndex = 0, myId, onProfile, onDeleted, onClosed }) {
  const appShell = document.getElementById('app');
  if (!appShell || !groups || !groups.length) return;

  let groupIdx = Math.max(0, Math.min(startGroupIndex, groups.length - 1));
  let storyIdx = 0;
  let timer = null;
  let startedAt = 0;
  let remainingMs = 5000;
  let paused = false;
  const DURATION_MS = 5000;

  const viewer = el('div', { className: 'story-viewer', role: 'dialog', 'aria-modal': 'true' });

  let activeVideo = null;
  let isMuted = false;

  function clearTimer() {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (activeVideo) {
      try {
        activeVideo.pause();
        activeVideo.removeAttribute('src');
      } catch { /* ignore */ }
      activeVideo = null;
    }
  }

  function closeViewer() {
    clearTimer();
    document.removeEventListener('keydown', onKey);
    viewer.remove();
    if (onClosed) onClosed();
  }

  function onKey(e) {
    if (e.key === 'Escape') closeViewer();
    if (e.key === 'ArrowRight') next();
    if (e.key === 'ArrowLeft') prev();
  }

  function startProgress(fillEl, duration) {
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
    startedAt = Date.now();
    remainingMs = duration;
    fillEl.style.transition = 'none';
    const pct = Math.max(0, Math.min(100, ((DURATION_MS - duration) / DURATION_MS) * 100));
    fillEl.style.width = `${pct}%`;
    // Force reflow before animating
    void fillEl.offsetWidth;
    fillEl.style.transition = `width ${duration}ms linear`;
    fillEl.style.width = '100%';
    timer = window.setTimeout(() => next(), duration);
  }

  function pauseProgress(fillEl) {
    if (paused) return;
    paused = true;
    if (activeVideo) {
      try { activeVideo.pause(); } catch { /* ignore */ }
      return;
    }
    if (!fillEl) return;
    if (timer) {
      window.clearTimeout(timer);
      timer = null;
    }
    const elapsed = Date.now() - startedAt;
    remainingMs = Math.max(200, remainingMs - elapsed);
    const pct = Math.max(0, Math.min(100, ((DURATION_MS - remainingMs) / DURATION_MS) * 100));
    fillEl.style.transition = 'none';
    fillEl.style.width = `${pct}%`;
  }

  function resumeProgress(fillEl) {
    if (!paused) return;
    paused = false;
    if (activeVideo) {
      activeVideo.play().catch(() => {});
      return;
    }
    if (!fillEl) return;
    startProgress(fillEl, remainingMs);
  }

  function next() {
    const g = groups[groupIdx];
    if (storyIdx < g.stories.length - 1) {
      storyIdx += 1;
      render();
    } else if (groupIdx < groups.length - 1) {
      groupIdx += 1;
      storyIdx = 0;
      render();
    } else {
      closeViewer();
    }
  }

  function prev() {
    if (storyIdx > 0) {
      storyIdx -= 1;
      render();
    } else if (groupIdx > 0) {
      groupIdx -= 1;
      storyIdx = Math.max(0, groups[groupIdx].stories.length - 1);
      render();
    } else {
      render();
    }
  }

  function render() {
    clearTimer();
    paused = false;
    const g = groups[groupIdx];
    if (!g || !g.stories.length) {
      closeViewer();
      return;
    }
    const s = g.stories[storyIdx];
    markStoryViewed(s, myId);
    s.seen = true;
    g.hasUnseen = g.stories.some((item) => !item.seen);

    let activeFill = null;
    const progressRow = el('div', { className: 'story-progress-row' }, g.stories.map((_, i) => {
      const fill = el('div', {
        className: 'story-progress-fill',
        style: i < storyIdx ? 'width:100%;' : 'width:0%;',
      });
      if (i === storyIdx) activeFill = fill;
      return el('div', { className: 'story-progress-track' }, fill);
    }));

    const isMine = s.author_id === myId;
    const deleteBtn = isMine
      ? el('button', {
          type: 'button',
          className: 'story-icon-btn',
          'aria-label': 'Delete story',
          onClick: () => {
            pauseProgress(activeFill);
            openConfirmSheet({
              title: 'Delete this story?',
              confirmLabel: 'Delete',
              danger: true,
              onConfirm: async () => {
                const { error } = await deleteStory(s);
                if (error) {
                  showToast(error, 'error');
                  resumeProgress(activeFill);
                  return;
                }
                showToast('Story deleted');
                g.stories.splice(storyIdx, 1);
                if (onDeleted) onDeleted();
                if (g.stories.length === 0) {
                  groups.splice(groupIdx, 1);
                  if (!groups.length) {
                    closeViewer();
                    return;
                  }
                  groupIdx = Math.min(groupIdx, groups.length - 1);
                  storyIdx = 0;
                } else {
                  storyIdx = Math.min(storyIdx, g.stories.length - 1);
                }
                render();
              },
            });
          },
        }, icons.trash())
      : null;

    let mediaLayer;
    let muteBtn = null;
    if (s.kind === 'photo') {
      mediaLayer = el('div', { className: 'story-media-layer' }, [
        el('img', {
          src: getStoryImageUrl(s.image_path),
          alt: s.caption || `Story by @${g.username}`,
        }),
      ]);
    } else if (s.kind === 'video') {
      const videoEl = el('video', {
        src: getStoryVideoUrl(s.video_path),
        playsinline: true,
        autoplay: true,
        preload: 'auto',
      });
      videoEl.muted = isMuted;
      videoEl.addEventListener('timeupdate', () => {
        if (activeFill && videoEl.duration > 0) {
          const pct = Math.min(100, (videoEl.currentTime / videoEl.duration) * 100);
          activeFill.style.transition = 'none';
          activeFill.style.width = `${pct}%`;
        }
      });
      videoEl.addEventListener('ended', () => next());
      videoEl.addEventListener('error', () => {
        showToast('Could not play video story.', 'error');
      });
      activeVideo = videoEl;

      muteBtn = el('button', {
        type: 'button',
        className: 'story-icon-btn',
        'aria-label': isMuted ? 'Unmute video' : 'Mute video',
        onClick: () => {
          isMuted = !isMuted;
          videoEl.muted = isMuted;
          muteBtn.replaceChildren(isMuted ? icons.volumeOff() : icons.volumeOn());
          muteBtn.setAttribute('aria-label', isMuted ? 'Unmute video' : 'Mute video');
        },
      }, isMuted ? icons.volumeOff() : icons.volumeOn());

      mediaLayer = el('div', { className: 'story-media-layer' }, [videoEl]);
    } else {
      mediaLayer = el('div', {
        className: 'story-media-layer',
        style: `background:${getStoryBgCss(s.bg_style)};`,
      }, [
        el('div', { className: 'story-text-stage', text: s.text_body }),
      ]);
    }

    const tapZones = el('div', { className: 'story-tap-zones' }, [
      el('div', { onClick: prev }),
      el('div', { onClick: next }),
    ]);

    tapZones.addEventListener('pointerdown', () => pauseProgress(activeFill));
    tapZones.addEventListener('pointerup', () => resumeProgress(activeFill));
    tapZones.addEventListener('pointercancel', () => resumeProgress(activeFill));

    viewer.replaceChildren(
      mediaLayer,
      tapZones,
      el('div', { className: 'story-top-scrim' }, [
        progressRow,
        el('div', { className: 'story-header-row' }, [
          el('button', {
            type: 'button',
            className: 'story-author-btn',
            onClick: () => {
              closeViewer();
              if (onProfile) onProfile(g.username);
            },
          }, [
            renderAvatar({ url: g.avatar_url, name: g.display_name, username: g.username, size: 'sm' }),
            el('div', {}, [
              el('div', { className: 'story-author-name', text: g.display_name || g.username }),
              el('div', { className: 'story-author-time', text: formatRelativeTime(s.created_at) }),
            ]),
          ]),
          el('div', { style: 'display:flex;align-items:center;gap:8px;' }, [
            muteBtn,
            deleteBtn,
            el('button', {
              type: 'button',
              className: 'story-icon-btn',
              'aria-label': 'Close story viewer',
              onClick: closeViewer,
            }, icons.close(18)),
          ]),
        ]),
      ]),
      el('div', { className: 'story-bottom-scrim' }, [
        s.caption ? el('p', { className: 'story-caption-text', text: s.caption }) : null,
        isMine
          ? el('div', { className: 'story-views-row' }, [
              icons.eye(),
              el('span', { text: `${s.views_count || 0} ${s.views_count === 1 ? 'view' : 'views'}` }),
            ])
          : null,
      ])
    );

    if (activeVideo) {
      activeVideo.play().catch(() => {
        // Autoplay with sound blocked on some devices — retry muted
        if (activeVideo) {
          isMuted = true;
          activeVideo.muted = true;
          if (muteBtn) muteBtn.replaceChildren(icons.volumeOff());
          activeVideo.play().catch(() => {});
        }
      });
    } else if (activeFill) {
      startProgress(activeFill, DURATION_MS);
    }
  }

  document.addEventListener('keydown', onKey);
  appShell.appendChild(viewer);
  render();
}

/* ---- Bottom Nav Bar with Curved Center Notch ---- */
export function renderBottomNav({ activeTab, myUsername, unreadMessages = 0, onNavigate, onCreate }) {
  const nav = document.getElementById('bottom-nav');
  if (!nav) return;

  const makeTab = (id, label, iconNode, route, badgeCount = 0) => {
    const badge = badgeCount > 0
      ? el('span', { className: 'nav-badge', text: badgeCount > 99 ? '99+' : String(badgeCount) })
      : null;
    return el('button', {
      type: 'button',
      className: `nav-tab${activeTab === id ? ' active' : ''}`,
      'aria-label': label,
      'aria-current': activeTab === id ? 'page' : false,
      onClick: () => onNavigate(route),
    }, [
      iconNode,
      el('span', { text: label }),
      badge,
    ]);
  };

  // White curved bar with center cradle notch matching the reference mockup
  const bgSvg = svgEl(`<svg class="nav-bar-svg" viewBox="0 0 400 70" preserveAspectRatio="none" aria-hidden="true">
    <path d="M22,0 H156 C166,0 171,6 175,15 C180,26 188,33 200,33 C212,33 220,26 225,15 C229,6 234,0 244,0 H378 A22,22 0 0 1 400,22 V48 A22,22 0 0 1 378,70 H22 A22,22 0 0 1 0,48 V22 A22,22 0 0 1 22,0 Z" fill="#FFFFFF"/>
  </svg>`);

  const fab = el('button', {
    type: 'button',
    className: 'nav-fab',
    'aria-label': 'Create post',
    onClick: onCreate,
  }, icons.plus(26));

  const items = el('div', { className: 'nav-items' }, [
    makeTab('home', 'Home', icons.home(activeTab === 'home'), '/home'),
    makeTab('search', 'Search', icons.search(activeTab === 'search'), '/search'),
    el('div', { 'aria-hidden': 'true' }),
    makeTab('messages', 'Message', icons.message(activeTab === 'messages'), '/messages', unreadMessages),
    makeTab('profile', 'Profile', icons.profile(activeTab === 'profile'), `/u/${myUsername}`),
  ]);

  const wrap = el('div', { className: 'nav-bar-wrap' }, [bgSvg, fab, items]);
  nav.replaceChildren(wrap);
  nav.classList.remove('hidden', 'nav-hidden');
}

export function setBottomNavHidden(hidden) {
  const nav = document.getElementById('bottom-nav');
  if (!nav || nav.classList.contains('hidden')) return;
  nav.classList.toggle('nav-hidden', Boolean(hidden));
}

export function hideBottomNav() {
  const nav = document.getElementById('bottom-nav');
  if (nav) nav.classList.add('hidden');
}

/* ---- Skeleton & Empty State helpers ---- */
export function renderFeedSkeleton(count = 2) {
  const frag = document.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    frag.appendChild(el('div', { className: 'skeleton skeleton-card' }));
  }
  return frag;
}

export function renderEmptyState({ icon, title, desc, actionLabel, onAction }) {
  return el('div', { className: 'empty-state' }, [
    el('div', { className: 'empty-icon' }, icon || icons.home(false)),
    el('div', { className: 'empty-title', text: title }),
    desc ? el('p', { className: 'empty-desc', text: desc }) : null,
    actionLabel && onAction
      ? el('button', { type: 'button', className: 'btn btn-accent btn-sm', text: actionLabel, onClick: onAction })
      : null,
  ]);
}

/* ---- Post Card Builders (Photo, Text, Blog) ---- */
export function renderPostCard(post, handlers) {
  const { onOpen, onProfile, onLike, onSave, onShare } = handlers;
  const tint = hashTintIndex(post.id);

  if (post.kind === 'photo') {
    const imgUrl = getPostImageUrl(post.image_path);
    const captionEl = post.body
      ? el('p', { className: 'post-photo-caption clamped', text: post.body })
      : null;

    let moreBtn = null;
    if (post.body && post.body.length > 90) {
      moreBtn = el('button', {
        type: 'button',
        className: 'caption-more-btn',
        text: 'more',
        onClick: (e) => {
          e.stopPropagation();
          const isClamped = captionEl.classList.toggle('clamped');
          moreBtn.textContent = isClamped ? 'more' : 'less';
        },
      });
    }

    const likeCountEl = el('span', { text: formatCount(post.likes_count) });
    const likeBtn = el('button', {
      type: 'button',
      className: `rail-btn${post.liked_by_me ? ' liked' : ''}`,
      'aria-label': post.liked_by_me ? 'Unlike post' : 'Like post',
      onClick: (e) => {
        e.stopPropagation();
        onLike(post, likeBtn, likeCountEl);
      },
    }, [icons.heart(post.liked_by_me, 24), likeCountEl]);

    const commentBtn = el('button', {
      type: 'button',
      className: 'rail-btn',
      'aria-label': 'View comments',
      onClick: (e) => {
        e.stopPropagation();
        onOpen(post.id);
      },
    }, [icons.comment(22), el('span', { text: formatCount(post.comments_count) })]);

    const saveBtn = el('button', {
      type: 'button',
      className: `rail-btn${post.saved_by_me ? ' saved' : ''}`,
      'aria-label': post.saved_by_me ? 'Remove bookmark' : 'Save post',
      onClick: (e) => {
        e.stopPropagation();
        onSave(post, saveBtn);
      },
    }, [icons.bookmark(post.saved_by_me, 21)]);

    const shareBtn = el('button', {
      type: 'button',
      className: 'rail-btn',
      'aria-label': 'Share post link',
      onClick: (e) => {
        e.stopPropagation();
        onShare(post);
      },
    }, [icons.share(21)]);

    return el('article', {
      className: 'post-card post-card-photo',
      onClick: () => onOpen(post.id),
    }, [
      el('img', {
        className: 'post-photo-img',
        src: imgUrl,
        alt: post.body ? post.body.slice(0, 120) : `Photo by @${post.username}`,
        loading: 'lazy',
        decoding: 'async',
      }),
      el('div', { className: 'post-photo-scrim', 'aria-hidden': 'true' }),
      el('div', { className: 'post-photo-overlay' }, [
        el('div', { className: 'post-photo-meta' }, [
          el('button', {
            type: 'button',
            className: 'post-photo-author',
            onClick: (e) => {
              e.stopPropagation();
              onProfile(post.username);
            },
          }, [
            renderAvatar({ url: post.avatar_url, name: post.display_name, username: post.username, size: 'sm', ring: true }),
            el('div', { className: 'post-photo-author-text', style: 'text-align:left;' }, [
              el('div', { className: 'post-photo-name', text: post.display_name || post.username }),
              el('div', { className: 'post-photo-handle', text: `@${post.username}` }),
            ]),
          ]),
          captionEl,
          moreBtn,
        ]),
        el('div', { className: 'photo-action-rail' }, [likeBtn, commentBtn, saveBtn, shareBtn]),
      ]),
    ]);
  }

  // Horizontal action bar shared by TEXT and BLOG cards
  const likeCountEl = el('span', { text: formatCount(post.likes_count) });
  const likeBtn = el('button', {
    type: 'button',
    className: `action-btn${post.liked_by_me ? ' liked' : ''}`,
    'aria-label': post.liked_by_me ? 'Unlike post' : 'Like post',
    onClick: (e) => {
      e.stopPropagation();
      onLike(post, likeBtn, likeCountEl);
    },
  }, [icons.heart(post.liked_by_me, 19), likeCountEl]);

  const commentBtn = el('button', {
    type: 'button',
    className: 'action-btn',
    'aria-label': 'View comments',
    onClick: (e) => {
      e.stopPropagation();
      onOpen(post.id);
    },
  }, [icons.comment(19), el('span', { text: formatCount(post.comments_count) })]);

  const saveBtn = el('button', {
    type: 'button',
    className: `action-btn${post.saved_by_me ? ' saved' : ''}`,
    'aria-label': post.saved_by_me ? 'Remove bookmark' : 'Save post',
    onClick: (e) => {
      e.stopPropagation();
      onSave(post, saveBtn);
    },
  }, [icons.bookmark(post.saved_by_me, 19)]);

  const shareBtn = el('button', {
    type: 'button',
    className: 'action-btn',
    'aria-label': 'Share post link',
    onClick: (e) => {
      e.stopPropagation();
      onShare(post);
    },
  }, [icons.share(19)]);

  const actionRow = el('div', { className: 'action-row' }, [
    el('div', { className: 'action-group' }, [likeBtn, commentBtn]),
    el('div', { className: 'action-group' }, [saveBtn, shareBtn]),
  ]);

  const authorRow = el('div', { className: 'post-author-row' }, [
    el('button', {
      type: 'button',
      className: 'post-author-link',
      onClick: (e) => {
        e.stopPropagation();
        onProfile(post.username);
      },
    }, [
      renderAvatar({ url: post.avatar_url, name: post.display_name, username: post.username, size: 'sm', ring: true }),
      el('div', { style: 'text-align:left;min-width:0;' }, [
        el('div', { className: 'post-author-name', text: post.display_name || post.username }),
        el('div', { className: 'post-author-meta', text: `@${post.username} · ${formatRelativeTime(post.created_at)}` }),
      ]),
    ]),
  ]);

  if (post.kind === 'text') {
    return el('article', {
      className: `post-card post-card-text tint-${tint}`,
      onClick: () => onOpen(post.id),
    }, [
      authorRow,
      el('p', { className: 'post-text-body', text: post.body }),
      actionRow,
    ]);
  }

  // Blog card
  const coverUrl = post.cover_path ? getPostImageUrl(post.cover_path) : '';
  const excerpt = stripMarkdownForExcerpt(post.body);
  const readMins = estimateReadMinutes(post.body);

  return el('article', {
    className: 'post-card post-card-blog',
    onClick: () => onOpen(post.id),
  }, [
    coverUrl
      ? el('img', {
          className: 'blog-cover',
          src: coverUrl,
          alt: post.title || `Blog cover by @${post.username}`,
          loading: 'lazy',
          decoding: 'async',
        })
      : el('div', {
          className: `blog-cover-placeholder tint-${tint}`,
          text: (post.title || 'B').trim().charAt(0).toUpperCase(),
          'aria-hidden': 'true',
        }),
    el('div', { className: 'blog-card-body' }, [
      el('div', { className: 'blog-meta-top' }, [
        el('span', { className: 'blog-pill', text: 'BLOG' }),
        el('span', { className: 'blog-read-time', text: `${readMins} min read` }),
      ]),
      el('h3', { className: 'blog-card-title', text: post.title }),
      excerpt ? el('p', { className: 'blog-card-excerpt', text: excerpt }) : null,
      authorRow,
      actionRow,
    ]),
  ]);
}
