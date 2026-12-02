/**
 * kit/home.js — the home (pivot) view.
 *
 * export: renderHome({ identity, stats, pivots, setupPrompt, onNavigate })
 *   identity:    the profile display name, or '' when none is set.
 *                The heading is the identity, else the word 'Home'
 *                (never the app title).
 *   stats:       [{ label, value, sub? }] — glance figures, already
 *                formatted. value may be a string or a DOM element.
 *                All stats render inside a single panel.
 *   pivots:      [{ label, view }] — full-width navigation rows into
 *                the app's sections.
 *   setupPrompt: { label, view } — shown right after the heading as a
 *                pivot-style row only when identity is empty.
 *   onNavigate:  called with a view name when a row is tapped.
 */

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

export function renderHome({ identity = '', stats = [], pivots = [], setupPrompt = null, onNavigate = null } = {}) {
  const root = document.createElement('div');
  root.className = 'sk-home';

  const hasIdentity = typeof identity === 'string' && identity !== '';

  const h = document.createElement('h1');
  h.className = 'sk-home-identity';
  h.textContent = hasIdentity ? identity : 'Home';
  root.appendChild(h);

  if (!hasIdentity && setupPrompt && typeof setupPrompt === 'object') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'sk-home-pivot sk-home-setup';
    btn.dataset.viewTarget = setupPrompt.view;
    btn.append(pivotLabel(setupPrompt.label), chev());
    btn.addEventListener('click', () => { if (onNavigate) onNavigate(setupPrompt.view); });
    root.appendChild(btn);
  }

  if (Array.isArray(stats) && stats.length > 0) {
    const panel = document.createElement('div');
    panel.className = 'sk-home-panel';
    for (const s of stats) {
      const cell = document.createElement('div');
      cell.className = 'sk-home-stat';
      const value = document.createElement('div');
      value.className = 'sk-home-stat__value';
      if (s.value && s.value.nodeType === 1) value.appendChild(s.value);
      else value.textContent = String(s.value ?? '');
      const label = document.createElement('div');
      label.className = 'sk-home-stat__label';
      label.textContent = s.label || '';
      cell.append(value, label);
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
      const mark = document.createElement('span');
      mark.className = 'sk-home-pivot__mark';
      mark.setAttribute('aria-hidden', 'true');
      btn.append(mark, pivotLabel(p.label), chev());
      btn.addEventListener('click', () => { if (onNavigate) onNavigate(p.view); });
      list.appendChild(btn);
    }
    root.appendChild(list);
  }

  return root;
}
