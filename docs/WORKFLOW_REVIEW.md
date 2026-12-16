# Nirmaan CRM — Process Workflow Review

Date: 28 November 2026
Branch: `Dhaval`
Scope: how work moves end to end, where it stalls, and what to change. This is not a feature-parity list.

Basis: code and migrations at `2d86e8d`, `docs/STATE.md`, `docs/M2_GAPS.md` to `docs/M5_GAPS.md`, and the route/menu code.

## 1. Summary

The CRM already has unusually strong controls for a small developer: RERA and CC-floor gates, the 10% AFS stop, maker-checker on money, the Owner approval PIN, retention held against snags, GST and TDS holds, an append-only audit trail, and offline site entry. Those should not be rewritten.

The remaining weakness is orchestration. People can find the data, but the system does not reliably tell each person what to do next, how long it has waited, or who owns the handoff. The five changes that matter most:

1. A role-based **My Work** home instead of a project chooser followed by a module menu.
2. **One work queue** for every approval and exception, not six object types.
3. **Age and escalation** on every queue, using the existing cron slots.
4. **Handoff checklists** at booking, procurement, contractor billing, and possession.
5. **Process KPIs** (cycle time and SLA), not only financial reports.

## 2. Current end-to-end flow

| Stage | Trigger | What the system does now | Gate or output |
|---|---|---|---|
| Business development | A society or plot is identified | Opportunity moves Identified → Follow-ups → Feasibility → 79A → DA signed → DA registered; follow-ups, studies and papers are stored | DA registered before "Open as project" |
| Project start | Project opened | A redevelopment project needs the society's appointment letter; a land project needs the registered sale deed; modules 2–5 stay locked until then | `start_basis` gate; Owner/PM records the paper |
| Land and approvals | Project started | Approval checklist with dependencies, sub-steps, file movement, target dates, expiry alerts; redevelopment consent, PAAA, vacating, transit rent; site readiness score | Approval must be approved with letter number/date; dependent steps block |
| Pre-sales | Lead arrives from webhook, website form, CSV, or walk-in | Round-robin, 15-minute SLA reassignment, calls/visits, reception QR and broker source lock, inventory and stacking plan, price matrix and MSP, cost sheet, token hold with proof | Booking needs a priced cost sheet; below MSP needs Owner PIN; AFS gates demands past 10% |
| Site and quality | Work starts | Drawings issued for construction with acknowledgement, DPR with labour/photos/offline, snags, pour cards, cube tests, NCRs, milestones | Site marks "ready"; PM certifies with certificate; only certification releases demands |
| Procurement | Material needed | Indent → approval → RFQ → quotes → selected quote → PO → approval → GRN with challan/photo/truck/weight → vendor bill with GST/TDS → part payments → Tally | PO maker-checker; GRN photo gate; bill held beyond received quantity or without gate photo |
| Contractors | Work order agreed | WO → approval → variations → joint measurements → RA bill → check → approve → payments; advance recovery, retention, debit notes, GST hold | Checker cannot approve; billing capped by WO + variations + measurements; retention held 60 months and while snags are open |
| Collections | Milestone certified | Demand schedule → demand letter/email/WhatsApp → receipt (maker-checker) → bank import matching → buyer TDS verification → interest and waiver → RERA 70/30 deposits and withdrawals → Tally | Receipt needs a second person; TDS held until Form 26QB verified; RERA withdrawal needs three certificates |
| Possession | Flat ready | Snags → joint inspection link → six-point no-dues → possession notice → certificate and key receipt → fit-out NOC → DLP tickets and back-charges → society formation and CHS vault | No-dues strict mode; OC required; vault complete before project Completed |
| Cross-cutting | Every request | Project membership gate, role matrix, audit log, notifications, derived tasks, approval PIN | Non-owner sees only assigned projects; every write audited |

## 3. What is already strong

