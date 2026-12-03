/**
 * kit/hero.js — the collapsing hero header.
 *
 * App-agnostic. Reads the existing `.app-header` element (the hero) and
 * binds its height to the scroll position, the standard collapsing-header
 * pattern:
 *
 *   - at scroll 0 the hero is at its natural (expanded) height;
 *   - scrolling down shrinks it in step with the scroll, one pixel of hero
 *     per pixel scrolled, until it reaches the slim bar (identity line and
 *     headline figure only, set by the `.is-collapsed` rules in shell.css);
 *   - scrolling back to the top expands it again.
 *
 * The hero's margin-bottom grows by exactly what its height gives up, so
 * the page's layout height is constant: the content never jumps, and the
 * scroll position never clamps and fights the collapse.
 *
 * Classes: `.is-collapsing` while partway (the hero clips its contents),
 * `.is-collapsed` once fully slim. `--hero-p` holds the progress, 0 to 1.
 */

/** Pure: the hero's geometry for a scroll position. */
export function computeHeroState(scrollY, full, slim) {
  const range = Math.max(0, (Number(full) || 0) - (Number(slim) || 0));
  const s = Math.max(0, Number(scrollY) || 0);
  if (range <= 0) return { p: 0, height: null, gap: 0, collapsed: false, collapsing: false };
  const travelled = Math.min(s, range);
  const p = travelled / range;
  return {
    p,
    height: travelled > 0 ? full - travelled : null,
    gap: travelled,
    collapsed: p >= 1,
    collapsing: p > 0 && p < 1,
  };
}

const BOUND = new WeakMap();

/** Bind the collapse to a hero element. Idempotent; returns the controller. */
export function initHeroCollapse(header) {
  if (!header) return null;
  if (BOUND.has(header)) return BOUND.get(header);

  let full = 0;
  let slim = 0;
  let frame = 0;

  function apply() {
    const y = window.scrollY || window.pageYOffset || 0;
    const st = computeHeroState(y, full, slim);
    if (st.height === null) {  // at rest: natural height, no gap
      header.style.height = '';
      header.style.marginBottom = '';
    } else {
      header.style.height = st.height + 'px';
      header.style.marginBottom = st.gap + 'px';
    }
    header.style.setProperty('--hero-p', String(Math.round(st.p * 1000) / 1000));
    header.classList.toggle('is-collapsing', st.collapsing);
    header.classList.toggle('is-collapsed', st.collapsed);
    return st;
  }

  // Natural expanded height and the slim-bar height, read with the hero
  // released from its scroll-bound height so both are true measurements.
  function measure() {
    header.classList.remove('is-collapsed', 'is-collapsing');
    header.style.height = '';
    header.style.marginBottom = '';
    full = header.offsetHeight;
    header.classList.add('is-collapsed');
    slim = header.offsetHeight;
    header.classList.remove('is-collapsed');
    // A short page still needs room to scroll the whole range, so the hero
    // never rests half-collapsed with its contents cut off.
    document.documentElement.style.setProperty('--hero-range', Math.max(0, full - slim) + 'px');
    return apply();
  }

  function schedule(fn) {
    if (frame) return;
    const raf = window.requestAnimationFrame || ((f) => setTimeout(f, 16));
    frame = raf(() => { frame = 0; fn(); });
  }

  const onScroll = () => schedule(apply);
  const onResize = () => schedule(measure);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize);

  // Content changes (headline set or cleared, identity edited, online state)
  // change the natural height: measure again. The hero's own style and class
  // writes are ignored so the observer never feeds itself.
  let observer = null;
  if (typeof MutationObserver !== 'undefined') {
    observer = new MutationObserver((records) => {
      if (records.every((r) => r.target === header)) return;
      schedule(measure);
    });
    observer.observe(header, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'style'] });
  }

  const ctl = { measure, apply, destroy() {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onResize);
    if (observer) observer.disconnect();
    BOUND.delete(header);
  } };
  BOUND.set(header, ctl);
  measure();
  return ctl;
}
