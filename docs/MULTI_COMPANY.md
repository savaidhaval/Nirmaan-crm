# One CRM, many companies (multi-company phases 1-6)

NirmaanCRM can serve many real estate companies from one Worker and one copy of the code. **Every company has its own
D1 database**, chosen from the web address the person opens. One company's people, projects, buyers and money records
live in a different database from every other company's, so a missed filter in a query can never show one company's data
to another.

## How it works
- `TENANTS` in `wrangler.toml` `[vars]` is the company directory (JSON). Each entry: `slug`, `name`, `hosts` (web addresses;
  the first is the company's public address), `db` (its D1 binding), `status` (`active` or `suspended`), `primary` (the
  original company, exactly one), `owner_email` (first Owner, for companies other than the primary).
- `src/core/tenants.js` reads the address of each request, finds the company and hands every route an `env` whose `DB`,
  `EXTERNAL_URL` and keys belong to that company only. Nothing below the entry point changed: routes still use `env.DB`.
- An address that matches no company is redirected to the primary company (as before). `localhost` opens the primary company.
- A **suspended** company cannot sign in or use any API ("This company account is paused"), and its nightly jobs stop.
  Its data is kept untouched.
- **Keys.** The primary company keeps the Worker secrets exactly as they were, so nothing already encrypted changes. Every
  other company gets its own encryption and signing keys: its own secret `APP_KEY_<SLUG>` / `SESSION_SECRET_<SLUG>` if set,
  otherwise a key derived from the Worker key and its slug.
- **First Owner.** Other companies never inherit the original Owner's login or the lead-webhook secret. Their first Owner is
  `owner_email` with the one-time password in the secret `OWNER_PASSWORD_<SLUG>` (they must change it at first sign-in);
  their webhook secret is `WEBHOOK_SECRET_<SLUG>` (lead webhooks stay off until it is set).
- **Sessions** are stored in each company's database and the cookie is tied to one address, so a session from one company
  is refused by every other.
- **Nightly and hourly jobs** run once per active company, one after another, each on its own database (still the same 5 cron
  triggers in total).
- **Database updates (migrations).** The deploy workflow applies every migration to every production database listed in
  `wrangler.toml` (`scripts/tenant-dbs.mjs` lists them).

With `TENANTS` unset the CRM runs as one company exactly as before (staging uses this).

## Adding a company (phase 2)
Needs the Workers Paid plan first. The free plan allows 10 databases per account, 50 database statements per cron run
(shared by every company in that run) and 100,000 requests a day for all companies together.

**Adding a company from the CRM** (Dec 2026). Sign in to the main company as the main Owner, open **Admin > Companies**,
press **+ Add a company** (or **Add this company** on a trial request), fill in the name, city and Owner's email, tick
"Cloudflare is on Workers Paid", press Add company. The short name and address (`<shortname>.ssavai.com`) fill themselves
in when left empty. The CRM asks GitHub to run `.github/workflows/add-company.yml`, which:
1. creates the company's database (`nirmaan-db-<slug>`) and adds it to `wrangler.toml` with `scripts/new-company.mjs`
   (company list entry, web address, database binding) on a pull request `add-company/<slug>`;
2. runs the usual checks on that pull request, merges it when they pass and runs Deploy, which applies every migration
   to the new database and publishes the address. About 15 minutes;
3. the Companies screen shows "Being added", then "Live" once the company is in the list (it checks every minute while
   open). Press **Add first Owner** on the new company and give the one-time password to that Owner.
If the checks fail, the request shows "Could not finish" with a link, and the pull request stays open for a person.

One-time setup, the GitHub key (`GITHUB_DISPATCH_TOKEN`, a Worker secret; the CRM never shows or logs it):
1. GitHub > your photo > Settings > Developer settings > Personal access tokens > **Fine-grained tokens** > Generate new
   token. Name "NirmaanCRM add company", expiry 1 year, Repository access: Only select repositories > Nirmaan-crm,
   Permissions > Repository permissions > **Actions: Read and write**. Generate and copy it.
2. Cloudflare dashboard > Workers & Pages > **nirmaan-crm** > Settings > Variables and Secrets > Add: type **Secret**,
   name `GITHUB_DISPATCH_TOKEN`, paste the key, Deploy. Renew it before it expires (the screen says when GitHub refuses it).

The workflow can still be run by hand: GitHub > Actions > **Add a company** > Run workflow, same form.

By hand: `node scripts/new-company.mjs --slug abc --name "ABC Builders" --host abc.ssavai.com --email owner@abc.in --city Pune --db-id <id>`
edits `wrangler.toml` the same way (`--check` only validates).

