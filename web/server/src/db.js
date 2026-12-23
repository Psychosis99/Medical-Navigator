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
import fs from 'node:fs';
import path from 'node:path';
import sqlite3 from 'sqlite3';

import { migrate } from './schema.js';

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
  return db;
}
