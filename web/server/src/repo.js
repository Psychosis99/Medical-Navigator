/**
 * Every read and write the API performs: a port of the Android app's Repo.java.
 *
 * The logic and the response shapes match the phone, so the two UIs render the
 * same data the same way. Two things differ because a server holds many
 * patients: every patient query is scoped to the signed-in user, and identity
 * that the phone took on trust (which doctor a rating is for, which thread a
 * message belongs to) is derived here from rows the user owns.
 */
import crypto from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const newId = (prefix) => `${prefix}_${crypto.randomUUID()}`;
const now = () => Date.now();

function csvToArray(csv) {
  if (!csv) return [];
  return String(csv).split(',').map((s) => s.trim()).filter(Boolean);
}

function csvHas(csv, value) {
  if (!csv || !value) return false;
  return (',' + String(csv).replace(/ /g, '') + ',').includes(',' + value + ',');
}

const PROFILE_KEYS = ['name', 'age', 'sex', 'city', 'conditions', 'insurer_id', 'plan',
  'abha', 'lang', 'onboarded', 'guide_seen'];

async function profileRow(db, userId) {
  if (!userId) return {};
  const row = await db.get('SELECT * FROM profiles WHERE user_id = ?', [userId]);
  const user = await db.get('SELECT phone FROM users WHERE id = ?', [userId]);
  const out = {};
  if (row) for (const k of PROFILE_KEYS) if (row[k] !== null && row[k] !== undefined) out[k] = row[k];
  if (user) out.phone = user.phone;
  return out;
}

async function event(db, userId, name, props = '') {
  await db.run('INSERT INTO events (user_id, name, props, ts) VALUES (?, ?, ?, ?)',
    [userId, String(name).slice(0, 64), String(props).slice(0, 256), now()]);
}

// ---------------------------------------------------------------------------
// bootstrap / profile
// ---------------------------------------------------------------------------

export async function bootstrap(db, userId) {
  return {
    ok: true,
    profile: await profileRow(db, userId),
    cities: (await db.all('SELECT DISTINCT city FROM hospitals ORDER BY city')).map((r) => r.city),
    specialties: (await db.all('SELECT DISTINCT specialty FROM doctors ORDER BY specialty'))
      .map((r) => r.specialty),
    insurers: await db.all('SELECT * FROM insurers ORDER BY kind DESC, name'),
    conditions: await db.all(
      'SELECT id, label, specialty, tests, red_flags FROM conditions ORDER BY label'),
    tests: await db.all('SELECT * FROM tests ORDER BY name')
  };
}

export async function getProfile(db, userId) {
  return { ok: true, profile: await profileRow(db, userId) };
}

export async function saveProfile(db, userId, patch) {
  const keys = PROFILE_KEYS.filter((k) => Object.prototype.hasOwnProperty.call(patch, k));
  await db.tx(async (t) => {
    await t.run('INSERT OR IGNORE INTO profiles (user_id) VALUES (?)', [userId]);
    for (const k of keys) {
      // k comes from the fixed whitelist above, never from the request.
      await t.run(`UPDATE profiles SET ${k} = ? WHERE user_id = ?`,
        [String(patch[k] ?? '').slice(0, 200), userId]);
    }
  });
  return { ok: true, profile: await profileRow(db, userId) };
}

// ---------------------------------------------------------------------------
// doctor / hospital search
// ---------------------------------------------------------------------------

function decorateDoctor(d, insurerId) {
  const feeMin = Number(d.opd_fee_min);
  const feeMax = Number(d.opd_fee_max);
  d.feeBand = feeMin === feeMax ? `Rs ${feeMin}` : `Rs ${feeMin}-${feeMax}`;
  d.teleAvailable = Number(d.tele_fee) > 0;
  const doctorTakes = !!insurerId && csvHas(d.insurers, insurerId);
  const hospitalTakes = !!insurerId && csvHas(d.cashless, insurerId);
  d.cashlessForYou = doctorTakes && hospitalTakes;
  d.insuranceNote = !insurerId
    ? 'Add your insurance in Profile to see cashless options'
    : (d.cashlessForYou
      ? 'Cashless possible with pre-authorisation'
      : 'Likely reimbursement only - confirm at the hospital desk');
  d.sample = true; // the pilot dataset is illustrative, never a real listing
  return d;
}

const DOCTOR_SELECT = `
  SELECT d.*, h.name AS hospital_name, h.city AS hospital_city, h.area,
         h.type AS hospital_type, h.address, h.distance_km, h.cashless, h.emergency,
         h.beds, h.abdm, h.rating AS hospital_rating, h.phone AS hospital_phone
  FROM doctors_live d LEFT JOIN hospitals_live h ON h.id = d.hospital_id`;

