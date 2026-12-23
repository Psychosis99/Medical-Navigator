/**
 * Every read and write the API performs. Patients write to the consultant, the
 * consultant writes back, and nothing answers on the consultant's behalf.
 *
 * A conversation is a row in consult_requests (a name kept from V1) plus its
 * messages, whose sender is 'patient', 'consultant' or - only in conversations
 * from before V2 - 'automatic'.
 */
import crypto from 'node:crypto';

import { HttpError } from './errors.js';

const PROFILE_KEYS = ['name', 'age', 'city', 'lang', 'onboarded', 'guide_seen'];
const TOPICS = ['doctor', 'report', 'medicine', 'cost', 'insurance', 'second', 'prepare', 'other'];
const MAX_BODY = 4000;

const cleanBody = (input) => {
  const body = String(input ?? '').trim();
  if (!body) throw new HttpError(400, 'Please write a message first');
  // Refused rather than cut short: a silently trimmed medical question is worse.
  if (body.length > MAX_BODY) throw new HttpError(400, `Please keep each message under ${MAX_BODY} characters`);
  return body;
};

export async function getProfile(db, userId) {
  if (!userId) return { ok: true, profile: null };
  const row = await db.get(
    `SELECT u.phone, ${PROFILE_KEYS.map((k) => `p.${k}`).join(', ')}
     FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?`, [userId]);
  return { ok: true, profile: row || null };
}

export async function saveProfile(db, userId, patch) {
  const keys = PROFILE_KEYS.filter((k) => Object.hasOwn(patch, k));
  if (keys.length) {
    // Column names come from the fixed list above, never from the request.
    await db.run(`UPDATE profiles SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE user_id = ?`,
      [...keys.map((k) => String(patch[k] ?? '').trim().slice(0, 120)), userId]);
  }
  return getProfile(db, userId);
}

/**
 * Conversations with their latest message. 'waiting' means the patient spoke
 * last (or only an automatic V1 reply followed), so a person still owes an answer.
 */
const THREADS = `
  SELECT r.id, r.topic, r.status, r.created_ts, m.body AS last_body, m.ts AS last_ts,
         IFNULL((SELECT sender FROM messages WHERE thread_id = r.id AND sender <> 'automatic'
                 ORDER BY id DESC LIMIT 1), 'patient') <> 'consultant' AS waiting,
         u.phone, p.name, p.age, p.city
  FROM consult_requests r
  JOIN users u ON u.id = r.user_id
  LEFT JOIN profiles p ON p.user_id = r.user_id
  JOIN messages m ON m.id = (SELECT MAX(id) FROM messages WHERE thread_id = r.id)
  WHERE r.channel = 'chat'`;

const patientView = ({ id, topic, status, created_ts, last_body, last_ts, waiting }) => (
  { id, topic, status, created_ts, last_body, last_ts, waiting: !!waiting });

export async function listThreads(db, userId) {
  const rows = await db.all(`${THREADS} AND r.user_id = ? ORDER BY m.id DESC`, [userId]);
  return { ok: true, threads: rows.map(patientView) };
}

/** Open conversations first, longest-waiting at the top, so nobody is forgotten. */
export async function deskThreads(db) {
  const rows = await db.all(
    `${THREADS} ORDER BY r.status = 'closed', waiting DESC,
       CASE WHEN waiting THEN m.id ELSE -m.id END LIMIT 500`);
  return { ok: true, threads: rows.map((r) => ({ ...r, waiting: !!r.waiting })) };
}

/** One conversation. Pass userId for a patient; the desk passes none and also sees who it is. */
export async function getThread(db, id, userId) {
  const row = await db.get(`${THREADS} AND r.id = ? ${userId ? 'AND r.user_id = ?' : ''}`,
    userId ? [id, userId] : [id]);
  if (!row) throw new HttpError(404, 'No such conversation');
  const messages = await db.all(
    'SELECT id, sender, body, ts FROM messages WHERE thread_id = ? ORDER BY id', [id]);
  return { ok: true, thread: userId ? patientView(row) : { ...row, waiting: !!row.waiting }, messages };
}

const insertMessage = (t, userId, threadId, sender, body) => t.run(
  'INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (?, ?, ?, ?, ?)',
  [userId, threadId, sender, body, Date.now()]);

export async function startThread(db, userId, { topic, body }) {
  const text = cleanBody(body);
  const id = `cr_${crypto.randomUUID()}`;
  await db.tx(async (t) => {
    await t.run(
      `INSERT INTO consult_requests (id, user_id, channel, topic, status, created_ts)
       VALUES (?, ?, 'chat', ?, 'open', ?)`,
      [id, userId, TOPICS.includes(topic) ? topic : 'other', Date.now()]);
    await insertMessage(t, userId, id, 'patient', text);
  });
  return getThread(db, id, userId);
}

export async function patientMessage(db, userId, id, body) {
  const text = cleanBody(body);
  await getThread(db, id, userId); // 404s unless it is theirs
  await db.tx(async (t) => {
    await insertMessage(t, userId, id, 'patient', text);
    // Writing again reopens a finished conversation, so the desk sees it.
    await t.run("UPDATE consult_requests SET status = 'open' WHERE id = ?", [id]);
  });
  return getThread(db, id, userId);
}

export async function consultantMessage(db, id, body) {
  const text = cleanBody(body);
  await db.tx(async (t) => {
    const owner = await t.get('SELECT user_id FROM consult_requests WHERE id = ?', [id]);
    if (!owner) throw new HttpError(404, 'No such conversation');
    // Messages belong to the patient's account, so erasing it takes replies too.
    await insertMessage(t, owner.user_id, id, 'consultant', text);
  });
  return getThread(db, id);
}

export async function setThreadStatus(db, id, status) {
  if (!['open', 'closed'].includes(status)) throw new HttpError(400, 'Status must be open or closed');
  await db.run('UPDATE consult_requests SET status = ? WHERE id = ?', [status, id]);
  return getThread(db, id);
}

/** Every patient table cascades from users, so this removes all of it at once. */
export async function eraseAccount(db, userId) {
  await db.run('DELETE FROM users WHERE id = ?', [userId]);
  return { ok: true };
}
