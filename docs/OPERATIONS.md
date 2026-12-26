# NirmaanCRM — operations notes

## Daily / weekly
- Morning email (08:00 IST) goes to every active Owner. "Send morning report now" is under More → Email settings.
- 19:00 IST: in-app nudge to Owner/PM for projects with no site report that day.
- Hourly: failed emails retry (max 3 tries). Failures show with a plain reason under Email settings.
- Weekly: More → Audit log; More → Shared links (cancel anything stale).

## Troubleshooting
| Symptom | Fix |
|---|---|
| Blank page after deploy | Hard refresh (service worker is network-first, so a normal reload is usually enough). Open the browser console. |
| "Please choose your own password first" on every call | Normal until the temporary password is changed. |
| Locked out as Owner | Set a new `OWNER_PASSWORD` secret, then clear the owner's `password_hash` in D1 (`UPDATE users SET password_hash=NULL WHERE is_primary_owner=1`) and sign in. |
| Test email fails "refused the username or password" | Gmail/Zoho/Outlook need an app password. |
| Test email fails "Could not connect" | Use host + port 465 with SSL/TLS, or 587 with STARTTLS. Port 25 is blocked. |
| Upload says file too big | Database storage caps files at 1.5 MB. Photos shrink automatically. Use Add link for big PDFs. |

## Secrets (set with `npx wrangler secret put NAME`)
`SESSION_SECRET`, `APP_KEY` (base64, 32 bytes: `openssl rand -base64 32`), `OWNER_EMAIL`, `OWNER_PASSWORD`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
Do not change `APP_KEY` after saving an SMTP password — saved secrets would become unreadable.

## Deploy
```
npm install
npx wrangler d1 migrations apply nirmaan-db --remote
npx wrangler deploy
```
Test on staging first: `npx wrangler deploy --env staging`.


## Website enquiry form (WP-24)
1. In the Cloudflare dashboard open Turnstile and add a widget for crm.ssavai.com (free). Copy the Site key and the Secret key.
2. Set the Secret as a Worker secret named TURNSTILE_SECRET (wrangler secret put TURNSTILE_SECRET) and the Site key as TURNSTILE_SITE_KEY (a plain variable). Never type either into a chat or a file in the repository.
3. Open "Website form" in the Sales group to copy the link or the embed code. Until both values are set the form shows "not switched on" and accepts nothing.
Troubleshooting: "We could not confirm you are a person" means the Turnstile check failed (ad blocker, wrong site key, or a bot). "Too many enquiries" is the per-connection limit (5 an hour).

## Installing the app
NirmaanCRM installs from the browser as a web app: Chrome or Edge (Windows, Mac, Android) show Install; Safari on iPhone/iPad uses Share, Add to Home Screen; Safari 17 on Mac uses File, Add to Dock. There is no app-store listing or download file, so no store account or fee is needed.