/**
 * The core search: specialty + city + affordability + whether the doctor's
 * hospital actually settles the patient's insurer. "value" ranks rating per
 * rupee so the cheapest trustworthy option surfaces.
 */
export async function searchDoctors(db, userId, q) {
  const where = ['1=1'];
  const args = [];
  if (q.specialty) { where.push('d.specialty = ?'); args.push(q.specialty); }
  if (q.city) { where.push('d.city = ?'); args.push(q.city); }
  if (q.q && String(q.q).trim()) {
    const like = `%${String(q.q).trim()}%`;
    where.push(`(d.name LIKE ? OR d.specialty LIKE ? OR h.name LIKE ?
                 OR d.qualification LIKE ? OR d.languages LIKE ?)`);
    args.push(like, like, like, like, like);
  }
  const maxFee = Number(q.maxFee) || 0;
  if (maxFee > 0) { where.push('d.opd_fee_min <= ?'); args.push(maxFee); }
  if (q.insurerId) {
    // Cashless only counts when the hospital settles it, not just the doctor.
    where.push("(',' || d.insurers || ',' LIKE ?) AND (',' || IFNULL(h.cashless,'') || ',' LIKE ?)");
    args.push(`%,${q.insurerId},%`, `%,${q.insurerId},%`);
  }
  if (truthy(q.teleOnly)) where.push('d.tele_fee > 0');
  if (truthy(q.govtSchemeOnly)) where.push('d.govt_scheme = 1');
  const minRating = Number(q.minRating) || 0;
  if (minRating > 0) { where.push('d.rating >= ?'); args.push(minRating); }
  const maxDistance = Number(q.maxDistance) || 0;
  if (maxDistance > 0) { where.push('IFNULL(h.distance_km, 0) <= ?'); args.push(maxDistance); }

  const ORDER = {
    fee: 'd.opd_fee_min ASC, d.rating DESC',
    rating: 'd.rating DESC, d.rating_count DESC',
    distance: 'IFNULL(h.distance_km, 999) ASC, d.rating DESC',
    experience: 'd.exp_years DESC, d.rating DESC',
    // high rating per rupee, nudged toward doctors more patients have rated
    value: '(d.rating * 220.0 + MIN(d.rating_count, 300) * 0.35) / (d.opd_fee_min + 120.0) DESC'
  };
  const order = ORDER[q.sort] || ORDER.value;

  const rows = await db.all(
    `${DOCTOR_SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 60`, args);
  const insurerId = q.insurerId || (await profileRow(db, userId)).insurer_id || '';
  rows.forEach((d) => decorateDoctor(d, insurerId));
  if (userId) await event(db, userId, 'search', `${q.specialty || 'any'}@${q.city || 'any'}`);
  return { ok: true, doctors: rows, count: rows.length };
}

function truthy(v) {
  return v === true || v === 'true' || v === '1' || v === 1;
}

export async function doctor(db, userId, id) {
  const d = await db.get(`${DOCTOR_SELECT} WHERE d.id = ?`, [id]);
  if (!d) throw new HttpError(404, `no such doctor: ${id}`);
  decorateDoctor(d, (await profileRow(db, userId)).insurer_id || '');

  // Tests a doctor of this specialty commonly advises, from the rule table.
  const codes = [];
  for (const c of await db.all('SELECT tests FROM conditions WHERE specialty = ? LIMIT 3',
    [d.specialty])) {
    for (const code of csvToArray(c.tests)) if (!codes.includes(code)) codes.push(code);
  }
  d.commonTests = await testDetails(db, codes, d.city);
  d.reviews = await db.all(
    `SELECT stars, comment, ts FROM ratings WHERE target_kind = 'doctor' AND target_id = ?
     AND comment <> '' ORDER BY ts DESC LIMIT 10`, [id]);
  if (userId) await event(db, userId, 'doctor_view', id);
  return { ok: true, doctor: d };
}

export async function hospitals(db, userId, q) {
  const where = ['1=1'];
  const args = [];
  if (q.city) { where.push('city = ?'); args.push(q.city); }
  if (q.insurerId) { where.push("(',' || cashless || ',' LIKE ?)"); args.push(`%,${q.insurerId},%`); }
  if (truthy(q.emergencyOnly)) where.push('emergency = 1');
  const maxDistance = Number(q.maxDistance) || 0;
  if (maxDistance > 0) { where.push('distance_km <= ?'); args.push(maxDistance); }

  const rows = await db.all(
    `SELECT * FROM hospitals_live WHERE ${where.join(' AND ')} ORDER BY distance_km ASC`, args);
  const mine = (await profileRow(db, userId)).insurer_id || '';
  for (const h of rows) {
    const forWhom = q.insurerId || mine;
    h.cashlessForYou = !!forWhom && csvHas(h.cashless, forWhom);
    h.insurerNames = await insurerNames(db, h.cashless);
    h.doctorCount = (await db.get('SELECT COUNT(*) AS n FROM doctors WHERE hospital_id = ?',
      [h.id])).n;
    h.sample = true;
  }
  return { ok: true, hospitals: rows };
}

