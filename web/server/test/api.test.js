/**
 * API tests: run with `npm test -w server` (Node's built-in test runner).
 *
 * Each suite gets a fresh in-memory database and a server on a random port.
 * The emphasis is on what the move from phone to server introduced - sign-in,
 * isolation between patients, ratings that reach everyone without being
 * stackable - plus parity with the Android app's results for the same seed.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';

import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

async function startServer(env = { NODE_ENV: 'test' }) {
  const db = await openDb(':memory:');
  const app = createApp(db, { env, clientDir: null, version: 'test' });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    db,
    base,
    async close() {
      await new Promise((r) => server.close(r));
      await db.close();
    }
  };
}

/** A tiny cookie-keeping client, one per simulated patient. */
function client(base) {
  let cookie = '';
  async function call(method, path, body, headers = {}) {
    const res = await fetch(base + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(cookie ? { cookie } : {}),
        ...headers
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    let json = null;
    try { json = await res.json(); } catch { json = null; }
    return { status: res.status, body: json, headers: res.headers };
  }
  return {
    get: (p, h) => call('GET', p, undefined, h),
    post: (p, b, h) => call('POST', p, b ?? {}, h),
    put: (p, b) => call('PUT', p, b ?? {}),
    patch: (p, b) => call('PATCH', p, b ?? {}),
    del: (p) => call('DELETE', p),
    async signIn(phone) {
      const otp = await call('POST', '/api/auth/otp', { phone });
      assert.equal(otp.status, 200, JSON.stringify(otp.body));
      const v = await call('POST', '/api/auth/verify', { phone, otp: otp.body.demoOtp });
      assert.equal(v.status, 200, JSON.stringify(v.body));
      return v;
    },
    cookie: () => cookie
  };
}

describe('sign-in', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  test('demo OTP round trip creates a session cookie', async () => {
    const c = client(srv.base);
    const v = await c.signIn('9876543210');
    assert.equal(v.body.profile.phone, '9876543210');
    assert.match(c.cookie(), /^mednav_session=/);
    const cookieHeader = v.headers.get('set-cookie');
    assert.match(cookieHeader, /HttpOnly/i);
    assert.match(cookieHeader, /SameSite=Lax/i);
    assert.equal((await c.get('/api/me/profile')).status, 200);
  });

  test('rejects malformed numbers, wrong codes, and too many attempts', async () => {
    const c = client(srv.base);
    assert.equal((await c.post('/api/auth/otp', { phone: '12345' })).status, 400);
    assert.equal((await c.post('/api/auth/otp', { phone: '5876543210' })).status, 400);

    const otp = await c.post('/api/auth/otp', { phone: '9123456780' });
    const wrong = otp.body.demoOtp === '1111' ? '2222' : '1111';
    for (let i = 0; i < 5; i++) {
      assert.equal((await c.post('/api/auth/verify', { phone: '9123456780', otp: wrong })).status, 400);
    }
    // Sixth try is locked out even with the right code.
    const locked = await c.post('/api/auth/verify', { phone: '9123456780', otp: otp.body.demoOtp });
    assert.equal(locked.status, 429);
  });

  test('a used code cannot be replayed', async () => {
    const c = client(srv.base);
    const otp = await c.post('/api/auth/otp', { phone: '9000000001' });
    assert.equal((await c.post('/api/auth/verify', { phone: '9000000001', otp: otp.body.demoOtp })).status, 200);
    const again = await client(srv.base).post('/api/auth/verify',
      { phone: '9000000001', otp: otp.body.demoOtp });
    assert.equal(again.status, 400);
  });

  test('accepts +91 and leading-zero forms of the same number', async () => {
    const c = client(srv.base);
    const otp = await c.post('/api/auth/otp', { phone: '+91 98765 11111' });
    assert.equal(otp.body.phone, '9876511111');
  });

  test('patient endpoints need a session; logout ends it', async () => {
    const anon = client(srv.base);
    assert.equal((await anon.get('/api/me/bookings')).status, 401);
    const c = client(srv.base);
    await c.signIn('9876500000');
    const cookie = c.cookie();
    assert.equal((await c.post('/api/auth/logout')).status, 200);
    const replay = await fetch(srv.base + '/api/me/profile', { headers: { cookie } });
    assert.equal(replay.status, 401, 'a logged-out token must stop working');
  });

  test('cross-site writes are refused by Origin', async () => {
    const c = client(srv.base);
    await c.signIn('9876500001');
    const res = await c.post('/api/me/records', { title: 'x' }, { origin: 'https://evil.example' });
    assert.equal(res.status, 403);
  });
});

