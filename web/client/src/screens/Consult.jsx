/**
 * The consultant - the app's primary feature. Reached by in-app message or by
 * email only, and identified by role, never by a personal name.
 */
import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';

import { api } from '../api.js';
import Screen from '../components/Screen.jsx';
import {
  Badge, Banner, BrandMark, Button, Card, Chip, Empty, ErrorBanner, Field, Kv, LinkButton,
  Loading, Section, Sheet, Stars
} from '../components/ui.jsx';
import { copy, email, tap } from '../device.js';
import { timeAgo } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

export default function Consult() {
  const { t } = useApp();
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(() => api.consultTeam(), []);
  const [req, setReq] = useState(null); // { consultant, channel, topic, hint }

  if (error) return <Screen title={t('consult_title')} tab="consult" root><ErrorBanner error={error} /></Screen>;
  if (!data) return <Screen title={t('consult_title')} tab="consult" root><Loading /></Screen>;

  const primary = data.team.find((c) => c.role === 'primary') || data.team[0];
  const others = data.team.filter((c) => c.id !== primary.id);

  return (
    <Screen title={t('consult_title')} subtitle={t('first_consult_free')} tab="consult" root>
      <div className="consult-hero">
        <div className="consult-hero-top">
          <BrandMark className="lead" />
          <div className="row-left">
            <div className="consult-name">{primary.name}</div>
            <div className="consult-role">{primary.title}</div>
            <div className="consult-qual">{primary.qualification} · {primary.exp_years} {t('years')}</div>
          </div>
        </div>
        <p className="consult-lead">{t('consult_lead')}</p>
        <div className="consult-status">
          <span className={`dot${primary.available ? ' on' : ''}`} aria-hidden="true" />
          <span>{primary.available ? t('available_now') : t('away_now')}</span>
          <span className="consult-sla">{primary.sla}</span>
        </div>
        <Button block variant="onbrand" onClick={() => setReq({ consultant: primary, channel: 'chat' })}>
          {t('start_chat')}
        </Button>
        <Button block variant="onbrand-ghost" style={{ marginTop: 8 }}
          onClick={() => setReq({ consultant: primary, channel: 'email' })}>
          {t('email_us')}
        </Button>
        <div className="consult-email">{primary.email}</div>
      </div>

      <Banner tone="info" icon={'₹'}>{primary.fee_note} {t('ask_anything')}</Banner>

      <Section title={t('what_is_it_about')}>
        <Card>
          <p className="small muted" style={{ margin: '0 0 8px' }}>
            Pick a topic so the consultant has context before you start.
          </p>
          <div className="wrap">
            {data.topics.map((topic) => (
              <Chip key={topic.id} onClick={() => setReq({
                consultant: data.team.find((c) => c.role === topic.role) || primary,
                channel: 'chat', topic: topic.label, hint: topic.hint
              })}>
                {topic.label}
              </Chip>
            ))}
          </div>
        </Card>
      </Section>

      {data.requests.length ? (
        <Section
          title={t('my_consults')}
          action={data.requests.length > 3
            ? <LinkButton onClick={() => navigate('/consult/history')}>See all</LinkButton> : null}
        >
          {data.requests.slice(0, 3).map((r) => <RequestCard key={r.id} r={r} />)}
        </Section>
      ) : null}

      {others.length ? (
        <Section title={t('care_team')}>
          {others.map((c) => (
            <Card key={c.id} tappable onClick={() => navigate(`/consult/profile/${c.id}`)}>
              <div className="doc">
                <BrandMark className="lead on-card" />
                <div className="row-left">
                  <div className="doc-name">{c.name}</div>
                  <div className="doc-meta">{c.title}</div>
                </div>
              </div>
            </Card>
          ))}
        </Section>
      ) : null}

      <Section title={t('helps_with')}>
        <Card>
          <LinkButton style={{ float: 'right' }} onClick={() => navigate(`/consult/profile/${primary.id}`)}>
            Full profile {'›'}
          </LinkButton>
          <ul className="checklist">
            {primary.helpsWithList.map((x) => <li key={x}><span>{x}</span></li>)}
          </ul>
        </Card>
      </Section>

      <Banner tone="warn">
        Demo build: the consultant is a sample profile and in-app replies come from a fixed rule
        table, not a live clinician. For anything urgent use Emergency.
      </Banner>

      {req ? <RequestSheet {...req} onClose={() => setReq(null)} onDone={reload} /> : null}
    </Screen>
  );
}