## Troubleshooting: modules added in 2026
| What you see | Likely cause | What to do |
|---|---|---|
| Bulk demand letters stop with "daily limit" | `sales.bulk_daily_limit` reached | Raise it in Settings (check your email provider's own daily limit first) or continue tomorrow. |
| Bulk send says "Email is not set up" | SMTP / Brevo not configured | More → Email settings. Failed letters keep a Retry button. |
| Bank import: "date could not be read" | Wrong "Date looks like" choice | Pick the format that matches the first date in the file. |
| Bank line has no suggestion | Amount differs or name not in the narration | Use "Choose a customer", or Ignore and record the receipt by hand. |
| Tally: voucher "held back" | A ledger name is blank or does not balance | Fill the ledger name on the Tally screen; check the record if it says it does not balance. |
| Redevelopment: "not a redevelopment project" | Project type is New build | Projects → edit → Type: Redevelopment. |
| Dashboard budget line looks old | Snapshot refreshes one project per hour | Wait; it catches up within a few hours. |
| Phone shows an orange bar | Offline, or entries waiting | Tap it. "Send now" retries. Red = the server refused an entry: read the reason, then Discard. |
| Website form says "not switched on" | TURNSTILE_SECRET / TURNSTILE_SITE_KEY missing | See "Website enquiry form" above. |
| Bar says "A newer version is ready" | The CRM was updated while it was open | Tap Refresh now. Later is safe too; the new version opens next time. |
| "This entry was already sent and may still be saving" | The same entry was sent twice, seconds apart | Open the list and look for it before entering it again. |
| Install button does nothing on iPhone | iOS has no install prompt | Safari → Share → Add to Home Screen (the dialog shows the steps). |
| A page says "Only the Owner can delete" | Delete is Owner-only | Ask the Owner; money is reversed, not deleted. |
Checks you can run any time (developer): `node scripts/check-tables.mjs` (every table is backed up), `node scripts/restore-drill.mjs` (backup restores into an empty database and every table matches), `node scripts/query-report.mjs dev.log` (busiest requests against the 50-statement cap).

## Many more users (scaling)
Nothing here needs doing today. The database holds about 2 MB of the 500 MB allowed (checked 26 Dec 2026).

**What the CRM does by itself.** Cloudflare starts more copies when more people come. One browser is slowed at 600 calls a minute. Big reports take turns. If people see "The CRM is very busy", look at Cloudflare dashboard, Workers & Pages, nirmaan-crm, Metrics. The limit per browser can be changed with the variable `API_PER_MINUTE` in `wrangler.toml`.

**Read copies of the database.** Worth it when people far from India use the CRM daily, or when Cloudflare dashboard, D1, nirmaan-db, Metrics shows queries waiting in working hours. No extra charge. To switch on, in this order:
1. Cloudflare dashboard, Storage & databases, D1, nirmaan-db, Settings, **Enable Read Replication**.
2. In `wrangler.toml` change `DB_READ_COPIES = "off"` to `"on"` and publish.
To switch off, set it back to `"off"` and publish. It is safe at any time.

**Old records (the plan instead of table partitions).** The Owner gets a message when the database is 80% full, and again at 90%. The tables that grow fastest are `audit_log`, `email_log`, `site_dprs` with its rows, and `sal_activities`. At 80%:
1. Take a full backup (More, Download for Excel, Backup 1, 2 and 3 of 3). Follow `docs/RESTORE.md` once on a test copy.
2. Make a second database, `nirmaan-db-archive-<year>`, and load that export into it. It is a complete, read-only picture of the CRM on that day.
3. Only then remove from the live database the bodies of emails older than two financial years, and the daily site reports of projects completed more than two years ago.
4. Money records, agreements, approvals and the audit log stay in the live database. How long each must be kept: confirm with CA/advocate.
Removing records needs the Owner's written yes each time; no job does it by itself. If the space is needed at once, the paid plan (5 dollars a month) raises the limit to 10 GB.

**File storage.** Files are in Google Drive. If Drive ever becomes too small, a larger Google plan is the simplest step. Cloudflare R2 also works, but it needs a card on file.

## When the alarm goes off
GitHub emails you: an issue "CRM is not answering" was opened. It closes by itself when the CRM is well.
1. Open https://crm.ssavai.com/health on your phone. "ok" means it is over.
2. "database not answering": look at https://www.cloudflarestatus.com. If Cloudflare is fine and the message stays for 10 minutes, the daily free allowance may be used up (it starts again at 5:30 in the morning).
3. "jobs stopped": people can work, but reminders and backups are not running. Cloudflare dashboard, Workers & Pages, nirmaan-crm, Settings, Triggers: five schedules must be listed.
4. It began right after a release: go back to the version before (next part).

Inside the CRM: **Storage, System check** (Owner) shows the last job run, the last backup, faults with **Run again**, and emails with **Send again**.

## Going back to the version before
The screens and the program (safe, takes a minute, no entries are lost): Cloudflare dashboard, Workers & Pages, nirmaan-crm, Deployments, the version before, **Rollback**. Database changes only ever add, so the older version works with the newer database.

The database itself: only when data was damaged, because **everything entered after that moment is lost**. Every release notes its restore point: GitHub, Actions, Deploy, the run, Summary. First take a backup (More, Download for Excel, Backup 1 to 3), then:
```
npx wrangler d1 time-travel restore nirmaan-db --bookmark=<restore point>
```
The free plan keeps restore points for 7 days.

## Load test
Never on the live site: the free allowance is shared with everyone's work. On a copy on your computer:
```
npx wrangler d1 migrations apply nirmaan-db --local
npx wrangler dev --port 8787 --var API_PER_MINUTE:100000
k6 run -e BASE=http://localhost:8787 -e EMAIL=<owner email> -e PASSWORD=<password> scripts/load/k6.js
```
k6 is one free program from https://k6.io. All the pretend people share one sign-in, so the limit per browser is raised for the copy. At the end each pass mark shows a tick or a cross. A computer is not Cloudflare: use it to compare before and after a change, not to promise a number of users.
