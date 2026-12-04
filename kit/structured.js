// kit/structured.js — the kit's structured display pieces for data that is not a table or a list row: a stat strip (counts and totals in cells) and a fact list (label and value rows). Every screen that shows figures draws them through these, never as a run-on text line. The hidden separators keep the plain text of each piece identical to its one-line form, so copy, search and assistive reading see the same words.

function span(cls, text) {
  const s = document.createElement('span');
  s.className = cls;
  s.textContent = text;
  return s;
}

/**
 * items: [{ label, value }]  -> reads "Label: value"
 *        [{ label, value, valueFirst: true }] -> reads "value label" (counts, "4 customers")
 * Visually every cell shows its small label above its strong value.
 */
export function statStrip(items, extraClass = '') {
  const strip = document.createElement('div');
  strip.className = ('sk-stats ' + extraClass).trim();
  items.forEach((it, i) => {
    const cell = document.createElement('div');
    cell.className = 'sk-stat';
    if (i > 0) cell.appendChild(span('sk-sep', ' · '));
    if (it.valueFirst) {
      cell.appendChild(span('sk-stat__value', String(it.value)));
      cell.appendChild(span('sk-sep', ' '));
      cell.appendChild(span('sk-stat__label', String(it.label)));
    } else {
      cell.appendChild(span('sk-stat__label', String(it.label)));
      cell.appendChild(span('sk-sep', ': '));
      cell.appendChild(span('sk-stat__value', String(it.value)));
    }
    strip.appendChild(cell);
  });
  return strip;
}

/** lines: strings ("Phone: 0803…", split at the first ": ") or [label, value] pairs. One ruled row each. */
export function factList(lines) {
  const list = document.createElement('div');
  list.className = 'sk-facts';
  for (const ln of lines) {
    if (ln === null || ln === undefined || ln === false || ln === '') continue;
    let label, value;
    if (Array.isArray(ln)) [label, value] = ln;
    else {
      const s = String(ln);
      const at = s.indexOf(': ');
      if (at > 0) { label = s.slice(0, at); value = s.slice(at + 2); } else { label = s; value = ''; }
    }
    const row = document.createElement('div');
    row.className = 'sk-fact' + (value === '' ? ' sk-fact--note' : '');
    row.appendChild(span('sk-fact__label', label));
    if (value !== '') { row.appendChild(span('sk-sep', ': ')); row.appendChild(span('sk-fact__value', String(value))); }
    row.appendChild(span('sk-sep', ' '));
    list.appendChild(row);
  }
  return list;
}
