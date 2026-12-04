/**
 * kit/fit.js — a computed money figure is never clipped and never overflows.
 *
 * App-agnostic. Every figure the kit draws as money (hero figures, summary
 * tiles, list rows, detail figures, summary strips) is measured
 * against the box it sits in. If the whole figure does not fit, its type steps
 * down through the defined sizes in FIT_STEPS, taking the first one that fits
 * and no further than needed. A figure that already fits keeps the size the
 * stylesheet gives it (step 1).
 *
 * Nothing here listens to scrolling. Fitting runs when the page content
 * changes, when the width changes and when fonts finish loading.
 */

/** Fractions of the stylesheet size, largest first. 1 means unchanged. */
export const FIT_STEPS = [1, 0.9, 0.8, 0.7, 0.6, 0.5];

/** Figures that are block boxes of their own: measured by scrollWidth against clientWidth. */
const BLOCK_FIGURES = [
  '.sk-home-stat__value',
  '.app-hero__headline-value',
  '.app-hero__second-value',
  '.sk-pd-totals__value',
].join(',');

/** Inline money inside running content: measured against its containing block. */
const INLINE_FIGURES = '.money';
const SKIP_INSIDE = '.report, .sk-pd';

function contentWidth(el) {
  const cs = getComputedStyle(el);
  return el.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0);
}

function blockOf(el) {
  let p = el.parentElement;
  while (p && getComputedStyle(p).display.startsWith('inline')) p = p.parentElement;
  return p;
}

/** Overflow in px of the figure beyond its box; 0 or less means it fits. */
function overflowOf(el, inline) {
  if (!inline) return el.scrollWidth - el.clientWidth;
  const host = blockOf(el);
  if (!host || host.clientWidth === 0) return 0;
  const hr = host.getBoundingClientRect();
  const cs = getComputedStyle(host);
  const limit = hr.right - parseFloat(cs.paddingRight || 0) - parseFloat(cs.borderRightWidth || 0);
  const r = el.getBoundingClientRect();
  return Math.max(r.right - limit, host.scrollWidth - host.clientWidth);
}

function reset(el) {
  if (el.hasAttribute('data-fit-step')) {
    el.style.removeProperty('font-size');
    el.removeAttribute('data-fit-step');
  }
}

/** Fit one figure. Returns the step index used. */
export function fitFigure(el, inline = false) {
  reset(el);
  if (!el.isConnected || el.getClientRects().length === 0) return 0;
  if (overflowOf(el, inline) <= 0.5) return 0;
  const base = parseFloat(getComputedStyle(el).fontSize);
  let i = 1;
  for (; i < FIT_STEPS.length; i++) {
    el.style.fontSize = (base * FIT_STEPS[i]).toFixed(2) + 'px';
    if (overflowOf(el, inline) <= 0.5) break;
  }
  if (i >= FIT_STEPS.length) i = FIT_STEPS.length - 1;
  el.setAttribute('data-fit-step', String(i));
  return i;
}

/** Figures that share one panel step down together, so equal tiles carry equal type. */
function evenOutPanels(root) {
  for (const panel of root.querySelectorAll('.sk-home-panel')) {
    const figs = [...panel.querySelectorAll('.sk-home-stat__value')];
    let max = 0;
    for (const f of figs) max = Math.max(max, Number(f.getAttribute('data-fit-step')) || 0);
    if (max === 0) continue;
    for (const f of figs) {
      if ((Number(f.getAttribute('data-fit-step')) || 0) === max) continue;
      f.style.removeProperty('font-size');
      const base = parseFloat(getComputedStyle(f).fontSize);
      f.style.fontSize = (base * FIT_STEPS[max]).toFixed(2) + 'px';
      f.setAttribute('data-fit-step', String(max));
    }
  }
}

export function fitAll(root = document) {
  for (const el of root.querySelectorAll(BLOCK_FIGURES)) fitFigure(el, false);
  evenOutPanels(root);
  for (const el of root.querySelectorAll(INLINE_FIGURES)) {
    if (el.closest(SKIP_INSIDE) || el.closest(BLOCK_FIGURES)) continue;
    fitFigure(el, true);
  }
}

let installed = false;
export function installFit() {
  if (installed || typeof document === 'undefined') return;
  installed = true;
  let queued = false;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16);
  const run = () => { queued = false; try { fitAll(); } catch (e) { /* no layout engine: nothing to fit */ } };
  const schedule = () => { if (!queued) { queued = true; raf(run); } };
  if (typeof MutationObserver !== 'undefined') {
    new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (typeof window !== 'undefined') window.addEventListener('resize', schedule);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(schedule);
  schedule();
}
