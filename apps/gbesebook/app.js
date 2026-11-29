import { db } from './generated/db.js';

const out = document.getElementById('output');

function show(html) {
  out.innerHTML = html;
}

try {
  // Clear any existing test data
  await db._dexie.transaction('rw', db._dexie.Entry, db._dexie.Customer, async () => {
    await db._dexie.Entry.clear();
    await db._dexie.Customer.clear();
  });

  // Add a customer
  const customerId = await db.Customer.add({ fullName: 'Test Customer' });

  // Add one credit entry
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  await db.Entry.add({
    customer: customerId,
    kind: 'credit',
    item: 'rice (1 bag)',
    amount: 5000,
    date: today,
  });

  // Read back and compute
  const customer = await db.Customer.get(customerId);
  const enriched = await db.Customer.withComputed(customer);

  show(
    `<p><strong>${enriched.fullName}</strong></p>` +
    `<p>Balance: ₦${enriched.balance}</p>`
  );
} catch (err) {
  show(`<p style="color:red">Error: ${err}</p>`);
}