describe('behind a hosting proxy', () => {
  test('health check answers without a session', async () => {
    const srv = await startServer();
    try {
      assert.deepEqual((await client(srv.base).get('/api/health')).body, { ok: true });
    } finally {
      await srv.close();
    }
  });

  test('TRUST_PROXY=1 rate-limits each visitor separately, not all together', async () => {
    const srv = await startServer({ NODE_ENV: 'test', TRUST_PROXY: '1', AUTH_RATE_LIMIT: '2' });
    try {
      const ask = async (ip) => (await client(srv.base).post('/api/auth/otp',
        { phone: '9876543210' }, { 'x-forwarded-for': ip })).status;
      assert.deepEqual([await ask('203.0.113.1'), await ask('203.0.113.1'), await ask('203.0.113.1')],
        [200, 200, 429]);
      assert.equal(await ask('203.0.113.2'), 200, 'a second visitor has their own allowance');
    } finally {
      await srv.close();
    }
  });
});

describe('demo OTP in production', () => {
  test('is off unless deliberately enabled', async () => {
    const srv = await startServer({ NODE_ENV: 'production' });
    try {
      const res = await client(srv.base).post('/api/auth/otp', { phone: '9876543210' });
      assert.equal(res.status, 501);
      assert.equal(res.body.demoOtp, undefined, 'no code may leak to the client');
      assert.equal((await client(srv.base).get('/api/config')).body.demoOtp, false);
    } finally {
      await srv.close();
    }
  });

  test('can be switched on explicitly for a demo deployment', async () => {
    const srv = await startServer({ NODE_ENV: 'production', DEMO_OTP: 'true' });
    try {
      const res = await client(srv.base).post('/api/auth/otp', { phone: '9876543210' });
      assert.equal(res.status, 200);
      assert.match(res.body.demoOtp, /^\d{4}$/);
    } finally {
      await srv.close();
    }
  });
});

describe('reference data matches the Android app', () => {
  let srv;
  before(async () => { srv = await startServer(); });
  after(() => srv.close());

  test('bootstrap lists the pilot cities and specialties', async () => {
    const b = (await client(srv.base).get('/api/bootstrap')).body;
    assert.deepEqual(b.cities, ['Cooch Behar', 'Durgapur', 'Jalpaiguri', 'Kolkata', 'Siliguri']);
    assert.equal(b.specialties.length, 13);
    assert.equal(b.insurers.length, 6);
  });

  test('the Siliguri diabetes search ranks like the phone does', async () => {
    const r = (await client(srv.base).get(
      '/api/doctors?specialty=Endocrinology&city=Siliguri&sort=value')).body;
    assert.deepEqual(r.doctors.map((d) => d.name),
      ['Dr. Meenakshi Rai', 'Dr. Ananya Basu', 'Dr. Rajib Sarkar']);
    assert.equal(r.doctors[0].feeBand, 'Rs 10-50');
  });

  test('cashless needs both the doctor and the hospital to take the insurer', async () => {
    const r = (await client(srv.base).get(
      '/api/doctors?specialty=Endocrinology&city=Siliguri&insurerId=ins_sanjeevani')).body;
    assert.deepEqual(r.doctors.map((d) => d.id).sort(), ['d_001', 'd_002']);
    assert.ok(r.doctors.every((d) => d.cashlessForYou));
  });

  test('fee filter and sort', async () => {
    const r = (await client(srv.base).get('/api/doctors?city=Siliguri&maxFee=300&sort=fee')).body;
    assert.ok(r.doctors.length > 0);
    assert.ok(r.doctors.every((d) => d.opd_fee_min <= 300));
    const fees = r.doctors.map((d) => d.opd_fee_min);
    assert.deepEqual(fees, [...fees].sort((a, b) => a - b));
  });

  test('estimate floors on the cheapest partner lab, not the band minimum', async () => {
    const e = (await client(srv.base).get('/api/estimate?city=Siliguri&tests=hba1c,fbs,lipid')).body;
    assert.equal(e.testsTypicalMin, 810);
    assert.equal(e.testsBestTotal, 890);
    assert.equal(e.totalMin, 890);
    assert.equal(e.totalMax, 1750);
    assert.equal(e.savings, 860);
  });

  test('triage routes plain words to a specialty with red flags', async () => {
    const t = (await client(srv.base).post('/api/triage', { text: 'sugar high and always thirsty' })).body;
    assert.equal(t.matches[0].specialty, 'Endocrinology');
    assert.match(t.matches[0].red_flags, /emergency room/);
  });

  test('insurance check: network vs non-network hospital', async () => {
    const c = client(srv.base);
    const yes = (await c.get('/api/insurance/check?insurerId=ins_sanjeevani&hospitalId=h_tvm')).body;
    assert.equal(yes.network, true);
    assert.equal(yes.route, 'cashless');
    const no = (await c.get('/api/insurance/check?insurerId=ins_sanjeevani&hospitalId=h_hmt')).body;
    assert.equal(no.network, false);
    assert.ok(no.checklist.includes('Enough money or a card for the deposit'));
  });

  test('the consultant is published by role, with the email channel', async () => {
    const team = (await client(srv.base).get('/api/consult')).body;
    assert.equal(team.team.length, 1);
    assert.equal(team.team[0].name, 'Our Lead Consultant');
    assert.equal(team.team[0].email, 'do3rs.and.th1nkers@gmail.com');
    assert.equal(team.topics.length, 9);
  });
});

