# Production readiness (Dhaval's checklist, December 2026)

One section at a time, each in its own pull request. The tag says which Claude model suits that section.

| Section | Model | State |
|---|---|---|
| 1. Performance and speed | [Sonnet] | Built, migration 0070 |
| 2. UI/UX and accessibility | [Sonnet] | Built, no database change |
| 3. Security | [Opus] | Built, migration 0071 |
| 4. Scalability | [Opus] | Built, no database change |
| 5. Reliability | [Sonnet] | Built, migration 0072 |
| Small wording and format edits in any section | [Haiku] | As needed |

## 1. Performance and speed

| Checklist item | What was missing or weak | What was done |
|---|---|---|
| Caching | Every screen downloaded the same lists again. API answers had no cache rules. The settings screen asked the database once per setting. The app shell waited for the network before opening. | Fingerprints (ETag) and "unchanged" replies; answers reused for 3 seconds in the open tab and cleared by every save; settings remembered 15 seconds per company (never passwords or keys); shell opens from the phone's copy; fonts and photos kept by the browser. |
| Parallel calls | Sales loaded in four waves, the society screen in four steps, reports asked the database one question at a time. | Screens ask for their lists together (`public/speed.js`); reports ask their questions in one trip (`readTogether`). |
| Long lists | Every card was drawn at once. | 40 at a time as you scroll, from 60 cards up. The cards stay in the page, so buttons and "jump to" keep working. |
| Double sends | Buttons stayed live while saving. A retry on a weak signal could save twice. | Busy buttons, one request per press, and an idempotency key checked by the server (migration 0070). |

Measured on one computer with 25 ms added to each database trip and 80 ms to each network trip, same data, old code against new:

| | Before | After |
|---|---|---|
| 40 Owner screens, waiting time | 10.7 s | 5.8 s |
| 40 Owner screens, requests | 135 | 81 |
| 152 read routes, total server time | 18.7 s | 12.0 s |
| GET /api/dashboard | 392 ms, 14 statements | 86 ms, 13 statements |
| GET /api/settings | 509 ms, 18 statements | 57 ms, 2 statements |
| GET /api/reports/project-financials | 284 ms | 86 ms |
| GET /api/reports/cashflow | 224 ms | 86 ms |
| 1,000 cards, phone slowed 4 times | about 1,360 ms | about 290 ms |

Busiest request in the full test run: under the 50-statement cap. Extra Worker CPU for the fingerprint: about 0.15 ms for a 72 KB list. A save on a covered route costs 2 more statements. True CPU on Cloudflare shows only after publishing: Cloudflare dashboard, Workers, nirmaan-crm, Metrics.

## 2. UI/UX and accessibility

| Checklist item | What was missing or weak | What was done |
|---|---|---|
| Retry on error | About 110 places showed an error with no way forward. | One layer (`public/access.js`) adds Try again to every failed load, only where a second try can help (no signal, busy, server fault). |
| Click feedback | Buttons moved when pressed, but saves gave no sign. | Busy buttons came with section 1; tappable cards now react too. |
| Design tokens | Five style sheets each set their own colours. | `public/tokens.css` is the only place. |
| Contrast | Bottom tabs 3.1:1, bell count 3.5:1, red text on grey 3.9:1, box edges nearly invisible. | All text at least 4.5:1, box edges and focus ring at least 3:1. Sunlight mode is unchanged. |
| Keyboard | Dialogs had no role and let the focus out; some cards could not be reached; rings were faint. | Focus trap, Escape, Enter on cards, one ring, labels, skip link. |
| Reduced motion | Already respected. | Kept; Back and Try again jump without animation. |
| Scroll on Back | Back left the CRM. | Back returns to the screen and the place on it. |

Automated check (axe-core 4, WCAG 2.1 A and AA, 42 Owner screens on a phone size): 208 problems before, 0 after. An automated check finds only part of what a person with a screen reader would; it does not replace trying one.

## 3. Security

