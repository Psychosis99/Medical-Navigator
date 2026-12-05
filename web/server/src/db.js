/**
 * SQLite access over the `sqlite3` driver.
 *
 * One connection, and every statement goes through a single async queue. SQLite
 * has one writer at a time anyway, so this costs nothing at pilot scale, and it
 * rules out the classic single-connection bug: request B's statement landing
 * inside request A's open transaction. Inside `tx()` the callback gets an
 * unqueued handle, so a transaction can run many statements without deadlocking
 * on its own lock.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import sqlite3 from 'sqlite3';

import { SCHEMA_VERSION, migrate } from './schema.js';
import seed from './seed.json' with { type: 'json' };

/** Tables that ship with the app and are replaced whenever the seed changes. */
const REFERENCE = [
  ['hospitals', 'HOSPITALS'],
  ['doctors', 'DOCTORS'],
  ['tests', 'TESTS'],
  ['labs', 'LABS'],
  ['lab_tests', 'LAB_TESTS'],
  ['insurers', 'INSURERS'],
  ['policy_clauses', 'POLICY_CLAUSES'],
  ['conditions', 'CONDITIONS'],
  ['chat_rules', 'CHAT_RULES'],
  ['consultants', 'CONSULTANTS'],
  ['consult_topics', 'CONSULT_TOPICS']
];

function serialQueue() {
  let tail = Promise.resolve();
  return function enqueue(fn) {
    const run = tail.then(fn, fn);
    // Keep the chain alive whether this job resolves or rejects.
    tail = run.then(() => undefined, () => undefined);
    return run;
  };
}

export async function openDb(file) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = await new Promise((resolve, reject) => {
    const conn = new sqlite3.Database(file, (err) => (err ? reject(err) : resolve(conn)));
  });

  const direct = {
    run(sql, params = []) {
      return new Promise((resolve, reject) => {
        raw.run(sql, params, function onRun(err) {
          if (err) reject(err);
          else resolve({ changes: this.changes, lastID: this.lastID });
        });
      });
    },
    get(sql, params = []) {
      return new Promise((resolve, reject) => {
        raw.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
      });
    },
    all(sql, params = []) {
      return new Promise((resolve, reject) => {
        raw.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
      });
    },
    exec(sql) {
      return new Promise((resolve, reject) => {
        raw.exec(sql, (err) => (err ? reject(err) : resolve()));
      });
    }
  };

  const queue = serialQueue();
  const db = {
    run: (sql, params) => queue(() => direct.run(sql, params)),
    get: (sql, params) => queue(() => direct.get(sql, params)),
    all: (sql, params) => queue(() => direct.all(sql, params)),
    exec: (sql) => queue(() => direct.exec(sql)),

    /** Runs `fn(t)` atomically; `t` has run/get/all that bypass the queue. */
    tx(fn) {
      return queue(async () => {
        await direct.exec('BEGIN IMMEDIATE');
        try {
          const result = await fn(direct);
          await direct.exec('COMMIT');
          return result;
        } catch (err) {
          await direct.exec('ROLLBACK').catch(() => {});
          throw err;
        }
      });
    },

    close: () => queue(() => new Promise((resolve, reject) => {
      raw.close((err) => (err ? reject(err) : resolve()));
    }))
  };

  await db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') await db.exec('PRAGMA journal_mode = WAL;');
  await db.tx((t) => migrate(t));
  await db.tx((t) => seedReference(t));
  return db;
}

/**
 * Replaces the reference tables when the shipped seed differs from what was
 * last loaded. Keyed on a content hash rather than a version number, so editing
 * the seed without remembering to bump a constant still takes effect.
 *
 * Patient data is never touched, and because provider ratings are computed at
 * query time from the ratings table (see the *_live views), re-seeding cannot
 * wipe out what patients have contributed either.
 */
async function seedReference(t) {
  const hash = crypto.createHash('sha256').update(JSON.stringify(seed)).digest('hex');
  const row = await t.get("SELECT v FROM meta WHERE k = 'seed_hash'");
  if (row && row.v === hash) return;

  for (const [table, key] of REFERENCE) {
    await t.run(`DELETE FROM ${table}`);
    const rows = seed[key] || [];
    if (!rows.length) continue;
    const cols = Object.keys(rows[0]);
    const sql = `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
    for (const r of rows) await t.run(sql, cols.map((c) => r[c]));
  }
  await t.run("INSERT OR REPLACE INTO meta (k, v) VALUES ('seed_hash', ?)", [hash]);
  await t.run("INSERT OR REPLACE INTO meta (k, v) VALUES ('seed_loaded_at', ?)", [String(Date.now())]);
}

export { SCHEMA_VERSION };
