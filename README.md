# Siyana (صيانة)

Operations for an Egyptian electronics repair shop: customer records, repair tickets that move from received through diagnosis, quote approval, repair, quality check and handover, parts used during the repair, payments against each ticket's balance, a warranty window on every delivered device, monthly money reports per device type, and an audit log. Bilingual (English / Arabic, RTL), five PIN-based roles for the demo.

**Live demo:** https://siyana-repair.vercel.app

Product direction, scope and delivery: Nada Gamal

## The demo shop

One shared demo shop: ten customers (including a corporate account), twenty-four tickets across a year of history and the current week (delivered devices under warranty, a phone awaiting diagnosis, a quote waiting for approval, a laptop mid-repair, one ticket in quality check, ready devices awaiting collection, and one cancellation that still owes a refund) and twelve months of payments. The data is deterministic: a fresh instance always starts from the same seed.

## Roles

Sign in with a PIN (public on the sign-in screen, this is a demo):

| PIN | Role | Can do |
| --- | --- | --- |
| 1111 | Shop manager | Everything: customers, tickets, diagnoses, quote approvals, parts, QC, handovers, cancellations, payments, reports and the audit log |
| 2222 | Reception | Customers, tickets, quote approvals, payments, hands over paid tickets. No diagnoses, no QC, no cancellations, no audit |
| 3333 | Finance | Payments and reports. No tickets, no customers page, no audit |
| 4444 | Technician | Diagnoses received devices, adds parts, finishes repairs. Sees quotes but never payments, balances or money totals |
| 5555 | Quality check | Only the QC queue: finished repairs to pass or fail. No quotes, no payments, no customers, fully money-blind |

## How work flows

A ticket is opened for a customer and a device; the technician diagnoses it and suggests a quote; reception approves the final quote, which moves the ticket into repair — payments are only accepted after approval and never above the balance or in the future. Parts are recorded while the repair is in progress. Finishing the repair sends the ticket to quality check; a failed check returns it to repair, a pass makes it ready for collection. The front desk hands the device over only once the balance is zero, and every handover opens a warranty window (thirty days by default). Cancelling is manager-only and flags any refund owed on the dashboard. The technician never sees a payment or a balance anywhere, including reports; quality check sees no money at all, not even quotes.

## Reports

Twelve rolling months of tickets, booked value and collections, plus per-device-type totals, and the shop's money position: booked this month, collected this month and total outstanding. The manager, reception and finance see money; the technician's reports are zeroed; quality check sees only the size of their queue.

## Honest limits

- No database. State lives in the memory of the running server instance and is rebuilt from the seed about every 6 hours or on restart. Two browser tabs share the same shop by design.
- PINs are demo-grade. They are public on the sign-in screen; tokens are signed with an environment secret, but this is not production auth.
- One shop per deployment. There is no multi-tenancy, no spare-parts inventory with pricing, no SMS notifications and no online payments.
- Warranty tracking is a date window on the ticket; warranty claims are not a separate flow.

## Stack

Vanilla JS single-page app (`public/`), one serverless function (`api/data.js`) holding the shared state, business rules in `public/logic.js` shared verbatim by the browser, the server and the tests. No build step. Deployed on Vercel as a static site plus one function.

## Development

```
npm install
npm run dev        # local server on :3700 with the same API handler
npm test           # unit tests for logic and i18n
node e2e/e2e.mjs http://localhost:3700    # full browser + API suite (needs Chrome)
node e2e/shots.mjs http://localhost:3700  # screenshots into docs/
```

The e2e suite (122 checks) covers API security (forged tokens, prototype names as actions, oversized bodies, method handling), every role's permission lane, the full ticket lifecycle (diagnosis before approval, approval before payments, forward-only stages, the QC pass/fail loop, the deliver-while-unpaid guard, payments, cancellations and refund flags), idempotency keys, the technician and quality check never seeing money, XSS stored as text, Arabic RTL, 390px layouts and zero page errors. It runs to completion against the live URL before every release.

## Environment

`SIYANA_SECRET` — signing secret for session tokens (set in the Vercel project).