| Checklist item | What was missing or weak | What was done |
|---|---|---|
| CSRF | Cookie was SameSite=Lax, but signing in and out did not check that the call came from the CRM. | One gate for every change under /api (`src/core/shield.js`): the CRM's own header, and the browser's own word that the call is from the same address. Another company's address under the same domain is refused too. The cookie is now `__Host-`, so no other address can plant or read it. |
| Strict CSP | Scripts were already limited to the CRM's own files. Answers from the Worker had no protections at all. | No plug-ins, everything upgraded to https, camera, microphone and location limited to the CRM; Worker answers carry their own strict rules. |
| Input checks | Amounts inside rows were not checked; hidden characters were kept. A body without a stated size skipped the 1 MB limit. | Figures inside rows are checked and the line is named; control and text-reversing characters are removed; the limit holds either way. |
| Token rotation | One cookie for 30 days. Changing the password left other devices signed in. | A new cookie every day; the old one stops working when the new one is first used (requests already on their way get 20 seconds). An old cookie seen again ends the session and is noted in the audit log. A password change signs out every other device. |
| Uploads | The type and first bytes were checked, but after the file had gone to Google Drive. Any zip passed as Word or Excel. | Checked before the file goes anywhere: name, type, contents, size (`src/core/filecheck.js`). Programs, web pages, plain zips and Office files with macros are refused. |
| Reset links | Already single use, 30 minutes, stored as a hash. | Kept. Changing the password also cancels any open link. |
| HTTPS and HSTS | http://crm.ssavai.com showed the sign-in page without https on a first visit (checked 26 Dec 2026). HSTS only on page files. | Pages and API calls on http are sent to https. HSTS on every answer. |
| Sign-in fault | Two people on one network signing in at the same moment: one was refused with a database message. | The counter is one statement. Tested with 36 at once. |

Found on the way: the pages behind shared-file links (/s/) and reception check-in links (/c/) asked for their script at a wrong address, so their buttons did nothing on the live site. Fixed, with a test for all four kinds of customer link.

Also: an unknown email, a wrong password and a switched-off account give the same answer in about the same time; code tries (email code, two-step) are counted before the code is checked.

**Left as it is, with the reason**
- `style-src 'unsafe-inline'`: the screens set sizes and colours inside the page in several hundred places. This allows styles only, never scripts. Removing it means rewriting those screens.
- `SameSite=Lax`, not Strict: Google sends the Owner back to the CRM when Drive is connected, and Strict would lose the sign-in on that trip.
- No virus scanner: Cloudflare's free plan has none and a scanning service costs money. Files are never run by the CRM and are opened only as downloads, pictures or PDFs.

Cost: normal requests ask the database nothing extra. Opening the CRM once a day costs 1 more statement, and the first request with the new cookie 2 more. Each limit check (sign-in, public forms) went from 3 statements to 1.

## 4. Scalability

| Checklist item | What was missing or weak | What was done |
|---|---|---|
| Stateless, auto-scaling | Already so: Cloudflare starts more copies of the CRM by itself, and nothing a person enters is held in a copy. | Kept. What a copy remembers is only for speed and may be lost at any time: settings (15 seconds), two-step rules (1 minute), request counters (1 minute). |
| Read and write copies of the database | Every read and write went to one database. | Lists and reports can be read from a copy; every save, sign-in and setting uses the main database; after a save a person always sees their own entry (`src/core/readcopies.js`). **Built, tested, switched off.** The main database is already in Asia and holds 2 MB, so copies would gain nothing today. When and how to switch on: `docs/OPERATIONS.md`. |
| Retries with backoff and jitter | Google Drive calls waited a fixed 2, 4 and 8 seconds and could wait without limit; file moves, uploads and downloads were not retried. Screens did not retry at all. Phones with waiting entries all sent every 45 seconds. | One polite retry for all outside calls (`src/core/retry.js`): the wait doubles, is partly random, and has a limit. A call is repeated only when that cannot do the work twice. Screens retry a busy answer twice by themselves. Phones wait longer each time, up to 10 minutes. Failed emails are tried again after about 1 hour, then about 3. |
| File storage | Already outside the server: Google Drive. Only small logos and profile photos are in the database. | Kept. Cloudflare R2 would do the same job but asks for a card, so it is an option, not a step. |
| Table partitioning | SQLite, the database behind Cloudflare D1, has no partitions. Used-up rows of four tables were never removed. | Nightly clean-up of used-up rows (`src/core/growth.js`), a warning to the Owner at 80% and 90% of the space, and a written yearly plan for old records in `docs/OPERATIONS.md`. |
| Backpressure | Only sign-in and public forms had limits. Ten exports together made every screen wait. A busy database showed "Something went wrong". | One browser may make 600 calls a minute, one network 3,000. Big reports take turns, four at a time. A busy or full database is explained in plain words with a time to come back (`src/core/overload.js`). |

