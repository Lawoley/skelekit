/**
 * kit/printnow.js — the one print trigger for every printed document.
 *
 * Mobile Safari only opens the print sheet when window.print() runs inside
 * the same task as the tap. A handler that awaits (a database read, a report
 * build) before printing loses the tap and the call is dropped silently. So
 * printing is split in two:
 *
 *   1. prepare()  async, run while the view is built (and again after the
 *                 data changes): builds the document and mounts it in the page.
 *   2. the tap    synchronous: window.print() and nothing before it.
 *
 * No popup window is opened anywhere in the print path; the document is
 * printed in place and the print stylesheet hides everything else.
 * Nothing here is app-specific.
 */

/**
 * Run `fn` around a print where the page needs a temporary state (for
 * example hiding a section). `fn` runs synchronously before print; the
 * returned undo runs on afterprint (Safari returns from print() at once and
 * snapshots the page afterwards, so the state must outlive the call).
 */
export function printWithState(apply, undo) {
  apply();
  const done = () => { window.removeEventListener('afterprint', done); undo(); };
  window.addEventListener('afterprint', done);
  window.print();
}

/**
 * A prepared print document mounted in `host`.
 *   build()      async -> element (the document)
 *   extraStyle   optional CSS text added inside the document (e.g. @page)
 *   anchor       optional element (normally the Print button); a preparation
 *                that finishes after the anchor has left the page (the view
 *                was changed meanwhile) is dropped, so a slow build can never
 *                mount its document into the next view
 * Returns { prepare, print, isReady }. print() is synchronous; when the
 * document is not ready it says so in plain words and prints nothing.
 */
const hostSeq = new WeakMap();

export function createPreparedPrint({ host, build, extraStyle = null, anchor = null, onNotReady = null }) {
  let doc = null;
  async function prepare() {
    // One print document per host; the newest preparation wins.
    const mine = (hostSeq.get(host) || 0) + 1;
    hostSeq.set(host, mine);
    const inner = await build();
    if (hostSeq.get(host) !== mine) return doc;
    if (anchor && !anchor.isConnected) return doc;
    const next = document.createElement('div');
    next.className = 'sk-print-doc';
    next.appendChild(inner);
    if (extraStyle) {
      const st = document.createElement('style');
      st.textContent = extraStyle;
      next.appendChild(st);
    }
    for (const old of [...host.children]) if (old.classList.contains('sk-print-doc')) old.remove();
    host.appendChild(next);
    doc = next;
    return doc;
  }
  function isReady() { return !!(doc && doc.isConnected && (!anchor || anchor.isConnected)); }
  function print() {
    if (!isReady()) {
      (onNotReady || ((m) => window.alert(m)))('The document is still being prepared. Tap Print again in a moment.');
      return false;
    }
    window.print();
    return true;
  }
  return { prepare, print, isReady };
}
