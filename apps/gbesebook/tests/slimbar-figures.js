/**
 * apps/gbesebook/tests/slimbar-figures.js
 * Glance wording of money (kit/money.js formatMoneyGlance) and the slim bar's named figures.
 * Run: node apps/gbesebook/tests/slimbar-figures.js
 */
import { readFileSync } from 'node:fs';
import { formatMoneyGlance, formatMoney } from '../../../kit/money.js';
let bad = 0;
const eq = (name, got, want) => { const ok = got === want; if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` — got ${got}, want ${want}`}`); };
eq('2,700,000 -> 2.70M', formatMoneyGlance(2700000), '₦2.70M');
eq('199,745,000,000 -> 199.75B', formatMoneyGlance(199745000000), '₦199.75B');
eq('200,000,000,000 -> 200B (trailing .00 dropped)', formatMoneyGlance(200000000000), '₦200B');
eq('1,000 -> 1K', formatMoneyGlance(1000), '₦1K');
eq('5,500 -> 5.50K', formatMoneyGlance(5500), '₦5.50K');
eq('999 shows in full', formatMoneyGlance(999), '₦999');
eq('0 shows in full', formatMoneyGlance(0), '₦0');
eq('999,999 rolls to 1M, not 1000K', formatMoneyGlance(999999), '₦1M');
eq('trillions -> T', formatMoneyGlance(3500000000000), '₦3.50T');
eq('the exact formatter is untouched', formatMoney(199745000000), '₦199,745,000,000');
const home = readFileSync(new URL('../../../kit/home.js', import.meta.url), 'utf8');
const fit = readFileSync(new URL('../../../kit/fit.js', import.meta.url), 'utf8');
eq('the hero value is never replaced by the glance wording', /v\.appendChild\(value\)/.test(home) && /sv\.appendChild\(secondary\.value\)/.test(home), true);
eq('the bar figures are not stepped down by fit.js', /app-slimbar__figure/.test(fit.replace(/\/\*[\s\S]*?\*\//g, '')), false);
console.log(bad ? `${bad} failed` : 'all passed');
process.exit(bad ? 1 : 0);