Found on the way, all fixed:
- **Site photos could be lost.** When the server was busy or had a fault while a waiting photo was being sent, the phone threw the photo away. Now it is kept until the server takes it, or refuses it for a stated reason.
- **An entry could be lost.** One saved on the phone while others were being sent was wiped from the waiting list.
- **Two purchase orders saved at the same moment got the same number.** Now each gets its own.
- A purchase order with more than about 40 lines passed the 50-statement limit and was saved without some lines. All lines are now one statement.
- The lead reminder asked the database twice per lead per manager so a long list of waiting leads could pass the 50-statement limit. It is now one statement.

Cost per request: no extra database statement for the limits, turns and retries. A purchase order with 70 lines went from more than 80 statements to 9. The nightly run went from 6 separate trips to 1 for the clean-up.

**Limits that remain, so they are not a surprise**
- Free plan: 100,000 requests, 5 million rows read and 100,000 rows written a day for all companies together. Since September 2026 Cloudflare refuses more than that until 5:30 in the morning, India time.
- The hourly and nightly jobs run for all companies in one go and share 50 database trips. That is enough for one company. The paid plan is needed before a second real company starts (also in `docs/MULTI_COMPANY.md`).

## 5. Reliability

| Checklist item | What was missing or weak | What was done |
|---|---|---|
| Graceful shutdown (SIGTERM, SIGINT) | The CRM has no server program to stop: Cloudflare starts and ends each request itself, and a release lets running requests finish. Two things could still be cut off half-way: an email being sent (it stayed "queued" for ever), and the Tally bridge on the office computer. | A cut-off email is found by the next hourly job and sent. The Tally bridge now finishes the voucher in hand and tells the CRM before it stops. The backup already carried on by itself. |
| Error boundaries | A fault in one screen left a blank page. Late faults showed nothing. | `public/guard.js`: a card with Try again and Go to Home; the menu keeps working. Each fault is reported to the Owner without names, numbers or anything typed. |
| Dead letter queue | One failing hourly job stopped all the jobs after it, in silence. Emails given up after 3 tries were only visible in the email log. | Each job runs on its own (`src/core/jobs.js`). What failed waits in `system_faults` until it works again, or until the Owner presses Run again. Emails can be sent again from the same place: Storage, System check. |
| Uptime alerts | `/api/health` said "ok" even with a dead database. Nobody was told. | `/health` checks the database and the jobs: 200 when well, 503 when not. GitHub asks it from outside about every 3.5 hours (the schedule says 15 minutes, but GitHub starts free schedules late) and emails the owner after three failures in a row (`.github/workflows/uptime.yml`). |
| Versioned migrations | Already numbered files, applied once each. A release had no restore point and no check afterwards. | A restore point is noted before every release, a check of the live CRM follows it, and CI refuses a migration that drops, renames, or edits an old file. |
| Load test | None. | `scripts/load/k6.js` (k6): 5, 30 or 120 people, with pass marks. It refuses the live site. |

**Left as it is, with the reason**
- The restore point uses Cloudflare Time Travel, not a downloaded copy: the code repository is public, and a copy of the database must never be stored there. The free plan keeps restore points for 7 days; the nightly backup covers older days.
- Cloudflare's robot protection refuses GitHub's machines (found on the first release). The outside check then asks the database directly through Cloudflare and looks at the last hourly run. It still sees a dead database, stopped jobs, and a site that gives no answer or an error page of its own, but not a fault that only visitors of the pages would meet.
- GitHub may run a scheduled check some minutes late, and switches schedules off in a repository with no changes for 60 days (it sends an email first).
- If all hourly jobs are stopped by the 50-statement limit at once, the fault list may not be written either. `/health` then raises the alarm after 3 hours.

**Measured** (on a computer, not on Cloudflare)
- Load test, a working day with 30 people for two minutes, reading and saving leads: 2,581 requests, no failures, 95 of 100 answers within 24 ms.
- Database statements: `/health` 1 (its answer is reused for 30 seconds), System check 4 plus sign-in, each background run 2 more than before (4 when something failed). `/api/export-all` stays at 47 of 50.
