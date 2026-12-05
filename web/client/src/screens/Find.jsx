/** Find care: specialty grid, triage, search, doctor, hospitals, booking, chat, rating. */
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { api } from '../api.js';
import { BookingCard, DoctorCard, HospitalCard } from '../components/cards.jsx';
import Screen, { DemoBanner } from '../components/Screen.jsx';
import {
  Badge, Banner, Button, Card, Check, Chip, Empty, ErrorBanner, Field, Kv, LinkButton,
  Loading, Section, Select, Sheet, Stars
} from '../components/ui.jsx';
import { share, tap } from '../device.js';
import { band, clock, feeBand, initials, rupees, timeAgo } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

const HINTS = {
  Endocrinology: 'Diabetes, thyroid, hormones',
  'General Medicine': 'Fever, BP, first check',
  Cardiology: 'Heart, chest pain, BP',
  Nephrology: 'Kidney, swelling, dialysis',
  Orthopaedics: 'Bones, joints, injury',
  'Obstetrics & Gynaecology': 'Pregnancy, periods, PCOS',
  Paediatrics: 'Children and newborns',
  Dermatology: 'Skin, hair, nails',
  Ophthalmology: 'Eyes and vision',
  Psychiatry: 'Stress, sleep, mood',
  Pulmonology: 'Asthma, COPD, cough',
  ENT: 'Ear, nose, throat',
  Gastroenterology: 'Stomach, liver, acidity'
};

const searchUrl = (params) => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) p.set(k, v);
  return `/search?${p.toString()}`;
};

export default function Find() {
  const { t, boot, city } = useApp();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  return (
    <Screen title={t('find_doctor')} tab="find" root>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); navigate(searchUrl({ city, q: q.trim() })); }}>
          <label className="sr-only" htmlFor="find-q">{t('search')}</label>
          <input id="find-q" className="input" placeholder="Doctor, specialty, hospital or language"
            value={q} onChange={(e) => setQ(e.target.value)} style={{ marginBottom: 8 }} />
          <Button block type="submit">{t('search')}</Button>
        </form>
      </Card>
      <Section title={t('specialty')}>
        <div className="action-grid">
          {boot.specialties.map((sp) => (
            <Link key={sp} className="action" to={searchUrl({ specialty: sp, city })}
              style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
              <span className="action-label">{sp}</span>
              <span className="action-sub">{HINTS[sp] || 'Specialist care'}</span>
            </Link>
          ))}
        </div>
      </Section>
      <Section title="Or start from the problem">
        <Card>
          <p className="small muted">{t('symptom_hint')}</p>
          <Button block variant="ghost" onClick={() => navigate('/home')}>{t('what_troubles_you')}</Button>
        </Card>
      </Section>
      <Section title={t('hospital')}>
        <Card>
          <p className="small muted">Browse hospitals in your city, with cashless status.</p>
          <Button block variant="ghost" onClick={() => navigate('/hospitals')}>See hospitals</Button>
        </Card>
      </Section>
    </Screen>
  );
}

export function Triage() {
  const { t, city } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const text = params.get('text') || '';
  const { data, error } = useLoad(() => api.triage(text), [text]);

  return (
    <Screen title={t('what_troubles_you')}>
      <Banner tone="info">Matched from a fixed rule table a clinician can review - no AI guessing in this build.</Banner>
      <p className="small muted">You typed: &quot;{text}&quot;</p>
      <ErrorBanner error={error} />
      {!data ? <Loading /> : !data.matches.length ? (
        <>
          <Empty icon={'⌕'}>No match found. Try simpler words like &quot;sugar&quot;, &quot;chest pain&quot; or &quot;fever&quot;, or browse specialties.</Empty>
          <Button block onClick={() => navigate('/find')}>{t('find_doctor')}</Button>
        </>
      ) : data.matches.slice(0, 5).map((m) => (
        <Card key={m.id}>
          <div className="spread">
            <div className="strong">{m.label}</div>
            <Badge>{m.specialty}</Badge>
          </div>
          {m.red_flags && m.red_flags !== '-' ? (
            <Banner tone="danger" style={{ margin: '8px 0 6px' }}>{m.red_flags}</Banner>
          ) : null}
          {m.testDetails.length ? (
            <div className="small muted">{t('common_tests')}: {m.testDetails.map((x) => x.name).join(', ')}</div>
          ) : null}
          <div className="btn-grid" style={{ marginTop: 10 }}>
            <Button variant="ghost" onClick={() => navigate(`/cost?tests=${encodeURIComponent(m.tests)}`, { state: { child: true } })}>
              {t('cost_estimate')}
            </Button>
            <Button onClick={() => navigate(searchUrl({ specialty: m.specialty, city }))}>{t('find_doctor')}</Button>
          </div>
        </Card>
      ))}
    </Screen>
  );
}

