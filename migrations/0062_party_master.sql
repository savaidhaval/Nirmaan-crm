-- 0062 (Phase 3G): one party master across vendors, contractors, professionals and brokers.
-- A party is the real-world firm or person. GSTIN and PAN are unique when present, so the same
-- tax identifier cannot be typed onto two different parties. Existing rows are linked to a party
-- here; PAN hashes are filled by the Owner-run "Check and sync" action, because the hash needs APP_KEY.
-- Additive only: every new column is nullable and no existing row is changed or removed.

CREATE TABLE IF NOT EXISTS parties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  gstin_norm TEXT,
  pan_hash TEXT,
  pan_last4 TEXT,
  phone_norm TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  deleted_at TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_gstin ON parties(gstin_norm) WHERE gstin_norm IS NOT NULL AND gstin_norm <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uq_party_pan ON parties(pan_hash) WHERE pan_hash IS NOT NULL AND pan_hash <> '';
CREATE INDEX IF NOT EXISTS idx_party_phone ON parties(phone_norm);
CREATE INDEX IF NOT EXISTS idx_party_name ON parties(lower(name));

-- The four sources point at their party. vendor_id is the extra link a contractor, professional
-- or broker uses when the same party is also an approved vendor for purchase orders.
ALTER TABLE pro_vendors ADD COLUMN party_id INTEGER;
ALTER TABLE con_contractors ADD COLUMN party_id INTEGER;
ALTER TABLE pro_professionals ADD COLUMN party_id INTEGER;
ALTER TABLE pro_professionals ADD COLUMN vendor_id INTEGER;
ALTER TABLE sal_partners ADD COLUMN party_id INTEGER;
ALTER TABLE sal_partners ADD COLUMN vendor_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_vendor_party ON pro_vendors(party_id);
CREATE INDEX IF NOT EXISTS idx_contractor_party ON con_contractors(party_id);
CREATE INDEX IF NOT EXISTS idx_professional_party ON pro_professionals(party_id);
CREATE INDEX IF NOT EXISTS idx_broker_party ON sal_partners(party_id);

-- Backfill: vendors first (the widest list), then the other three only when the identifier or the
-- name is new. INSERT OR IGNORE lets the unique indexes reject a duplicate GSTIN safely.
INSERT OR IGNORE INTO parties (name, gstin_norm, phone_norm)
SELECT name,
       NULLIF(upper(replace(replace(trim(COALESCE(gstin, '')), ' ', ''), '-', '')), ''),
       NULLIF(substr(replace(replace(replace(trim(COALESCE(phone, '')), ' ', ''), '-', ''), '+91', ''), -10), '')
FROM pro_vendors WHERE deleted_at IS NULL;

INSERT OR IGNORE INTO parties (name, gstin_norm, phone_norm)
SELECT c.name,
       NULLIF(upper(replace(replace(trim(COALESCE(c.gstin, '')), ' ', ''), '-', '')), ''),
       NULLIF(substr(replace(replace(replace(trim(COALESCE(c.phone, '')), ' ', ''), '-', ''), '+91', ''), -10), '')
FROM con_contractors c
WHERE c.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM parties p
    WHERE lower(p.name) = lower(c.name)
       OR (p.gstin_norm IS NOT NULL AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(c.gstin, '')), ' ', ''), '-', '')), ''))
  );

INSERT OR IGNORE INTO parties (name, gstin_norm, phone_norm)
SELECT pr.name,
       NULLIF(upper(replace(replace(trim(COALESCE(pr.gstin, '')), ' ', ''), '-', '')), ''),
       NULLIF(substr(replace(replace(replace(trim(COALESCE(pr.phone, '')), ' ', ''), '-', ''), '+91', ''), -10), '')
FROM pro_professionals pr
WHERE pr.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM parties p
    WHERE lower(p.name) = lower(pr.name)
       OR (p.gstin_norm IS NOT NULL AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(pr.gstin, '')), ' ', ''), '-', '')), ''))
  );

INSERT OR IGNORE INTO parties (name, gstin_norm, phone_norm)
SELECT s.firm,
       NULLIF(upper(replace(replace(trim(COALESCE(s.gstin, '')), ' ', ''), '-', '')), ''),
       NULLIF(substr(replace(replace(replace(trim(COALESCE(s.phone, '')), ' ', ''), '-', ''), '+91', ''), -10), '')
FROM sal_partners s
WHERE s.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM parties p
    WHERE lower(p.name) = lower(s.firm)
       OR (p.gstin_norm IS NOT NULL AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(s.gstin, '')), ' ', ''), '-', '')), ''))
  );

-- Link every existing row to its party, matching the tax identifier first and the name second.
UPDATE pro_vendors SET party_id = COALESCE(
  (SELECT p.id FROM parties p WHERE p.gstin_norm IS NOT NULL AND p.deleted_at IS NULL
      AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(pro_vendors.gstin, '')), ' ', ''), '-', '')), '')),
  (SELECT p.id FROM parties p WHERE p.deleted_at IS NULL AND lower(p.name) = lower(pro_vendors.name) ORDER BY p.id LIMIT 1)
) WHERE party_id IS NULL AND deleted_at IS NULL;

UPDATE con_contractors SET party_id = COALESCE(
  (SELECT p.id FROM parties p WHERE p.gstin_norm IS NOT NULL AND p.deleted_at IS NULL
      AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(con_contractors.gstin, '')), ' ', ''), '-', '')), '')),
  (SELECT p.id FROM parties p WHERE p.deleted_at IS NULL AND lower(p.name) = lower(con_contractors.name) ORDER BY p.id LIMIT 1)
) WHERE party_id IS NULL AND deleted_at IS NULL;

UPDATE pro_professionals SET party_id = COALESCE(
  (SELECT p.id FROM parties p WHERE p.gstin_norm IS NOT NULL AND p.deleted_at IS NULL
      AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(pro_professionals.gstin, '')), ' ', ''), '-', '')), '')),
  (SELECT p.id FROM parties p WHERE p.deleted_at IS NULL AND lower(p.name) = lower(pro_professionals.name) ORDER BY p.id LIMIT 1)
) WHERE party_id IS NULL AND deleted_at IS NULL;

UPDATE sal_partners SET party_id = COALESCE(
  (SELECT p.id FROM parties p WHERE p.gstin_norm IS NOT NULL AND p.deleted_at IS NULL
      AND p.gstin_norm = NULLIF(upper(replace(replace(trim(COALESCE(sal_partners.gstin, '')), ' ', ''), '-', '')), '')),
  (SELECT p.id FROM parties p WHERE p.deleted_at IS NULL AND lower(p.name) = lower(sal_partners.firm) ORDER BY p.id LIMIT 1)
) WHERE party_id IS NULL AND deleted_at IS NULL;
