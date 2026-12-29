-- Accounts created (or reset) by an administrator get a temporary password; the user must replace it.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
