---
inclusion: always
---

# Steering — Design Rules (usability, inherited by every app the kit raises)

1. **Labels are human words in Title Case** — "Full Name", "Phone", "Notes". No asterisk and no "(optional)" marker; a required field speaks only when the form refuses without it, in a message that names the field.
2. **Every list is sorted, and carries a sort switch** with the orders that make sense for its content, opening on a sensible default: people alphabetical by name, records newest first, and switches such as Biggest Balance or Highest Average where the numbers matter.
3. **Search is added on top of scrolling, never instead of it.** Every list and chooser has a search box that filters as you type; with the box empty the full list is there to scroll, and typing only narrows what is shown, within the chosen order.
4. **Dropdowns and report choosers follow the same rules:** record-backed options sorted alphabetically, with the same search on top — choosing a person for a report is a searchable list, never a plain long dropdown.
5. **Forms never re-ask what the context already knows.** Open a form from a customer's page and the customer is already chosen; open it for a payment and the payment fields are the ones shown.
6. **Multi-item recording happens on one invoice-shaped screen:** one line per item (item, quantity, price, amount worked out), one date, one save. The batch entry form is the model for any multi-record entry.
