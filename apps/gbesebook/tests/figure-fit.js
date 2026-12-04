/**
 * apps/gbesebook/tests/figure-fit.js
 *
 * Money figures step down instead of clipping. Measured fitting runs in a real
 * browser in the rig (see VERIFY.md, Part 3); this suite pins the defined step
 * sizes, the kit wiring and the stylesheet rules that keep a figure on one line.
 *
 * Run: node apps/gbesebook/tests/figure-fit.js
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { FIT_STEPS } from '../../../kit/fit.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const css = readFileSync(path.join(root, 'kit', 'shell.css'), 'utf8');
const profile = readFileSync(path.join(root, 'kit', 'profile.js'), 'utf8');
const fit = readFileSync(path.join(root, 'kit', 'fit.js'), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('PASS ' + m); } else { fail++; console.log('FAIL ' + m); } };

ok(JSON.stringify(FIT_STEPS) === '[1,0.9,0.8,0.7,0.6,0.5]', 'the defined steps are 100, 90, 80, 70, 60 and 50 percent');
ok(FIT_STEPS[0] === 1, 'a figure that fits keeps its stylesheet size');
ok(/installFit\(\);/.test(profile) && /from '\.\/fit\.js'/.test(profile), 'the kit header mount installs fitting for both apps');
ok(!/scroll['"]/.test(fit.replace(/\/\*[\s\S]*?\*\//g, '').replace(/scrollWidth/g, '')), 'fitting listens to no scroll event');
ok(/\.sk-home-stat__value[^{]*\{ white-space: nowrap/.test(css), 'tile figures stay on one line');
ok(/\[data-fit-step="5"\] \{ overflow-wrap: anywhere/.test(css), 'at the smallest step a figure breaks rather than clips');
console.log(`\n${fail ? 'FAIL' : 'PASS'}: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
