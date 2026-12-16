-- 0065: the operator's control panel (multi-company phase 2). Lives in the primary company's database only.
-- One row per company that the operator has paused or limited. No row = the company runs as wrangler.toml TENANTS says.
CREATE TABLE IF NOT EXISTS platform_companies (
  slug TEXT PRIMARY KEY,          -- the company's slug in TENANTS
  status TEXT,                    -- 'suspended' pauses the company; 'active' or NULL = not paused by the panel
  max_users INTEGER,              -- most active users the company may have; NULL = no limit
  max_projects INTEGER,           -- most projects (not deleted) the company may have; NULL = no limit
  note TEXT,                      -- the operator's own note (plan name, renewal date ...)
  updated_by INTEGER,
  updated_at TEXT
);
