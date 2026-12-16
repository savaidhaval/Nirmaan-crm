-- 0064_buyer_file_links.sql - Phase 3K: an expiring, revocable public link to a booking's staff-entered buyer file.
-- It shows the payment schedule, receipts, AFS status and possession steps only. No KYC, PAN, Aadhaar or address.
CREATE TABLE IF NOT EXISTS sal_buyer_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id INTEGER NOT NULL REFERENCES sal_bookings(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by INTEGER REFERENCES users(id),
  view_count INTEGER NOT NULL DEFAULT 0,
  last_viewed_at TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_buyer_links_booking ON sal_buyer_links(booking_id);
