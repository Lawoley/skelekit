/**
 * apps/gbesebook/tests/balance-invariant.js
 *
 * Property-based test: a customer's computed balance must ALWAYS equal the
 * sum of their surviving entries after every kind of mutation.
 *
 * Run in Node:
 *   node apps/gbesebook/tests/balance-invariant.js
 * (fake-indexeddb must be installed as a dev dependency:  npm i -D fake-indexeddb)
 *
 * Run in a browser by loading this file as a module from a local HTTP server.
 */

// ---------------------------------------------------------------------------
// IndexedDB bootstrap (Node only)
// ---------------------------------------------------------------------------

if (typeof globalThis.indexedDB === 'undefined') {
  try {
    await import('fake-indexeddb/auto');
  } catch (_) {
    console.error(
      'This test needs an IndexedDB implementation: ' +
      'in Node, install fake-indexeddb (npm i -D fake-indexeddb) ' +
      'or run it in a browser.'
    );
    // eslint-disable-next-line no-undef
    process.exit(2);
  }
}

// ---------------------------------------------------------------------------
// Import the app's data layer (all data access through the generated layer).
// Loaded dynamically AFTER the IndexedDB shim so Node ordering is safe;
// in a browser the same path resolves as a normal module import.
// ---------------------------------------------------------------------------

const { db } = await import('../generated/db.js');

// ---------------------------------------------------------------------------
// Seeded PRNG — mulberry32, fixed seed so failures reproduce exactly
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(0xdeadbeef);

