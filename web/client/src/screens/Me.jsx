/** Me tab: profile, records, pilot metrics, about, sign-out and erase. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { api } from '../api.js';
import Screen, { AdviceBanner, LanguageSheet } from '../components/Screen.jsx';
import { Badge, Banner, BrandMark, Button, Card, Chip, Empty, ErrorBanner, Field, Kv, Loading, Section, Select, Sheet } from '../components/ui.jsx';
import { email, share } from '../device.js';
import { csv, timeAgo } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

/** One place, so the address reads identically wherever it appears. */
const BRAND_EMAIL = 'do3rs.and.th1nkers@gmail.com';

export default function Me() {
  const { t, profile, insurerName, insurerId, lang, languageName, setProfile, snack } = useApp();
  const navigate = useNavigate();
  const [langOpen, setLangOpen] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [shareNote, setShareNote] = useState('');

  const items = [
    { icon: '⚕', label: t('my_consults'), to: '/consult/history' },
    { icon: '☑', label: t('my_visits'), to: '/me/bookings' },
    { icon: '☷', label: t('records'), to: '/me/records' },
    { icon: '✉', label: 'Claim tracker', to: '/insurance/claims' },
    { icon: '⛨', label: t('insurance_help'), to: '/insurance' },
    { icon: '◷', label: t('pilot_metrics'), to: '/me/metrics' },
    { icon: '◷', label: t('guide_title'), to: '/guide' },
    { icon: 'ℹ', label: t('about'), to: '/about' }
  ];

  const signOut = async () => {
    await api.logout().catch(() => {});
    setProfile({});
    navigate('/welcome', { replace: true });
  };

  const erase = async () => {
    await api.eraseAccount();
    setProfile({});
    snack('All your data has been erased');
    navigate('/welcome', { replace: true });
  };

  return (
    <Screen title={t('nav_me')} tab="me" root>
      <Card>
        <div className="row">
          <div className="row-left">
            <div className="strong" style={{ fontSize: 16 }}>{profile.name || 'Your profile'}</div>
            <div className="small muted">{[profile.age ? `${profile.age} yrs` : '', profile.sex, profile.city].filter(Boolean).join(' · ')}</div>
            <div className="small muted">{profile.phone ? `+91 ${profile.phone}` : 'No number saved'}</div>
            <div className="tiny muted">{insurerId ? `${insurerName()}${profile.plan ? ` · ${profile.plan}` : ''}` : 'No insurance added'}</div>
          </div>
          <div className="row-right"><Button variant="ghost" onClick={() => navigate('/me/profile')}>Edit</Button></div>
        </div>
      </Card>

      <Section>
        {items.map((it) => (
          <Card key={it.to} tappable onClick={() => navigate(it.to)}>
            <div className="row">
              <div className="row-left"><div className="strong"><span aria-hidden="true">{it.icon}</span>&nbsp;&nbsp; {it.label}</div></div>
              <div className="row-right"><span className="muted" aria-hidden="true">{'›'}</span></div>
            </div>
          </Card>
        ))}
      </Section>

      <Section>
        <Button block variant="ghost" onClick={async () => {
          setShareNote(await share('Medical Navigator - talk to a doctor first, find the right care, know the cost '
            + 'before you go, and use your health insurance properly. An initiative of Doers and Thinkers Pvt. Ltd. '
            + window.location.origin));
          api.track('app_shared', '');
        }}>{t('share_app')}</Button>
        {shareNote === 'copied' ? <p className="tiny muted center" role="status">{t('copied_for_whatsapp')}</p> : null}
        <div style={{ height: 8 }} />
        <Button block variant="outline" onClick={() => setLangOpen(true)}>{t('choose_language')} · {languageName(lang)}</Button>
        <div style={{ height: 8 }} />
        <Button block variant="outline" onClick={signOut}>{t('sign_out')}</Button>
        <div style={{ height: 8 }} />
        <Button block variant="outline" onClick={() => setConfirmErase(true)}>{t('reset_data')}</Button>
      </Section>
      <AdviceBanner />

      {langOpen ? <LanguageSheet onClose={() => setLangOpen(false)} /> : null}
      {confirmErase ? (
        <Sheet title={t('reset_data')} onClose={() => setConfirmErase(false)} actions={[
          <Button key="c" variant="ghost" onClick={() => setConfirmErase(false)}>{t('cancel')}</Button>,
          <Button key="y" variant="danger" onClick={erase}>{t('reset_data')}</Button>
        ]}>
          <p className="muted">
            This deletes your account and everything in it: profile, bookings, chats, ratings, records and claims.
            Your ratings stop counting toward doctors' scores. It cannot be undone.
          </p>
        </Sheet>
      ) : null}
    </Screen>
  );
}

