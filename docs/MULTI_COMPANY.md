# One CRM, many companies (multi-company phase 1)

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

## Adding a company (manual for now; phase 2 adds a control panel)
Needs the Workers Paid plan first. The free plan allows 10 databases per account, 50 database statements per cron run
(shared by every company in that run) and 100,000 requests a day for all companies together.
1. Create its database: `npx wrangler d1 create nirmaan-db-<slug>` and copy the `database_id` it prints.
2. In `wrangler.toml` add, next to the existing one:
   ```toml
   [[d1_databases]]
   binding = "DB_<SLUG>"
   database_name = "nirmaan-db-<slug>"
   database_id = "<the id>"
   ```
3. Add its address to `routes`: `{ pattern = "<slug>.yourdomain.in", custom_domain = true }`.
4. Add it to `TENANTS`: `{"slug":"<slug>","name":"<Company name>","hosts":["<slug>.yourdomain.in"],"db":"DB_<SLUG>","status":"active","owner_email":"<owner email>"}`.
5. Set its first-login password: `npx wrangler secret put OWNER_PASSWORD_<SLUG>` (and optionally `APP_KEY_<SLUG>`).
6. Merge to main. The deploy applies all migrations to the new database and publishes the Worker. The Owner signs in at
   their address with that password and chooses their own.

To pause a company, set its `status` to `suspended` and deploy. To resume, set it back to `active`.

## Not yet (later phases)
Control panel for creating, pausing and limiting companies (phase 2); removing S&T wording from login, terms and privacy
pages (phase 2); project picker as the home screen (phase 3); each company's own Google Drive, email sender and Google
sign-in addresses (phase 4; each company's address must be added to the Google OAuth client); plans and billing (phase 5).

## Tests
- `tests/tenants_unit.mjs`: directory checks, address lookup, keys and Owner login per company (no Worker needed).
- `tests/tenants.mjs` against `tests/tenants/wrangler.toml` (three companies, three local databases): addresses, suspended
  company, logins and sessions do not cross over, same project code allowed in two companies, lists show only own data,
  nightly jobs run per active company. Both run in CI (job `tenants`).