async function insurerNames(db, csv) {
  const ids = csvToArray(csv);
  if (!ids.length) return [];
  const rows = await db.all(
    `SELECT id, name FROM insurers WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
  const byId = Object.fromEntries(rows.map((r) => [r.id, r.name]));
  return ids.map((id) => byId[id]).filter(Boolean);
}

// ---------------------------------------------------------------------------
// cost guidance
// ---------------------------------------------------------------------------

/** Joins test metadata with the cheapest partner-lab price in the city. */
async function testDetails(db, codes, city) {
  const out = [];
  for (const raw of codes) {
    const code = String(raw).trim();
    if (!code) continue;
    const t = (await db.get('SELECT * FROM tests WHERE code = ?', [code]))
      || { code, name: code, typical_min: 0, typical_max: 0 };
    const best = city
      ? await db.get(
        `SELECT l.name, lt.price FROM lab_tests lt JOIN labs l ON l.id = lt.lab_id
         WHERE lt.test_code = ? AND l.city = ? ORDER BY lt.price ASC LIMIT 1`, [code, city])
      : await db.get(
        `SELECT l.name, lt.price FROM lab_tests lt JOIN labs l ON l.id = lt.lab_id
         WHERE lt.test_code = ? ORDER BY lt.price ASC LIMIT 1`, [code]);
    if (best) { t.bestLab = best.name; t.bestPrice = best.price; }
    out.push(t);
  }
  return out;
}

export async function labs(db, q) {
  const codes = csvToArray(q.tests);
  const rows = q.city
    ? await db.all('SELECT * FROM labs WHERE city = ? ORDER BY rating DESC', [q.city])
    : await db.all('SELECT * FROM labs ORDER BY city, rating DESC');
  for (const lab of rows) {
    lab.tests = [];
    lab.total = 0;
    lab.missing = 0;
    for (const code of codes) {
      const p = await db.get('SELECT price FROM lab_tests WHERE lab_id = ? AND test_code = ?',
        [lab.id, code]);
      const t = await db.get('SELECT name FROM tests WHERE code = ?', [code]);
      lab.tests.push({ code, name: t ? t.name : code, price: p ? p.price : null });
      if (p) lab.total += p.price; else lab.missing++;
    }
    lab.sample = true;
  }
  return { ok: true, labs: rows };
}

/**
 * What will this actually cost me: OPD band plus the test set, against both the
 * usual city band and the cheapest partner lab. The floor is what we can point
 * the patient to, not the theoretical bottom of the band.
 */
export async function estimate(db, q) {
  let city = q.city || '';
  const codes = csvToArray(q.tests);
  let doc = null;
  let opdMin = 0;
  let opdMax = 0;
  if (q.doctorId) {
    doc = await db.get(
      `SELECT id, name, specialty, opd_fee_min, opd_fee_max, tele_fee, city
       FROM doctors WHERE id = ?`, [q.doctorId]);
    if (doc) {
      opdMin = doc.opd_fee_min;
      opdMax = doc.opd_fee_max;
      if (!city) city = doc.city;
    }
  }
  const tests = await testDetails(db, codes, city);
  let typicalMin = 0;
  let typicalMax = 0;
  let bestTotal = 0;
  for (const t of tests) {
    typicalMin += Number(t.typical_min) || 0;
    typicalMax += Number(t.typical_max) || 0;
    bestTotal += t.bestPrice !== undefined ? t.bestPrice : (Number(t.typical_max) || 0);
  }
  return {
    ok: true,
    doctor: doc,
    city,
    tests,
    opdMin,
    opdMax,
    testsTypicalMin: typicalMin,
    testsTypicalMax: typicalMax,
    testsBestTotal: bestTotal,
    totalMin: opdMin + bestTotal,
    totalMax: opdMax + typicalMax,
    savings: Math.max(0, typicalMax - bestTotal),
    labs: (await labs(db, { city, tests: codes.join(',') })).labs
  };
}

// ---------------------------------------------------------------------------
// triage (rule-based, deliberately not AI)
// ---------------------------------------------------------------------------

export async function triage(db, userId, text) {
  const lower = String(text || '').toLowerCase();
  const city = (await profileRow(db, userId)).city || '';
  const matches = [];
  for (const cond of await db.all('SELECT * FROM conditions')) {
    let score = 0;
    for (const kw of csvToArray(cond.keywords).map((k) => k.toLowerCase())) {
      if (kw.length > 1 && lower.includes(kw)) score += kw.length;
    }
    if (lower.length > 2 && cond.label.toLowerCase().includes(lower)) score += 5;
    if (score > 0) {
      cond.score = score;
      cond.testDetails = await testDetails(db, csvToArray(cond.tests), city);
      matches.push(cond);
    }
  }
  matches.sort((a, b) => b.score - a.score);
  if (userId) await event(db, userId, 'triage', String(text || '').slice(0, 120));
  return { ok: true, matches, query: text };
}

// ---------------------------------------------------------------------------
// bookings, threads, ratings
// ---------------------------------------------------------------------------

export async function createBooking(db, userId, a) {
  const d = await db.get('SELECT * FROM doctors WHERE id = ?', [a.doctorId]);
  if (!d) throw new HttpError(404, 'no such doctor');
  const kind = a.kind === 'opd' ? 'opd' : 'tele';
  if (kind === 'tele' && !(d.tele_fee > 0)) {
    throw new HttpError(400, 'this doctor does not offer teleconsults');
  }
  const id = newId('bk');
  await db.tx(async (t) => {
    await t.run(
      `INSERT INTO bookings (id, user_id, doctor_id, kind, slot, status, fee, created_ts, reason)
       VALUES (?, ?, ?, ?, ?, 'confirmed', ?, ?, ?)`,
      [id, userId, d.id, kind, String(a.slot || '').slice(0, 80),
        kind === 'tele' ? d.tele_fee : d.opd_fee_min, now(), String(a.reason || '').slice(0, 1000)]);
    if (kind === 'tele') {
      await t.run('INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (?, ?, ?, ?, ?)',
        [userId, id, 'doctor', `Namaskar, I am ${d.name} (${d.specialty}). The first 10 minutes of`
          + ' this chat are free. Please tell me what is troubling you, since when, and share any'
          + ' recent test reports.', now()]);
    }
    await t.run('INSERT INTO events (user_id, name, props, ts) VALUES (?, ?, ?, ?)',
      [userId, 'booking_created', `kind=${kind};doctor=${d.id}`, now()]);
  });
  return { ok: true, bookingId: id, bookings: (await listBookings(db, userId)).bookings };
}

export async function listBookings(db, userId) {
  const rows = await db.all(
    `SELECT b.*, d.name AS doctor_name, d.specialty, d.tele_fee, d.hospital_id,
            h.name AS hospital_name, h.address, h.phone AS hospital_phone, h.city AS hospital_city,
            (SELECT COUNT(*) FROM messages m WHERE m.thread_id = b.id) AS messageCount
     FROM bookings b
     LEFT JOIN doctors d ON d.id = b.doctor_id
     LEFT JOIN hospitals h ON h.id = d.hospital_id
     WHERE b.user_id = ? ORDER BY b.created_ts DESC`, [userId]);
  return { ok: true, bookings: rows };
}

const BOOKING_STATUSES = ['confirmed', 'completed', 'cancelled'];

export async function updateBooking(db, userId, id, status) {
  if (!BOOKING_STATUSES.includes(status)) throw new HttpError(400, 'invalid status');
  const r = await db.run('UPDATE bookings SET status = ? WHERE id = ? AND user_id = ?',
    [status, id, userId]);
  if (!r.changes) throw new HttpError(404, 'no such booking');
  await event(db, userId, `booking_${status}`, id);
  return listBookings(db, userId);
}

/**
 * A thread is either a doctor booking or a care-desk request. Returns the
 * specialty its replies should come from, and refuses threads the user does
 * not own - the phone never needed this check, a server does.
 */
async function threadOwner(db, userId, threadId) {
  const b = await db.get(
    `SELECT d.specialty FROM bookings b JOIN doctors d ON d.id = b.doctor_id
     WHERE b.id = ? AND b.user_id = ?`, [threadId, userId]);
  if (b) return b.specialty;
  const c = await db.get(
    `SELECT cn.specialty FROM consult_requests r JOIN consultants cn ON cn.id = r.consultant_id
     WHERE r.id = ? AND r.user_id = ?`, [threadId, userId]);
  if (c) return c.specialty;
  throw new HttpError(404, 'no such conversation');
}

export async function threadMessages(db, userId, threadId) {
  await threadOwner(db, userId, threadId);
  return {
    ok: true,
    messages: await db.all('SELECT id, sender, body, ts FROM messages WHERE thread_id = ? ORDER BY id',
      [threadId])
  };
}

/**
 * Stores the patient's message and answers with the best-matching canned reply
 * for that specialty. A real deployment routes this to a clinician; the rule
 * table keeps the pilot usable, and honest, with nobody online.
 */
export async function sendMessage(db, userId, threadId, body) {
  const text = String(body || '').trim().slice(0, 2000);
  if (!text) throw new HttpError(400, 'message is empty');
  const specialty = await threadOwner(db, userId, threadId);
  const reply = await matchReply(db, specialty, text.toLowerCase());
  await db.tx(async (t) => {
    await t.run('INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (?, ?, ?, ?, ?)',
      [userId, threadId, 'patient', text, now()]);
    await t.run('INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (?, ?, ?, ?, ?)',
      [userId, threadId, 'doctor', reply, now()]);
    await t.run('INSERT INTO events (user_id, name, props, ts) VALUES (?, ?, ?, ?)',
      [userId, 'tele_message', `thread=${threadId}`, now()]);
  });
  return threadMessages(db, userId, threadId);
}

async function matchReply(db, specialty, lower) {
  let best = null;
  let bestScore = 0;
  for (const rule of await db.all('SELECT specialty, keywords, reply FROM chat_rules')) {
    if (rule.specialty !== '*' && rule.specialty !== specialty) continue;
    let score = 0;
    for (const kw of csvToArray(rule.keywords).map((k) => k.toLowerCase())) {
      // a specialty-specific rule outranks a generic one
      if (kw.length > 1 && lower.includes(kw)) score += kw.length + (rule.specialty === '*' ? 0 : 6);
    }
    if (score > bestScore) { bestScore = score; best = rule.reply; }
  }
  return best || 'Thank you, noted. Please also tell me since when this has been going on,'
    + ' what medicines you are already taking, and whether you have diabetes or high blood'
    + ' pressure. If you have recent reports, list the values here.';
}

/**
 * Records a rating against a visit the patient actually booked. The target is
 * derived from the booking, never taken from the request, and each visit can
 * rate each kind of target once - so nobody can stack a provider's score.
 * Ratings fold into everyone's results through the *_live views.
 */
export async function rate(db, userId, a) {
  const kind = a.targetKind;
  if (!['doctor', 'hospital', 'insurance'].includes(kind)) throw new HttpError(400, 'invalid target');
  const stars = Number(a.stars);
  if (!(stars >= 1 && stars <= 5)) throw new HttpError(400, 'stars must be 1-5');
  const b = await db.get(
    `SELECT b.id, b.status, b.doctor_id, d.hospital_id FROM bookings b
     LEFT JOIN doctors d ON d.id = b.doctor_id WHERE b.id = ? AND b.user_id = ?`,
    [a.bookingId, userId]);
  if (!b) throw new HttpError(404, 'no such booking');
  if (b.status === 'cancelled') throw new HttpError(400, 'cannot rate a cancelled visit');

  const targetId = kind === 'doctor' ? b.doctor_id
    : kind === 'hospital' ? b.hospital_id
      : (await profileRow(db, userId)).insurer_id || '';
  try {
    await db.tx(async (t) => {
      await t.run(
        `INSERT INTO ratings (user_id, target_kind, target_id, stars, comment, booking_id, ts)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [userId, kind, targetId, stars, String(a.comment || '').slice(0, 1000), b.id, now()]);
      await t.run('UPDATE bookings SET rated = 1 WHERE id = ?', [b.id]);
      await t.run('INSERT INTO events (user_id, name, props, ts) VALUES (?, ?, ?, ?)',
        [userId, 'rating_submitted', `${kind}=${targetId};stars=${stars}`, now()]);
    });
  } catch (err) {
    if (String(err.message).includes('UNIQUE')) throw new HttpError(409, 'already rated');
    throw err;
  }
  return { ok: true };
}