- Hard stops are real, not warnings: RERA number, CC floor, AFS 10%, OC, no-dues, retention, GST/TDS.
- Maker-checker is applied to money and to high-risk actions; the checker cannot approve their own work.
- Project scoping and the project start gate are enforced on the server, not only in the menu.
- Field work works offline and is idempotent.
- Every write is audited; backup, restore and restore-drill exist.
- Decisions and open questions are documented per module.

## 4. Friction points

### P1 — fix first

**4.1 There is no role-based "My Work" landing page.**
After login a person sees project cards and company groups (`public/pages33.js`). The project home shows module cards, not pending work. The Tasks page aggregates only approvals, approval steps, milestones, snags, meeting next actions and NCRs (`src/routes/projectplus.js`).

The dashboard does have a few exception lines, but they are gated by role (`src/routes/dash_extras.js`): receipts waiting for a second person and the RERA deposit gap are built only for owner, PM and accounts; indents and low stock for owner, PM, purchase and accounts; handovers and visit conversion for owner, PM and accounts. A site user or a sales user sees no work lines of their own. HR has no work queue at all.

**4.2 Handoffs are notification-only.**
Examples: booking to KYC/AFS/registration/loan, stage certified to demand dispatch, GRN to vendor bill, RA bill approved to GST confirmation, possession to fit-out NOC and society formation. Notifications tell someone something happened; they do not create an owned next step with a due date. Work can sit until someone remembers.

**4.3 No aging or escalation.**
Due dates exist in places (approval target dates, snag due dates, RA due dates), but there is no age bucket, no oldest-first queue, no escalation owner, and no weekly bottleneck report. The 08:00 digest goes to Owners only, is a per-project summary (missing DPR, approvals expiring, high snags, POs waiting, overdue demands), and carries no age or oldest-first list.

**4.4 No single approval or exception inbox.**
Each decision lives on its own screen: purchase orders, work orders, variations, measurements, RA bills, debit notes, receipts, interest waivers, petty cash, token clearance, RERA certificates. Held items are also scattered: bill beyond GRN, missing gate photo, over-BOQ, GST hold, TDS pending, no-dues red. A manager has to visit many screens to clear the day.

**4.5 Procurement quote control is optional.**
An indent can become an RFQ and an RFQ can award a quote, but a PO can be created without either (`pro_pos.rfq_id` is optional). There is no "three quotes above ₹X" rule, no single-source reason, and no vendor scorecard. `pro_vendors.rating` exists but is a free number, not a measured score.

### P2 — next

**4.6 Contractor and vendor compliance is thin.**
`con_contractors` stores name, phone, trade, PAN, GSTIN and one agreement document. It does not store labour/BOCW licence, PF/ESIC registration, workmen compensation insurance, agreement validity, or safety induction. There are no expiry alerts and no block on a new work order or payment when compliance has lapsed.

**4.7 The party master is fragmented.**
Vendors (`pro_vendors`), contractors (`con_contractors`), professionals, and channel partners are separate. A contractor has an optional `vendor_id`, but nothing prevents the same firm being entered twice with different GSTIN spellings or phone numbers. Split ledgers mean missed dues and duplicate KYC.

**4.8 There is no booking file checklist or buyer 360.**
KYC, cost sheet, token proof, booking form, AFS draft, registered AFS + Index-II, loan, parking, and possession documents live on different screens. There is a handover checklist and a member document checklist, but no per-booking checklist with an owner and status.

**4.9 Document expiry is scattered.**
Approvals have `valid_till`, bank guarantees have expiry, broker RERA has expiry. Contractor licences, insurance, vendor agreements, project RERA expiry, and CHS warranties do not have a unified calendar or alert.

**4.10 No delegation or out-of-office.**
Maker-checker and the Owner PIN are person-specific. If the Owner or a PM is away, the process stops. There is no audited "act for" rule.

