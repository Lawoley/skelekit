/**
 * kit/slimbar.js — the slim bar that pins under the hero.
 *
 * App-agnostic. The hero (`.app-header`) sits in normal document flow and
 * scrolls away with the page. The slim bar is a sibling placed in flow right
 * after it, `position: sticky; top: 0` (see kit/shell.css). The browser pins
 * it when the hero has scrolled off and releases it when the page returns to
 * the top. No script runs while the page scrolls: this module only builds the
 * bar and copies content into it when the content changes (identity edited,
 * headline set, online state changed), never on a scroll event.
 *
 * Layout (kit/shell.css): wide, the identity cluster (badge, name) sits at one end and the
 * figures at the other; at 480px and below the bar takes two rows (name row, then figures).
 * The bar mirrors four things from the hero: the identity line, the headline
 * figure(s), the online dot and the profile disc. Every figure is a block of its
 * own: the figure on the top line and its name set small directly beneath it. It is a visual duplicate, so
 * it is hidden from assistive technology and its disc is out of the tab order;
 * the hero's own controls remain the accessible ones.
 */

const BOUND = new WeakMap();

/** Fractions of the stylesheet size for the name, largest first. The name never goes below 0.8; a word longer than the bar can hold then breaks inside itself. */
const NAME_STEPS = [1, 0.95, 0.9, 0.85, 0.8];

/**
 * Make the name fit its share of the bar: no word cut, no line clipped. Steps the
 * type down through NAME_STEPS only as far as needed. Runs when content or width
 * changes, never on scroll. No layout engine (or a hidden bar): nothing to fit.
 */
export function fitSlimName() {
  const p = BOUND.get(document.querySelector('.app-header'));
  if (!p) return;
  const n = p.name;
  n.style.removeProperty('font-size');
  n.style.removeProperty('overflow-wrap');
  if (!n.isConnected || n.getClientRects().length === 0) return;
  const clips = () => n.scrollWidth > n.clientWidth + 1 || n.scrollHeight > n.clientHeight + 2; // scrollHeight rounds up; a real cut is a whole line
  if (!clips()) return;
  const base = parseFloat(getComputedStyle(n).fontSize);
  for (let i = 1; i < NAME_STEPS.length; i++) {
    n.style.fontSize = (base * NAME_STEPS[i]).toFixed(2) + 'px';
    if (!clips()) return;
  }
  // Still too wide at the smallest step: a single very long word. Let it break
  // inside the word so every letter stays visible instead of being cut off.
  n.style.overflowWrap = 'anywhere';
}

let fitQueued = false;
function scheduleFit() {
  if (fitQueued || typeof document === 'undefined') return;
  fitQueued = true;
  const raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame : (f) => setTimeout(f, 16);
  raf(() => { fitQueued = false; try { fitSlimName(); } catch (e) { /* no layout engine */ } });
}

function mk(tag, cls) {
  const n = document.createElement(tag);
  n.className = cls;
  return n;
}

/** Create (once) and return the slim bar parts. Null when there is no hero. */
export function ensureSlimBar() {
  const header = document.querySelector('.app-header');
  if (!header) return null;
  if (BOUND.has(header)) return BOUND.get(header);

  const bar = mk('div', 'app-slimbar');
  bar.setAttribute('aria-hidden', 'true');
  const name = mk('span', 'app-slimbar__name');
  const figures = mk('span', 'app-slimbar__figures');
  const dot = mk('span', 'offline-indicator app-slimbar__dot is-online');
  // The badge keeps the status dot and the profile picture together at every width.
  const badge = mk('span', 'app-slimbar__badge');
  badge.append(dot);
  bar.append(name, figures, badge);
  header.after(bar);
  // The collapse point: a zero-height snap target right after the bar. Together with the
  // snap rules in kit/shell.css it makes the page come to rest either at the top or fully
  // collapsed (hero gone, bar pinned), never half way. It is a plain element, not script.
  const snap = mk('div', 'app-slimbar-snap');
  snap.setAttribute('aria-hidden', 'true');
  bar.after(snap);
  if (typeof window !== 'undefined') window.addEventListener('resize', scheduleFit);
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) document.fonts.ready.then(scheduleFit);

  // The dot follows the hero's indicator. A class change is a content change
  // (online/offline), not a scroll event.
  const src = header.querySelector('.offline-indicator');
  const sync = () => {
    if (!src) return;
    dot.className = src.className.replace(/\boffline-indicator\b/, '').trim();
    dot.classList.add('offline-indicator', 'app-slimbar__dot');
    dot.textContent = '';
  };
  sync();
  if (src && typeof MutationObserver !== 'undefined') {
    new MutationObserver(sync).observe(src, { attributes: true, attributeFilter: ['class'] });
  }

  const parts = { header, bar, name, figures, badge, dot };
  BOUND.set(header, parts);
  return parts;
}

/** Set the slim bar's identity line. */
export function setSlimName(text) {
  const p = ensureSlimBar();
  if (p) { p.name.textContent = text || ''; scheduleFit(); }
}

/**
 * Set the slim bar's figures. `blocks` is an array of { label, value }: value is
 * a string or a DOM node (copied), label is the figure's name. Each becomes one
 * block (figure over name). An empty array, or none, clears the bar's figures.
 */
export function setSlimFigures(blocks) {
  const p = ensureSlimBar();
  if (!p) return;
  p.figures.textContent = '';
  for (const b of Array.isArray(blocks) ? blocks : []) {
    if (!b || b.value === undefined || b.value === null || String(b.value) === '') continue;
    const block = mk('span', 'app-slimbar__figure');
    const v = mk('span', 'app-slimbar__value');
    if (b.value.nodeType === 1) v.appendChild(b.value.cloneNode(true));
    else v.textContent = String(b.value);
    block.appendChild(v);
    if (b.label) {
      const l = mk('span', 'app-slimbar__label');
      l.textContent = String(b.label);
      block.appendChild(l);
    }
    p.figures.appendChild(block);
  }
  scheduleFit();
}