const RECORD_KINDS = [
  { value: 'reading', label: 'Reading (sugar, BP, weight)' },
  { value: 'prescription', label: 'Prescription' },
  { value: 'report', label: 'Report value' },
  { value: 'note', label: 'Note' }
];

export function Records() {
  const { t } = useApp();
  const { data, reload } = useLoad(() => api.records(), []);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  return (
    <Screen title={t('records')}>
      <Banner tone="info">Records are stored with your account. Linking them to ABHA under ABDM is a Phase-II item.</Banner>
      <Button block variant="ghost" onClick={() => setEditing({})}>{t('add_note')}</Button>
      {!data ? <Loading /> : !data.records.length
        ? <Empty icon={'☷'}>No records saved yet. Add your sugar readings, prescriptions or report values.</Empty>
        : data.records.map((r) => (
          <Card key={r.id}>
            <div className="row">
              <div className="row-left">
                <div className="strong">{r.title || r.kind}</div>
                <div className="tiny muted">{r.kind} · {timeAgo(r.ts)}</div>
              </div>
              <div className="row-right"><Badge tone="flat">{r.kind}</Badge></div>
            </div>
            {r.body ? <p className="small" style={{ margin: '8px 0 0' }}>{r.body}</p> : null}
            <div className="btn-grid" style={{ marginTop: 10 }}>
              <Button variant="outline" onClick={() => setEditing(r)}>Edit</Button>
              <Button variant="outline" onClick={() => setDeleting(r)}>Delete</Button>
            </div>
          </Card>
        ))}
      {editing ? <RecordSheet rec={editing} onClose={() => setEditing(null)} onSaved={reload} /> : null}
      {deleting ? (
        <Sheet title="Delete" onClose={() => setDeleting(null)} actions={[
          <Button key="c" variant="ghost" onClick={() => setDeleting(null)}>{t('cancel')}</Button>,
          <Button key="d" variant="danger" onClick={async () => { await api.deleteRecord(deleting.id); setDeleting(null); reload(); }}>Delete</Button>
        ]}>
          <p className="muted">Delete this record?</p>
        </Sheet>
      ) : null}
    </Screen>
  );
}

function RecordSheet({ rec, onClose, onSaved }) {
  const { t, snack } = useApp();
  const [f, setF] = useState({ kind: rec.kind || 'reading', title: rec.title || '', body: rec.body || '' });
  const [error, setError] = useState(null);
  const save = async () => {
    if (!f.title.trim()) { snack('Please add a title'); return; }
    try {
      await api.saveRecord({ id: rec.id || '', ...f, title: f.title.trim(), body: f.body.trim() });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  };
  return (
    <Sheet title={rec.id ? 'Edit record' : t('add_note')} onClose={onClose} actions={[
      <Button key="c" variant="outline" onClick={onClose}>{t('cancel')}</Button>,
      <Button key="s" onClick={save}>{t('save')}</Button>
    ]}>
      <Field label="Type" render={(id) => <Select id={id} value={f.kind} onChange={(v) => setF({ ...f, kind: v })} options={RECORD_KINDS} />} />
      <Field label={t('note_title')} render={(id) => (
        <input id={id} className="input" placeholder="e.g. Fasting sugar 142" value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })} />
      )} />
      <Field label={t('note_body')} render={(id) => (
        <textarea id={id} className="input" placeholder="Details, medicine names, doses, dates" value={f.body}
          onChange={(e) => setF({ ...f, body: e.target.value })} />
      )} />
      <ErrorBanner error={error} />
    </Sheet>
  );
}