**4.11 No process KPI report.**
Financial and operational reports exist (aging, cash flow, funnel, marketing ROI). There is no report for lead response time, booking-to-AFS time, stage-to-cash time, indent-to-payment time, RA cycle time, snag closure time, or approval turnaround. Without these, bottlenecks are invisible.

### P3 — later

- Task assignment is restricted: site and viewer can only reassign snags; PMs assign the rest.
- No one-tap approval from a notification; the user must open the screen.
- Master data is largely free text; GSTIN and PAN are not mandatory or unique where present.
- The project home shows modules, not project health or next actions.

## 5. Proposed changes

### A. My Work home (P1)

Add a role-specific worklist at the top of Welcome and on the project home.

| Role | What the page shows first |
|---|---|
| Owner | Approvals waiting, cash exceptions, overdue collections, budget overruns, projects waiting for start papers |
| PM | Approvals, POs, work orders, RA bills, indents, missing DPRs, milestones ready to certify, snags to verify, open NCRs |
| Site | Today's DPR, drawings not acknowledged, assigned snags, material requests, GRNs without photo, cube tests due |
| Sales | New leads, SLA breaches, follow-ups due, holds expiring, cost sheets, bookings missing AFS/KYC, demands ready |
| Accounts | Receipts waiting for a second person, unmatched bank rows, TDS to verify, bills to pay, GST confirmations, RERA deposits/withdrawals, Tally vouchers held back |
| Purchase | Indents, RFQs without quotes, POs pending approval, GRNs without photo, bills on hold, low stock |
| HR | Candidates and interviews due |

Each line shows the count, the oldest age, and a deep link. "Mine" is the default; managers can switch to "my team" or "all projects".

Build sketch: one read-only endpoint (`/api/my-work`) that returns groups of `{ label, count, oldest_days, route, project_id }`. Reuse the existing queries in `dash_extras.js` and `projectplus.js`. Keep it under the 50-statement free-plan cap by using one aggregate per group, not one per project.

### B. One work queue (P1)

Extend the Tasks page from six object types to every open item that has an owner or a due date. Add read-only unions for:

- Procurement: indents submitted, POs pending approval, GRNs without photo, bills on hold.
- Contractors: work orders pending approval, variations pending, measurements pending, RA bills draft/checked, debit notes pending.
- Collections: receipts waiting for a second person, token holds awaiting Accounts, bulk demand runs with failures, bookings missing AFS, TDS pending verification.
- Compliance: RERA certificates expiring, approval items expiring, bank guarantees expiring, broker KYC expiring.
- Possession: no-dues red, possession notices due, fit-out NOCs pending, DLP tickets open.
- Site: cube tests due, drawings not acknowledged, milestones ready to certify.

Add filters for project, type, mine, and age. Add "claim" and "snooze" only after the read-only queue is in use.

Recommendation: keep the queue derived at first. A `wf_tasks` table is justified only when manual tasks, delegation, or reminders are needed; a derived queue avoids a second source of truth.

**Implemented (Phase 1):** `src/core/workqueue.js` derives the queue from the existing tables and `/api/tasks` serves it. The Tasks page groups the rows, shows an age chip and an Open link for every kind, and filters by age; the Welcome page shows My Work and the project home shows that project's next actions. Cloudflare D1 allows at most five terms in a compound SELECT, so the kinds are batched five to a statement (the Owner's 21 kinds use five statements per request, well under 50). Age buckets are 0–2, 3–7, 8–30 and 30+ days.

### C. Aging and escalation (P1)

For every queue item, compute `days_waiting` from the earliest submitted/created date and bucket it: 0–2, 3–7, 8–15, 16+ days. Show the oldest first. Extend the existing 08:00 digest (today it goes to Owners only) with the oldest ten items, and add PMs as recipients. Add an escalation owner per type in Settings. No new cron trigger; all five free-plan slots are already used (`wrangler.toml`).

