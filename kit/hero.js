/**
 * kit/hero.js — the collapsing hero header.
 *
 * App-agnostic. Reads the existing `.app-header` element (the hero) and
 * collapses it into a slim bar as the page scrolls, using the standard
 * compositor-only pattern:
 *
 *   - The hero keeps its natural height in the layout at all times. Nothing
 *     that affects layout is written while scrolling: no height, no margin,
 *     no display change, no class that re-arranges the header. The content
 *     below therefore never reflows.
 *   - The hero is sticky. Its visual shrink is a `translateY(-d)` on the
 *     hero, where d = min(scrollY, range) and range = full height - slim
 *     height. Its bottom edge rises from `full` to `slim` while its top
 *     slides off screen.
 *   - The parts that belong to the slim bar (identity line, headline figure,
 *     online dot, profile disc) are carried to their slim-bar positions with
 *     their own transforms (translate, plus a scale on the headline figure).
 *     The slim-bar positions are measured once, on a hidden off-flow clone
 *     of the hero carrying the slim-bar layout (`.is-collapsed`).
 *     The parts the slim bar drops fade out with opacity.
 *   - Progress is a pure function of scrollY: p = clamp(scrollY / range).
 *     Nothing the hero does changes scrollY or the values it reads, so there
 *     is no feedback loop and nothing to oscillate. Scroll events are
 *     coalesced into one write per animation frame.
 *
 * With `prefers-reduced-motion: reduce` the collapse is instant instead of
 * continuous: it snaps between expanded and slim, with hysteresis (it
 * collapses past COLLAPSE_AT px and expands again only below EXPAND_AT px),
 * and no transition is ever applied.
 *
 * Classes (cosmetic only): `.is-collapsing` while p > 0, `.is-slim` at p = 1.
 * `.is-collapsed` is only ever applied to the measuring clone.
 */

export const COLLAPSE_AT = 16;
export const EXPAND_AT = 4;

/** Pure: the hero's geometry for a scroll position. */
export function computeHeroState(scrollY, full, slim) {
  const range = Math.max(0, (Number(full) || 0) - (Number(slim) || 0));
  const s = Math.max(0, Number(scrollY) || 0);
  if (range <= 0) return { p: 0, range: 0, offset: 0, slim: false, collapsing: false };
  const offset = Math.min(s, range);
  const p = offset / range;
  return { p, range, offset, slim: p >= 1, collapsing: p > 0 };
}

/** Pure: reduced-motion progress with hysteresis. `prev` is 0 or 1. */
export function reducedMotionProgress(scrollY, prev) {
  const s = Math.max(0, Number(scrollY) || 0);
  if (prev >= 1) return s < EXPAND_AT ? 0 : 1;
  return s > COLLAPSE_AT ? 1 : 0;
}

// Parts carried to the slim bar. `scale` parts also shrink to the slim size
// (anchored at the right edge of its text, where it sits in the slim bar).
const CARRIED = [
  { sel: '.app-header__title', scale: false },
  { sel: '.app-hero__greeting', scale: false },
  { sel: '.app-hero__headline-value', scale: true },
  { sel: '.offline-indicator', scale: false, fade: true },
  { sel: '.app-header__disc', scale: false },
];
// Parts the slim bar drops: they fade out early in the collapse.
const DROPPED = [
  '.app-hero__person', '.app-hero__subline', '.app-hero__headline-label',
  '.app-hero__headline-sub', '.app-hero__second',
];
const CLIP_END = 0.08;
const FADE_END = 0.2; // dropped parts are fully transparent by p = 0.2

/** Pure: ease-out curve for horizontal travel. */
export function easeOut(p) {
  const q = Math.min(1, Math.max(0, p));
  return 1 - (1 - q) * (1 - q);
}

/** Pure: opacity of the online indicator. It fades out early and fades back
 *  in only near the end, so its dot never crosses the moving figure. */
export function indicatorOpacity(p) {
  if (p <= 0) return 1;
  if (p < 0.4) return 1 - p / 0.4;
  if (p < 0.8) return 0;
  if (p >= 1) return 1;
  return (p - 0.8) / 0.2;
}

const EDGE_FADE = 20; // px of fade at a clipped part's new right edge

/** Hide the right `cut` px of an element, ending its visible part in a fade
 *  (or a hard edge, for the indicator, whose dot must stay whole). */
