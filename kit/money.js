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
