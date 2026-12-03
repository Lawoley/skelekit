// kit/nav.js — browser-history integration for the shell's router, plus the dirty-form guard registry both back paths share. The apps are single-page: without this, one browser-back gesture exits the app. createNav keeps an internal stack of { view, params } entries mirrored 1:1 with history entries (state { sk: index }).

export const DISCARD_MESSAGE = 'Discard unsaved changes?';

const dirtyChecks = new Set();

export function registerDirtyCheck(fn) {
  dirtyChecks.add(fn);
  return () => { dirtyChecks.delete(fn); };
}

export function anyDirtyForm() {
  for (const fn of dirtyChecks) {
    try { if (fn()) return true; } catch (_) {}
  }
  return false;
}

export function confirmDiscard() {
  if (!anyDirtyForm()) return true;
  return Boolean(globalThis.confirm(DISCARD_MESSAGE));
}

export function createNav({ render }) {
  let stack = [];
  let index = -1;
  let bypassGuard = false;
  let overlayCloser = null;

  const same = (a, b) =>
    !!a && !!b && a.view === b.view &&
    JSON.stringify(a.params || {}) === JSON.stringify(b.params || {});

  const current = () => stack[index] || null;

  const hist = (fn) => { try { fn(); } catch (_) {} };

  function popTo(j) {
    bypassGuard = true;
    try {
      history.go(j - index);
    } catch (_) {
      index = j;
      render(stack[index].view, stack[index].params);
    }
  }

  function start(view, params = {}) {
    stack = [{ view, params }];
    index = 0;
    hist(() => history.replaceState({ sk: 0 }, ''));
    render(view, params);
  }

  function go(view, params = {}) {
    const target = { view, params };
    if (same(target, current())) {
      hist(() => history.replaceState({ sk: index }, ''));
      render(view, params);
      return;
    }
    if (index > 0 && same(target, stack[index - 1])) {
      popTo(index - 1);
      return;
    }
    stack = stack.slice(0, index + 1);
    stack.push(target);
    index++;
    hist(() => history.pushState({ sk: index }, ''));
    render(view, params);
  }

  function backTo(view, params = {}) {
    if (!confirmDiscard()) return false;
    const target = { view, params };
    for (let j = index - 1; j >= 0; j--) {
      if (same(target, stack[j])) {
        popTo(j);
        return true;
      }
    }
    if (index === -1) {
      render(view, params);
      return true;
    }
    stack[index] = target;
    hist(() => history.replaceState({ sk: index }, ''));
    render(view, params);
    return true;
  }

  function setOverlayCloser(fn) {
    overlayCloser = fn || null;
  }

  function restorePosition() {
    hist(() => history.pushState({ sk: index }, ''));
    stack = stack.slice(0, index + 1);
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('popstate', (e) => {
      const sk = (e && e.state && typeof e.state.sk === 'number') ? e.state.sk : null;
      if (sk === null || sk === index || !stack[sk]) return;
      if (sk < index) {
        if (overlayCloser) {
          restorePosition();
          if (confirmDiscard()) {
            const close = overlayCloser;
            overlayCloser = null;
            close();
          }
          return;
        }
        if (!bypassGuard && anyDirtyForm()) {
          restorePosition();
          if (globalThis.confirm(DISCARD_MESSAGE)) {
            bypassGuard = true;
            hist(() => history.back());
          }
          return;
        }
        bypassGuard = false;
        index = sk;
        render(stack[index].view, stack[index].params);
        return;
      }
      bypassGuard = false;
      index = sk;
      render(stack[index].view, stack[index].params);
    });
  }

  return { start, go, backTo, current, setOverlayCloser };
}
