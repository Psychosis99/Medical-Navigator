/**
 * Mobile-number sign-in with a one-time code, and cookie sessions.
 *
 * DEMO OTP: the phone app showed the code on screen because no SMS gateway is
 * wired up. On a phone that was harmless - all data stayed on that device. On a
 * server it means ANYONE can sign in as ANY number, so it is only on by default
 * outside production. In production it has to be switched on deliberately
 * (DEMO_OTP=true, with a loud warning at startup), and otherwise code requests
 * fail until a real SMS sender is plugged into sendCode() below.
 */
import crypto from 'node:crypto';

import { HttpError } from './errors.js';

export const SESSION_COOKIE = 'mednav_session';
const SESSION_DAYS = 30;
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function demoOtpEnabled(env = process.env) {
  if (env.DEMO_OTP === 'true') return true;
  if (env.DEMO_OTP === 'false') return false;
  return env.NODE_ENV !== 'production';
}

/** Indian mobile numbers: 10 digits starting 6-9. */
export function normalisePhone(input) {
  const digits = String(input || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
  if (!/^[6-9]\d{9}$/.test(digits)) throw new HttpError(400, 'Enter a valid 10-digit mobile number');
  return digits;
}

/**
 * Where a real deployment sends the SMS (MSG91, Twilio...). Returning false
 * means "no gateway", which the route turns into a clear error.
 */
async function sendCode(/* phone, code */) {
  return false;
}

export async function requestOtp(db, phoneInput, env = process.env) {
  const phone = normalisePhone(phoneInput);
  const code = String(crypto.randomInt(1000, 10000));
  await db.run(
    `INSERT INTO otps (phone, code_hash, expires_at, attempts) VALUES (?, ?, ?, 0)
     ON CONFLICT(phone) DO UPDATE SET code_hash = excluded.code_hash,
       expires_at = excluded.expires_at, attempts = 0`,
    [phone, sha256(`${phone}:${code}`), Date.now() + OTP_TTL_MS]);

  if (demoOtpEnabled(env)) {
    return { ok: true, phone, demo: true, demoOtp: code, expiresInSeconds: OTP_TTL_MS / 1000 };
  }
  if (await sendCode(phone, code)) {
    return { ok: true, phone, demo: false, expiresInSeconds: OTP_TTL_MS / 1000 };
  }
  await db.run('DELETE FROM otps WHERE phone = ?', [phone]);
  throw new HttpError(501, 'SMS sign-in is not configured on this server yet');
}

/** Checks the code and, on success, returns a fresh session token for the user. */
export async function verifyOtp(db, phoneInput, codeInput) {
  const phone = normalisePhone(phoneInput);
  const code = String(codeInput || '').trim();
  const row = await db.get('SELECT * FROM otps WHERE phone = ?', [phone]);
  if (!row || row.expires_at < Date.now()) {
    throw new HttpError(400, 'That code has expired. Request a new one.');
  }
  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    await db.run('DELETE FROM otps WHERE phone = ?', [phone]);
    throw new HttpError(429, 'Too many wrong attempts. Request a new code.');
  }
  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(sha256(`${phone}:${code}`), 'hex');
  if (!crypto.timingSafeEqual(expected, actual)) {
    await db.run('UPDATE otps SET attempts = attempts + 1 WHERE phone = ?', [phone]);
    throw new HttpError(400, 'That code does not match');
  }

  const token = crypto.randomBytes(32).toString('base64url');
  const userId = await db.tx(async (t) => {
    await t.run('DELETE FROM otps WHERE phone = ?', [phone]);
    await t.run('INSERT OR IGNORE INTO users (phone, created_at) VALUES (?, ?)', [phone, Date.now()]);
    const { id } = await t.get('SELECT id FROM users WHERE phone = ?', [phone]);
    await t.run('INSERT OR IGNORE INTO profiles (user_id) VALUES (?)', [id]);
    await t.run(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
      [sha256(token), id, Date.now(), Date.now() + SESSION_DAYS * 86400000]);
    return id;
  });
  return { token, userId, maxAgeMs: SESSION_DAYS * 86400000 };
}

export async function revokeSession(db, token) {
  if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
}

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch { return null; }
    }
  }
  return null;
}

/** Attaches req.userId when the session cookie is valid; never rejects. */
export function loadUser(db) {
  return async (req, _res, next) => {
    try {
      req.sessionToken = readCookie(req, SESSION_COOKIE);
      req.userId = null;
      if (req.sessionToken) {
        const s = await db.get('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?',
          [sha256(req.sessionToken)]);
        if (s && s.expires_at > Date.now()) req.userId = s.user_id;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireUser(req, _res, next) {
  if (!req.userId) return next(new HttpError(401, 'Please sign in'));
  return next();
}

export function sessionCookie(res, token, maxAgeMs, secure) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: maxAgeMs
  });
}

export function clearSessionCookie(res, secure) {
  res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'lax', secure, path: '/' });
}

// ---------------------------------------------------------------------------
// the consultant's desk
// ---------------------------------------------------------------------------

export const DESK_COOKIE = 'mednav_desk';
const DESK_HOURS = 12;
const DESK_PASSWORD_MIN = 12;

/** The desk stays shut unless DESK_PASSWORD is set and long enough to resist guessing. */
export function deskConfigured(env = process.env) {
  return String(env.DESK_PASSWORD || '').length >= DESK_PASSWORD_MIN;
}

export async function openDesk(db, password, env = process.env) {
  if (!deskConfigured(env)) {
    throw new HttpError(503, `The desk is closed: set DESK_PASSWORD (${DESK_PASSWORD_MIN}+ characters) on the server`);
  }
  const given = Buffer.from(sha256(String(password || '')), 'hex');
  const wanted = Buffer.from(sha256(env.DESK_PASSWORD), 'hex');
  if (!crypto.timingSafeEqual(given, wanted)) throw new HttpError(400, 'Wrong password');
  const token = crypto.randomBytes(32).toString('base64url');
  // Mixing the password in means changing it signs every desk session out.
  await db.run('INSERT INTO desk_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)',
    [deskHash(token, env), Date.now(), Date.now() + DESK_HOURS * 3600000]);
  return { token, maxAgeMs: DESK_HOURS * 3600000 };
}

const deskHash = (token, env) => sha256(`${token}:${env.DESK_PASSWORD}`);

export function requireDesk(db, env = process.env) {
  return async (req, _res, next) => {
    try {
      const token = readCookie(req, DESK_COOKIE);
      const s = token && deskConfigured(env)
        ? await db.get('SELECT expires_at FROM desk_sessions WHERE token_hash = ?', [deskHash(token, env)])
        : null;
      next(s && s.expires_at > Date.now() ? undefined : new HttpError(401, 'Please sign in to the desk'));
    } catch (err) {
      next(err);
    }
  };
}

export async function closeDesk(db, req, env = process.env) {
  const token = readCookie(req, DESK_COOKIE);
  if (token) await db.run('DELETE FROM desk_sessions WHERE token_hash = ?', [deskHash(token, env)]);
}

// Strict and scoped to the desk API: never sent from another site or with patient calls.
const deskCookieOptions = (secure) => (
  { httpOnly: true, sameSite: 'strict', secure, path: '/api/desk' });
export function deskCookie(res, token, maxAge, secure) {
  res.cookie(DESK_COOKIE, token, { ...deskCookieOptions(secure), maxAge });
}
export function clearDeskCookie(res, secure) {
  res.clearCookie(DESK_COOKIE, deskCookieOptions(secure));
}
