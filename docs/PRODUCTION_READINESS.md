# Production readiness (Dhaval's checklist, December 2026)

One section at a time, each in its own pull request. The tag says which Claude model suits that section.

| Section | Model | State |
|---|---|---|
| 1. Performance and speed | [Sonnet] | Built, migration 0070 |
| 2. UI/UX and accessibility | [Sonnet] | Built, no database change |
| 3. Security | [Opus] | Built, migration 0071 |
| 4. Scalability | [Opus] | Next |
| 5. Reliability | [Sonnet] | Waiting |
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
