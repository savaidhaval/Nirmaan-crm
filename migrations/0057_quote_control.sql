-- Phase 2B: quote control on purchase orders.
-- A PO at or above pro.quote_min_paise (default Rs 1,00,000) must come from a selected
-- quote on an RFQ with at least pro.min_quotes quotes (default 3), or carry a written
-- single-source reason recorded by the PM or Owner. The reason and who wrote it stay
-- on the PO; quote_count_at_submit keeps the evidence at the moment it was sent for approval.
ALTER TABLE pro_pos ADD COLUMN quote_exception_reason TEXT;
ALTER TABLE pro_pos ADD COLUMN quote_exception_by INTEGER;
ALTER TABLE pro_pos ADD COLUMN quote_exception_at TEXT;
ALTER TABLE pro_pos ADD COLUMN quote_count_at_submit INTEGER;