function RequestCard({ r }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const tone = r.status === 'closed' ? 'flat' : r.status === 'open' ? 'good' : 'warn';
  return (
    <Card>
      <div className="row">
        <div className="row-left">
          <div className="strong">{r.consultant_name || 'Consultant'}</div>
          <div className="small muted">{r.topic || t('ask_anything')}</div>
          <div className="tiny muted">{r.channelLabel} · {timeAgo(r.created_ts)}</div>
        </div>
        <div className="row-right"><Badge tone={tone}>{r.status}</Badge></div>
      </div>
      <Button block variant="ghost"
        onClick={() => navigate(`/chat/${r.id}`, { state: { title: t('consult_title') } })}>
        {t('open_thread')}{r.messageCount ? ` (${r.messageCount})` : ''}
      </Button>
    </Card>
  );
}

/** A mail body the consultant can act on without a follow-up round trip. */
function emailBody(profile, topic, note) {
  const lines = [];
  if (topic) lines.push(`Topic: ${topic}`);
  if (note) lines.push('', note, '');
  lines.push('---', 'Sent from the Medical Navigator web app.');
  if (profile.name) lines.push(`Name: ${profile.name}`);
  if (profile.age) lines.push(`Age: ${profile.age}`);
  if (profile.city) lines.push(`City: ${profile.city}`);
  if (profile.phone) lines.push(`Phone: +91 ${profile.phone}`);
  return lines.join('\n');
}

function RequestSheet({ consultant, channel, topic, hint, onClose, onDone }) {
  const { t, profile, snack } = useApp();
  const navigate = useNavigate();
  const [note, setNote] = useState('');
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.createConsultRequest({
        consultantId: consultant.id, channel, topic: topic || '', note: note.trim()
      });
      tap(20);
      if (channel === 'chat') {
        navigate(`/chat/${res.requestId}`, { state: { title: t('consult_title') } });
        return;
      }
      // Hand a pre-filled draft to whatever mail app the device has.
      email(consultant.email, `Medical Navigator - ${topic || 'consult request'}`,
        emailBody(profile, topic, note.trim()));
      setSent(true);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <Sheet title={t('request_sent')} onClose={() => { onClose(); onDone(); }}
        actions={<Button onClick={() => { onClose(); onDone(); }}>{t('done')}</Button>}>
        <Banner tone="info" icon={'✉'}>{t('email_opened')} {consultant.email}</Banner>
        <p className="small muted">{consultant.sla} Working hours: {consultant.hours}.</p>
        <Button block variant="outline"
          onClick={async () => snack(await copy(consultant.email) ? 'Copied' : consultant.email)}>
          {t('copy_email')}
        </Button>
      </Sheet>
    );
  }

  return (
    <Sheet
      title={channel === 'email' ? t('email_us') : t('start_chat')} onClose={onClose}
      actions={[
        <Button key="c" variant="outline" onClick={onClose}>{t('cancel')}</Button>,
        <Button key="s" disabled={busy} onClick={submit}>
          {channel === 'chat' ? t('start_chat') : t('send_request')}
        </Button>
      ]}
    >
      <div className="spread" style={{ marginBottom: 10 }}>
        <div>
          <div className="strong">{consultant.name}</div>
          <div className="tiny muted">{consultant.title}</div>
        </div>
        <Badge tone={consultant.available ? 'good' : 'flat'}>
          {consultant.available ? t('available_now') : t('away_now')}
        </Badge>
      </div>
      {topic ? <Banner tone="info">{topic}</Banner> : null}
      <Field label={t('describe_briefly')} render={(id) => (
        <textarea id={id} className="input" placeholder={hint || t('describe_briefly')}
          value={note} onChange={(e) => setNote(e.target.value)} />
      )} />
      {channel === 'email' ? (
        <Banner tone="info" icon={'✉'}>{t('email_handoff')} {consultant.email}</Banner>
      ) : null}
      <ErrorBanner error={error} />
      <p className="tiny muted">{consultant.sla} · {consultant.hours}</p>
    </Sheet>
  );
}

