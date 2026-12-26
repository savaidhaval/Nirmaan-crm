# Production readiness (Dhaval's checklist, December 2026)

One section at a time, each in its own pull request. The tag says which Claude model suits that section.

| Section | Model | State |
|---|---|---|
| 1. Performance and speed | [Sonnet] | Built, migration 0070 |
| 2. UI/UX and accessibility | [Sonnet] | Next |
| 3. Security | [Opus] | Waiting |
| 4. Scalability | [Opus] | Waiting |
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
