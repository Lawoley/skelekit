/**
 * kit/money.js — the one owner of money formatting.
 *
 * The currency is the owner's setting (GbeseBook declares it in its profile;
 * kit/settings.js changes it); apps that declare no currency simply stay on
 * the default. Amounts are plain numbers in the owner's currency — there is
 * NO conversion and NO per-entry currency.
 */

export const CURRENCIES = [
  { code: 'NGN', symbol: '₦' },
  { code: 'USD', symbol: '$' },
  { code: 'GBP', symbol: '£' },
  { code: 'EUR', symbol: '€' },
  { code: 'GHS', symbol: 'GH₵' },
  { code: 'KES', symbol: 'KSh' },
  { code: 'ZAR', symbol: 'R' },
  { code: 'INR', symbol: '₹' },
  { code: 'PKR', symbol: '₨' },
  { code: 'BDT', symbol: '৳' },
  { code: 'PHP', symbol: '₱' },
  { code: 'IDR', symbol: 'Rp' },
  { code: 'CAD', symbol: '$' },
  { code: 'AUD', symbol: '$' },
  { code: 'JPY', symbol: '¥' },
];

let current = 'NGN';

export function setCurrency(code) {
  current = CURRENCIES.some(c => c.code === code) ? code : 'NGN';
}

export function currencyCode() {
  return current;
}

export function currencySymbol() {
  return CURRENCIES.find(c => c.code === current).symbol;
}

export function formatMoney(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  return currencySymbol() + n.toLocaleString('en-NG');
}

/**
 * Glance wording of a money figure, for surfaces that only orient the reader
 * (the slim bar). 1,000 and above is rounded to two decimal places with a
 * K / M / B / T suffix and a trailing ".00" dropped (2,700,000 -> 2.70M,
 * 200,000,000,000 -> 200B); anything under 1,000 shows in full. Display only:
 * record surfaces (pages, statements, reports, prints) always use formatMoney.
 */
export function formatMoneyGlance(value) {
  if (value === undefined || value === null || value === '') return '';
  const n = Number(value);
  if (Number.isNaN(n)) return String(value);
  const abs = Math.abs(n);
  if (abs < 1000) return formatMoney(n);
  const units = ['K', 'M', 'B', 'T'];
  let idx = Math.min(units.length - 1, Math.floor(Math.log10(abs) / 3) - 1);
  let scaled = abs / Math.pow(1000, idx + 1);
  if (Number(scaled.toFixed(2)) >= 1000 && idx < units.length - 1) { idx += 1; scaled = abs / Math.pow(1000, idx + 1); }
  let text = scaled.toFixed(2);
  if (text.endsWith('.00')) text = text.slice(0, -3);
  return (n < 0 ? '-' : '') + currencySymbol() + text + units[idx];
}