// ---------------------------------------------------------------------------
// the consultant (the app's primary feature)
// ---------------------------------------------------------------------------

/**
 * "Is the desk open right now", against an hours string like
 * "Mon-Sat, 8:00 AM - 9:00 PM". Evaluated in India time whatever the server's
 * own time zone is - the phone got this for free from its clock.
 */
function withinHours(hours, at = new Date()) {
  if (!hours) return false;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata', weekday: 'short', hour: 'numeric', minute: 'numeric', hour12: false
  }).formatToParts(at).map((p) => [p.type, p.value]));
  if (parts.weekday === 'Sun' && hours.includes('Mon-Sat')) return false;
  const times = [...hours.matchAll(/(\d{1,2}):(\d{2})\s*(AM|PM)/g)].map((m) => {
    let h = Number(m[1]) % 12;
    if (m[3] === 'PM') h += 12;
    return h * 60 + Number(m[2]);
  });
  if (times.length < 2) return true;
  const minutes = (Number(parts.hour) % 24) * 60 + Number(parts.minute);
  return minutes >= times[0] && minutes <= times[1];
}

export async function consultTeam(db, userId) {
  const team = await db.all(
    `SELECT * FROM consultants ORDER BY CASE role WHEN 'primary' THEN 1
     WHEN 'associate' THEN 2 WHEN 'coordinator' THEN 3 ELSE 4 END`);
  for (const c of team) {
    c.helpsWithList = csvToArray(c.helps_with);
    c.languageList = csvToArray(c.languages);
    c.available = withinHours(c.hours);
    c.sample = true;
  }
  return {
    ok: true,
    team,
    topics: await db.all('SELECT * FROM consult_topics'),
    requests: userId ? (await listConsultRequests(db, userId)).requests : []
  };
}

