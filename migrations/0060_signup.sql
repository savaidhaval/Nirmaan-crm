-- 0060: self-service team signup requests (email + mobile verification, Owner approval) and project choice on acceptance. Additive only.
CREATE TABLE signup_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  requested_role TEXT NOT NULL DEFAULT 'viewer',
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  email_verified_at TEXT,
  phone_verified_at TEXT,
  email_otp_hash TEXT,
  email_otp_expires_at TEXT,
  email_otp_attempts INTEGER NOT NULL DEFAULT 0,
  phone_otp_hash TEXT,
  phone_otp_expires_at TEXT,
  phone_otp_attempts INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'verifying', -- verifying | pending_approval | approved | rejected
  approval_token_hash TEXT,
  approval_token_expires_at TEXT,
  approved_role TEXT,
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TEXT,
  rejection_reason TEXT,
  user_id INTEGER REFERENCES users(id),
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX idx_signup_status ON signup_requests(status, created_at);
CREATE INDEX idx_signup_email ON signup_requests(email);
CREATE INDEX idx_signup_phone ON signup_requests(phone);
CREATE INDEX idx_signup_token ON signup_requests(approval_token_hash);

-- Approved self-signup users can choose their project on first sign-in; cleared once chosen.
ALTER TABLE users ADD COLUMN can_choose_projects INTEGER NOT NULL DEFAULT 0;