const SORTS = ['value', 'fee', 'rating', 'distance', 'experience'];

export function Search() {
  const app = useApp();
  const { t, insurerId, insurerName } = app;
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(null);
  const f = {
    specialty: params.get('specialty') || '',
    city: params.get('city') || '',
    q: params.get('q') || '',
    maxFee: Number(params.get('maxFee')) || 0,
    insurer: params.get('insurer') === '1',
    tele: params.get('tele') === '1',
    govt: params.get('govt') === '1',
    minRating: Number(params.get('minRating')) || 0,
    maxDistance: Number(params.get('maxDistance')) || 0,
    sort: SORTS.includes(params.get('sort')) ? params.get('sort') : 'value'
  };
  const key = params.toString();
  const { data, error } = useLoad(() => api.searchDoctors({
    specialty: f.specialty, city: f.city, q: f.q, maxFee: f.maxFee,
    insurerId: f.insurer ? insurerId : '', teleOnly: f.tele, govtSchemeOnly: f.govt,
    minRating: f.minRating, maxDistance: f.maxDistance, sort: f.sort
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [key, insurerId]);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === 0 || v === false || v === null) next.delete(k);
      else next.set(k, v === true ? '1' : String(v));
    }
    setParams(next, { replace: true });
  };

  const sortLabel = (s) => ({
    value: t('best_value'), fee: t('lowest_fee'), rating: t('highest_rated'),
    distance: t('nearest'), experience: t('most_experienced')
  }[s]);

  const removable = [
    f.specialty && [f.specialty, { specialty: '' }],
    f.city && [f.city, { city: '' }],
    f.q && [`"${f.q}"`, { q: '' }],
    f.maxFee && [`≤ ${rupees(f.maxFee)}`, { maxFee: 0 }],
    f.insurer && [insurerName(), { insurer: false }],
    f.tele && [t('teleconsult'), { tele: false }],
    f.govt && [t('govt_scheme'), { govt: false }]
  ].filter(Boolean);

  return (
    <Screen
      title={f.specialty || t('find_doctor')} subtitle={f.city || 'All cities'}
      action={<button type="button" className="lang-btn" onClick={() => setSheet('filters')}>{t('filters')}</button>}
    >
      <div className="wrap" style={{ marginBottom: 10 }}>
        {removable.map(([label, patch]) => (
          <Chip key={label} active onClick={() => update(patch)} aria-label={`Remove ${label}`}>{label} {'×'}</Chip>
        ))}
        <Chip onClick={() => setSheet('filters')}>{t('filters')} {'⚙'}</Chip>
      </div>
      <ErrorBanner error={error} />
      {!data ? <Loading /> : (
        <>
          <div className="row">
            <div className="row-left">
              <div className="small muted" role="status">
                {data.count} {data.count === 1 ? 'doctor' : 'doctors'} · {sortLabel(f.sort)}
              </div>
            </div>
            <div className="row-right"><LinkButton onClick={() => setSheet('sort')}>{t('sort_by')}</LinkButton></div>
          </div>
          {!data.count ? (
            <>
              <Empty icon={'⌕'}>{t('no_results')}</Empty>
              <Button block variant="ghost" onClick={() => update({
                maxFee: 0, insurer: false, tele: false, govt: false, minRating: 0, maxDistance: 0
              })}>{t('clear')} {t('filters')}</Button>
            </>
          ) : data.doctors.map((d) => <DoctorCard key={d.id} d={d} />)}
          <p className="tiny muted center">{t('demo_banner')}</p>
        </>
      )}

      {sheet === 'sort' ? (
        <Sheet title={t('sort_by')} onClose={() => setSheet(null)}>
          <div className="lang-grid">
            {SORTS.map((s) => (
              <button key={s} type="button" className={`lang-opt${f.sort === s ? ' active' : ''}`}
                onClick={() => { update({ sort: s === 'value' ? '' : s }); setSheet(null); }}>
                {sortLabel(s)}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}
      {sheet === 'filters' ? <FilterSheet f={f} onApply={(patch) => { update(patch); setSheet(null); }} onClose={() => setSheet(null)} /> : null}
    </Screen>
  );
}

function FilterSheet({ f, onApply, onClose }) {
  const { t, boot, insurerId, insurerName, snack } = useApp();
  const [d, setD] = useState({ ...f });
  const set = (k) => (v) => setD((x) => ({ ...x, [k]: v }));
  const apply = () => {
    if (d.insurer && !insurerId) snack('Add your insurance in Profile first');
    onApply({
      specialty: d.specialty, city: d.city, maxFee: Number(d.maxFee), minRating: Number(d.minRating),
      maxDistance: Number(d.maxDistance), insurer: d.insurer && !!insurerId, tele: d.tele, govt: d.govt
    });
  };
  return (
    <Sheet title={t('filters')} onClose={onClose} actions={[
      <Button key="c" variant="outline" onClick={() => onApply({
        maxFee: 0, minRating: 0, maxDistance: 0, insurer: false, tele: false, govt: false
      })}>{t('clear')}</Button>,
      <Button key="a" onClick={apply}>{t('apply')}</Button>
    ]}>
      <Field label={t('specialty')} render={(id) => (
        <Select id={id} value={d.specialty} onChange={set('specialty')}
          options={[{ value: '', label: t('any_specialty') }, ...boot.specialties]} />
      )} />
      <Field label={t('city')} render={(id) => (
        <Select id={id} value={d.city} onChange={set('city')}
          options={[{ value: '', label: 'All cities' }, ...boot.cities]} />
      )} />
      <Field label={t('max_opd_fee')} render={(id) => (
        <Select id={id} value={d.maxFee} onChange={set('maxFee')} options={[
          { value: 0, label: 'Any fee' }, { value: 100, label: 'Under ₹100 (govt / trust)' },
          { value: 300, label: 'Under ₹300' }, { value: 500, label: 'Under ₹500' },
          { value: 700, label: 'Under ₹700' }, { value: 1000, label: 'Under ₹1000' }]} />
      )} />
      <Field label={t('highest_rated')} render={(id) => (
        <Select id={id} value={d.minRating} onChange={set('minRating')} options={[
          { value: 0, label: 'Any rating' }, { value: 3.5, label: '3.5★ and above' },
          { value: 4, label: '4.0★ and above' }, { value: 4.3, label: '4.3★ and above' }]} />
      )} />
      <Field label={t('nearest')} render={(id) => (
        <Select id={id} value={d.maxDistance} onChange={set('maxDistance')} options={[
          { value: 0, label: 'Any distance' }, { value: 3, label: 'Within 3 km' },
          { value: 5, label: 'Within 5 km' }, { value: 10, label: 'Within 10 km' }]} />
      )} />
      <Check checked={d.insurer} onChange={set('insurer')}>
        {t('accepts_my_insurance')}{insurerId ? ` (${insurerName()})` : ' - add it in Profile'}
      </Check>
      <Check checked={d.tele} onChange={set('tele')}>{t('teleconsult_available')}</Check>
      <Check checked={d.govt} onChange={set('govt')}>{t('govt_scheme')}</Check>
    </Sheet>
  );
}

export function Doctor() {
  const { t } = useApp();
  const navigate = useNavigate();
  const { id } = useParams();
  const { data, error } = useLoad(() => api.doctor(id), [id]);
  const d = data && data.doctor;
  const codes = d ? d.commonTests.map((x) => x.code) : [];
  const est = useLoad(() => (d ? api.estimate({ doctorId: d.id, tests: codes, city: d.city }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [d && d.id]);
  const [shared, setShared] = useState('');

  if (error) return <Screen title="Doctor"><ErrorBanner error={error} /></Screen>;
  if (!d) return <Screen title="Doctor"><Loading /></Screen>;
  const e = est.data;

  return (
    <Screen title="Doctor">
      <Card>
        <div className="doc">
          <div className="avatar" aria-hidden="true">{initials(d.name)}</div>
          <div className="row-left">
            <h2 className="doc-name" style={{ fontSize: 17 }}>{d.name}</h2>
            <div className="doc-meta">{d.qualification}</div>
            <div className="small" style={{ marginTop: 4 }}>
              <Stars value={d.rating} />
              <span className="muted"> {Number(d.rating).toFixed(1)} ({d.rating_count} ratings)</span>
            </div>
          </div>
        </div>
        <div className="wrap" style={{ marginTop: 8 }}>
          <Badge>{d.specialty}</Badge>
          <Badge tone="flat">{d.exp_years} {t('years')} {t('experience')}</Badge>
          {Number(d.govt_scheme) === 1 ? <Badge tone="flat">{t('govt_scheme')}</Badge> : null}
          {d.sample ? <Badge tone="warn">{t('sample_data')}</Badge> : null}
        </div>
        <p className="small" style={{ marginTop: 10 }}>{d.bio}</p>
      </Card>

      <Card>
        <Kv k={t('opd_fee')} v={feeBand(d)} />
        {d.teleAvailable ? <Kv k={t('teleconsult')} v={`${rupees(d.tele_fee)} · ${t('free_minutes')}`} /> : null}
        <Kv k={t('languages')} v={String(d.languages).split(',').join(', ')} />
        <Kv k="Next available" v={d.next_slot} />
        <Kv k={t('hospital')} v={`${d.hospital_name} · ${d.distance_km} km`} />
      </Card>

      <Banner tone={d.cashlessForYou ? 'info' : 'warn'} icon={d.cashlessForYou ? '✓' : '⚠'}>
        {d.insuranceNote}
      </Banner>

      {e ? (
        <Section title={t('estimated_total')}>
          <div className="total-card">
            <div className="sub">{t('total_if_done_nearby')}</div>
            <div className="amount">{band(e.totalMin, e.totalMax)}</div>
            <div className="sub">{t('opd_fee')} {band(e.opdMin, e.opdMax)} + tests {band(e.testsBestTotal, e.testsTypicalMax)}</div>
          </div>
          {e.savings > 0 ? (
            <Banner tone="info" icon={'₹'}>{t('you_could_save')} {rupees(e.savings)} by using a partner lab.</Banner>
          ) : null}
          <Button block variant="ghost" onClick={() => navigate(
            `/cost?tests=${codes.join(',')}&doctorId=${d.id}&city=${encodeURIComponent(d.city)}`, { state: { child: true } })}>
            {t('cost_estimate')}
          </Button>
        </Section>
      ) : null}

      {d.commonTests.length ? (
        <Section title={t('common_tests')}>
          <Card>
            {d.commonTests.map((x) => <Kv key={x.code} k={x.name} v={band(x.typical_min, x.typical_max)} />)}
            <p className="tiny muted" style={{ marginTop: 8 }}>Indicative only. Your doctor decides which tests you actually need.</p>
          </Card>
        </Section>
      ) : null}

      {d.reviews.length ? (
        <Section title="Patient feedback">
          {d.reviews.map((r) => (
            <Card key={`${r.ts}-${r.comment}`}>
              <div className="row">
                <div className="row-left"><Stars value={r.stars} /></div>
                <div className="row-right"><span className="tiny muted">{timeAgo(r.ts)}</span></div>
              </div>
              {r.comment ? <p className="small" style={{ margin: '6px 0 0' }}>{r.comment}</p> : null}
            </Card>
          ))}
        </Section>
      ) : null}

      <div className="btn-grid">
        <Button variant={d.teleAvailable ? 'ghost' : 'outline'} disabled={!d.teleAvailable}
          onClick={() => navigate(`/booking/${d.id}/tele`)}>{t('book_teleconsult')}</Button>
        <Button onClick={() => navigate(`/booking/${d.id}/opd`)}>{t('book_visit')}</Button>
      </div>
      <div className="btn-grid" style={{ marginTop: 8 }}>
        <Button variant="outline" onClick={() => navigate(`/insurance/check?hospitalId=${d.hospital_id}`)}>{t('check_coverage')}</Button>
        <Button variant="outline" onClick={async () => setShared(await share(
          `${d.name} (${d.specialty}) at ${d.hospital_name}, ${d.city}. OPD ${feeBand(d)}. `
          + 'Shared from Medical Navigator (sample pilot data).'))}>{t('share_app')}</Button>
      </div>
      {shared === 'copied' ? <p className="tiny muted center" role="status">{t('copied_for_whatsapp')}</p> : null}
    </Screen>
  );
}

export function Hospitals() {
  const { t, city } = useApp();
  const [params, setParams] = useSearchParams();
  const chosen = params.has('city') ? params.get('city') : city;
  const { boot } = useApp();
  const { data } = useLoad(() => api.hospitals({ city: chosen }), [chosen]);
  return (
    <Screen title={t('hospital')}>
      <div className="wrap" style={{ marginBottom: 10 }}>
        {['', ...boot.cities].map((c) => (
          <Chip key={c || 'all'} active={chosen === c} onClick={() => setParams({ city: c }, { replace: true })}>{c || 'All'}</Chip>
        ))}
      </div>
      {!data ? <Loading /> : data.hospitals.length
        ? data.hospitals.map((h) => <HospitalCard key={h.id} h={h} />)
        : <Empty>No hospitals listed for this city yet.</Empty>}
    </Screen>
  );
}

const slotsFor = (kind, next) => (kind === 'tele'
  ? ['Now (chat)', 'Today 8:00 PM', 'Tomorrow 9:00 AM', 'Tomorrow 7:00 PM']
  : [next || 'Tomorrow 10:00 AM', 'Tomorrow 11:30 AM', 'Tomorrow 5:00 PM', 'Day after 10:00 AM']);

export function Booking() {
  const { t, snack } = useApp();
  const navigate = useNavigate();
  const { doctorId, kind } = useParams();
  const { data, error } = useLoad(() => api.doctor(doctorId), [doctorId]);
  const [slot, setSlot] = useState(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const title = kind === 'tele' ? t('book_teleconsult') : t('book_visit');

  if (error) return <Screen title={title}><ErrorBanner error={error} /></Screen>;
  if (!data) return <Screen title={title}><Loading /></Screen>;
  const d = data.doctor;
  const fee = kind === 'tele' ? d.tele_fee : d.opd_fee_min;
  const slots = slotsFor(kind, d.next_slot);
  const chosen = slot || slots[0];

  const confirm = async () => {
    setBusy(true);
    setSubmitError(null);
    try {
      const res = await api.createBooking({ doctorId: d.id, kind, slot: chosen, reason: reason.trim() });
      tap(20);
      snack(`Booked with ${d.name} · ${chosen}`);
      navigate(kind === 'tele' ? `/chat/${res.bookingId}` : '/me/bookings', { replace: true });
    } catch (err) {
      setSubmitError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={title}>
      <Card>
        <div className="row">
          <div className="row-left">
            <div className="strong">{d.name}</div>
            <div className="small muted">{d.specialty} · {d.hospital_name}</div>
          </div>
          <div className="row-right">
            <div className="fee-label">{kind === 'tele' ? t('teleconsult') : t('opd_fee')}</div>
            <div className="fee">{rupees(fee)}</div>
          </div>
        </div>
      </Card>
      {kind === 'tele' ? (
        <Banner tone="info" icon={'⏱'}>{t('free_minutes')}. After that the consult is {rupees(fee)}.</Banner>
      ) : null}
      <Section title="Pick a slot">
        <Card>
          <div className="wrap">
            {slots.map((s) => <Chip key={s} active={chosen === s} onClick={() => setSlot(s)}>{s}</Chip>)}
          </div>
        </Card>
      </Section>
      <Section title="Reason for the consult">
        <Card>
          <label className="sr-only" htmlFor="reason">Reason for the consult</label>
          <textarea id="reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}
            placeholder="What should the doctor know? e.g. sugar high for 2 weeks, taking metformin" />
        </Card>
      </Section>
      <Card>
        <Kv k="Consult fee" v={rupees(fee)} />
        <Kv k="Platform fee" v={rupees(0)} />
        <Kv k="To pay now" v={kind === 'tele' ? `${rupees(0)} (first 10 min free)` : `${rupees(0)} (pay at hospital)`} />
      </Card>
      <ErrorBanner error={submitError} />
      <Button block disabled={busy} onClick={confirm}>Confirm booking</Button>
      <p className="tiny muted center">Demo build: no payment gateway and no real appointment is created.</p>
    </Screen>
  );
}

export function Chat() {
  const { t } = useApp();
  const { threadId } = useParams();
  const location = useLocation();
  const [messages, setMessages] = useState(null);
  const [error, setError] = useState(null);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const listRef = useRef(null);

  useEffect(() => {
    api.messages(threadId).then((r) => setMessages(r.messages), setError);
  }, [threadId]);
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages]);

  const send = async (e) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || busy) return;
    setBusy(true);
    setBody('');
    try {
      setMessages((await api.sendMessage(threadId, text)).messages);
    } catch (err) {
      setError(err);
      setBody(text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen title={(location.state && location.state.title) || t('chat_with_doctor')} fullBleed>
      <div className="chat-wrap">
        <div className="chat-list" ref={listRef} aria-live="polite">
          <Banner tone="info">Demo build: replies come from a fixed rule table, not a live doctor. Never rely on this for urgent problems.</Banner>
          <ErrorBanner error={error} />
          {(messages || []).map((m) => (
            <div key={m.id} className={`bubble ${m.sender === 'doctor' ? 'doctor' : 'patient'}`}>
              <span>{m.body}</span>
              <span className="bubble-time">{clock(m.ts)}</span>
            </div>
          ))}
        </div>
        <form className="composer" onSubmit={send}>
          <label className="sr-only" htmlFor="composer">{t('type_message')}</label>
          <input id="composer" className="input" placeholder={t('type_message')} value={body}
            onChange={(e) => setBody(e.target.value)} autoComplete="off" />
          <Button type="submit" disabled={busy}>{t('send')}</Button>
        </form>
      </div>
    </Screen>
  );
}

export function Rate() {
  const { t, snack } = useApp();
  const navigate = useNavigate();
  const { bookingId } = useParams();
  const { data } = useLoad(() => api.bookings(), []);
  const [picks, setPicks] = useState({ doctor: 0, hospital: 0, insurance: 0 });
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  if (!data) return <Screen title={t('rate_visit')}><Loading /></Screen>;
  const b = data.bookings.find((x) => x.id === bookingId);
  if (!b) return <Screen title={t('rate_visit')}><Empty>Booking not found.</Empty></Screen>;

  const submit = async () => {
    if (!picks.doctor && !picks.hospital && !picks.insurance) { snack('Please give at least one rating'); return; }
    setBusy(true);
    setError(null);
    try {
      for (const kind of ['doctor', 'hospital', 'insurance']) {
        if (!picks[kind]) continue;
        await api.rate({
          bookingId: b.id, targetKind: kind, stars: picks[kind], comment: kind === 'doctor' ? comment.trim() : ''
        });
      }
      snack(t('thanks_rating'));
      navigate('/me/bookings', { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const block = (kind, label) => (
    <Card key={kind}>
      <div className="strong">{label}</div>
      <div style={{ marginTop: 6 }}>
        <Stars value={picks[kind]} label={label} onPick={(n) => { setPicks((p) => ({ ...p, [kind]: n })); tap(10); }} />
        <span className="small muted">{picks[kind] ? `${picks[kind]} / 5` : 'not rated'}</span>
      </div>
    </Card>
  );

  return (
    <Screen title={t('rate_visit')}>
      <Card>
        <div className="strong">{b.doctor_name}</div>
        <div className="small muted">{b.specialty} · {b.hospital_name}</div>
      </Card>
      {block('doctor', t('rate_doctor'))}
      {block('hospital', t('rate_hospital'))}
      {block('insurance', t('rate_insurance'))}
      <Card>
        <label className="sr-only" htmlFor="rate-comment">Comment</label>
        <textarea id="rate-comment" className="input" placeholder="What went well, what did not? (optional)"
          value={comment} onChange={(e) => setComment(e.target.value)} />
      </Card>
      <ErrorBanner error={error} />
      <Button block disabled={busy} onClick={submit}>{t('submit_rating')}</Button>
    </Screen>
  );
}

export function Bookings() {
  const { t } = useApp();
  const navigate = useNavigate();
  const { data, reload } = useLoad(() => api.bookings(), []);
  if (!data) return <Screen title={t('my_visits')}><Loading /></Screen>;
  const upcoming = data.bookings.filter((b) => b.status === 'confirmed');
  const past = data.bookings.filter((b) => b.status !== 'confirmed');
  return (
    <Screen title={t('my_visits')}>
      {!data.bookings.length ? (
        <>
          <Empty icon={'☑'}>{t('no_bookings')}</Empty>
          <Button block onClick={() => navigate('/find')}>{t('find_doctor')}</Button>
        </>
      ) : (
        <>
          {upcoming.length ? <Section title={t('upcoming')}>{upcoming.map((b) => <BookingCard key={b.id} b={b} onChange={reload} />)}</Section> : null}
          {past.length ? <Section title={t('past')}>{past.map((b) => <BookingCard key={b.id} b={b} onChange={reload} />)}</Section> : null}
        </>
      )}
      <DemoBanner />
    </Screen>
  );
}