**Implemented (Phase 1):** the 08:00 digest now lists the oldest ten open items and goes to every active Owner and PM as one message with several recipients, so the run stays at about 27 statements however many people receive it. The queue's age buckets are 0-2, 3-7, 8-30 and 30+ days.

**Implemented (Phase 2F):** Settings has an **Escalation owners** card with one person per queue group - approvals, site, procurement, contractors, collections, possession and meetings. A group left on **Primary Owner** falls back to the Owner, so no group is ever left without a name. The threshold is `wf.escalate_after_days` (default 7). Once a group's oldest item passes it, the Tasks page header and the 08:00 digest say **escalate to &lt;name&gt;**. Only the map and the threshold are stored; the queue and its ages stay derived, so there is no new table, no new cron and no drift.

### D. Handoff checklists (P1/P2)

Make the next step explicit at the four handoffs that currently rely on memory:

1. **Booking file**: KYC, cost sheet, token proof, booking form, AFS draft, AFS registered + Index-II, loan application, parking, possession documents. Each item has an owner and a status; the booking shows a completion bar.
2. **Procurement**: indent → RFQ → selected quote → PO → GRN → bill → payment. Auto-create the next task when the previous step completes.
3. **Contractor billing**: WO → measurement → RA bill → GST confirmation → payment. Auto-create the GST confirmation task when the RA bill is approved.
4. **Possession**: no-dues → notice → certificate → fit-out NOC → society formation. Auto-create the next task when a point turns green.

Build sketch: a small `wf_templates` table (project type, stage, item, role, due days) and a `wf_tasks` table, or a JSON checklist on the parent record for the first version. The booking checklist can start as a JSON column to avoid a migration-heavy design.

**Implemented (Phase 2D, first slice):** the booking file checklist is a JSON column on the booking (`sal_bookings.file_checklist`, migration `0059`). The booking page shows a Booking file section with nine items - KYC, signed cost sheet, token receipt, booking form, AFS draft, AFS registered + Index-II, home loan (optional), parking and possession documents - and a completion bar over the eight required items. Each item names the desk that owns it. Sales, Accounts, the PM and the Owner can tick or reopen an item; the person and date are kept and every change is audited. The contractor-billing handoff now also creates the GST confirmation task automatically: an approved RA bill with GST held appears in the work queue until Accounts or the Owner confirms the filing.

**Implemented (Phase 2D, second slice):** the procurement and possession handoffs are derived read-only chains rather than stored tasks, so they always match the records. Opening a material request shows indent -> approval -> RFQ -> quotes -> chosen quote -> PO -> GRN -> bill -> payment, with the owning desk and a short detail for each step (`GET /api/procurement/indents/:id/chain`). The booking's Handover and possession section shows no-dues -> notice -> keys -> certificate -> fit-out NOC -> society, with a revoked NOC shown as such (`GET /api/sales/bookings/:id/handover-chain`). Neither writes a row or needs a migration; the possession chain is the busiest at 19 statements, well under 50.

### E. Procurement controls and vendor scorecard (P2)

- Above a setting threshold (`pro.quote_min_paise`, starting at ₹1,00,000), a PO must come from a selected quote with at least `pro.min_quotes` quotes (default 3), or carry a single-source reason approved by the Owner/PM and written to the audit log.
- Show the quote count and selected vendor on the PO.
- Add a read-only vendor scorecard: on-time delivery (PO delivery date vs GRN), quote win rate, bills held, NCRs linked to the vendor, and average payment days.
- Add an expediting queue: POs past their delivery date and partially received POs.

**Implemented (Phase 2B):** a PO at or above `pro.quote_min_paise` (default ₹1,00,000) is held at submission unless it is linked to an RFQ with at least `pro.min_quotes` quotes (default 3) from different suppliers and a chosen quote, or a PM/Owner records a written single-source reason. The reason, the person and the time stay on the PO and go to the audit log; the quote count at submission is kept. The Procurement screen shows the supplier, quote count and chosen supplier, and the RFQ screen can create a draft PO from the chosen quote with its lines and rates. POs below the threshold are unchanged.

