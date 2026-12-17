-- 0068: adding a company from inside the CRM (Dhaval, Dec 2026). The operator fills in Admin > Companies > Add a company;
-- the Worker asks GitHub to run the "Add a company" workflow, which creates the company's database, adds it to
-- wrangler.toml through a checked pull request and deploys. One row per request, in the primary company's database only.
CREATE TABLE IF NOT EXISTS platform_company_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  host TEXT NOT NULL,
  city TEXT,
  owner_email TEXT,
  status TEXT NOT NULL DEFAULT 'sent',          -- sent (GitHub is working on it) | failed | live
  error TEXT,
  requested_by INTEGER,
  created_at TEXT NOT NULL,
  updated_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_platform_company_requests_status ON platform_company_requests (status, created_at);
