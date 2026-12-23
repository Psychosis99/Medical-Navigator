/**
 * Schema and migrations, tracked with SQLite's `PRAGMA user_version`.
 *
 * V1 was the clinic-directory app. V2 is the consultant-only app: it drops the
 * directory (sample data) but deliberately leaves V1's patient tables - bookings,
 * records, claims, ratings, events - in place and unused, because deleting what a
 * patient typed is not a migration's call. They still go when an account is erased.
 *
 * The reference tables mirror the Android app's DbHelper so both apps read the
 * same seed. What differs is that a server holds many patients, so every piece
 * of patient data carries a user_id and is deleted with its user.
 *
 * Patient tables deliberately have no foreign keys into the reference tables:
 * those are wiped and re-inserted whenever the seed changes, and a booking must
 * survive that.
 */
export const V1 = `
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);

-- ---------- reference data (shipped, replaced when the seed changes) ----------
CREATE TABLE hospitals (
  id TEXT PRIMARY KEY, name TEXT, city TEXT, area TEXT, type TEXT, address TEXT,
  phone TEXT, distance_km REAL, beds INTEGER, cashless TEXT, rating REAL,
  rating_count INTEGER, abdm INTEGER, emergency INTEGER);

CREATE TABLE doctors (
  id TEXT PRIMARY KEY, name TEXT, specialty TEXT, qualification TEXT,
  exp_years INTEGER, city TEXT, hospital_id TEXT, languages TEXT,
  opd_fee_min INTEGER, opd_fee_max INTEGER, tele_fee INTEGER, rating REAL,
  rating_count INTEGER, insurers TEXT, next_slot TEXT, govt_scheme INTEGER, bio TEXT);
CREATE INDEX idx_doc_search ON doctors (city, specialty);

CREATE TABLE tests (
  code TEXT PRIMARY KEY, name TEXT, typical_min INTEGER, typical_max INTEGER,
  fasting INTEGER, note TEXT);

CREATE TABLE labs (
  id TEXT PRIMARY KEY, name TEXT, city TEXT, discount INTEGER,
  home_collection INTEGER, rating REAL, phone TEXT, nabl INTEGER);

CREATE TABLE lab_tests (lab_id TEXT, test_code TEXT, price INTEGER);
CREATE INDEX idx_lab_tests ON lab_tests (test_code);

CREATE TABLE insurers (
  id TEXT PRIMARY KEY, name TEXT, kind TEXT, tpa TEXT, helpline TEXT, note TEXT);

CREATE TABLE policy_clauses (
  insurer_id TEXT, plan TEXT, kind TEXT, heading TEXT, body TEXT);

CREATE TABLE conditions (
  id TEXT PRIMARY KEY, label TEXT, specialty TEXT, tests TEXT, red_flags TEXT,
  keywords TEXT);

CREATE TABLE chat_rules (specialty TEXT, keywords TEXT, reply TEXT);

CREATE TABLE consultants (
  id TEXT PRIMARY KEY, name TEXT, role TEXT, title TEXT, qualification TEXT,
  specialty TEXT, exp_years INTEGER, languages TEXT, hours TEXT, sla TEXT,
  fee_note TEXT, rating REAL, rating_count INTEGER, helps_with TEXT, bio TEXT,
  email TEXT);

CREATE TABLE consult_topics (id TEXT PRIMARY KEY, label TEXT, role TEXT, hint TEXT);

-- ---------- accounts ----------
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL);

CREATE TABLE profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  name TEXT, age TEXT, sex TEXT, city TEXT, conditions TEXT, insurer_id TEXT,
  plan TEXT, abha TEXT, lang TEXT, onboarded TEXT, guide_seen TEXT);

-- One pending code per phone; only a hash is stored.
CREATE TABLE otps (
  phone TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0);

-- Only a hash of each session token is stored, so a leaked database file
-- does not hand out live sessions.
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX idx_sessions_user ON sessions (user_id);

-- ---------- patient data ----------
CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  doctor_id TEXT, kind TEXT, slot TEXT, status TEXT, fee INTEGER,
  created_ts INTEGER, reason TEXT, rated INTEGER NOT NULL DEFAULT 0);
CREATE INDEX idx_bookings_user ON bookings (user_id, created_ts);

CREATE TABLE consult_requests (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  consultant_id TEXT, channel TEXT, topic TEXT, note TEXT, status TEXT,
  created_ts INTEGER, rated INTEGER NOT NULL DEFAULT 0);
CREATE INDEX idx_consult_user ON consult_requests (user_id, created_ts);

-- Doctor teleconsults and care-desk threads share one table, keyed by thread id.
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  thread_id TEXT NOT NULL, sender TEXT, body TEXT, ts INTEGER);
CREATE INDEX idx_messages_thread ON messages (thread_id, id);

CREATE TABLE ratings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_kind TEXT NOT NULL, target_id TEXT, stars REAL NOT NULL, comment TEXT,
  booking_id TEXT NOT NULL, ts INTEGER);
-- One rating per target per visit: a patient cannot stack a provider's score.
CREATE UNIQUE INDEX idx_ratings_once ON ratings (booking_id, target_kind);
CREATE INDEX idx_ratings_target ON ratings (target_kind, target_id);

CREATE TABLE records (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT, title TEXT, body TEXT, ts INTEGER);

CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  hospital_id TEXT, insurer_id TEXT, plan TEXT, route TEXT, status TEXT,
  amount INTEGER, created_ts INTEGER, notes TEXT);

-- Pilot funnel instrumentation (search -> booking -> consult -> rating).
CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT, props TEXT, ts INTEGER);
CREATE INDEX idx_events_user ON events (user_id, ts);

-- ---------- live ratings ----------
-- The seed's rating is a starting point; every patient rating is folded in at
-- read time. On the phone that loop only ever reached the phone that gave the
-- rating; here it reaches every patient, which is what the product needed.
CREATE VIEW doctors_live AS
SELECT d.id, d.name, d.specialty, d.qualification, d.exp_years, d.city,
       d.hospital_id, d.languages, d.opd_fee_min, d.opd_fee_max, d.tele_fee,
       ROUND((d.rating * d.rating_count + IFNULL(r.total, 0))
             / (d.rating_count + IFNULL(r.n, 0)), 1) AS rating,
       d.rating_count + IFNULL(r.n, 0) AS rating_count,
       d.insurers, d.next_slot, d.govt_scheme, d.bio
FROM doctors d
LEFT JOIN (SELECT target_id, SUM(stars) AS total, COUNT(*) AS n
           FROM ratings WHERE target_kind = 'doctor' GROUP BY target_id) r
  ON r.target_id = d.id;

CREATE VIEW hospitals_live AS
SELECT h.id, h.name, h.city, h.area, h.type, h.address, h.phone, h.distance_km,
       h.beds, h.cashless,
       ROUND((h.rating * h.rating_count + IFNULL(r.total, 0))
             / (h.rating_count + IFNULL(r.n, 0)), 1) AS rating,
       h.rating_count + IFNULL(r.n, 0) AS rating_count,
       h.abdm, h.emergency
FROM hospitals h
LEFT JOIN (SELECT target_id, SUM(stars) AS total, COUNT(*) AS n
           FROM ratings WHERE target_kind = 'hospital' GROUP BY target_id) r
  ON r.target_id = h.id;
`;

const V2 = `
DROP VIEW IF EXISTS doctors_live;
DROP VIEW IF EXISTS hospitals_live;
DROP TABLE hospitals;
DROP TABLE doctors;
DROP TABLE tests;
DROP TABLE labs;
DROP TABLE lab_tests;
DROP TABLE insurers;
DROP TABLE policy_clauses;
DROP TABLE conditions;
DROP TABLE chat_rules;
DROP TABLE consultants;
DROP TABLE consult_topics;

-- V1 answered patients from a rule table, signed as a doctor. Say so, so those
-- never pass for something the consultant wrote. From here on, 'consultant'
-- means a person typed it.
UPDATE messages SET sender = 'automatic' WHERE sender = 'doctor';

CREATE TABLE desk_sessions (
  token_hash TEXT PRIMARY KEY, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
`;

const MIGRATIONS = [V1, V2];

/** Applies every migration newer than the database's user_version, in order. */
export async function migrate(t) {
  const { user_version: current } = await t.get('PRAGMA user_version');
  for (let v = current; v < MIGRATIONS.length; v++) {
    await t.exec(MIGRATIONS[v]);
    await t.exec(`PRAGMA user_version = ${v + 1}`);
  }
}
