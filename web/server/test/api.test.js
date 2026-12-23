/** API tests: `npm test -w server`. Each suite gets a fresh database and port. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';

import sqlite3 from 'sqlite3';

import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { V1 } from '../src/schema.js';

const DESK = 'correct horse battery';
const ENV = { NODE_ENV: 'test', DESK_PASSWORD: DESK, AUTH_RATE_LIMIT: '1000' };

async function startServer(env = ENV, file = ':memory:') {
  const db = await openDb(file);
  const app = createApp(db, { env, clientDir: null });
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)); });
  return {
    db,
    base: `http://127.0.0.1:${server.address().port}`,
    async close() { await new Promise((r) => server.close(r)); await db.close(); }
  };
}

function client(base) {
  let cookie = '';
  async function call(method, url, body, headers = {}) {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined
    });
    const set = res.headers.get('set-cookie');
    if (set) { const c = set.split(';')[0]; cookie = c.endsWith('=') ? '' : c; }
    return { status: res.status, body: await res.json().catch(() => null), setCookie: set };
  }
  return {
    get: (p) => call('GET', p),
    post: (p, b, h) => call('POST', p, b ?? {}, h),
    put: (p, b) => call('PUT', p, b),
    patch: (p, b) => call('PATCH', p, b),
    del: (p) => call('DELETE', p),
    cookie: () => cookie,
    async signIn(phone) {
      const otp = await call('POST', '/api/auth/otp', { phone });
      const v = await call('POST', '/api/auth/verify', { phone, otp: otp.body.demoOtp });
      assert.equal(v.status, 200);
      return v;
    }
  };
}

describe('sign-in', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  test('a code opens a session in an HttpOnly cookie, once', async () => {
    const c = client(srv.base);
    const phone = '9876543210';
    const { demoOtp } = (await c.post('/api/auth/otp', { phone })).body;
    const v = await c.post('/api/auth/verify', { phone, otp: demoOtp });
    assert.equal(v.body.profile.phone, phone);
    assert.match(v.setCookie, /HttpOnly/i);
    assert.match(v.setCookie, /SameSite=Lax/i);
    assert.equal((await client(srv.base).post('/api/auth/verify', { phone, otp: demoOtp })).status, 400);
  });

  test('bad numbers are refused and guessing locks the code', async () => {
    const c = client(srv.base);
    assert.equal((await c.post('/api/auth/otp', { phone: '12345' })).status, 400);
    const phone = '9123456780';
    const { demoOtp } = (await c.post('/api/auth/otp', { phone })).body;
    for (let i = 0; i < 5; i++) await c.post('/api/auth/verify', { phone, otp: '0000' });
    assert.equal((await c.post('/api/auth/verify', { phone, otp: demoOtp })).status, 429);
  });

  test('signing out kills the session, not just the cookie', async () => {
    const c = client(srv.base);
    await c.signIn('9876500000');
    const cookie = c.cookie();
    await c.post('/api/auth/logout');
    assert.equal((await fetch(`${srv.base}/api/me/threads`, { headers: { cookie } })).status, 401);
  });

  test('writes from another website are refused', async () => {
    const c = client(srv.base);
    await c.signIn('9876500001');
    const res = await c.post('/api/me/threads', { body: 'x' }, { origin: 'https://evil.example' });
    assert.equal(res.status, 403);
  });

  test('production shows no codes unless demo mode is chosen', async () => {
    for (const [extra, status] of [[{}, 501], [{ DEMO_OTP: 'true' }, 200]]) {
      const prod = await startServer({ NODE_ENV: 'production', ...extra });
      const res = await client(prod.base).post('/api/auth/otp', { phone: '9876543210' });
      assert.equal(res.status, status);
      assert.equal('demoOtp' in res.body, status === 200);
      await prod.close();
    }
  });
});

describe('patient and consultant', () => {
  let srv; let asha; let ravi; let desk;
  before(async () => {
    srv = await startServer();
    [asha, ravi, desk] = [client(srv.base), client(srv.base), client(srv.base)];
    await asha.signIn('9800000001');
    await ravi.signIn('9800000002');
    await asha.put('/api/me/profile', { name: 'Asha Devi', age: '45', city: 'Siliguri', is_admin: '1' });
    assert.equal((await desk.post('/api/desk/login', { password: DESK })).status, 200);
  });
  after(() => srv.close());

  test('cost and insurance questions keep their topic', async () => {
    for (const topic of ['cost', 'insurance']) {
      const { thread } = (await asha.post('/api/me/threads', { topic, body: 'Can you help?' })).body;
      assert.equal(thread.topic, topic);
    }
  });

  test('a message reaches the desk and the reply reaches the patient', async () => {
    const t = (await asha.post('/api/me/threads', { topic: 'report', body: 'HbA1c 8.4, what does it mean?' })).body;
    assert.deepEqual(t.messages.map((m) => m.sender), ['patient'], 'nothing answers automatically');
    assert.equal(t.thread.waiting, true);

    const seen = (await desk.get('/api/desk/threads')).body.threads.find((x) => x.id === t.thread.id);
    assert.equal(seen.name, 'Asha Devi');
    assert.equal(seen.phone, '9800000001');
    await desk.post(`/api/desk/threads/${t.thread.id}/messages`, { body: 'It is your 3-month average.' });

    const after1 = (await asha.get(`/api/me/threads/${t.thread.id}`)).body;
    assert.equal(after1.messages.at(-1).body, 'It is your 3-month average.');
    assert.equal(after1.messages.at(-1).sender, 'consultant');
    assert.equal(after1.thread.waiting, false);
  });

  test('writing again reopens a closed conversation', async () => {
    const id = (await asha.post('/api/me/threads', { body: 'first' })).body.thread.id;
    assert.equal((await desk.patch(`/api/desk/threads/${id}`, { status: 'closed' })).body.thread.status, 'closed');
    const again = (await asha.post(`/api/me/threads/${id}/messages`, { body: 'one more thing' })).body;
    assert.equal(again.thread.status, 'open');
    assert.equal(again.thread.waiting, true);
  });

  test('the desk lists the longest wait first and closed ones last', async () => {
    const own = await startServer();
    const [p, d] = [client(own.base), client(own.base)];
    await p.signIn('9800000003');
    await d.post('/api/desk/login', { password: DESK });
    const ids = [];
    for (const body of ['oldest', 'newer', 'answered', 'closed']) {
      ids.push((await p.post('/api/me/threads', { body })).body.thread.id);
    }
    await d.post(`/api/desk/threads/${ids[2]}/messages`, { body: 'ok' });
    await d.patch(`/api/desk/threads/${ids[3]}`, { status: 'closed' });
    assert.deepEqual((await d.get('/api/desk/threads')).body.threads.map((t) => t.id), ids);
    await own.close();
  });

  test('patients cannot see each other, and are not told who else exists', async () => {
    const id = (await asha.post('/api/me/threads', { body: 'private' })).body.thread.id;
    assert.equal((await ravi.get(`/api/me/threads/${id}`)).status, 404);
    assert.equal((await ravi.post(`/api/me/threads/${id}/messages`, { body: 'hi' })).status, 404);
    assert.equal((await ravi.get('/api/me/threads')).body.threads.length, 0);
  });

  test('a patient session does not open the desk, nor the desk a patient account', async () => {
    assert.equal((await asha.get('/api/desk/threads')).status, 401);
    assert.equal((await client(srv.base).get('/api/desk/threads')).status, 401);
    assert.equal((await desk.get('/api/me/threads')).status, 401);
    assert.equal((await client(srv.base).post('/api/desk/login', { password: 'guess' })).status, 400);
  });

  test('empty and over-long messages are refused, not trimmed', async () => {
    assert.equal((await asha.post('/api/me/threads', { body: '   ' })).status, 400);
    assert.equal((await asha.post('/api/me/threads', { body: 'x'.repeat(4001) })).status, 400);
  });

  test('erasing an account removes its conversations, replies included', async () => {
    const c = client(srv.base);
    await c.signIn('9800000009');
    const id = (await c.post('/api/me/threads', { body: 'bye' })).body.thread.id;
    await desk.post(`/api/desk/threads/${id}/messages`, { body: 'reply' });
    assert.equal((await c.del('/api/me/account')).status, 200);
    assert.equal((await srv.db.get('SELECT COUNT(*) n FROM messages WHERE thread_id = ?', [id])).n, 0);
    assert.equal((await desk.get(`/api/desk/threads/${id}`)).status, 404);
  });

  test('parallel writes all land', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => ravi.post('/api/me/threads', { body: `m${i}` })));
    const { threads } = (await ravi.get('/api/me/threads')).body;
    assert.equal(new Set(threads.map((t) => t.last_body)).size, 12);
  });
});

describe('hosting', () => {
  test('health answers without a session', async () => {
    const srv = await startServer();
    assert.deepEqual((await client(srv.base).get('/api/health')).body, { ok: true });
    await srv.close();
  });

  test('the desk stays shut without a long enough password', async () => {
    for (const DESK_PASSWORD of [undefined, '', 'short']) {
      const srv = await startServer({ NODE_ENV: 'production', DESK_PASSWORD });
      const r = await client(srv.base).post('/api/desk/login', { password: DESK_PASSWORD });
      assert.equal(r.status, 503);
      assert.match(r.body.error, /DESK_PASSWORD/, 'says what to fix, in production too');
      await srv.close();
    }
  });

  test('changing the desk password signs old desk sessions out', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mednav-')), 'a.db');
    const one = await startServer(ENV, file);
    const d = client(one.base);
    await d.post('/api/desk/login', { password: DESK });
    const cookie = d.cookie();
    await one.close();
    const two = await startServer({ ...ENV, DESK_PASSWORD: 'a different long one' }, file);
    assert.equal((await fetch(`${two.base}/api/desk/threads`, { headers: { cookie } })).status, 401);
    await two.close();
  });

  test('TRUST_PROXY=1 limits each visitor separately', async () => {
    const srv = await startServer({ NODE_ENV: 'test', TRUST_PROXY: '1', AUTH_RATE_LIMIT: '2' });
    const ask = async (ip) => (await client(srv.base).post('/api/auth/otp',
      { phone: '9876543210' }, { 'x-forwarded-for': ip })).status;
    assert.deepEqual([await ask('203.0.113.1'), await ask('203.0.113.1'), await ask('203.0.113.1')], [200, 200, 429]);
    assert.equal(await ask('203.0.113.2'), 200);
    await srv.close();
  });

  test('a database from the previous version upgrades and keeps its conversations', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mednav-')), 'v1.db');
    const raw = new sqlite3.Database(file);
    await new Promise((res, rej) => raw.exec(`${V1}
      PRAGMA user_version = 1;
      INSERT INTO users (id, phone, created_at) VALUES (1, '9800000001', 1);
      INSERT INTO profiles (user_id, name, onboarded) VALUES (1, 'Asha', '1');
      INSERT INTO consult_requests (id, user_id, channel, topic, status, created_ts) VALUES ('cr_1', 1, 'chat', 'x', 'open', 1);
      INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (1, 'cr_1', 'patient', 'old question', 1);
      INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (1, 'cr_1', 'doctor', 'canned', 2);
      INSERT INTO records (id, user_id, title) VALUES ('rec_1', 1, 'Fasting 142');`,
    (e) => (e ? rej(e) : res())));
    await new Promise((r) => raw.close(r));

    const srv = await startServer(ENV, file);
    const c = client(srv.base);
    assert.equal((await c.signIn('9800000001')).body.profile.name, 'Asha');
    const t = (await c.get('/api/me/threads/cr_1')).body;
    assert.deepEqual(t.messages.map((m) => m.sender), ['patient', 'automatic']);
    assert.equal(t.thread.waiting, true, 'an automatic reply does not count as an answer');
    assert.equal((await srv.db.get('SELECT COUNT(*) n FROM records')).n, 1, 'patient data is kept');
    await srv.close();
  });
});
