# GbeseBook — Requirements

Proof app 1 for SkeleKit (Skeleton Crew). Built entirely from `schemas/gbesebook.schema.md` on the kit in `kit/`. This spec adds app-level behaviour; it never redefines the schema — the schema is the source of truth for entities, fields and rules.

## The user

A market trader who sells goods on credit from a paper "gbese book": names, goods taken, part-payments, balances argued from memory when the book is lost, wet or disputed. She has a low-end Android phone and unreliable network.

## Requirements

1. **Customers.** Add a customer (name, optional phone, optional notes). List all customers with their current balance shown beside the name. Tap a customer to see their full entry list and statement.
2. **Credit sale.** Record goods taken on credit: customer, item, amount (₦), date (defaults to today). The customer's balance increases by the amount.
3. **Part-payment.** Record money received: customer, amount, date. The balance falls by the amount. Part-payments are the normal case, not an exception.
4. **Balance integrity.** A customer's balance always equals total credit minus total payments from their entries. It is computed, never typed. There is no screen anywhere that lets a balance be edited directly.
5. **Defaulter view ("Who owes me").** Every customer with balance > 0, showing the amount and how many days since their oldest unpaid credit entry, longest-owing first.
6. **Daily summary.** For today: total credit given, total payments received, number of entries — the figures she would read out or show at day's end.
7. **Customer statement.** One customer's entries in date order with running totals and the closing balance, in a clean printable view.
8. **Fully offline.** Everything above works in airplane mode on a fresh install with no account. An always-visible indicator says records are saved on this phone.
9. **Editing safety.** Entries can be edited or deleted (with confirmation) when a mistake is made; the balance follows automatically because it is computed.

## Acceptance (plain-English)

- Fresh install → add customer "Adaeze" → record ₦5,000 credit for "rice (1 bag)" → record ₦2,000 payment → her balance reads ₦3,000 everywhere it appears (customer list, her statement, defaulter view).
- Delete the payment → balance reads ₦5,000 again, with no manual adjustment anywhere.
- All of the above with the phone in airplane mode.
