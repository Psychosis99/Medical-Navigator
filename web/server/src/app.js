/**
 * The HTTP API, plus the built React client when one is present.
 *
 * Reference data (doctors, hospitals, labs, tests, insurers, the consultant) is
 * public: it is the same for everyone and contains nothing about patients.
 * Everything a patient creates sits behind a session.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';

import * as auth from './auth.js';
import * as repo from './repo.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIR = path.resolve(here, '../../client/dist');

/** Wraps an async handler so a rejected promise reaches the error middleware. */
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then(
  (body) => { if (!res.headersSent) res.json(body); },
  next);

/**
 * Environment variables are strings, and Express reads the string "1" as an IP
 * address rather than "one proxy hop". Left as is, every visitor behind a host's
 * proxy would share one address, and so one sign-in rate limit.
 */
function parseTrustProxy(value) {
  if (/^\d+$/.test(value)) return Number(value);
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export function createApp(db, options = {}) {
  const env = options.env || process.env;
  const production = env.NODE_ENV === 'production';
  const clientDir = options.clientDir === undefined ? DEFAULT_CLIENT_DIR : options.clientDir;
  const allowedOrigins = new Set(
    (env.ALLOWED_ORIGINS || (production ? '' : 'http://localhost:5173,http://127.0.0.1:5173'))
      .split(',').map((s) => s.trim()).filter(Boolean));

  const app = express();
  app.disable('x-powered-by');
  if (env.TRUST_PROXY) app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));

  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // React renders some layout through style attributes.
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        fontSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        upgradeInsecureRequests: production ? [] : null
      }
    },
    crossOriginEmbedderPolicy: false
  }));

  // For the hosting platform: healthy means the database answers, not just HTTP.
  app.get('/api/health', h(async () => {
    await db.get('SELECT 1 AS up');
    return { ok: true };
  }));

  app.use('/api', express.json({ limit: '32kb' }));

  // CSRF: the session cookie is SameSite=Lax, and on top of that a state-
  // changing request from a foreign page is refused outright by its Origin.
  app.use('/api', (req, _res, next) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
    const origin = req.headers.origin;
    if (!origin) return next();
    let host;
    try { host = new URL(origin).host; } catch { host = null; }
    if (host === req.headers.host || allowedOrigins.has(origin)) return next();
    return next(new repo.HttpError(403, 'Cross-site request refused'));
  });

  app.use('/api', auth.loadUser(db));

  // ---------------------------------------------------------------- auth
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(env.AUTH_RATE_LIMIT) || 20,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { ok: false, error: 'Too many attempts. Try again in a few minutes.' }
  });
  const secureCookie = production && env.INSECURE_COOKIES !== 'true';

  app.post('/api/auth/otp', authLimiter, h((req) => auth.requestOtp(db, (req.body || {}).phone, env)));

  app.post('/api/auth/verify', authLimiter, h(async (req, res) => {
    const session = await auth.verifyOtp(db, (req.body || {}).phone, (req.body || {}).otp);
    auth.sessionCookie(res, session.token, session.maxAgeMs, secureCookie);
    return repo.getProfile(db, session.userId);
  }));

  app.post('/api/auth/logout', h(async (req, res) => {
    await auth.revokeSession(db, req.sessionToken);
    auth.clearSessionCookie(res, secureCookie);
    return { ok: true };
  }));

  app.get('/api/config', h(() => ({
    ok: true, demoOtp: auth.demoOtpEnabled(env), version: options.version || 'dev'
  })));

  // ------------------------------------------------- public reference data
  app.get('/api/bootstrap', h((req) => repo.bootstrap(db, req.userId)));
  app.get('/api/doctors', h((req) => repo.searchDoctors(db, req.userId, req.query)));
  app.get('/api/doctors/:id', h((req) => repo.doctor(db, req.userId, req.params.id)));
  app.get('/api/hospitals', h((req) => repo.hospitals(db, req.userId, req.query)));
  app.get('/api/labs', h((req) => repo.labs(db, req.query)));
  app.get('/api/estimate', h((req) => repo.estimate(db, req.query)));
  app.post('/api/triage', h((req) => repo.triage(db, req.userId, (req.body || {}).text)));
  app.get('/api/consult', h((req) => repo.consultTeam(db, req.userId)));
  app.get('/api/insurance/check', h((req) => repo.insuranceCheck(db, req.userId, req.query)));
  app.get('/api/insurance/policy', h((req) => repo.policy(db, req.userId, req.query)));

  // ------------------------------------------------------ patient data
  const me = express.Router();
  me.use(auth.requireUser);

  me.get('/profile', h((req) => repo.getProfile(db, req.userId)));
  me.put('/profile', h((req) => repo.saveProfile(db, req.userId, req.body || {})));

  me.get('/bookings', h((req) => repo.listBookings(db, req.userId)));
  me.post('/bookings', h((req) => repo.createBooking(db, req.userId, req.body || {})));
  me.patch('/bookings/:id', h((req) =>
    repo.updateBooking(db, req.userId, req.params.id, (req.body || {}).status)));

  me.get('/threads/:id/messages', h((req) => repo.threadMessages(db, req.userId, req.params.id)));
  me.post('/threads/:id/messages', h((req) =>
    repo.sendMessage(db, req.userId, req.params.id, (req.body || {}).body)));

  me.get('/consult/requests', h((req) => repo.listConsultRequests(db, req.userId)));
  me.post('/consult/requests', h((req) => repo.createConsultRequest(db, req.userId, req.body || {})));
  me.patch('/consult/requests/:id', h((req) =>
    repo.updateConsultRequest(db, req.userId, req.params.id, (req.body || {}).status)));

  me.post('/ratings', h((req) => repo.rate(db, req.userId, req.body || {})));

  me.get('/claims', h((req) => repo.listClaims(db, req.userId)));
  me.post('/claims', h((req) => repo.saveClaim(db, req.userId, req.body || {})));

  me.get('/records', h((req) => repo.listRecords(db, req.userId)));
  me.post('/records', h((req) => repo.saveRecord(db, req.userId, req.body || {})));
  me.delete('/records/:id', h((req) => repo.deleteRecord(db, req.userId, req.params.id)));

  me.post('/events', h((req) =>
    repo.logEvent(db, req.userId, (req.body || {}).name || 'event', (req.body || {}).props || '')));
  me.get('/metrics', h((req) => repo.metrics(db, req.userId)));

  me.delete('/account', h(async (req, res) => {
    await repo.eraseAccount(db, req.userId);
    auth.clearSessionCookie(res, secureCookie);
    return { ok: true };
  }));

  app.use('/api/me', me);

  app.use('/api', (_req, _res, next) => next(new repo.HttpError(404, 'No such endpoint')));

  // ------------------------------------------------------- the client
  if (clientDir && fs.existsSync(path.join(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: production ? '1h' : 0 }));
    // Client-side routes all render the same shell.
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(clientDir, 'index.html')));
  }

  // ------------------------------------------------------- errors
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
      ok: false,
      error: status >= 500 && production ? 'Something went wrong' : (err.message || 'Error')
    });
  });

  return app;
}
