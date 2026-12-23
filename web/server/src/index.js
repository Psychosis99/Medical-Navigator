/**
 * Server entrypoint.
 *
 *   PORT          port to listen on                      (default 3001)
 *   DB_PATH       SQLite file                            (default web/server/data/mednav.db)
 *   NODE_ENV      "production" turns on secure cookies and hides error details
 *   DESK_PASSWORD opens the consultant's desk at /desk; 12+ characters
 *   DEMO_OTP      "true" shows sign-in codes on screen; default on outside production
 *   TRUST_PROXY   Express trust-proxy setting when behind a load balancer
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createApp } from './app.js';
import { demoOtpEnabled, deskConfigured } from './auth.js';
import { openDb } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 3001;
const dbPath = process.env.DB_PATH || path.resolve(here, '../data/mednav.db');

const db = await openDb(dbPath);
const app = createApp(db);

if (demoOtpEnabled() && process.env.NODE_ENV === 'production') {
  console.warn('\n  WARNING: DEMO_OTP is on in production. Sign-in codes are shown on screen,'
    + '\n  so anyone can sign in as any phone number. Use this for demos only.\n');
}

if (!deskConfigured()) {
  console.warn('\n  WARNING: DESK_PASSWORD is not set (12+ characters), so nobody can open /desk'
    + '\n  and patients\' in-app messages will not be answered.\n');
}

const server = app.listen(port, () => {
  console.log(`Medical Navigator API on http://localhost:${port}  (db: ${dbPath})`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => db.close().finally(() => process.exit(0)));
  });
}