export function ConsultantProfile() {
  const { t } = useApp();
  const { id } = useParams();
  const { data } = useLoad(() => api.consultTeam(), []);
  const [req, setReq] = useState(null);
  if (!data) return <Screen title={t('primary_consultant')}><Loading /></Screen>;
  const c = data.team.find((x) => x.id === id);
  if (!c) return <Screen title={t('primary_consultant')}><Empty>Consultant not found.</Empty></Screen>;

  return (
    <Screen title={t('primary_consultant')}>
      <Card>
        <div className="doc">
          <BrandMark className="lead on-card" />
          <div className="row-left">
            <div className="doc-name" style={{ fontSize: 17 }}>{c.name}</div>
            <div className="doc-meta">{c.title}</div>
            <div className="doc-meta">{c.qualification}</div>
            <div className="small" style={{ marginTop: 4 }}>
              <Stars value={c.rating} />
              <span className="muted"> {Number(c.rating).toFixed(1)} ({c.rating_count})</span>
            </div>
          </div>
        </div>
        <div className="wrap" style={{ marginTop: 8 }}>
          <Badge>{t('primary_consultant')}</Badge>
          <Badge tone={c.available ? 'good' : 'flat'}>{c.available ? t('available_now') : t('away_now')}</Badge>
          {c.sample ? <Badge tone="warn">{t('sample_data')}</Badge> : null}
        </div>
        <p className="small" style={{ marginTop: 10 }}>{c.bio}</p>
      </Card>
      <Card>
        <Kv k={t('working_hours')} v={c.hours} />
        <Kv k={t('response_time')} v={c.sla} />
        <Kv k={t('languages')} v={c.languageList.join(', ')} />
        <Kv k="Fees" v={c.fee_note} />
        <Kv k={t('experience')} v={`${c.exp_years} ${t('years')}`} />
        <Kv k={t('email_label')} v={c.email} />
      </Card>
      <Section title={t('helps_with')}>
        <Card>
          <ul className="checklist">{c.helpsWithList.map((x) => <li key={x}><span>{x}</span></li>)}</ul>
        </Card>
      </Section>
      <Button block onClick={() => setReq({ consultant: c, channel: 'chat' })}>{t('start_chat')}</Button>
      <div style={{ height: 8 }} />
      <Button block variant="ghost" onClick={() => setReq({ consultant: c, channel: 'email' })}>{t('email_us')}</Button>
      {req ? <RequestSheet {...req} onClose={() => setReq(null)} onDone={() => {}} /> : null}
    </Screen>
  );
}

export function ConsultHistory() {
  const { t } = useApp();
  const navigate = useNavigate();
  const { data } = useLoad(() => api.consultRequests(), []);
  return (
    <Screen title={t('my_consults')}>
      {!data ? <Loading /> : data.requests.length ? (
        data.requests.map((r) => <RequestCard key={r.id} r={r} />)
      ) : (
        <>
          <Empty icon={'⚕'}>{t('no_consults')}</Empty>
          <Button block onClick={() => navigate('/consult')}>{t('start_chat')}</Button>
        </>
      )}
    </Screen>
  );
}
