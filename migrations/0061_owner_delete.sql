-- 0061_owner_delete.sql — Additive soft-delete columns for Owner-only delete across all modules.
ALTER TABLE bd_opportunities ADD COLUMN deleted_at TEXT;
ALTER TABLE fea_versions ADD COLUMN deleted_at TEXT;
ALTER TABLE qa_pours ADD COLUMN deleted_at TEXT;
ALTER TABLE qa_cubes ADD COLUMN deleted_at TEXT;
ALTER TABLE qa_ncrs ADD COLUMN deleted_at TEXT;
ALTER TABLE con_work_orders ADD COLUMN deleted_at TEXT;

CREATE INDEX IF NOT EXISTS idx_bd_opp_del ON bd_opportunities(deleted_at);
CREATE INDEX IF NOT EXISTS idx_fea_ver_del ON fea_versions(project_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_qa_pours_del ON qa_pours(project_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_qa_ncrs_del ON qa_ncrs(project_id, deleted_at);
CREATE INDEX IF NOT EXISTS idx_con_wo_del ON con_work_orders(project_id, deleted_at);
