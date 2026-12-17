-- Multi-company phase 5 (no billing, Dhaval's choice 2026-12-17): a plan name and trial end date per company,
-- and requests for a trial sent from the public "Request a trial" page. Both live in the primary company's database.
ALTER TABLE platform_companies ADD COLUMN plan TEXT;
ALTER TABLE platform_companies ADD COLUMN trial_ends_on TEXT;
CREATE TABLE platform_trial_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  company_name TEXT NOT NULL,
  contact_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT NOT NULL,
  city TEXT,
  project_count INTEGER,
  message TEXT,
  consent_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',   -- new | contacted | added | declined
  handled_by INTEGER,
  handled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_trial_requests_status ON platform_trial_requests (status, created_at);
