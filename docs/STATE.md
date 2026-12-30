# NirmaanCRM: STATE (S0 reconciliation, 2026-11-22)

Read-only inspection. No code, migration, secret or data changed.
**Not verified (no Cloudflare login in this session):** production/staging migration status, live schema, row counts, settings keys, Worker secret names, active crons. Run the commands in "Needs you" and paste the output; this file will then be completed.

## 1. Repo facts
- Branch `claude/clever-franklin-rjqgdp` = `main` at `df5fbdb` (PR #4 merged). Latest feature commit `a6ab8cf` (late interest, CSV import, TOTP, project financials, vendor TDS/GST + Tally, statements, DPDP).
- Config is `wrangler.toml` (not `wrangler.jsonc`). Prod: custom domain `crm.ssavai.com`, workers_dev off, D1 `nirmaan-db`. Staging: `[env.staging]`, D1 `nirmaan-db-staging`, workers.dev OFF since 2026-11-22 (no URL; test locally with `wrangler dev` or add a custom staging domain), `crons = []`, cron handler also guards `ENVIRONMENT === 'staging'`.
- Crons (4): `30 2 * * *` (08:00 IST digest + approval reminders), `30 13 * * *` (19:00 IST DPR nudge), `30 * * * *` (hourly: email retry, lead SLA nudges, hold expiry), `30 20 * * *` (02:00 IST housekeeping + nightly backup).
- `package.json`: only devDependency `wrangler ^4`. No runtime deps. No build step.
- CI (`.github/workflows`): syntax check of `public/*.js`, dry-run bundle prod+staging, local-Worker test suites (`tests/*.mjs`), auto-PR for `claude/*`, auto-deploy on main (applies migrations).
- Guide file `docs/THIS_GUIDE.md` (NirmaanCRM_Claude_Build_Guide_v1.3.md) is **not in the repo**. Plan references it everywhere. Needs you.

## 2. Migrations (files)
0001_core, 0002_approvals, 0003_drawings, 0004_site, 0005_procurement, 0006_sales, 0007_people, 0008_email, 0009_branding, 0010_brands, 0011_audit_hardening, 0012_interest_mfa_finance, **0013_guide_fixes (S2, written 2026-11-22, NOT yet applied anywhere)**.
- HANDOVER says "all 9 applied (0001-0009)". 0010-0012 arrive via CI auto-deploy on merge to main; applied status unverified.
- Edited-after-applied check: not possible without remote list. Git: 0010-0012 added in last 2 PRs only; 0001-0009 untouched since first commit.
- All 12 apply cleanly to an empty SQLite DB (checked locally with node:sqlite).

## 3. Live schema vs plan/guide
Live DB unverified; below is the schema implied by migrations (see `docs/DATA_DICTIONARY.md`).
- Tables present per migrations: all 17 tables the plan calls "missing from backup export" DO exist in migrations (`sal_brokerage_payments, ppl_staff, ppl_hiring, ppl_candidates, email_log, backup_log, notifications, sessions, otp_codes, rate_limits, counters, file_blobs, project_members, brand_profiles, share_links, drive_folders, oauth_states`; `settings` too). So the backup export likely omits them on purpose or by bug. Check `nightlyBackup` table list.
- Drift, tables not in the guide (added by audit/phase-2 work): `brands`, `mfa_challenges`, `user_totp`, `user_recovery_codes`, `sal_interest_waivers`, `sal_refunds`, `mkt_spend`, `webhook_seen`.
- Column drift: `projects.brand_id`, `projects.percent_complete` (from 0010/0012). `sal_inventory.category` already exists. `pro_bills` already has `gst_paise, taxable_paise, tds_bp, tds_paise, tds_section, tds_challan, tds_deposited_on, project_id`. `sal_receipts` already has `receipt_no, kind, account, reversed_by`. `users` has `extra_roles`, `is_primary_owner`.
- Plan conflicts: S2 asks to add `pro_bills.gst_paise/tds_bp/tds_paise`: **already exist**, re-adding fails. S2 also asks `ppl_staff.trade/project_id`: not present (ok to add). `pro_grn_items`, `pro_payments`: not present. WP-2 asks `sal_inventory.category`: **already exists**. WP-11 asks `sal_receipts.receipt_no`: **already exists**.
- Plan expects `counters` keyed per project: table exists (`key`, `value`).
- Missing indexes: `pro_rfqs`, `pro_grns` project/po lookups partly covered (`idx_grn_po`). Not exhaustive; see proposed migration.

## 4. Modules and routes
- Architecture differs from the guide's module contract. `src/modules/index.js` registers only 3 modules (`projects`, `users`, `documents`), each `api.js` only. `MODULE_HOOKS = []`, `MODULE_SERVICES = {}` empty.
- Everything else lives in `src/index.js` (3082 lines, 288 `env.DB.prepare` calls, ~138 routes) plus `src/routes/{sales_ops,finance,reports,importer,mfa,privacy}.js`.
- No `service.js`/`hooks.js` per module; no feature flags; no module registry. Cross-module raw SQL is the norm (e.g. dashboard, financials join `pro_*`, `sal_*`, `projects`).
- Frontend: flat `public/*.js` (`pages.js`..`pages5.js`), no `public/modules/<key>/`.
- Impact: every WP prompt that says "create src/modules/<key>/ with service.js/hooks.js" assumes a structure that does not exist. Decide: (A) retrofit the contract first, or (B) adapt WPs to the current structure. Recommendation: B for now (new `src/routes/<area>.js` + `public/pagesN.js`, new tables prefixed), retrofit later.

## 5. Phase status (evidence from files/tables; guide not available, "Done when" lists not checked)
| Phase | Status | Evidence |
|---|---|---|
| 1 Core (auth, users, projects, documents, settings) | Done | `core/*`, `modules/{projects,users,documents}` |
| 1 add-on Google Drive | Partial | `core/gdrive.js`; HANDOVER: "untested against Google"; connect fixes in git log |
| 2 Approvals | Done | `apr_*`, reminders in cron |
| 3 Drawings | Done | `drw_*`, supersede logic |
| 4 / 4B Branding, letterhead | Done | `brand_profiles`, `brands`, print views |
| 5 (as numbered in plan) approvals/branding | Done | see above |
| 6 Drawings, 7 Site | Done | `site_*`, offline queue, snags |
| 8 Procurement | Partial | `pro_*` present; no indents, single-line RFQ, GRN is free-text `qty_note`, no partial-payment table |
| 9 Sales | Mostly done | leads, visits, inventory, bookings, demands, receipts, refunds, partners, interest, cost sheet |
| 10 People | Done (optional) | `ppl_*` |
| 11 Email | Partial | `email_log`, SMTP client built; Owner kept it pending |
| 12 Dashboard/reports | Done | `routes/reports.js`, `routes/finance.js` |
| 13 Hardening | Partial | `docs/AUDIT.md`, `tests/*`, `docs/RESTORE.md`; no full restore drill evidence |
| Redevelopment (WP-1..3) | Not started | no `red_*` tables |
| Contractors/budget/stock/petty cash | Not started | no tables |

## 6. Settings and secrets
Unverified remotely. Per HANDOVER: secrets `SESSION_SECRET, APP_KEY, OWNER_EMAIL, OWNER_PASSWORD, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET`; optional `WEBHOOK_SECRET`. Crons per `wrangler.toml` listed above.

## 7. Data present
Unverified. The backup export (plan) shows only owner user, one project, 27 approvals rows.

## 8. Risks vs the plan's contracts
1. `expireHolds` (`routes/sales_ops.js:526`): up to 100 held rows x 2-3 queries each in one hourly run = over the 50-query cap. Needs one set-based UPDATE (WP-12 already asks for it).
2. `src/index.js` is a 3082-line monolith with ~288 queries and cross-module SQL; contradicts module contract (section 4 above).
3. Hourly cron stacks 3 jobs (email retry, lead SLA nudges, hold expiry); CPU/query counts not measured.
4. Free-plan 1.5 MB cap: files stored as D1 BLOBs (`file_blobs`) while Drive is unverified; `OPERATIONS.md` says uploads cap at 1.5 MB.
5. `X-NirmaanCRM` header is checked in `index.js:67,143` and `routes/mfa.js:70`; other route files (`finance`, `reports`, `importer`, `privacy`, `sales_ops`) not individually confirmed. Needs a route-by-route test.
6. HANDOVER_FOR_CLAUDE.md is stale (says 9 migrations, GitHub not configured, "build remaining frontend pages").
7. `pro_bills` keeps single `paid_on/payment_ref` (index.js:1311 marks paid in one shot): no partial payments yet.
8. Secrets: HANDOVER_FOR_CLAUDE.md contains the owner email in plaintext (not a secret value; fine) but no passwords. OK.

## Needs you (run, paste output)
```bash
npx wrangler d1 migrations list nirmaan-db --remote
npx wrangler d1 migrations list nirmaan-db-staging --remote --env staging
npx wrangler d1 execute nirmaan-db --remote --command "select name from sqlite_master where type='table' order by name"
npx wrangler secret list
```
## Questions
1. Upload `NirmaanCRM_Claude_Build_Guide_v1.3.md` to `docs/THIS_GUIDE.md`?
2. Module structure: option A (retrofit the contract) or B (adapt WPs to current structure)? Default B.
3. Plan S2 items already in schema (pro_bills GST/TDS): drop them from S2? Default yes.
4. Is Drive (Mode G) actually connected in production, or are files in D1 blobs?

## S2 status
Decisions: option B (adapt WPs to current structure; new code goes in `src/routes/<area>.js` + `public/pagesN.js`), S2 items already in schema dropped. `migrations/0013_guide_fixes.sql` written; replays clean on empty SQLite. Guide text edits skipped (guide not in repo). Backup export list in `buildExport` extended with the 2 new tables plus 9 existing tables it omitted (`ppl_*`, `sal_brokerage_payments`, `sal_refunds`, `sal_interest_waivers`, `mkt_spend`, `brands`, `counters`). `docs/proposed/0010_reconcile.sql` removed (superseded by 0013).

## WP-4 status
Code complete and tested locally (all 8 suites pass). Migration 0014 NOT applied to staging/production yet. Export/backup is now split into 3 parts (done in WP-5).

## WP-5 status
Code complete, tested locally (all 9 suites pass). Migration 0015 NOT applied to staging/production. Contractors module is OFF by default (setting con.enabled). Staging has no URL now (workers.dev off).
Decisions taken by default: D4 both bases, retention per work order, contractor-supplied materials not tracked; PM approval limit default Rs 5,00,000 (setting). contractors table is standalone (vendor_id optional) instead of raw SQL on pro_vendors.

## WP-6 status
Code complete, all 10 suites + browser walkthroughs pass locally. Migration 0016 applied to the STAGING database only; NOT applied to production. Note: public/pages2.js overrides newDpr/loadSite from pages.js, so edit the DPR form there.

## WP-7 status
Code complete; all 11 suites and 3 browser walkthroughs pass locally. Migration 0017 applied to STAGING database only, not production. Known limit found: lists that filter by project use one SQL variable per project, so more than 100 visible projects would fail (task suggested separately).

## WP-8/9/10 status
Code complete; 14 API suites and 4 browser walkthroughs pass locally. Migrations 0018-0020 NOT applied to staging or production.

## Professionals, contracts, AI status
Code complete; 16 API suites and 5 browser walkthroughs pass locally. Migrations 0018-0022 NOT applied to production. AI never run against the real Cloudflare model (mock only).

## WP-11 to 14 status
Code complete; 17 API suites and 6 browser walkthroughs pass locally. Migrations 0018-0023 NOT applied to production. Rates for GST, stamp duty and registration are not built in: they come from Settings (tax.*) or are typed per cost sheet.

## WP-15 and WP-19 status
Code complete; tests pass locally. Migrations 0024-0025 NOT applied to production.

## Profile, engagement, charts, feasibility status (0026)
Code complete; 19 API suites and 7 browser walkthroughs pass locally. Migrations 0024-0026 NOT applied to production. Work report = 3 queries plus one batch of 13 counts plus 1 (17 statements, under the 50 cap); quote and team = 1-2 queries. Display pictures are stored as small blobs (max about 400 KB) and never public.

## WP-16 status
Code complete; 20 API suites and 8 browser walkthroughs pass locally. Migration 0027 NOT applied to production. Measured: one process request = 20-50 D1 statements (about 10 fixed + 6 per letter, +4 per letter the first time its Demand No is issued), so 3 letters per request; 4 reached 50. Real SMTP/Brevo sending in bulk has not been run against the live provider (mock only).

## WP-1 to WP-3 status
Code complete; 21 API suites and 9 browser walkthroughs pass locally. Migration 0028 NOT applied to production. The member-document checklist is intentionally empty (waiting for Dhaval's list). Legal majority and transit-rent rules are settings/notes, not built in. Sweep adds 6 statements to the hourly run.

## Plan reassessment (all remaining work fits inside WP-1 to WP-25; no WP-26 or later)
Done in production: WP-1 to WP-16 and WP-19, plus AI assistant, professional/vendor contracts, profile/engagement/charts/feasibility. WP-18 built (PR pending).
Remaining, in this order, with the extra items folded in:
- WP-22 Drawing acknowledgement.
- WP-17 Tally export (Phase 12 CSV/ZIP parity check folded in; needs Dhaval's sample file, otherwise built and marked UNTESTED).
- WP-24 Lead capture form (Part 1 build; Part 2 email parsing stops for Dhaval's go-ahead).
- WP-25 Buyer statement snapshot through the existing share link (live page only with approval).
- WP-20 Dashboard extras and reports (guide Phase 12 baseline; adds redevelopment, bank, bulk letters, work-report and feasibility lines).
- WP-21 Offline queues and Hindi/Marathi (new screens including profile, team, demand letters, redevelopment consent taps).
- WP-23 Hardening and Phase 13 (also: D1 100-variable limit above 100 projects, measured CPU/queries for every new route, real email and real AI trial, restore drill including all new tables).

## WP-22 status
Code complete; 23 API suites and 11 browser walkthroughs pass locally. Migration 0030 NOT applied to production. Sweep adds 2 statements to the hourly run. WP-18 is live.

## WP-17 status
Code complete; 24 API suites and 12 browser walkthroughs pass locally. Migration 0031 NOT applied to production. WP-22 is live. FORMAT UNTESTED against a real Tally: Dhaval's accountant must import a one-day sample into a test company before real use. Each vouchers request is about 6 database statements (50 vouchers per page).

## Design refresh status
Code complete; 24 API suites and 13 browser walkthroughs pass locally. No migration. Delete is Owner-only everywhere. Install is a web app install (no app-store account, no paid service). The Tally package (PR 16) and this refresh are on the same branch.

## WP-24 (part 1) and WP-25 status
Code complete; 26 API suites and 14 browser walkthroughs pass locally. No new migration. WP-24 part 2 (portal email parsing) and a live buyer-statement page are intentionally NOT built: each needs Dhaval's decision. The enquiry form stays off until Turnstile keys are set. Tally export (WP-17) is live (PR 16 merged by Dhaval).

## WP-20 status
Code complete; 27 API suites and 15 browser walkthroughs pass locally. Migration 0032 NOT applied to production. Measured: /api/dashboard/extras = 14 database statements (plus session and settings reads), well under the 40 target; no snapshot is needed for the other lines. Turnstile keys are set in production, so the enquiry form is switched on. Remaining: WP-21 (offline and Hindi/Marathi), WP-23 (hardening).

## WP-21 (offline) status
Hindi/Marathi dropped by Dhaval; offline mode built and walked through in a browser with the network switched off (17 checks). No migration. Remaining before the WP-25 stop: WP-23 (hardening and final checks). PR 19 (WP-20) is still waiting for CI approval and merge.

## WP-23 status
Hardening checks pass (docs/HARDENING.md). NOT deployed beyond what Dhaval has already merged: the WP-23 fixes are in the next PR. Real-world trials still open: real email provider (bulk letters), real Cloudflare AI model, Tally import with the accountant, and Worker CPU time (read from the Cloudflare dashboard after deploy). WP-25 is the stop point: no work beyond it unless Dhaval says so.

## Brand kit
Nirman brand kit applied (docs/BRAND.md). No migration. Product name on screen is now "Nirman" (kit spelling); revert is one string per page if Dhaval prefers "NirmaanCRM".

## Owner's 16 changes (migration 0033)
Code complete on branch claude/clever-franklin-rjqgdp: 29 API suites (new: projectplus, 63 checks) and the new phone walkthrough (17 checks) pass locally. Migration 0033 NOT applied to production yet (applied by the deploy workflow after merge). Busiest new routes: stores/receive 28 statements (notification fan-out, capped at 20 people), approval steps 14, project quick view 13, tasks 8; all under 50. Officer titles for the approval drop-downs could not be checked against the BMC website (site unavailable to the research agent): they are an editable setting with a "check with your architect" note. PDFs on Android open in the phone's PDF viewer (Chrome on Android cannot show a PDF inside a page without an extra library).

## Controls package (migration 0034, audit priorities 1 and 2)
Code complete: 30 API suites (new: controls, 59 checks) and phone walkthroughs (new: controls, 12 checks) pass locally on a clean database. Not deployed. Not built yet (waiting for Dhaval): RERA withdrawal certificates (A13, answer 4 pending), BOQ items (B2), debit notes and material reconciliation (A9), pour cards / cube register / NCR (B3), safety checks (B4), baseline/hold dates (B5), drawing links (B6), redevelopment vacating/PAAA (B7), structured DPR and other field items (D). Existing production data: approvals already marked approved keep working; projects with bookings but no MahaRERA number will refuse NEW bookings until the number is entered; old OC/CC approvals have no letter date, so retention release and CC-floor checks need the letter details entered once.

## RERA withdrawal certificates (migration 0035)
Built after Dhaval's answer (architect, engineer and CA certificates before any withdrawal). 30 API suites pass on a clean database (rera_visits rewritten for the new rule, 52 checks) and a phone walkthrough (4 checks). Not deployed until Dhaval approves the PR.

## Quality and daily report (migration 0036, audit priority 3)
31 API suites pass on a clean database (new: quality, 34 checks) and a phone walkthrough (7 checks). Not deployed until Dhaval approves the PR. Still open from the audit: safety checks (B4), BOQ items (B2), debit notes and material reconciliation (A9), baseline/hold dates (B5), drawing links (B6), redevelopment vacating/PAAA (B7), WhatsApp share, voice notes, high-contrast mode, wing hold (D).

## WhatsApp, high contrast, safety (migration 0037)
31 API suites pass on a clean database (quality suite now 38 checks with safety) and a phone walkthrough (7 checks). Not deployed until Dhaval approves the PR.

## Rest of the audit (migration 0038)
All audit items are now built. 32 API suites pass on a clean database (new: remaining, 47 checks) and a phone walkthrough (5 checks). Not deployed until Dhaval approves the PR. Recording itself needs a real phone (the browser asks for the microphone once).

## Drawing files
No migration (drw_revisions.document_id already existed). 33 API suites pass (new: drawing_files, 14 checks) and a phone walkthrough (4 checks). In the same PR as the rest of the audit.

## Business Development, project life cycle, grouped settings (migration 0039)
34 API suites pass on a clean database (new: bd, 45 checks) and a phone walkthrough (11 checks). Busiest new route: open as project, 16 statements; project life cycle 12; hourly sweep 39 of 50. Not deployed until Dhaval approves the PR.

## Module 1 gaps, step 1 (migration 0040)
Code complete on branch claude/compassionate-knuth-rll4qm; migration 0040 NOT applied to staging or production. New suite m1_step1 (20 checks) passes; redevelopment, projectplus, sales2, sales3, reports, dash, controls, audit, remaining, bd, security, features and units pass. phase2 has 5 failing checks that fail the same way on the unchanged code (interest receipts / statement / erased record): not caused by this change, not fixed here. Added to the hourly sweep: 1 statement (the OC stop), so the redevelopment part is 7 statements; busiest sweep measured 32 of 50 statements (daily digest). No new table, so the backup/export list is unchanged. Steps 2 and 3 of Module 1 (photo vacating proof, Director PIN, PAN + masked Aadhaar, demolition gate; bill gate check, bank file, QR board, WhatsApp summary) are not started.

## Module 1 gaps, step 2 (migration 0041)
Code complete on branch claude/compassionate-knuth-rll4qm; migrations 0040 and 0041 NOT applied to staging or production. New suite m1_step2 (53 checks) passes; the whole CI list passes on a clean local database. Existing tests were updated for the new rules (vacating needs a photo and location, or the Owner's written reason; changing a set rent needs the PIN). Measured: 08:00 digest = 23 statements regardless of project count (was 5 per project, so it passed 50 at about 9 projects; fixed); busiest new routes: work-order approve 11, member add 10, site proof save 9. Free-plan note: the PIN check uses the same PBKDF2 as login (about the cost of one login) and only runs on a rent change that is already set. Not built (needs Dhaval): offline queue for the vacating form (a site engineer has no Redevelopment access today; only Owner and PM can record vacating), a PIN reset if the Owner forgets it (today: set a new one with the login password). Step 3 not started.

## Module 1 gaps, step 3 (migration 0042)
Code complete on branch claude/compassionate-knuth-rll4qm; migrations 0040, 0041 and 0042 NOT applied to staging or production. New suite m1_step3 (49 checks); the whole CI list passes on a clean local database; phone-size browser check of the Site board and the rent tab passed with no page errors. Measured statements (including login and permission reads): make bank file 10, mark paid 8, cancel 7, readiness 7, inspection board 6, consultant summary 6, bank details 6; the bank file also decrypts one account number per member in the Worker (cap 80 members per file). 08:00 run unchanged. NOT independently verified: the QR code. It passed my own checks (capacity for versions 1 to 10 against the standard, finder and timing patterns, format bits) but no independent QR reader could be installed in the build sandbox, so a phone scan is the first thing to do on staging. The bank file is a generic CSV: layouts differ by bank. Not built: the owner override for an indent above the CC floor in the phone form (it works through the API; the RA bill form has it), the 'Aviation / tree / MoEF / CFO' extra checklist items, quarterly MahaRERA filing alerts.

## Menu by module, Module 5 screens (migration 0043)
Branch claude/compassionate-knuth-rll4qm, NOT merged (waiting for Dhaval's approval). Menu regrouped by module in public/pages31.js (a final wrapper over earlier menus; pages32.js adds the Possession and Snags screens). Verified for all 8 roles: nothing lost, nothing repeated, each screen under its module; 46 owner screens open without errors. Site page keeps its own snag list.

## Welcome page and project chooser (step 1, front-end only)
Branch claude/compassionate-knuth-rll4qm, NOT merged (waiting for Dhaval's approval). public/pages33.js (loaded last) adds the Welcome page, project home, company menu and project menu, project chip in the top bar. Browser-checked as owner, site engineer, sales and HR (see CHANGELOG). Decisions from Dhaval: (1) everyone except the Owner sees only assigned projects, (2) a redevelopment project starts after the 79A process is completed and the society gives the preferred-developer / appointment letter; a land project starts when the land is bought, (3) the Owner's Welcome page shows company-wide figures, (4) a project shows only the modules that apply to it. Not built yet: (1), (2), (3) figures on Welcome, (4) stage rules.

## Projects by role and stage, step 2 (migration 0056)
Branch claude/project-thread-levg5t. Builds decisions (1), (2) and (4) from step 1: assigned projects only (except the Owner), the project check on every route that names a project, the start rule (appointment letter after 79A / sale deed / registered DA for JV), modules locked until the start, redevelopment screens only on redevelopment projects. Not built: (3) company-wide figures on the Owner's Welcome page. CI runs the older suites with the two rules switched off (see ci.yml); tests/projstart.mjs checks them switched on. After deploy the Owner must add each person to their projects in Users & access, or they will see no project; the Welcome page lists who is on none.

## Browser check of per sq ft (PR #39) and Owner-only Delete (PR #43), front-end fixes only
Branch claude/project-thread-h94loi. Checked on a local Worker (wrangler dev, fresh local DB) as the Owner in a 390px browser, not on crm.ssavai.com (no test-account password available to Claude). 28 + 10 checks pass. Fixed: switch and Project area save redraw the current screen instead of reloading to home; corpus list follows the switch; loadSales/loadContractors stop quietly when their screen is closed. Seen, not fixed (older, outside these PRs): the Budget screen opens on the first project in its own list, not the project picked in the top bar.

## Apple-style redesign and simpler navigation (Dec 2026, front-end only)
Branch claude/project-thread-py397o. `public/flow.js` sorts the menu that `sidebarItems()` returns into areas (AREAS) and draws the side bar, phone tabs, area pages, the "New" sheet and the switch above a screen; `public/flow.css` is the look. Who may open what did not change. A new screen needs one line in AREAS (checked by `tests/flow.mjs`) and a photo in pages46.js; `oneproject.js` stays the last script. No migration, no new route, no new query, so there is no Worker CPU or D1 count to report.
