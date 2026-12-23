/** What a patient sees. The consultant's side is desk.jsx. */
import { useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import { EMAIL, EMAIL_ONLY, FACTS } from './consultant.js';
import { api, Composer, Conversation, draft, ErrorNote, Field, T, useApp, useLive, when } from './lib.jsx';

const TOPICS = ['doctor', 'report', 'medicine', 'cost', 'insurance', 'second', 'prepare', 'other'];

/** A ready-made draft; on the email-only site a topic goes in its subject. */
export function useMailto() {
  const { t, profile } = useApp();
  const who = profile
    ? [profile.name, profile.age, profile.city, profile.phone && `+91 ${profile.phone}`].filter(Boolean).join(', ') : '';
  const body = `${t('mail_prompt')}\n\n\n${who}`.trimEnd();
  return mailtoFor(t('mail_subject'), body);
}
const mailtoFor = (subject, body) => `mailto:${EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

/** Many people use webmail, where a mailto: link opens nothing. */
function CopyAddress() {
  const { t } = useApp();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(EMAIL); setCopied(true); } catch { window.prompt(t('copy_address'), EMAIL); }
  };
  return <button className="btn big second" onClick={copy} aria-live="polite">{copied ? t('copied') : t('copy_address')}</button>;
}

function Emergency() {
  const { t } = useApp();
  return (
    <aside className="emergency">
      <p><strong>{t('emergency')}</strong> {t('emergency_body')}</p>
      <ul>
        {[['108', 'ambulance'], ['112', 'all_emergencies'], ['14416', 'mental']].map(([n, k]) => (
          <li key={n}><a href={`tel:${n}`}><b>{n}</b> {t(k)}</a></li>
        ))}
      </ul>
    </aside>
  );
}

function ThreadList({ threads }) {
  const { t, lang } = useApp();
  return (
    <ul className="threads">
      {threads.map((x) => (
        <li key={x.id}>
          <Link to={`/messages/${x.id}`}>
            <span className="row"><strong>{topicName(t, x.topic)}</strong><Status x={x} /></span>
            <span className="last">{x.last_body}</span>
            <time>{when(x.last_ts, lang)}</time>
          </Link>
        </li>
      ))}
    </ul>
  );
}

// Conversations from the previous version carry their topic as plain text.
const topicName = (t, topic) => (TOPICS.includes(topic) ? t(`topic_${topic}`) : topic || t('topic_other'));

function Status({ x }) {
  const { t } = useApp();
  const k = x.status === 'closed' ? 'closed' : x.waiting ? 'waiting' : 'replied';
  return <span className={`status ${k}`}>{t(`st_${k}`)}</span>;
}

const Arrow = () => (
  <svg className="arrow" viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M4 10h12M11 5l5 5-5 5" /></svg>
);

export function Home() {
  const { t, pick, profile } = useApp();
  const mailto = useMailto();
  const facts = Object.entries(FACTS).filter(([, v]) => v);
  return (
    <>
      <section className="hero">
        <div className="pitch">
          <h1><T k="hero_title" /></h1>
          <p className="lead">{t('hero_body')}</p>
          <div className="actions">
            {EMAIL_ONLY ? <><a className="btn big" href={mailto}>{t('send_email')}</a><CopyAddress /></> : (
              <>
                <Link className="btn big" to="/message">{t('send_message')}</Link>
                <a className="more" href={mailto}>{t('send_email')}<Arrow /></a>
              </>
            )}
          </div>
          <p className="by-email">{t('email_when')}<br /><span className="email">{EMAIL}</span></p>
          {facts.length ? (
            <dl className="facts">
              {facts.map(([k, v]) => <div key={k}><dt>{t(`fact_${k}`)}</dt><dd>{pick(v)}</dd></div>)}
            </dl>
          ) : null}
        </div>
        <div className="art" aria-hidden="true">
          <div className="chat">
            <div className="mine said"><p className="who">{t('you')}</p><p>{t('hero_q')}</p></div>
            <div className="theirs said"><p className="who">{t('consultant')}</p><p>{t('hero_a')}</p></div>
          </div>
        </div>
      </section>

      {profile ? <Recent /> : null}

      <section className="ask">
        <h2><T k="help_title" /></h2>
        <ul className="topics">
          {TOPICS.map((k) => (
            <li key={k}>
              {EMAIL_ONLY
                ? <a href={mailtoFor(t(`topic_${k}`), t('mail_prompt'))}>{t(`topic_${k}`)}<Arrow /></a>
                : <Link to={`/message?topic=${k}`}>{t(`topic_${k}`)}<Arrow /></Link>}
            </li>
          ))}
        </ul>
      </section>

      <Gaps />
      <section className="strip">
        <div><h2><T k="reach_title" /></h2><p>{t('reach_intro')}</p></div>
        <Link className="btn second" to="/guide">{t('read_guide')}</Link>
      </section>
      <Emergency />
    </>
  );
}

function Recent() {
  const { t } = useApp();
  const { data } = useLive(() => api('GET', '/me/threads'), 'recent', 30000);
  if (!data || !data.threads.length) return null;
  return <section><h2>{t('recent')}</h2><ThreadList threads={data.threads.slice(0, 2)} /></section>;
}

const ICONS = {
  1: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.6-4 3.3-6 7-6s6.4 2 7 6" /></>,
  2: <><path d="M7 3.5h7l4 4v13H7z" /><path d="M10 12h5M10 16h5" /></>,
  3: <><rect x="3" y="8.5" width="18" height="7" rx="3.5" transform="rotate(-40 12 12)" /><path d="m9.7 9.3 4.6 5.4" /></>,
  4: <><circle cx="12" cy="12" r="8" /><path d="M12 7.5V12l3 2" /></>,
  5: <><path d="M12 21c4-4.6 6-8 6-11a6 6 0 0 0-12 0c0 3 2 6.4 6 11z" /><circle cx="12" cy="10" r="2" /></>,
  6: <path d="M7 4.5h10M7 9h10M7 4.5h3.5a4.5 4.5 0 0 1 0 9H7l7 6.5" />
};

/** Six gaps: the five colours of the Doers logo, then the site's mint. */
function Gaps() {
  const { t } = useApp();
  return (
    <section className="gaps">
      <h2><T k="gaps_title" /></h2>
      <p>{t('gaps_intro')}</p>
      <ul>
        {[1, 2, 3, 4, 5, 6].map((n) => (
          <li key={n} className={`g${n}`}>
            <svg viewBox="0 0 24 24" aria-hidden="true">{ICONS[n]}</svg>
            <h3>{t(`gap${n}_t`)}</h3><p>{t(`gap${n}_b`)}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Reach() {
  const { t } = useApp();
  return (
    <>
      <section className="reach">
        <div className="example"><div><h3>{t('example_title')}</h3><p>{t('example_body')}</p></div></div>
        <div>
          <h2><T k="reach_title" /></h2>
          <p>{t('reach_intro')}</p>
          <ol className="steps">
            {[1, 2, 3, 4].map((n) => <li key={n}><h3>{t(`step${n}_t`)}</h3><p>{t(`step${n}_b`)}</p></li>)}
          </ol>
        </div>
      </section>
      <section className="limits">
        <h2><T k="limits_title" /></h2>
        <ul className="plain">{[1, 2, 3, 4].map((n) => <li key={n}>{t(`limit${n}`)}</li>)}</ul>
      </section>
    </>
  );
}

export function Guide() {
  const { t } = useApp();
  const mailto = useMailto();
  return (
    <>
      <h1>{t('nav_guide')}</h1>
      <Reach />
      <div className="actions center">
        {EMAIL_ONLY ? <><a className="btn big" href={mailto}>{t('send_email')}</a><CopyAddress /></> : (
          <>
            <Link className="btn" to="/message">{t('send_message')}</Link>
            <a className="btn second" href={mailto}>{t('send_email')}</a>
          </>
        )}
      </div>
      <Gaps />
    </>
  );
}

/** The same two guides, one at a time, shown once straight after signing up. */
export function Welcome() {
  const { t, profile, saveProfile } = useApp();
  const navigate = useNavigate();
  const next = safeNext(useSearchParams()[0]);
  const [page, setPage] = useState(0);
  if (!profile) return <Navigate to="/" replace />;
  const finish = async () => {
    await saveProfile({ guide_seen: '1' }).catch(() => {});
    navigate(next, { replace: true });
  };
  return (
    <>
      {page === 0 ? <Gaps /> : <Reach />}
      <div className="actions center">
        {page === 0
          ? <button className="btn" onClick={() => { setPage(1); window.scrollTo(0, 0); }}>{t('next')}</button>
          : <button className="btn" onClick={finish}>{t('guide_done')}</button>}
        {page === 0 ? <button className="link" onClick={finish}>{t('skip')}</button> : null}
      </div>
    </>
  );
}

/** Only ever a path on this site, whatever the link said. */
function safeNext(params) {
  const n = params.get('next') || '/';
  return /^\/(?![/\\])/.test(n) ? n : '/';
}

export function NewMessage() {
  const { t, ready4messages } = useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [d] = useState(() => draft.read());
  const [topic, setTopic] = useState(TOPICS.includes(params.get('topic')) ? params.get('topic') : d.topic || 'other');
  const [body, setBody] = useState(d.body || '');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!body.trim()) { setError({ message: t('empty_message') }); return; }
    if (!ready4messages) {
      draft.save({ topic, body });
      navigate('/signin?next=/message');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { thread } = await api('POST', '/me/threads', { topic, body });
      draft.clear();
      navigate(`/messages/${thread.id}`, { replace: true });
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <>
      <h1><T k="new_title" /></h1>
      <Emergency />
      <form onSubmit={submit}>
        <fieldset className="pick">
          <legend>{t('new_topic')}</legend>
          {TOPICS.map((k) => (
            <label key={k}><input type="radio" name="topic" checked={topic === k} onChange={() => setTopic(k)} /> <span>{t(`topic_${k}`)}</span></label>
          ))}
        </fieldset>
        <Field label={t('new_body')}>{(id) => (
          <textarea id={id} rows={8} maxLength={4000} placeholder={t('new_hint')} value={body} onChange={(e) => setBody(e.target.value)} />
        )}</Field>
        <p className="hint">{t('who_reads')} {ready4messages ? '' : t('signin_first')}</p>
        <ErrorNote error={error} />
        <button className="btn big" disabled={busy}>{t('send_message')}</button>
      </form>
    </>
  );
}

/** Sends signed-out people to sign in and brings them back to where they were. */
export function Private({ children }) {
  const { t, ready4messages } = useApp();
  const { pathname } = useLocation();
  if (ready4messages) return children;
  return (
    <>
      <h1>{t('nav_messages')}</h1>
      <p>{t('signed_out_body')}</p>
      <Link className="btn" to={`/signin?next=${encodeURIComponent(pathname)}`}>{t('sign_in')}</Link>
    </>
  );
}

export function Messages() {
  const { t } = useApp();
  const { data, error } = useLive(() => api('GET', '/me/threads'), 'list');
  return (
    <>
      <h1>{t('nav_messages')}</h1>
      <ErrorNote error={error} />
      {!data ? null : data.threads.length ? <ThreadList threads={data.threads} />
        : <><h2>{t('no_messages')}</h2><p>{t('no_messages_body')}</p></>}
      <div className="actions"><Link className="btn" to="/message">{t('send_message')}</Link></div>
    </>
  );
}

export function Thread() {
  const { t, lang } = useApp();
  const { id } = useParams();
  const url = `/me/threads/${encodeURIComponent(id)}`;
  const { data, error, set } = useLive(() => api('GET', url), id);
  if (!data) return <><p><Link to="/messages">{t('nav_messages')}</Link></p><ErrorNote error={error} /></>;
  const x = data.thread;
  return (
    <>
      <p><Link to="/messages">{t('nav_messages')}</Link></p>
      <div className="row head"><h1>{topicName(t, x.topic)}</h1><Status x={x} /></div>
      <Conversation messages={data.messages} mine="patient" lang={lang}
        names={{ patient: t('you'), consultant: t('consultant'), automatic: t('automatic') }} />
      {x.waiting && x.status !== 'closed' ? <p className="note" role="status">{t('sent_note')}</p> : null}
      <ErrorNote error={error} />
      <Composer label={t('write_reply')} button={t('send')}
        onSend={async (body) => set(await api('POST', `${url}/messages`, { body }))} />
      <Emergency />
    </>
  );
}

export function SignIn() {
  const { t, profile, setProfile, saveProfile, lang, ready4messages } = useApp();
  const next = safeNext(useSearchParams()[0]);
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  if (ready4messages) {
    return <Navigate to={profile.guide_seen === '1' ? next : `/welcome?next=${encodeURIComponent(next)}`} replace />;
  }
  if (profile) {
    return (
      <>
        <h1>{t('about_you')}</h1>
        <p>{t('about_you_body')}</p>
        <Details button={t('next')} onSave={(p) => saveProfile({ ...p, lang, onboarded: '1' })} />
      </>
    );
  }
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (!sent) setSent(await api('POST', '/auth/otp', { phone }));
      else setProfile((await api('POST', '/auth/verify', { phone: sent.phone, otp: code })).profile);
    } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <>
      <h1><T k="signin_title" /></h1>
      <form className="narrow" onSubmit={submit}>
        <Field label={t('phone')}>{(id) => (
          <input id={id} type="tel" autoComplete="tel-national" value={phone} disabled={!!sent} onChange={(e) => setPhone(e.target.value)} />
        )}</Field>
        {sent ? (
          <>
            {sent.demo ? <p className="note warn">{t('demo_code')} <strong data-testid="code">{sent.demoOtp}</strong></p> : null}
            <Field label={t('code')}>{(id) => (
              <input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={4} value={code} onChange={(e) => setCode(e.target.value)} autoFocus />
            )}</Field>
          </>
        ) : null}
        <ErrorNote error={error} />
        <div className="actions">
          <button className="btn" disabled={busy}>{sent ? t('confirm') : t('get_code')}</button>
          {sent ? <button type="button" className="link" onClick={() => { setSent(null); setCode(''); setError(null); }}>{t('change_number')}</button> : null}
        </div>
      </form>
    </>
  );
}

function Details({ button, onSave }) {
  const { t, profile } = useApp();
  const [f, setF] = useState({ name: profile.name || '', age: profile.age || '', city: profile.city || '' });
  const [error, setError] = useState(null);
  const [saved, setSaved] = useState(false);
  const input = (k, extra) => (
    <Field label={t(k)}>{(id) => (
      <input id={id} value={f[k]} onChange={(e) => { setSaved(false); setF({ ...f, [k]: e.target.value }); }} {...extra} />
    )}</Field>
  );
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try { await onSave(f); setSaved(true); } catch (err) { setError(err); }
  };
  return (
    <form className="narrow" onSubmit={submit}>
      {input('name', { required: true, autoComplete: 'name', maxLength: 120, pattern: '.*\\S.*' })}
      {input('age', { required: true, type: 'number', min: 0, max: 120, inputMode: 'numeric' })}
      {input('city', { autoComplete: 'address-level2', maxLength: 120 })}
      <ErrorNote error={error} />
      <div className="actions"><button className="btn">{button}</button>{saved ? <span role="status">{t('saved')}</span> : null}</div>
    </form>
  );
}

export function Account() {
  const { t, profile, setProfile, saveProfile } = useApp();
  const navigate = useNavigate();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState(null);
  const leave = (method, path) => async () => {
    try {
      await api(method, path);
      draft.clear();
      navigate('/', { replace: true });
      setProfile(null);
    } catch (err) { setError(err); }
  };
  return (
    <>
      <h1>{t('nav_account')}</h1>
      <p>+91 {profile.phone}</p>
      <Details button={t('save')} onSave={saveProfile} />
      <section className="actions">
        <button className="btn second" onClick={leave('POST', '/auth/logout')}>{t('sign_out')}</button>
        {asking ? null : <button className="link danger" onClick={() => setAsking(true)}>{t('erase')}</button>}
      </section>
      {asking ? (
        <div className="note bad">
          <p>{t('erase_body')}</p>
          <div className="actions">
            <button className="btn danger" onClick={leave('DELETE', '/me/account')}>{t('erase_yes')}</button>
            <button className="link" onClick={() => setAsking(false)}>{t('keep')}</button>
          </div>
        </div>
      ) : null}
      <ErrorNote error={error} />
    </>
  );
}