export function Profile() {
  const { t, boot, profile, saveProfile, snack } = useApp();
  const navigate = useNavigate();
  const [f, setF] = useState({
    name: profile.name || '', age: profile.age || '', sex: profile.sex || 'female',
    city: profile.city || boot.cities[0], insurer_id: profile.insurer_id || '', plan: profile.plan || '', abha: profile.abha || ''
  });
  const [conditions, setConditions] = useState(csv(profile.conditions));
  const [error, setError] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));

  const save = async () => {
    try {
      await saveProfile({ ...f, name: f.name.trim(), conditions: conditions.join(','), onboarded: '1' });
      snack('Profile saved');
      navigate(-1);
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Screen title={t('profile')}>
      <Card>
        <Field label={t('full_name')} render={(id) => <input id={id} className="input" value={f.name} onChange={(e) => set('name')(e.target.value)} />} />
        <Kv k={t('mobile_number')} v={profile.phone ? `+91 ${profile.phone}` : '--'} />
        <div className="field-grid" style={{ marginTop: 12 }}>
          <Field label={t('age')} render={(id) => <input id={id} className="input" type="tel" inputMode="numeric" maxLength={3} value={f.age} onChange={(e) => set('age')(e.target.value)} />} />
          <Field label={t('sex')} render={(id) => (
            <Select id={id} value={f.sex} onChange={set('sex')} options={[
              { value: 'female', label: t('female') }, { value: 'male', label: t('male') }, { value: 'other', label: t('other') }]} />
          )} />
        </div>
        <Field label={t('city')} render={(id) => <Select id={id} value={f.city} onChange={set('city')} options={boot.cities} />} />
      </Card>
      <Section title={t('conditions_you_have')}>
        <Card>
          <div className="wrap">
            {boot.conditions.map((c) => (
              <Chip key={c.id} active={conditions.includes(c.id)}
                onClick={() => setConditions((cs) => (cs.includes(c.id) ? cs.filter((x) => x !== c.id) : [...cs, c.id]))}>{c.label}</Chip>
            ))}
          </div>
        </Card>
      </Section>
      <Section title={t('insurance_optional')}>
        <Card>
          <Field label={t('insurer')} render={(id) => (
            <Select id={id} value={f.insurer_id} onChange={set('insurer_id')}
              options={[{ value: '', label: '-- none --' }, ...boot.insurers.map((i) => ({ value: i.id, label: i.name }))]} />
          )} />
          <Field label={t('plan')} render={(id) => <input id={id} className="input" value={f.plan} onChange={(e) => set('plan')(e.target.value)} />} />
          <Field label={t('abha_optional')} render={(id) => <input id={id} className="input" value={f.abha} onChange={(e) => set('abha')(e.target.value)} />} />
        </Card>
      </Section>
      <ErrorBanner error={error} />
      <Button block onClick={save}>{t('save')}</Button>
    </Screen>
  );
}

