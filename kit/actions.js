// kit/actions.js — action grids with no half-empty rows (design rule 59).
//
// A .detail-actions grid is two equal columns. Children marked
// .action-full always take the whole row. Every other child is half-width;
// a half-width child that would sit alone in its row (the run of half-width
// children before a full-width one, or at the end, has an odd length) spans
// the row instead. App-agnostic: it knows only the two classes.

export function completeActionRows(container) {
  if (!container) return container;
  let run = [];
  const flush = () => {
    for (const c of run) c.classList.remove('action-span');
    if (run.length % 2 === 1) run[run.length - 1].classList.add('action-span');
    run = [];
  };
  for (const child of Array.from(container.children)) {
    if (child.classList.contains('action-full')) { flush(); continue; }
    run.push(child);
  }
  flush();
  return container;
}
