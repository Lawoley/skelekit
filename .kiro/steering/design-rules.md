---
inclusion: always
---

# Steering — Design Rules (usability, inherited by every app the kit raises)

1. **Labels are human words in Title Case** — "Full Name", "Phone", "Notes". No asterisk and no "(optional)" marker; a required field speaks only when the form refuses without it, in a message that names the field.
2. **Every list is sorted, and carries a "Sort by" control** that shows the current order as its own label — "Sort by: Name". The options appear only when it is tapped, the current one is ticked, and choosing applies at once, with no confirm step. Orders are the ones that make sense for the content, opening on a sensible default: people alphabetical by name, records newest first, and orders such as Biggest Balance or Highest Average where the numbers matter.
3. **Search is added on top of scrolling, never instead of it.** Every list and chooser has a search box that filters as you type; with the box empty the full list is there to scroll, and typing only narrows what is shown, within the chosen order.
4. **Choosers are search-first.** Picking one person (for a statement or a report) opens on a search box, not on the full list: no names until you type, the last few people actually chosen shown under "Recent", matches capped at 30 rendered with a "Showing 30 of N matches" line. Dropdowns inside forms hold sorted options. Browsing lists keep rule 3's scroll-and-search; choosing is not browsing.
5. **Forms never re-ask what the context already knows.** Open a form from a customer's page and the customer is already chosen; open it for a payment and the payment fields are the ones shown.
6. **Multi-item recording happens on one invoice-shaped screen:** one line per item (item, quantity, price, amount worked out), one date, one save. The batch entry form is the model for any multi-record entry.
7. **Long lists render in batches:** at most 50 rows at first, a "Show More" button for the next 50, and a "Showing X of Y" line when more exist. Search and sort always work on the full set; only the rendering is capped.
8. **Bulk rituals start from the common case:** attendance opens with "Mark All Present" and the teacher corrects the few who are absent, instead of marking every pupil one by one.
9. **The book is exportable:** every app offers Download Backup and Restore Backup of all its records as one file — always free, never gated. The record belongs to the user, not to the phone.
10. **Validation speaks at the field, on leaving it:** when a field fails its rule, the message appears under that field at once, in the same plain words the save would use, and clears as it is fixed. (This is how rule 1's missing markers are answered: the rule is taught at the field, immediately, not by a symbol and not only at save time.)
