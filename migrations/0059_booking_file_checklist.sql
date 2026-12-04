-- Phase 2D: the booking file checklist.
-- The booking is the first handoff that lives on memory today: KYC, the cost sheet, token proof,
-- the booking form, the agreement draft and registration, the loan, parking and possession papers.
-- The checklist is a JSON column on the booking (no new task table), so a booking can show how much
-- of its file is complete and who closed each item. The older booking rows simply have no checklist
-- until someone opens and ticks it.
ALTER TABLE sal_bookings ADD COLUMN file_checklist TEXT;