## Companies screen (Admin > Companies)
Only the main Owner of the primary company sees it (role Owner, primary Owner, signed in on the primary company's address).
- One card per company: address, city, users, owners, projects, last sign-in, last nightly backup, paused or active.
- **Pause / Resume**: a paused company cannot sign in or use the API and its scheduled jobs stop; its data is kept. Takes
  effect within a minute (settings cached 60 s per Worker). The primary company cannot be paused. A company marked
  `suspended` in `wrangler.toml` stays paused whatever the screen says.
- **Limits & note**: most active users and most projects (blank = no limit). Adding a user, approving a signup or
  creating a project past the limit is refused with a plain message. Limits never apply to the primary company.
- **Add first Owner**: for a company with no active Owner; shows a one-time password once.
- Settings are stored in `platform_companies` in the primary company's database (migration 0065). Every change is
  audited (`platform_update`, `platform_owner`).

## Company name and city
Each `TENANTS` entry may carry `city` (for example `"Mumbai"`). New projects default to that city, AI answers say
"in <city>", and the sign-in page shows the company's name and city (`GET /api/public/company`, public, no database query).
Terms, privacy and the cheat sheet no longer name S&T or a fixed address. Mumbai-specific content that is real
regional law (approvals checklist, agreement template, metro cess) stays as it is for now.

## One project at a time (Dec 2026)
After signing in, everyone first sees the project list (Choose your project). Inside a project every screen reads only
that project: `public/ui.js` adds `?project_id=N` to every read except company-wide ones (sign-in, settings, people,
email, the person's own notifications, the Companies panel), and the server narrows every list to it
(`permissions.visibleProjectIds`). Project drop-downs inside a project hold only that project. The dashboard, tasks,
approvals inbox and insights now sit at the top of each project's menu instead of adding up all projects; the AI
button appears once a project is open. The company library outside a project shows only files that belong to no
project (`GET /api/documents?company=1`). Notifications stay one personal inbox. Check: `tests/oneproject.mjs`.

## Project picker (phase 3)
After signing in, everyone lands on the Welcome page: My work, then **Choose your project** with one card per project they
are on (figures: units sold, overdue dues, last site report), last-opened first, with a search box above 6 projects.
Someone on a single project goes straight into it. Inside a project, the chip at the top switches project in two taps.

## Each company's Drive, email and backups (phase 4)
- **Drive**: the company's Owner opens Storage and presses Connect Google Drive, signing in with the company's own Google
  account. Files and nightly backups go to a NirmaanCRM folder in that account. Google sends the sign-in back to the main
  address with the company's slug at the start of the state; the Worker answers it from that company's database. Only
  `https://crm.ssavai.com/api/storage/google/callback` needs to be in the Google OAuth client. While the Google app is in
  Testing, add each company Owner's Gmail under Test users (or publish the app).
- **Email**: until a company fills in Email settings, its mail goes through the main company's sender under its own
  name. Switch off per company in Admin > Companies > Limits and email. The company never sees the main sender's details.
- **Backups**: the nightly backup runs for each active company into that company's own Drive. Without a connected
  Drive it fails and tells that company's Owner; the Companies screen shows each company's last backup.

## Plans and trials (phase 5, no billing)
- Admin > Companies > Plan & limits: plan name and trial end date per company. Labels only: nothing is charged or switched
  off when a trial ends; the operator pauses the company by hand if needed.
- `/trial.html` ("Try NirmaanCRM") is a public request form, only on the main address and only when Turnstile keys are
  set (TURNSTILE_SITE_KEY and TURNSTILE_SECRET, same as the enquiry form). A request appears under Trial requests on
  the Companies screen and is emailed to the main Owner. Adding the company is still the add-a-company workflow.
- Draft terms: `docs/legal/SUBSCRIPTION_TERMS_DRAFT.md` and `docs/legal/DATA_PROCESSING_AGREEMENT_DRAFT.md`. Have an
  advocate check them before any company signs.

## Not yet
Billing (invoices or online payment) when Dhaval decides.

## Tests
- `tests/tenants_unit.mjs`: directory checks, address lookup, keys and Owner login per company (no Worker needed).
- `tests/tenants.mjs` against `tests/tenants/wrangler.toml` (three companies, three local databases): addresses, suspended
  company, logins and sessions do not cross over, same project code allowed in two companies, lists show only own data,
  nightly jobs run per active company. Both run in CI (job `tenants`).
- `tests/new_company_unit.mjs`: the add-a-company script edits `wrangler.toml` correctly and refuses bad input.
- `tests/platform.mjs` (run once on fresh test databases, after `tests/tenants.mjs`): Companies screen access, pause and
  resume, limits on users and projects, first Owner, company name and city.
- `tests/isolation.mjs` (phase 6, after `tests/platform.mjs`): data made in one company never shows in another's lists,
  search, record addresses, changes or export; sign-ins never cross.
- Restore drill per company: `HOST=beta.test OWNER_EMAIL=... OWNER_PASSWORD=... FORBID="text of another company"
  node scripts/restore-drill.mjs http://localhost:8788` restores that company's backup into an empty database, compares
  every table and fails if another company's text is inside. On production, run the drill for a company before trusting
  its backups (docs/RESTORE.md).
