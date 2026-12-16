-- ShieldBook Suite — Cloudflare D1 / SQLite Schema

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags TEXT DEFAULT '',
  customer_name TEXT DEFAULT '',
  customer_phone TEXT DEFAULT '',
  message TEXT DEFAULT '',
  routed_to TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open'
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL,
  created_at TEXT NOT NULL,
  booking_date TEXT NOT NULL,
  time_slot TEXT NOT NULL,
  package_id TEXT DEFAULT '',
  package_name TEXT NOT NULL,
  total_inr INTEGER NOT NULL,
  advance_inr INTEGER NOT NULL,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL,
  utr_ref TEXT DEFAULT '',
  payment_status TEXT NOT NULL DEFAULT 'awaiting_upi',
  hold_expires_at TEXT DEFAULT ''
);

-- Enforce atomic slot lock for active holds & confirmed bookings
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_active_slot
  ON bookings (slug, booking_date, time_slot)
  WHERE payment_status NOT IN ('cancelled', 'expired');

CREATE INDEX IF NOT EXISTS idx_reviews_slug ON reviews (slug, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_slug ON bookings (slug, booking_date);