describe('patient data', () => {
  let srv;
  let asha;
  let ravi;
  before(async () => {
    srv = await startServer();
    asha = client(srv.base);
    ravi = client(srv.base);
    await asha.signIn('9800000001');
    await ravi.signIn('9800000002');
    await asha.put('/api/me/profile', {
      name: 'Asha Devi', city: 'Siliguri', insurer_id: 'ins_sanjeevani', plan: 'Silver', onboarded: '1'
    });
  });
  after(() => srv.close());

  test('profile only accepts known fields', async () => {
    const p = (await asha.put('/api/me/profile', { name: 'Asha Devi', is_admin: '1' })).body.profile;
    assert.equal(p.name, 'Asha Devi');
    assert.equal(p.is_admin, undefined);
  });

  test('booking a teleconsult opens a thread with the doctor', async () => {
    const b = (await asha.post('/api/me/bookings',
      { doctorId: 'd_001', kind: 'tele', slot: 'Now (chat)' })).body;
    const msgs = (await asha.get(`/api/me/threads/${b.bookingId}/messages`)).body.messages;
    assert.match(msgs[0].body, /I am Dr\. Ananya Basu/);
    const reply = (await asha.post(`/api/me/threads/${b.bookingId}/messages`,
      { body: 'my hba1c is 8.4' })).body.messages;
    assert.match(reply.at(-1).body, /HbA1c/);
  });

  test('teleconsult is refused for a doctor who does not offer it', async () => {
    const res = await asha.post('/api/me/bookings', { doctorId: 'd_003', kind: 'tele' });
    assert.equal(res.status, 400);
  });

  test("one patient cannot read or write another's threads, bookings or records", async () => {
    const b = (await asha.post('/api/me/bookings', { doctorId: 'd_001', kind: 'tele' })).body;
    assert.equal((await ravi.get(`/api/me/threads/${b.bookingId}/messages`)).status, 404);
    assert.equal((await ravi.post(`/api/me/threads/${b.bookingId}/messages`, { body: 'hi' })).status, 404);
    assert.equal((await ravi.patch(`/api/me/bookings/${b.bookingId}`, { status: 'cancelled' })).status, 404);
    assert.equal((await ravi.get('/api/me/bookings')).body.bookings.length, 0);

    const rec = (await asha.post('/api/me/records', { title: 'Fasting 142', kind: 'reading' })).body;
    const recId = rec.records[0].id;
    await ravi.del(`/api/me/records/${recId}`);
    assert.equal((await asha.get('/api/me/records')).body.records.length, 1, 'ravi must not delete it');
    assert.equal((await ravi.post('/api/me/records', { id: recId, title: 'hijack' })).status, 404);
  });

  test('consult chat answers in the thread; email records the request', async () => {
    const chat = (await asha.post('/api/me/consult/requests', {
      channel: 'chat', topic: 'Which doctor should I see?',
      note: 'sugar is high and I do not know which doctor to see'
    })).body;
    const msgs = (await asha.get(`/api/me/threads/${chat.requestId}/messages`)).body.messages;
    assert.match(msgs[0].body, /Namaskar Asha, you are through to the Medical Navigator Care Desk/);
    assert.match(msgs.at(-1).body, /start with a physician/);

    const email = (await asha.post('/api/me/consult/requests', { channel: 'email', note: 'x' })).body;
    assert.equal(email.channel, 'email');
    assert.equal(email.requests.length, 2);
    // Unknown channels collapse to chat rather than inventing a new one.
    const odd = (await asha.post('/api/me/consult/requests', { channel: 'whatsapp' })).body;
    assert.equal(odd.channel, 'chat');
  });

  test('ratings reach every patient, once per visit, and only for your own visit', async () => {
    const before = (await ravi.get('/api/doctors/d_001')).body.doctor;
    const b = (await asha.post('/api/me/bookings', { doctorId: 'd_001', kind: 'opd' })).body;

    // Ravi cannot rate Asha's visit.
    assert.equal((await ravi.post('/api/me/ratings',
      { bookingId: b.bookingId, targetKind: 'doctor', stars: 1 })).status, 404);

    assert.equal((await asha.post('/api/me/ratings',
      { bookingId: b.bookingId, targetKind: 'doctor', stars: 5, comment: 'Explained everything' })).status, 200);
    // A second rating of the same doctor for the same visit is refused.
    assert.equal((await asha.post('/api/me/ratings',
      { bookingId: b.bookingId, targetKind: 'doctor', stars: 5 })).status, 409);

    const afterR = (await ravi.get('/api/doctors/d_001')).body.doctor;
    assert.equal(afterR.rating_count, before.rating_count + 1, 'Ravi sees the new rating count');
    assert.ok(afterR.reviews.some((r) => r.comment === 'Explained everything'));
    assert.equal((await asha.post('/api/me/ratings',
      { bookingId: b.bookingId, targetKind: 'doctor', stars: 9 })).status, 400);
  });

  test('a rating names its target from the booking, not from the request', async () => {
    const b = (await asha.post('/api/me/bookings', { doctorId: 'd_004', kind: 'opd' })).body;
    const victim = (await ravi.get('/api/doctors/d_006')).body.doctor.rating_count;
    await asha.post('/api/me/ratings',
      { bookingId: b.bookingId, targetKind: 'doctor', targetId: 'd_006', stars: 1 });
    assert.equal((await ravi.get('/api/doctors/d_006')).body.doctor.rating_count, victim,
      'a smuggled targetId must not land on another doctor');
  });

  test('metrics count this patient only', async () => {
    await ravi.get('/api/doctors?city=Kolkata');
    const a = (await asha.get('/api/me/metrics')).body.funnel;
    const r = (await ravi.get('/api/me/metrics')).body.funnel;
    assert.ok(a.bookings >= 3);
    assert.equal(r.bookings, 0);
    assert.ok(a.consultRequests >= 2);
    assert.equal(r.consultRequests, 0);
  });

  test('erasing the account removes the patient and their ratings', async () => {
    const temp = client(srv.base);
    await temp.signIn('9800000009');
    const b = (await temp.post('/api/me/bookings', { doctorId: 'd_009', kind: 'opd' })).body;
    const base = (await ravi.get('/api/doctors/d_009')).body.doctor.rating_count;
    await temp.post('/api/me/ratings', { bookingId: b.bookingId, targetKind: 'doctor', stars: 5 });
    assert.equal((await ravi.get('/api/doctors/d_009')).body.doctor.rating_count, base + 1);

    assert.equal((await temp.del('/api/me/account')).status, 200);
    assert.equal((await temp.get('/api/me/profile')).status, 401);
    assert.equal((await ravi.get('/api/doctors/d_009')).body.doctor.rating_count, base);
    const left = await srv.db.get('SELECT COUNT(*) AS n FROM bookings WHERE id = ?', [b.bookingId]);
    assert.equal(left.n, 0);
  });
});

describe('concurrency', () => {
  test('parallel writes from many patients all land, none interleave', async () => {
    const srv = await startServer({ NODE_ENV: 'test', AUTH_RATE_LIMIT: '1000' });
    try {
      const patients = await Promise.all(Array.from({ length: 8 }, async (_, i) => {
        const c = client(srv.base);
        await c.signIn(`97000000${String(i).padStart(2, '0')}`);
        return c;
      }));
      await Promise.all(patients.flatMap((c) => [
        c.post('/api/me/bookings', { doctorId: 'd_001', kind: 'tele' }),
        c.post('/api/me/consult/requests', { channel: 'chat', note: 'which doctor' }),
        c.post('/api/me/records', { title: 'reading' })
      ]));
      for (const c of patients) {
        assert.equal((await c.get('/api/me/bookings')).body.bookings.length, 1);
        assert.equal((await c.get('/api/me/records')).body.records.length, 1);
      }
      const threads = await srv.db.get('SELECT COUNT(DISTINCT thread_id) AS n FROM messages');
      assert.equal(threads.n, 16);
    } finally {
      await srv.close();
    }
  });
});