export function Metrics() {
  const { t } = useApp();
  const { data, error } = useLoad(() => api.metrics(), []);
  if (error) return <Screen title={t('pilot_metrics')}><ErrorBanner error={error} /></Screen>;
  if (!data) return <Screen title={t('pilot_metrics')}><Loading /></Screen>;
  const f = data.funnel;
  const pct = (a, b) => (Number(b) ? `${Math.round((Number(a) / Number(b)) * 100)}%` : '--');
  const steps = [['Search', f.searches], ['Doctor view', f.doctorViews], ['Booking', f.bookings], ['Completed', f.completed], ['Rated', f.ratings]];
  const max = Math.max(1, ...steps.map((s) => Number(s[1])));
  const dayMax = Math.max(1, ...data.byDay.map((d) => Number(d.n)));
  const bar = (label, n, of) => (
    <div className="bar-row" key={label}>
      <span className="bar-label">{label}</span>
      <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.round((Number(n) / of) * 100)}%`, display: 'block' }} /></span>
      <span className="bar-value">{n}</span>
    </div>
  );

  return (
    <Screen title={t('pilot_metrics')}>
      <Banner tone="info">Your own activity, so a pilot team can read the funnel per patient without any tracking SDK.</Banner>
      <Section title="Funnel">
        <div className="metric-grid">
          {[[f.searches, 'Searches'], [f.doctorViews, 'Doctor views'], [f.bookings, 'Bookings'], [f.teleMessages, 'Chat messages'],
            [f.completed, 'Visits completed'], [f.ratings, 'Ratings given'], [f.consultRequests, 'Consult requests']].map(([n, l]) => (
            <div className="metric" key={l}><div className="n">{n}</div><div className="l">{l}</div></div>
          ))}
        </div>
      </Section>
      <Section title="Conversion">
        <Card>
          {steps.map(([l, n]) => bar(l, n, max))}
          <div className="divider" />
          <Kv k={'Search → booking'} v={pct(f.bookings, f.searches)} />
          <Kv k={'Booking → completed'} v={pct(f.completed, f.bookings)} />
          <Kv k={'Completed → rated'} v={pct(f.ratings, f.completed)} />
          <Kv k="Insurance checks" v={String(f.insuranceChecks)} />
        </Card>
      </Section>
      {data.byDay.length ? <Section title="Activity by day"><Card>{data.byDay.map((d) => bar(d.day, d.n, dayMax))}</Card></Section> : null}
      {data.recent.length ? (
        <Section title="Recent events">
          <Card>{data.recent.map((e, i) => <Kv key={`${e.ts}-${i}`} k={`${e.name}${e.props ? ` · ${e.props}` : ''}`} v={timeAgo(e.ts)} />)}</Card>
        </Section>
      ) : null}
    </Screen>
  );
}

export function About() {
  const { t, config } = useApp();
  return (
    <Screen title={t('about')}>
      <Card>
        <div className="brand-footer">
          <BrandMark size={84} />
          <div className="strong" style={{ fontSize: 17 }}>{t('app_name')}</div>
          <div className="line">{t('company_line')}</div>
        </div>
        <p className="small muted center">{t('tagline')}</p>
        <div className="divider" />
        <Kv k="Version" v={`${config.version || 'dev'} (web)`} />
        <Kv k="Data" v="Stored on the Medical Navigator server" />
        <Kv k="Sign-in" v={config.demoOtp ? 'Demo OTP (shown on screen)' : 'SMS one-time code'} />
        <Kv k={t('email_label')} v={BRAND_EMAIL} />
      </Card>
      <Button block variant="ghost" onClick={() => email(BRAND_EMAIL, 'Medical Navigator - feedback', '')}>{t('email_us')}</Button>

      <Section title="What this build is">
        <Card>
          <p className="small">A pilot MVP for a patient-side medical navigator aimed at Tier-2 and Tier-3 India: find the right doctor,
            see the likely cost before going, and use health insurance without being surprised at the billing desk.</p>
          <p className="small">This is the web version of the Android app: the same features and data, with your records kept
            on the server under your account so they follow you between devices.</p>
        </Card>
      </Section>
      <Section title="Honest limitations">
        <Card>
          <ul style={{ paddingLeft: 18, margin: 0 }}>
            <li className="small">Doctors, hospitals, labs, fees and policy clauses are fictional sample data for the pilot, not real listings.</li>
            <li className="small">The consultant is identified by role, not by name. In-app replies come from a fixed rule table, not a live clinician.</li>
            <li className="small">The consultant is reachable by in-app message or email only. There is no phone or video channel in this build.</li>
            <li className="small">{config.demoOtp ? 'Sign-in codes are shown on screen because no SMS gateway is connected, so do not enter real patient information on this demo server.' : 'Sign-in codes are sent by SMS.'}</li>
            <li className="small">No payment gateway, so no money moves and no real appointment is created.</li>
            <li className="small">Policy document parsing, ABDM/ABHA linking and live video consults are Phase-II items.</li>
          </ul>
        </Card>
      </Section>
      <AdviceBanner />
      <p className="tiny muted center">For a medical emergency, call an ambulance on 108 or 112.</p>
    </Screen>
  );
}
