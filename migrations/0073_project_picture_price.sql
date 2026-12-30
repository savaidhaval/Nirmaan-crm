-- 0073: a project's own picture, and projects whose prices are all inclusive (Dhaval, 30 Dec 2026). Additive only.
ALTER TABLE projects ADD COLUMN photo_doc_id INTEGER;                              -- documents.id of the building picture; empty = the stock photo
ALTER TABLE projects ADD COLUMN price_all_inclusive INTEGER NOT NULL DEFAULT 0;    -- 1 = flat prices already hold GST, stamp duty and registration
ALTER TABLE sal_cost_sheets ADD COLUMN all_inclusive INTEGER NOT NULL DEFAULT 0;   -- 1 = the sheet was made from an all-inclusive price
