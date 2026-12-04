/**
 * kit/home.js — the home (pivot) view.
 *
 * export: renderHome({ identity, stats, pivots, setupPrompt, onNavigate })
 *   identity:    the profile display name, or '' when none is set.
 *                It no longer renders a heading (the identity lives in
 *                the hero greeting); it only drives the setup prompt.
 *   stats:       [{ label, value, sub? }] — glance figures, already
 *                formatted. value may be a string or a DOM element.
 *                All stats render inside a single panel.
 *   pivots:      [{ label, view }] — full-width navigation rows into
 *                the app's sections.
 *   setupPrompt: { label, view } — shown first as a pivot-style row
 *                only when identity is empty.
 *   notice:      an optional element shown first (the app's automatic-backup
 *                prompt); it draws nothing when it has nothing to say.
 *   onNavigate:  called with a view name when a row is tapped.
 *   Pivots may carry icon (a key of the built-in icon set) and detail
 *   (a small second line under the label).
 *
 * Every figure is one defined unit (label, figure, own sub-line, tight spacing);
 * units are separated by a divider, in the hero and in the summary panel alike.
 *
 * export: setHeroHeadline({ label, value, sub, barExtra, glance, glanceLabel, amount, secondary: { label, value, glanceLabel, amount, inBar }, note }) — fills the header's
 *   .app-hero__headline slot (value: string or DOM node) and shows it. The slim bar carries every figure as a block
 *   (figure over its name). Glance wording is for the slim bar only: `glance` is a shorter text for the figure,
 *   `amount` (a number) is shortened by formatMoneyGlance (2,700,000 -> 2.70M), `glanceLabel` is a shorter name
 *   (default: the hero's label). The hero itself always keeps the exact figure.
 *   `note` is an optional plain line under the figure (its own element). `secondary.inBar: false` keeps
 *   the second figure in the hero only; the slim bar then does not carry it.
 * export: clearHeroHeadline() — empties and hides that slot.
 */

const SVG_OPEN = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" '
  + 'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
const ICONS = {
  people: SVG_OPEN + '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/>'
    + '<circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.5 0 4.5 2 4.5 4.5"/></svg>',
  plus: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/></svg>',
  payment: SVG_OPEN + '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/></svg>',
  owing: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  chart: SVG_OPEN + '<path d="M4 20h16M7 20v-7M12 20V6M17 20v-10"/></svg>',
  book: SVG_OPEN + '<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14"/></svg>',
  check: SVG_OPEN + '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/></svg>',
  star: SVG_OPEN + '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/></svg>',
  person: SVG_OPEN + '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8"/></svg>',
};

import { setSlimFigures } from './slimbar.js';
import { formatMoneyGlance } from './money.js';

function heroSlot() {
  return document.querySelector('.app-hero__headline');
}

export function setHeroHeadline({ label, value, sub, note, secondary, glance, glanceLabel, amount, barExtra } = {}) {
  const slot = heroSlot();
  if (!slot) return;
  slot.textContent = '';
  const main = document.createElement('div');
  main.className = 'app-hero__headline-main app-hero__unit';
  main.setAttribute('role', 'group');
  if (label) main.setAttribute('aria-label', label);
  const l = document.createElement('div');
  l.className = 'app-hero__headline-label';
  l.textContent = label || '';
  const v = document.createElement('div');
  v.className = 'app-hero__headline-value';
  if (value && value.nodeType === 1) v.appendChild(value);
  else v.textContent = String(value ?? '');
  main.append(l, v);
  if (typeof sub === 'string' && sub !== '') {
    const s = document.createElement('div');
    s.className = 'app-hero__headline-sub';
    s.textContent = sub;
    main.appendChild(s);
  }
  // Optional note: one plain line under the headline figure, in its own element (never the sub-line).
  if (typeof note === 'string' && note !== '') {
    const n = document.createElement('div');
    n.className = 'app-hero__note';
    n.textContent = note;
    main.appendChild(n);
  }
  slot.appendChild(main);
  // Optional second figure: shown in the expanded header only (the slim bar
  // keeps the headline figure alone), in the header's own palette.
  if (secondary && typeof secondary === 'object' && secondary.label) {
    const box = document.createElement('div');
    box.className = 'app-hero__second app-hero__unit';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', secondary.label);
    const sl = document.createElement('div');
    sl.className = 'app-hero__second-label';
    sl.textContent = secondary.label;
    const sv = document.createElement('div');
    sv.className = 'app-hero__second-value';
    if (secondary.value && secondary.value.nodeType === 1) sv.appendChild(secondary.value);
    else sv.textContent = String(secondary.value ?? '');
    box.append(sl, sv);
    slot.appendChild(box);
  }
  slot.removeAttribute('hidden');
  // The slim bar carries every figure as a block with its name beneath it.
  const glanceOf = (g, amt, val) => {
    if (g !== undefined && g !== null && g !== '') return g;
    if (typeof amt === 'number' && Number.isFinite(amt)) return formatMoneyGlance(amt);
    return val;
  };
  const blocks = [{ label: glanceLabel || label, value: glanceOf(glance, amount, value) }];
  if (secondary && typeof secondary === 'object' && secondary.label && secondary.inBar !== false) {
    blocks.push({ label: secondary.glanceLabel || secondary.label, value: glanceOf(secondary.glance, secondary.amount, secondary.value) });
  }
  // barExtra: further { label, value } blocks for the slim bar only (the hero does not repeat them).
  // The value is shown as given (a count is never shortened).
  if (Array.isArray(barExtra)) for (const b of barExtra) if (b && b.label && b.value !== undefined && b.value !== null) blocks.push({ label: b.label, value: b.value });
  setSlimFigures(blocks);
}