/** Random integer in [lo, hi] inclusive. */
function randInt(lo, hi) {
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Random element from an array. */
function randOf(arr) {
  return arr[randInt(0, arr.length - 1)];
}

/** Random date string (YYYY-MM-DD) within the last 30 days. */
function randomRecentDate() {
  const ms = Date.now() - randInt(0, 29) * 86400000;
  return new Date(ms).toISOString().slice(0, 10);
}

/** Random money amount in [1, 20000]. */
function randomAmount() {
  return randInt(1, 20000);
}

/** Pad a number with leading zeros for consistent item names. */
function pad(n) {
  return String(n).padStart(4, '0');
}

// ---------------------------------------------------------------------------
// Expected-balance oracle — computed entirely from raw stored entries,
// never from the data-layer's withComputed (that IS what we're testing).
// ---------------------------------------------------------------------------

async function expectedBalance(customerId) {
  const entries = await db.Entry.list({ customer: customerId });
  let total = 0;
  for (const e of entries) {
    total += e.kind === 'credit' ? Number(e.amount) : -Number(e.amount);
  }
  return total;
}

// ---------------------------------------------------------------------------
// Assertion helpers
// ---------------------------------------------------------------------------

let assertions = 0;
let mismatches = 0;
const errors = [];

async function assertAllBalances(opIndex, opDesc, customerIds) {
  for (const customerId of customerIds) {
    assertions++;

    // 1. Expected: brute-force sum of raw entry rows
    const expected = await expectedBalance(customerId);

    // 2. Actual: data-layer computed balance
    const rawCustomer = await db.Customer.get(customerId);
    const enriched = await db.Customer.withComputed(rawCustomer);
    const actual = enriched.balance;

    // 3. Stored row must NEVER carry a 'balance' key
    if (Object.prototype.hasOwnProperty.call(rawCustomer, 'balance')) {
      mismatches++;
      errors.push(`OP ${opIndex} [${opDesc}]: stored Customer row has a 'balance' field (must be computed only)`);
    }

    // 4. Balance equality — treat undefined/null as 0 when no entries exist
    const normalised = actual === undefined || actual === null ? 0 : actual;
    if (normalised !== expected) {
      mismatches++;
      errors.push(
        `OP ${opIndex} [${opDesc}]: customer ${customerId} — ` +
        `expected ${expected}, got ${normalised}`
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Setup: create 6 customers
// ---------------------------------------------------------------------------

// Clear any stale data from a previous run in the same process
await db._dexie.Entry.clear();
await db._dexie.Customer.clear();

const customerIds = [];
for (let i = 0; i < 6; i++) {
  const id = await db.Customer.add({
    firstName: 'Customer', lastName: pad(i + 1),
    phone: `080${pad(i + 1)}`,
    notes: '',
  });
  customerIds.push(id);
}

// Initial assertion: all balances are 0
await assertAllBalances(0, 'initial-state', customerIds);

// ---------------------------------------------------------------------------
// 300 random operations
// ---------------------------------------------------------------------------

const OPS = 300;

// Track live entry ids per customer so we can target them for mutations
const entryIdsByCustomer = {};
for (const id of customerIds) entryIdsByCustomer[id] = [];

// A counter used to generate unique item names
let itemCounter = 0;

// Three validation-attack points, spread across the run
const attackOps = new Set([50, 150, 250]);

for (let op = 1; op <= OPS; op++) {

  // ---- Validation attacks ----
  if (attackOps.has(op)) {
    const targetCustomer = randOf(customerIds);
    const balanceBefore = await expectedBalance(targetCustomer);

    // Attack 1: credit with no item — must reject
    try {
      await db.Entry.add({
        customer: targetCustomer,
        kind: 'credit',
        // deliberately omit 'item'
        amount: 1000,
        date: randomRecentDate(),
      });
      mismatches++;
      errors.push(`OP ${op} [validation-attack-no-item]: add credit with no item did NOT reject`);
    } catch (errs) {
      // expected — verify balance unchanged
      const balanceAfter = await expectedBalance(targetCustomer);
      if (balanceAfter !== balanceBefore) {
        mismatches++;
        errors.push(`OP ${op} [validation-attack-no-item]: balance changed despite rejection`);
      }
    }

    // Attack 2: amount = 0 — must reject
    try {
      await db.Entry.add({
        customer: targetCustomer,
        kind: 'payment',
        amount: 0,
        date: randomRecentDate(),
      });
      mismatches++;
      errors.push(`OP ${op} [validation-attack-zero-amount]: add with amount 0 did NOT reject`);
    } catch (errs) {
      const balanceAfter = await expectedBalance(targetCustomer);
      if (balanceAfter !== balanceBefore) {
        mismatches++;
        errors.push(`OP ${op} [validation-attack-zero-amount]: balance changed despite rejection`);
      }
    }

    // Attack 3: negative amount — must reject
    try {
      await db.Entry.add({
        customer: targetCustomer,
        kind: 'credit',
        item: 'shadow goods',
        amount: -500,
        date: randomRecentDate(),
      });
      mismatches++;
      errors.push(`OP ${op} [validation-attack-negative-amount]: add with negative amount did NOT reject`);
    } catch (errs) {
      const balanceAfter = await expectedBalance(targetCustomer);
      if (balanceAfter !== balanceBefore) {
        mismatches++;
        errors.push(`OP ${op} [validation-attack-negative-amount]: balance changed despite rejection`);
      }
    }

    await assertAllBalances(op, 'post-validation-attacks', customerIds);
    continue;
  }

  // ---- Normal random operation ----
  const customerId = randOf(customerIds);
  const allEntryIds = entryIdsByCustomer[customerId];

  // Weight table (cumulative): 0-29 add-credit, 30-54 add-payment,
  //   55-69 edit-amount, 70-84 flip-kind, 85-94 delete, 95-99 re-save-customer
  const roll = randInt(0, 99);
  let opName;

  if (roll < 30) {
    // Add credit entry
    opName = 'add-credit';
    itemCounter++;
    const id = await db.Entry.add({
      customer: customerId,
      kind: 'credit',
      item: `item-${pad(itemCounter)}`,
      amount: randomAmount(),
      date: randomRecentDate(),
    });
    allEntryIds.push(id);

  } else if (roll < 55) {
    // Add payment entry
    opName = 'add-payment';
    const id = await db.Entry.add({
      customer: customerId,
      kind: 'payment',
      amount: randomAmount(),
      date: randomRecentDate(),
    });
    allEntryIds.push(id);

  } else if (roll < 70 && allEntryIds.length > 0) {
    // Edit a random existing entry's amount
    opName = 'edit-amount';
    const entryId = randOf(allEntryIds);
    await db.Entry.update(entryId, {
      amount: randomAmount(),
    });

  } else if (roll < 85 && allEntryIds.length > 0) {
    // Flip a random entry's kind (credit ↔ payment)
    opName = 'flip-kind';
    const entryId = randOf(allEntryIds);
    const existing = await db.Entry.get(entryId);
    if (existing) {
      const newKind = existing.kind === 'credit' ? 'payment' : 'credit';
      const patch = { kind: newKind };
      if (newKind === 'credit') {
        // Ensure item is set when flipping to credit
        patch.item = existing.item || `flipped-item-${pad(entryId)}`;
      }
      await db.Entry.update(entryId, patch);
    }

  } else if (roll < 95 && allEntryIds.length > 0) {
    // Delete a random entry
    opName = 'delete-entry';
    const entryId = randOf(allEntryIds);
    await db.Entry.remove(entryId);
    // Remove from tracking array
    const idx = allEntryIds.indexOf(entryId);
    if (idx !== -1) allEntryIds.splice(idx, 1);

  } else {
    // Re-save customer (update notes — no balance fields touched)
    opName = 're-save-customer';
    await db.Customer.update(customerId, {
      notes: `note-${op}`,
    });
  }

  // Assert invariant across ALL customers after every operation
  await assertAllBalances(op, opName, customerIds);
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

if (errors.length > 0) {
  for (const msg of errors) {
    console.error(msg);
  }
  console.error(`\nBALANCE INVARIANT: FAIL — ${OPS} operations, ${assertions} assertions, ${mismatches} mismatches`);
  process.exit(1);
}

console.log(`BALANCE INVARIANT: PASS — ${OPS} operations, ${assertions} assertions, 0 mismatches`);
process.exit(0);
