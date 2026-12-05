/** Home (consultant first, then the symptom checker) and Emergency. */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { api } from '../api.js';
import { BookingCard, HospitalCard } from '../components/cards.jsx';
import Screen, { AdviceBanner, DemoBanner } from '../components/Screen.jsx';
import { Banner, BrandMark, Button, Card, Chip, Empty, LinkButton, Section } from '../components/ui.jsx';
import { csv } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

export default function Home() {
  const { t, profile, boot, city, insurerName, insurerId, snack } = useApp();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const team = useLoad(() => api.consultTeam(), []);
  const bookings = useLoad(() => api.bookings(), []);

  const lead = team.data
    ? (team.data.team.find((c) => c.role === 'primary') || team.data.team[0])
    : null;
  const mine = csv(profile.conditions);
  const ongoing = boot.conditions.filter((c) => mine.includes(c.id));

  const runTriage = (e) => {
    e.preventDefault();
    if (text.trim().length < 2) { snack('Please describe the problem in a few words'); return; }
    navigate(`/triage?text=${encodeURIComponent(text.trim())}`);
  };

  const first = String(profile.name || '').split(' ')[0];
  const subtitle = [city, insurerId ? insurerName() : ''].filter(Boolean).join(' · ');

  return (
    <Screen title={first ? `Namaskar, ${first}` : t('app_name')} subtitle={subtitle} tab="home" root>
      <DemoBanner />

      {/* The consultant sits above everything else: if a patient is unsure what
          they need, asking a person beats every filter in this app. */}
      {lead ? (
        <div className="hero consult">
          <div className="hero-row">
            <BrandMark className="lead" />
            <div className="row-left">
              <h2 style={{ fontSize: 17 }}>{t('consult_title')}</h2>
              <p>{lead.name} · {lead.title}</p>
            </div>
          </div>
          <p style={{ marginTop: 8 }}>{t('consult_lead')}</p>
          <div className="hero-pills">
            <span className="hero-pill">{lead.available ? `● ${t('available_now')}` : t('away_now')}</span>
            <span className="hero-pill">{t('first_consult_free')}</span>
          </div>
          <Button block variant="onbrand" onClick={() => navigate('/consult')}>{t('start_chat')}</Button>
        </div>
      ) : null}

      <Section title={t('what_troubles_you')}>
        <Card>
          <p className="small muted" style={{ margin: '0 0 10px' }}>{t('tagline')}</p>
          <form onSubmit={runTriage}>
            <label className="sr-only" htmlFor="symptom">{t('what_troubles_you')}</label>
            <input id="symptom" className="input" placeholder={t('symptom_hint')} style={{ marginBottom: 8 }}
              value={text} onChange={(e) => setText(e.target.value)} />
            <Button block type="submit">{t('check')}</Button>
          </form>
          <div className="wrap" style={{ marginTop: 10 }}>
            <span className="badge flat">{boot.specialties.length} specialties</span>
            <span className="badge flat">{boot.cities.length} cities</span>
            <span className="badge flat">Works on any phone</span>
          </div>
        </Card>
      </Section>

      <Section>
        <div className="action-grid">
          <Action to="/find" icon={'⌕'} label={t('find_doctor')} sub="Filter by fee, insurance, distance" />
          <Action to="/cost" icon={'₹'} label={t('cost_estimate')} sub="OPD + tests, before you go" />
          <Action to="/insurance" icon={'⛨'} label={t('insurance_help')} sub="Cashless, pre-auth, documents" />
          <Action to="/me/bookings" icon={'☑'} label={t('my_visits')} sub="Bookings and teleconsults" />
        </div>
      </Section>

      <Link to="/emergency" className="action alert" style={{ width: '100%', display: 'block', textDecoration: 'none', color: 'inherit' }}>
        <span className="action-icon" aria-hidden="true">{'⚠'}</span>
        <span className="action-label">{t('emergency')}</span>
        <span className="action-sub">{t('emergency_note')}</span>
      </Link>

      {ongoing.length ? (
        <Section title="Your ongoing care">
          <Card>
            <p className="small muted">Jump straight to the right specialist</p>
            <div className="wrap">
              {ongoing.map((c) => (
                <Chip key={c.id} onClick={() => navigate(
                  `/search?specialty=${encodeURIComponent(c.specialty)}&city=${encodeURIComponent(city)}`)}>
                  {c.label} {'→'} {c.specialty}
                </Chip>
              ))}
            </div>
          </Card>
        </Section>
      ) : null}

      {bookings.data && bookings.data.bookings.length ? (
        <Section title={t('my_visits')} action={<LinkButton onClick={() => navigate('/me/bookings')}>See all</LinkButton>}>
          {bookings.data.bookings.slice(0, 2).map((b) => <BookingCard key={b.id} b={b} onChange={bookings.reload} />)}
        </Section>
      ) : null}

      <AdviceBanner />
    </Screen>
  );
}

function Action({ to, icon, label, sub }) {
  return (
    <Link to={to} className="action" style={{ display: 'block', textDecoration: 'none', color: 'inherit' }}>
      <span className="action-icon" aria-hidden="true">{icon}</span>
      <span className="action-label">{label}</span>
      <span className="action-sub">{sub}</span>
    </Link>
  );
}

const HELPLINES = [
  { key: 'ambulance', number: '108' },
  { label: 'National emergency (112)', number: '112' },
  { key: 'national_helpline', number: '104' },
  { key: 'mental_health', number: '14416' },
  { key: 'child_helpline', number: '1098' },
  { key: 'women_helpline', number: '181' },
  { key: 'pmjay_helpline', number: '14555' }
];

export function Emergency() {
  const { t, city } = useApp();
  const hospitals = useLoad(() => api.hospitals({ city, emergencyOnly: true }), [city]);
  return (
    <Screen title={t('emergency')}>
      <Banner tone="danger">{t('emergency_note')}</Banner>
      <Section title="Helplines">
        {HELPLINES.map((line) => (
          <Card key={line.number}>
            <div className="row">
              <div className="row-left">
                <div className="strong">{line.key ? t(line.key) : line.label}</div>
                <div className="small muted">{line.number}</div>
              </div>
              <div className="row-right">
                <a className="btn ghost" href={`tel:${line.number}`}
                  onClick={() => api.track('emergency_call', line.number)}>{t('call_now')}</a>
              </div>
            </div>
          </Card>
        ))}
      </Section>
      <Section title={t('nearest_emergency')}>
        {hospitals.data && hospitals.data.hospitals.length
          ? hospitals.data.hospitals.map((h) => <HospitalCard key={h.id} h={h} />)
          : <Empty>No emergency hospital listed for your city yet.</Empty>}
      </Section>
    </Screen>
  );
}