export function clearHeroHeadline() {
  const slot = heroSlot();
  if (!slot) return;
  slot.textContent = '';
  slot.setAttribute('hidden', '');
  setSlimFigures([]);
}

function pivotMark(iconKey) {
  const mark = document.createElement('span');
  mark.className = 'sk-home-pivot__mark';
  mark.setAttribute('aria-hidden', 'true');
  mark.innerHTML = ICONS[iconKey] || ICONS.plus;
  return mark;
}

function chev() {
  const c = document.createElement('span');
  c.className = 'sk-home-pivot__chev';
  c.textContent = '›';
  return c;
}

function pivotLabel(text) {
  const l = document.createElement('span');
  l.className = 'sk-home-pivot__label';
  l.textContent = text;
  return l;
}

export function renderHome({ identity = '', stats = [], pivots = [], setupPrompt = null, notice = null, onNavigate = null } = {}) {
  const root = document.createElement('div');
  root.className = 'sk-home';
  if (notice && notice.nodeType === 1) root.appendChild(notice);

  const hasIdentity = typeof identity === 'string' && identity !== '';

  if (!hasIdentity && setupPrompt && typeof setupPrompt === 'object') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sk-home-pivot sk-home-setup';
    btn.dataset.viewTarget = setupPrompt.view;
    btn.append(pivotMark('person'), pivotLabel(setupPrompt.label), chev());
    btn.addEventListener('click', () => { if (onNavigate) onNavigate(setupPrompt.view); });
    root.appendChild(btn);
  }

  if (Array.isArray(stats) && stats.length > 0) {
    const panel = document.createElement('div');
    panel.className = 'sk-home-panel';
    // No empty cell, no tile in a bigger slot than another: three tiles share one row of
    // equal tracks; any other odd count lets the first tile span the full row.
    if (stats.length === 3) panel.classList.add('sk-home-panel--trio');
    else if (stats.length % 2 === 1) panel.classList.add('sk-home-panel--lead');
    for (const s of stats) {
      const cell = document.createElement('div');
      cell.className = 'sk-home-stat';
      cell.setAttribute('role', 'group');
      if (s.label) cell.setAttribute('aria-label', s.label);
      const value = document.createElement('div');
      value.className = 'sk-home-stat__value';
      if (s.value && s.value.nodeType === 1) value.appendChild(s.value);
      else value.textContent = String(s.value ?? '');
      const label = document.createElement('div');
      label.className = 'sk-home-stat__label';
      label.textContent = s.label || '';
      cell.append(label, value);
      if (s.sub) {
        const sub = document.createElement('div');
        sub.className = 'sk-home-stat__sub';
        sub.textContent = s.sub;
        cell.appendChild(sub);
      }
      panel.appendChild(cell);
    }
    root.appendChild(panel);
  }

  if (Array.isArray(pivots) && pivots.length > 0) {
    const list = document.createElement('div');
    list.className = 'sk-home-pivots';
    for (const p of pivots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sk-home-pivot';
      btn.dataset.viewTarget = p.view;
      btn.appendChild(pivotMark(p.icon));
      if (typeof p.detail === 'string' && p.detail !== '') {
        const texts = document.createElement('span');
        texts.className = 'sk-home-pivot__texts';
        const d = document.createElement('span');
        d.className = 'sk-home-pivot__detail';
        d.textContent = p.detail;
        texts.append(pivotLabel(p.label), d);
        btn.appendChild(texts);
      } else {
        btn.appendChild(pivotLabel(p.label));
      }
      btn.appendChild(chev());
      btn.addEventListener('click', () => { if (onNavigate) onNavigate(p.view); });
      list.appendChild(btn);
    }
    root.appendChild(list);
  }

  return root;
}