**Implemented (Phase 2E):** `GET /api/procurement/scorecard` (read-only, no migration) returns both reports for the projects the person can see. The **vendor scorecard** shows, per vendor, POs, on-time delivery (the first gate receipt on or before the PO's delivery date, over delivered POs), quote win rate (chosen quotes over quotes received), bills held, and average payment days (bill date to last payment); it is shown to the money roles only. The **expediting queue** lists approved POs that are past their delivery date (with days late) or partly received, with the vendor, the line count complete and how many lines are part received, and the last receipt; site engineers can see it, since they chase the material. NCRs are not shown because `qa_ncrs.contractor_id` links to contractors, not vendors; adding a vendor link is a schema change for a later slice.

### F. Contractor and vendor compliance (P2)

Add to contractor onboarding: labour/BOCW licence number and expiry, PF and ESIC registration, workmen compensation policy number and expiry, agreement valid till, and safety induction date. Add the same expiry pattern to vendor agreements. Show a 30/15/7-day alert in the existing digest. Block a new work order or RA payment when a mandatory item is expired, with an Owner override and a written reason.

**Implemented (Phase 2C):** contractor onboarding and the contractor ledger now record the BOCW licence, PF and ESIC registrations, workmen compensation policy, agreement validity and safety induction. Vendor records carry an agreement number and valid-till date. A new work order is held when a mandatory item is missing or expired; the Owner can go ahead with a written reason saved on the work order, while the PM and Purchase cannot. An RA bill is allowed with a warning, but its payment is held until the Owner pays with a written reason, written to the audit log. These dates and vendor agreements appear on the expiry calendar and in the morning digest, soonest first. The setting `con.compliance_gate` controls the hold; it ships off so live work orders are not held before the contractor data is filled in, and can be switched on in Settings once the records are current.

### G. Party master cleanup (P2)

- Add a unique index on normalised GSTIN and PAN where present.
- Warn on create when the name, phone, or GSTIN matches an existing party.
- Link contractor ↔ vendor, professional ↔ vendor, and broker ↔ party.
- Add one "party ledger" view across procurement bills, contractor bills, and brokerage.

This is a data migration, so run a duplicate report first and clean the data before adding constraints.

**Implemented (Phase 3G):** a `parties` table holds one row per real-world firm or person, with a unique normalised GSTIN and a unique keyed PAN hash when present. Vendors, contractors, professionals and brokers point at their party (contractors, professionals and brokers can also point at a vendor record). Adding a record whose GSTIN or PAN is already on a party links it to that party and tells the user; a shared name or phone only warns. The new **Parties** screen lists every party, shows which registers use it and offers a read-only ledger across purchase bills, RA bills and brokerage. A duplicate report groups parties sharing a name or phone, the Owner can fill the PAN hashes the migration cannot compute (they need `APP_KEY`), and two parties can be merged, which is refused when their GSTINs or PANs differ.

### H. Document expiry calendar (P2)

One read-only calendar over approvals, bank guarantees, broker RERA, contractor licences and insurance, vendor agreements, project RERA, and CHS warranties. Filter by project, type, and owner. Feed the 30/15/7-day alerts into the existing 08:00 digest.

**Implemented (Phase 2A):** `/api/expiry` and the Expiry calendar page put approval items, project RERA, vendor/contractor/professional documents, transit-rent bank guarantees, broker RERA and CHS vault warranties in one read-only list, soonest first, with expired / 0–7 / 8–15 / 16–30 / 31+ buckets and a 30/60/90-day window. The 08:00 digest carries an "Expiring in the next 30 days" section. No migration and no new cron; the existing approval and party-document sweeps still send the reminders. Expiry stays on its own calendar rather than joining the work queue, because the queue's age means "how long this work has waited", not "how long is left before this expires".

### I. Process KPI report (P2)

Add a read-only "Process health" report and CSV:

- Lead created → first contact → visit → booking.
- Booking → AFS registered → first demand → first receipt.
- Milestone ready → certified → demand sent → receipt.
- Indent → approved → RFQ → PO → GRN → bill → payment.
- RA bill draft → checked → approved → paid.
- Snag open → fixed → verified.
- Approval applied → approved.

Show median, 90th percentile, and SLA compliance by project and by person. This is the report that tells you where the workflow is actually broken.

**Implemented (Phase 3I):** a read-only **Process health** tab on Reports (and `GET /api/reports/process-kpi`) covering sixteen steps from the list above: enquiry to first contact, visit and booking; booking to AFS registration and to first demand; demand to first receipt; approval applied to approved; milestone ready to certified; PO to first receipt and receipt to vendor bill; indent to approval and to RFQ; RA draft to approval and to payment; snag opened to fixed and to verified. Each step shows count, median, 90th percentile and — where an optional target is set in Settings — the share within target, broken down by project and by person. It reads the dates already on the records, writes nothing, adds no cron and changes no money or approval rule, and the CSV follows the existing export permission. A project filter outside the user's scope is refused rather than widened to all projects.

### J. Delegation and out-of-office (P3)

Add an audited `approval_delegates` table: from user, to user, module/type, start date, end date, reason. Delegated actions are recorded as "on behalf of". The Owner PIN should not be delegable; only non-PIN approvals should be.

**Implemented (Phase 3J):** `approval_delegates` (migration `0063`) holds from user, to user, module, start date, inclusive end date, reason, active/revoked. Anyone may arrange cover for their own approvals; the Owner may arrange anyone's; either party or the Owner can end it early. A cover widens only the approval step (`A`) for its module and dates (`src/core/delegation.js`), and never a PIN-gated approval or an Owner-only rule, so the Owner PIN stays with the Owner. Each action under cover writes a `delegated_action` audit line naming the person covered; the Tasks page shows a banner naming who you are covering for. Screens: **Delegation** (`public/pages47.js`). No new cron, no change to approval limits.

### K. Buyer file and links (P3)

A booking 360 with a timeline and checklist. If buyer-facing links are allowed, use the existing expiring, revocable link pattern for KYC (PAN and address proof only, no Aadhaar image), payment schedule, receipts, AFS status, and possession steps. This needs a decision because the current rule is staff-entered KYC.

**Implemented (Phase 2F, staff side only):** the booking has a **Buyer 360** view for Sales, Accounts, the PM and the Owner. One read shows the money (demanded, received, outstanding, overdue), the booking-file checklist, the possession chain, the home loan and a dated activity timeline (`GET /api/sales/bookings/:id/360`, 6 statements, read-only). It never returns the PAN or the masked Aadhaar. There is no buyer-facing link: KYC stays staff-entered, and a buyer link remains a Phase 3 decision (if built, PAN and address proof only, no Aadhaar image).

**Implemented (Phase 3K):** a booking now offers a buyer file link (`sal_buyer_links`, migration `0064`) at `/b/<token>`. It shows the payment schedule, receipts, Agreement for Sale status and possession steps that staff entered, with demanded/paid/outstanding/overdue totals. It selects only safe columns, so the PAN, Aadhaar, address, phone, email and KYC documents are never sent. Sales, Accounts, the PM and the Owner create a 7–60 day link and can turn it off; creation, revocation and each opening (view count, last seen) are recorded. Public reads are rate-limited. No new cron.

### L. Mobile approvals (P3)

A notification should open the exact item with one-tap approve/reject and a reason field. Keep the screen readable on a 390 px phone. Web push can come later; the in-app notification and WhatsApp link are enough for the first version.

**Implemented (Phase 3L):** a company screen **Approvals** (`/api/approvals/mobile`, `public/pages48.js`) lists, oldest first, everything waiting on the signed-in person: indents, POs, work orders, variations, debit notes, RA bills, receipts, petty cash and authority approvals. Each card is phone-sized (44 px buttons, one column under 560 px) and offers **Approve / Check / Reject** with a reason; a draft RA bill shows **Check** and a checked bill shows **Approve**, exactly the two steps the desktop uses. The list is read-only and re-implements no rule: every tap calls the existing endpoint, so maker checks, PO/contractor limits, the RA check-then-approve separation, Owner PIN gates and cover (3J) behave unchanged. The endpoint only puts in front of you what your role (or active cover) can approve, and says why when a card is maker-blocked or above a limit. Approval notifications now carry a deep link (`approve/<kind>/<id>`), so tapping one opens that card, highlighted. No new cron, no migration, no change to any money calculation. Tests: `tests/mobile_approvals.mjs` (41 checks: who sees what, indent/petty/WO/variation/RA/receipt/authority flows, the maker and checker hints, delegation widening, deep links, list and badge agreement).

## 6. Recommended sequence

**Phase 1 — 1 to 2 weeks, read-mostly, no new cron**
A (My Work), B (one queue), C (aging), project-home next actions. One small migration at most.

**Phase 2 — 3 to 4 weeks**
D (booking, procurement, contractor, possession checklists), E (quote control), F (contractor compliance), H (expiry calendar).

**Phase 3 — 4 to 6 weeks**
G (party master), I (process KPIs), J (delegation), K (buyer links), L (mobile approvals).

## 7. Decisions needed

1. Which roles see which My Work groups, and should managers see "my team" by default?
2. Is a derived work queue acceptable for Phase 1, or is a manual `wf_tasks` table wanted from day one?
3. What is the procurement quote threshold and minimum quote count? Who can approve a single-source purchase?
4. Which contractor compliance documents are mandatory before a work order or payment?
5. What are the booking checklist items, and who owns each one?
6. Can approvals be delegated? Which types, and can the Owner PIN ever be delegated?
7. Are buyer-facing KYC links allowed, or does KYC stay staff-entered?
   **Decided:** KYC stays staff-entered. Phase 2F ships a staff-only Buyer 360 with no buyer-facing link. A buyer link is deferred to Phase 3; if it is ever built, it carries PAN and address proof only, never an Aadhaar image.
8. What are the target cycle times for lead response, approval turnaround, RA cycle, and snag closure?

## 8. Phase 1 acceptance criteria

- Every role lands on a My Work page with counts, oldest age, and top five items.
- The work queue includes procurement, contractor, collection, compliance, possession, and site items, not only the current six.
- Age buckets and oldest-first sorting work on every group.
- The project home shows the next actions for that project, not only module cards.
- The morning digest lists the oldest ten items to the Owner and PM.
- No new cron trigger; each request stays under 50 D1 statements.
- Tests cover each role, empty states, project scoping, and the 50-statement budget.
- No change to money calculations or existing approval rules.

## Appendix — task coverage today

| Source | In Tasks today | In My Work proposal |
|---|---|---|
| Approval items and steps | Yes | Yes |
| Milestones | Yes | Yes |
| Snags | Yes | Yes |
| Meeting next actions | Yes | Yes |
| NCRs | Yes | Yes |
| Indents | No | Yes |
| POs pending approval | No | Yes |
| GRNs without photo | No | Yes |
| Vendor bills on hold / to pay | No | Yes |
| Work orders, variations, measurements | No | Yes |
| RA bills draft/checked | No | Yes |
| Debit notes pending | No | Yes |
| Receipts waiting for second person | No | Yes |
| Token holds awaiting Accounts | No | Yes |
| TDS pending verification | No | Yes |
| RERA certificates and withdrawals | No | Yes |
| Approval/bank guarantee/broker RERA expiry | Partial alerts | Yes |
| No-dues red, possession, fit-out NOC | No | Yes |
| DLP tickets | No | Yes |
| Cube tests due, drawings not acknowledged | No | Yes |
