/**
 * apps/gbesebook/tests/entry-row-layout.js
 *
 * The Add Entries line adapts instead of squeezing: on phones the item takes
 * its own tier and Qty, Price and Amount share the tier below with flexible
 * widths; the wide row gives Price and Amount room for large figures; the form's
 * button row wraps. Layout itself is measured in a real browser by the rig
 * (see VERIFY.md, Part 2); this suite pins the rules that produce it.
 *
 * Run: node apps/gbesebook/tests/entry-row-layout.js
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const css = readFileSync(path.join(root, 'kit', 'shell.css'), 'utf8');
const app = readFileSync(path.join(root, 'apps', 'gbesebook', 'app.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } };

const mq = css.match(/@media screen and \(max-width: 600px\) \{\s*\.sk-batch-head[\s\S]*?\n\}\n/);
ok(!!mq, 'the batch-row phone rules apply up to 600px');
const m = mq ? mq[0] : '';
ok(/\.sk-batch-row > :nth-child\(1\) \{[^}]*grid-column:1 \/ 4; grid-row:1;/.test(m), 'item sits on its own tier across the row');
ok(/grid-template-columns: minmax\(0,1fr\) minmax\(0,1\.6fr\) auto 44px/.test(m), 'Qty and Price are flexible tracks, Amount is sized to its figure');
ok(/\.sk-batch-row > \* \{ min-width:0; \}/.test(m), 'every cell may shrink (min-width 0)');
ok(/:nth-child\(4\) \{[^}]*white-space:nowrap;[^}]*text-align:right/.test(m), 'Amount is right-aligned text that never wraps');
ok(!/max-width: 380px\) \{\s*\.sk-batch-head/.test(css), 'the old 380px-only rule is gone');
ok(/\.sk-btn-row \{[^}]*flex-wrap:wrap/.test(css), 'the form button row wraps instead of overflowing');
ok(/priceInput\.style\.cssText = 'width:96px;[^']*min-width:0;/.test(app), 'wide-row Price is 96px with min-width 0');
ok(/totalEl\.style\.cssText = 'width:120px;[^']*white-space:nowrap;/.test(app), 'wide-row Amount is 120px and nowrap');
console.log(`\n${fail ? 'FAIL' : 'PASS'}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