/**
 * Opens a request to the desk. Chat starts a thread at once with a greeting
 * and, if the patient wrote a note, an answer to it. Email records the request;
 * the client hands the patient's own mail app a pre-filled draft.
 */
export async function createConsultRequest(db, userId, a) {
  const channel = a.channel === 'email' ? 'email' : 'chat';
  let c = await db.get('SELECT * FROM consultants WHERE id = ?', [a.consultantId || '']);
  if (!c) c = await db.get("SELECT * FROM consultants WHERE role = 'primary' LIMIT 1");
  if (!c) throw new HttpError(500, 'no consultant seeded');

  const note = String(a.note || '').trim().slice(0, 2000);
  const name = ((await profileRow(db, userId)).name || '').split(' ')[0];
  const reply = note ? await matchReply(db, c.specialty, note.toLowerCase()) : null;
  const id = newId('cr');

  await db.tx(async (t) => {
    await t.run(
      `INSERT INTO consult_requests (id, user_id, consultant_id, channel, topic, note, status, created_ts)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, userId, c.id, channel, String(a.topic || '').slice(0, 120), note,
        channel === 'chat' ? 'open' : 'requested', now()]);
    const msg = (sender, body) => t.run(
      'INSERT INTO messages (user_id, thread_id, sender, body, ts) VALUES (?, ?, ?, ?, ?)',
      [userId, id, sender, body, now()]);
    if (channel === 'chat') {
      await msg('doctor', `Namaskar${name ? ' ' + name : ''}, you are through to the ${c.title}.`
        + ` ${c.sla}. Tell me what is going on in your own words - when it started, what you`
        + ' have already taken, and any report values you have.');
      if (note) {
        await msg('patient', note);
        await msg('doctor', reply);
      }
    } else {
      await msg('doctor', `Request noted. The consultant will reply by email to ${c.email}. ${c.sla}.`);
    }
    await t.run('INSERT INTO events (user_id, name, props, ts) VALUES (?, ?, ?, ?)',
      [userId, 'consult_request', `channel=${channel};consultant=${c.id}`, now()]);
  });

  return {
    ok: true,
    requestId: id,
    consultant: c,
    channel,
    requests: (await listConsultRequests(db, userId)).requests
  };
}

export async function listConsultRequests(db, userId) {
  const rows = await db.all(
    `SELECT r.*, c.name AS consultant_name, c.title AS consultant_title,
            c.role AS consultant_role, c.specialty, c.sla, c.hours,
            (SELECT COUNT(*) FROM messages m WHERE m.thread_id = r.id) AS messageCount
     FROM consult_requests r LEFT JOIN consultants c ON c.id = r.consultant_id
     WHERE r.user_id = ? ORDER BY r.created_ts DESC`, [userId]);
  for (const r of rows) r.channelLabel = r.channel === 'email' ? 'email' : 'chat';
  return { ok: true, requests: rows };
}

export async function updateConsultRequest(db, userId, id, status) {
  if (!['open', 'requested', 'answered', 'closed'].includes(status)) {
    throw new HttpError(400, 'invalid status');
  }
  const r = await db.run('UPDATE consult_requests SET status = ? WHERE id = ? AND user_id = ?',
    [status, id, userId]);
  if (!r.changes) throw new HttpError(404, 'no such request');
  return listConsultRequests(db, userId);
}

// ---------------------------------------------------------------------------
// insurance
// ---------------------------------------------------------------------------

const step = (n, title, detail) => ({ n, title, detail });

/**
 * The question patients ask before leaving home: is this hospital in my
 * network, what do I carry, and what do I say at the desk.
 */
export async function insuranceCheck(db, userId, q) {
  const profile = await profileRow(db, userId);
  const insurerId = q.insurerId || profile.insurer_id || '';
  const plan = q.plan !== undefined ? q.plan : (profile.plan || '');
  const insurer = await db.get('SELECT * FROM insurers WHERE id = ?', [insurerId]) || null;

  let hospital = null;
  let network = false;
  if (q.hospitalId) {
    hospital = await db.get('SELECT * FROM hospitals_live WHERE id = ?', [q.hospitalId]) || null;
    if (hospital) {
      network = csvHas(hospital.cashless, insurerId);
      hospital.insurerNames = await insurerNames(db, hospital.cashless);
      hospital.sample = true;
    }
  }
  const isScheme = !!insurer && insurer.kind === 'scheme';

  const steps = network ? [
    step('1', 'Confirm the hospital is still empanelled',
      'Network lists change. Ask the insurance desk to confirm your insurer is live today'
      + ' before admission.'),
    step('2', isScheme ? 'Go to the scheme help desk' : 'Ask for cashless pre-authorisation',
      isScheme
        ? 'Show your scheme card at the help desk; the hospital raises the pre-authorisation on'
          + ' the state portal.'
        : 'The hospital fills the pre-auth form and sends it to the TPA: at least 48 hours'
          + ' before a planned admission, within 24 hours for an emergency.'),
    step('3', 'Get the approval in writing',
      'Ask for the approved amount and what is excluded. Non-medical consumables and room'
      + ' upgrades are usually your own cost.'),
    step('4', 'Check the final bill line by line',
      'Compare the discharge bill against the approved amount. Query any item you did not'
      + ' consent to.')
  ] : [
    step('1', 'This hospital is not in your cashless network',
      'You can still be treated here, but you will likely pay first and claim later. Check'
      + ' the network list for a nearby alternative.'),
    step('2', 'Inform the insurer within 24 hours',
      'Call the helpline or use the insurer app to intimate the admission. Late intimation'
      + ' is a common reason for a reduced claim.'),
    step('3', 'Collect every original document',
      'Discharge summary, itemised bills, payment receipts, investigation reports and the'
      + " doctor's prescriptions."),
    step('4', 'File within the claim window',
      'Most policies require submission within 30 days of discharge.')
  ];

  const checklist = [
    'Insurance card or policy number',
    isScheme ? 'Scheme smart card (and ration card)' : 'Photo ID (Aadhaar / voter ID)',
    'ABHA / health ID if you have one',
    "Doctor's admission advice letter",
    'Past reports and discharge summaries',
    'A list of your current medicines'
  ];
  if (!network) checklist.push('Enough money or a card for the deposit');

  const clauses = await db.all(
    `SELECT * FROM policy_clauses WHERE insurer_id = ? ${plan ? 'AND plan = ?' : ''}
     ORDER BY CASE kind WHEN 'covered' THEN 1 WHEN 'limit' THEN 2 WHEN 'waiting' THEN 3
     WHEN 'excluded' THEN 4 ELSE 5 END`, plan ? [insurerId, plan] : [insurerId]);

  const networkHospitals = (await hospitals(db, userId, {
    insurerId, city: q.city !== undefined ? q.city : (profile.city || '')
  })).hospitals;

  if (userId) await event(db, userId, 'insurance_check', `insurer=${insurerId};network=${network}`);
  return {
    ok: true, insurer, hospital, network, route: network ? 'cashless' : 'reimbursement',
    steps, checklist, clauses, networkHospitals
  };
}

export async function policy(db, userId, q) {
  const insurerId = q.insurerId || (await profileRow(db, userId)).insurer_id || '';
  return {
    ok: true,
    plans: (await db.all('SELECT DISTINCT plan FROM policy_clauses WHERE insurer_id = ?',
      [insurerId])).map((r) => r.plan),
    clauses: await db.all('SELECT * FROM policy_clauses WHERE insurer_id = ? ORDER BY plan, kind',
      [insurerId])
  };
}

const CLAIM_STAGES = ['started', 'pre-auth sent', 'approved', 'submitted', 'settled'];

export async function saveClaim(db, userId, a) {
  const status = CLAIM_STAGES.includes(a.status) ? a.status : 'started';
  const route = a.route === 'reimbursement' ? 'reimbursement' : 'cashless';
  const values = [String(a.hospitalId || ''), String(a.insurerId || ''),
    String(a.plan || '').slice(0, 80), route, status, Math.max(0, Number(a.amount) || 0),
    String(a.notes || '').slice(0, 1000)];
  if (a.id) {
    const r = await db.run(
      `UPDATE claims SET hospital_id = ?, insurer_id = ?, plan = ?, route = ?, status = ?,
       amount = ?, notes = ? WHERE id = ? AND user_id = ?`, [...values, a.id, userId]);
    if (!r.changes) throw new HttpError(404, 'no such claim');
  } else {
    await db.run(
      `INSERT INTO claims (hospital_id, insurer_id, plan, route, status, amount, notes,
       id, user_id, created_ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...values, newId('cl'), userId, now()]);
  }
  await event(db, userId, 'claim_tracked', route);
  return listClaims(db, userId);
}

export async function listClaims(db, userId) {
  return {
    ok: true,
    claims: await db.all(
      `SELECT c.*, h.name AS hospital_name, i.name AS insurer_name, i.helpline
       FROM claims c LEFT JOIN hospitals h ON h.id = c.hospital_id
       LEFT JOIN insurers i ON i.id = c.insurer_id
       WHERE c.user_id = ? ORDER BY c.created_ts DESC`, [userId])
  };
}

// ---------------------------------------------------------------------------
// records, metrics, erase
// ---------------------------------------------------------------------------

const RECORD_KINDS = ['reading', 'prescription', 'report', 'note'];

export async function listRecords(db, userId) {
  return {
    ok: true,
    records: await db.all('SELECT * FROM records WHERE user_id = ? ORDER BY ts DESC', [userId])
  };
}

export async function saveRecord(db, userId, a) {
  const title = String(a.title || '').trim().slice(0, 200);
  if (!title) throw new HttpError(400, 'title is required');
  const kind = RECORD_KINDS.includes(a.kind) ? a.kind : 'note';
  const body = String(a.body || '').slice(0, 4000);
  if (a.id) {
    const r = await db.run(
      'UPDATE records SET kind = ?, title = ?, body = ?, ts = ? WHERE id = ? AND user_id = ?',
      [kind, title, body, now(), a.id, userId]);
    if (!r.changes) throw new HttpError(404, 'no such record');
  } else {
    await db.run('INSERT INTO records (id, user_id, kind, title, body, ts) VALUES (?, ?, ?, ?, ?, ?)',
      [newId('rec'), userId, kind, title, body, now()]);
  }
  await event(db, userId, 'record_saved', kind);
  return listRecords(db, userId);
}

export async function deleteRecord(db, userId, id) {
  await db.run('DELETE FROM records WHERE id = ? AND user_id = ?', [id, userId]);
  return listRecords(db, userId);
}

export async function logEvent(db, userId, name, props) {
  await event(db, userId, name, props);
  return { ok: true };
}

/** The pilot funnel from the blueprint, for one patient. */
export async function metrics(db, userId) {
  const n = async (sql) => (await db.get(sql, [userId])).n;
  const funnel = {
    searches: await n("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND name = 'search'"),
    doctorViews: await n("SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND name = 'doctor_view'"),
    bookings: await n('SELECT COUNT(*) AS n FROM bookings WHERE user_id = ?'),
    teleMessages: await n(
      "SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND sender = 'patient'"),
    completed: await n("SELECT COUNT(*) AS n FROM bookings WHERE user_id = ? AND status = 'completed'"),
    ratings: await n('SELECT COUNT(*) AS n FROM ratings WHERE user_id = ?'),
    insuranceChecks: await n(
      "SELECT COUNT(*) AS n FROM events WHERE user_id = ? AND name = 'insurance_check'"),
    consultRequests: await n('SELECT COUNT(*) AS n FROM consult_requests WHERE user_id = ?')
  };
  return {
    ok: true,
    funnel,
    byDay: await db.all(
      `SELECT date(ts / 1000, 'unixepoch', '+5 hours', '+30 minutes') AS day, COUNT(*) AS n
       FROM events WHERE user_id = ? GROUP BY day ORDER BY day DESC LIMIT 14`, [userId]),
    recent: await db.all(
      'SELECT name, props, ts FROM events WHERE user_id = ? ORDER BY id DESC LIMIT 30', [userId]),
    firstSeen: (await db.get('SELECT MIN(ts) AS t FROM events WHERE user_id = ?', [userId])).t
  };
}

/**
 * "Erase my data": deletes the account itself. Every patient table cascades
 * from users, so this removes profile, bookings, threads, ratings, records,
 * claims, events and sessions in one statement - and the ratings this patient
 * gave stop counting toward providers' scores.
 */
export async function eraseAccount(db, userId) {
  await db.run('DELETE FROM users WHERE id = ?', [userId]);
  return { ok: true };
}