function setEdge(el, cut, hard) {
  if (hard) {
    el.style.clipPath = cut > 0 ? 'inset(0 ' + cut.toFixed(2) + 'px 0 0)' : '';
    if (cut > 0) el.dataset.heroCut = cut.toFixed(2); else delete el.dataset.heroCut;
    return;
  }
  const v = cut > 0
    ? 'linear-gradient(to right, #000 calc(100% - ' + (cut + EDGE_FADE).toFixed(2) + 'px), transparent calc(100% - ' + cut.toFixed(2) + 'px))'
    : '';
  el.style.maskImage = v;
  el.style.webkitMaskImage = v;
  if (cut > 0) el.dataset.heroCut = cut.toFixed(2); else delete el.dataset.heroCut;
}

const BOUND = new WeakMap();

/** Bind the collapse to a hero element. Idempotent; returns the controller. */
export function initHeroCollapse(header) {
  if (!header) return null;
  if (BOUND.has(header)) return BOUND.get(header);

  let full = 0;
  let slim = 0;
  let plan = [];        // carried parts with their measured deltas
  let dropped = [];
  let frame = 0;
  let lastKey = '';
  let lastP = 0;
  let width = window.innerWidth;
  let reduced = false;
  let rmState = 0;
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  const readReduced = () => { reduced = !!(mq && mq.matches); };
  readReduced();

  // Box of an element relative to the hero. For `text` parts the box is the
  // text itself (a block-level figure is as wide as its container, so its
  // own box says nothing about where the digits sit).
  const rel = (el, h, text) => {
    let b = el.getBoundingClientRect();
    const o = { elLeft: b.left - h.left, elTop: b.top - h.top };
    if (text && document.createRange) {
      // (jsdom has ranges without geometry; the element box is used there.)
      const r = document.createRange();
      r.selectNodeContents(el);
      const t = typeof r.getBoundingClientRect === 'function' ? r.getBoundingClientRect() : null;
      if (t && t.width > 0 && t.height > 0) b = t;
    }
    return { ...o, left: b.left - h.left, right: b.right - h.left, top: b.top - h.top, w: b.width, hgt: b.height };
  };
  const clearStyles = () => {
    header.style.transform = '';
    for (const part of plan) { part.el.style.transform = ''; setEdge(part.el, 0, part.fade); part.el.style.opacity = ''; }
    for (const el of dropped) el.style.opacity = '';
  };

  function paint(p, offset) {
    const key = p.toFixed(4) + '|' + offset.toFixed(2);
    if (key === lastKey) return;
    lastKey = key;
    lastP = p;
    if (offset > 0) header.style.transform = 'translate3d(0,' + (-offset).toFixed(2) + 'px,0)';
    else header.style.transform = '';
    const range = full - slim;
    for (const part of plan) {
      if (p <= 0) { part.el.style.transform = ''; setEdge(part.el, 0, part.fade); part.el.style.opacity = ''; continue; }
      // Horizontal travel eases out (most of it early), vertical travel is
      // linear: each part clears its neighbours' columns before the rows meet.
      const tx = part.dx * easeOut(p);
      const ty = (part.dy + range) * (part.vEase ? easeOut(p) : p);
      let t = 'translate3d(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px,0)';
      if (part.scale !== 1) t += ' scale(' + (1 + (part.scale - 1) * easeOut(p)).toFixed(4) + ')';
      part.el.style.transform = t;
      // A part that is narrower in the slim bar is clipped to that width, so
      // a long name never runs under the figure or the disc.
      // The clip completes in the first CLIP_END of the travel, before the part
      // rises into the row it will share with the figure and the disc.
      // The cut edge is a short fade (a mask), not a hard cut through a letter.
      if (part.clip > 0) setEdge(part.el, part.clip * Math.min(1, p / CLIP_END), part.fade);
      if (part.fade) part.el.style.opacity = String(Math.round(indicatorOpacity(p) * 1000) / 1000);
    }
    const fade = Math.max(0, 1 - p / FADE_END);
    for (const el of dropped) el.style.opacity = p <= 0 ? '' : String(Math.round(fade * 1000) / 1000);
    header.classList.toggle('is-collapsing', p > 0);
    header.classList.toggle('is-slim', p >= 1);
    header.style.setProperty('--hero-p', String(Math.round(p * 1000) / 1000));
    // Our own writes are not content changes.
    if (observer) observer.takeRecords();
  }

  function apply() {
    const y = window.scrollY || window.pageYOffset || 0;
    let st = computeHeroState(y, full, slim);
    if (reduced && st.range > 0) {
      rmState = reducedMotionProgress(y, rmState);
      st = { ...st, p: rmState, offset: rmState * st.range };
    }
    paint(st.p, st.offset);
    return st;
  }

  // Measure the expanded layout and the slim layout, both with the hero
  // untransformed, in one synchronous pass (no paint in between).
  function measure() {
    clearStyles();
    header.classList.remove('is-collapsed');
    const hb = header.getBoundingClientRect();
    full = header.offsetHeight;
    const parts = CARRIED.map((c) => ({ ...c, el: header.querySelector(c.sel) })).filter((c) => c.el);
    const before = parts.map((c) => rel(c.el, hb, c.scale));
    dropped = DROPPED.map((s) => header.querySelector(s)).filter(Boolean);

    // The slim layout is measured on an off-flow clone, so the live hero's
    // height never changes, not even for one synchronous layout (a live
    // height change could make the browser's scroll anchoring move scrollY).
    const ghost = header.cloneNode(true);
    ghost.removeAttribute('id');
    for (const n of ghost.querySelectorAll('[id]')) n.removeAttribute('id');
    ghost.classList.add('is-collapsed');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, {
      position: 'absolute', top: '0px', left: '0px', width: hb.width + 'px',
      visibility: 'hidden', pointerEvents: 'none', transform: 'none',
    });
    (header.parentNode || document.body).appendChild(ghost);
    slim = ghost.offsetHeight;
    const hb2 = ghost.getBoundingClientRect();
    const after = parts.map((c) => {
      const g = ghost.querySelector(c.sel);
      return g ? rel(g, hb2, c.scale) : { w: 0, hgt: 0 };
    });
    ghost.remove();

    plan = [];
    parts.forEach((c, i) => {
      const b = before[i];
      const a = after[i];
      if (!(a.w > 0 && a.hgt > 0) || !(b.w > 0 && b.hgt > 0)) {
        // Absent from the slim bar: fades with the dropped parts.
        dropped.push(c.el);
        return;
      }
      const dx = c.scale ? a.right - b.right : a.left - b.left;
      plan.push({
        el: c.el, dx, dy: a.top - b.top, scale: c.scale ? a.w / b.w : 1,
        clip: c.scale ? 0 : Math.max(0, b.w - a.w), fade: !!c.fade,
        // The figure's vertical travel eases out (it stays low while it moves
        // clear of the disc) only where that keeps its on-screen path
        // monotonic: d/dp of (-range*p + (dy+range)*easeOut(p)) <= 0 at p=0.
        vEase: !!c.scale && (full - slim) + 2 * (a.top - b.top) <= 0,
        origin: c.scale ? (b.right - b.elLeft).toFixed(2) + 'px ' + (b.top - b.elTop).toFixed(2) + 'px' : '0 0',
      });
    });
    for (const part of plan) part.el.style.transformOrigin = part.origin;

    // A short page still needs room to scroll the whole range, so the hero
    // never rests half-collapsed with its contents cut off.
    document.documentElement.style.setProperty('--hero-range', Math.max(0, full - slim) + 'px');
    lastKey = '';
    return apply();
  }

  function schedule(fn) {
    if (frame) return;
    const raf = window.requestAnimationFrame || ((f) => setTimeout(f, 16));
    frame = raf(() => { frame = 0; fn(); });
  }

  const onScroll = () => schedule(apply);
  // Only a width change re-measures. Height-only resizes (the phone's address
  // bar sliding in and out during a scroll) never touch the hero.
  const onResize = () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    schedule(measure);
  };
  const onMotion = () => { readReduced(); rmState = 0; lastKey = ''; schedule(apply); };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);
  if (mq) (mq.addEventListener ? mq.addEventListener('change', onMotion) : mq.addListener && mq.addListener(onMotion));

  // Content changes (headline set or cleared, identity edited) change the
  // natural height: measure again. Class changes on the hero itself and the
  // hero's transform writes are ignored, so the observer never feeds itself.
  let observer = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((records) => {
      if (records.every((r) => r.target === header)) return;
      schedule(measure);
    });
    observer.observe(header, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  }

  const ctl = {
    measure, apply,
    get progress() { return lastP; },
    destroy() {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      if (mq) (mq.removeEventListener ? mq.removeEventListener('change', onMotion) : mq.removeListener && mq.removeListener(onMotion));
      if (observer) observer.disconnect();
      clearStyles();
      BOUND.delete(header);
    },
  };
  BOUND.set(header, ctl);
  measure();
  return ctl;
}
