-- Phase 2C: contractor and vendor compliance.
-- Contractor onboarding now records the labour licence, PF/ESIC registration, workmen
-- compensation policy, agreement validity and safety induction. A work order is held when a
-- mandatory item is missing or expired; the Owner may go ahead with a written reason, and the
-- reason stays on the work order. Vendor agreements carry the same expiry date as contractor
-- agreements, so both appear on the expiry calendar and in the morning digest.
ALTER TABLE con_contractors ADD COLUMN bocw_licence_no TEXT;
ALTER TABLE con_contractors ADD COLUMN bocw_expiry TEXT;
ALTER TABLE con_contractors ADD COLUMN pf_no TEXT;
ALTER TABLE con_contractors ADD COLUMN esic_no TEXT;
ALTER TABLE con_contractors ADD COLUMN wc_policy_no TEXT;
ALTER TABLE con_contractors ADD COLUMN wc_expiry TEXT;
ALTER TABLE con_contractors ADD COLUMN agreement_valid_till TEXT;
ALTER TABLE con_contractors ADD COLUMN safety_induction_on TEXT;
ALTER TABLE con_work_orders ADD COLUMN compliance_override_note TEXT;
ALTER TABLE pro_vendors ADD COLUMN agreement_no TEXT;
ALTER TABLE pro_vendors ADD COLUMN agreement_valid_till TEXT;
