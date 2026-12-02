/**
 * kit/home.js — the home (pivot) view.
 *
 * export: renderHome({ identity, appTitle, stats, pivots, onNavigate })
 *   stats:  [{ label, value, sub? }] — glance figures, already formatted
 *   pivots: [{ label, view }]        — routes into the app's sections
 * The identity line is the profile display name when set, else the
 * app's own title — the copy on this phone is visibly the owner's.
 */

export function renderHome({ identity = '', appTitle = '', stats = [], pivots = [], onNavigate = null } = {}) {
  const root = document.createElement('div');
  root.className = 'sk-home';

  const h = document.createElement('h1');
  h.className = 'sk-home-identity';
  h.textContent = identity || appTitle;
  root.appendChild(h);

  if (Array.isArray(stats) && stats.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'sk-home-stats';
    for (const s of stats) {
      const tile = document.createElement('div');
      tile.className = 'sk-home-stat';
      const value = document.createElement('div');
      value.className = 'sk-home-stat__value';
      value.textContent = s.value != null ? String(s.value) : '';
      const label = document.createElement('div');
      label.className = 'sk-home-stat__label';
      label.textContent = s.label || '';
      tile.append(value, label);
      if (s.sub) {
        const sub = document.createElement('div');
        sub.className = 'sk-home-stat__sub';
        sub.textContent = s.sub;
        tile.appendChild(sub);
      }
      grid.appendChild(tile);
    }
    root.appendChild(grid);
  }

  if (Array.isArray(pivots) && pivots.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'sk-home-pivots';
    for (const p of pivots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sk-home-pivot';
      btn.dataset.viewTarget = p.view;
      btn.textContent = p.label;
      btn.addEventListener('click', () => { if (onNavigate) onNavigate(p.view); });
      grid.appendChild(btn);
    }
    root.appendChild(grid);
  }

  return root;
}
