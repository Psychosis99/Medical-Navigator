/** /desk: where the consultant reads and answers. English only, behind DESK_PASSWORD. */
import { useState } from 'react';
import { Link, Route, Routes, useParams } from 'react-router-dom';

import { api, Composer, Conversation, ErrorNote, Field, useLive, when } from './lib.jsx';
import { STRINGS } from './strings.js';

const topic = (k) => (STRINGS[`topic_${k}`] ? STRINGS[`topic_${k}`][0] : k || 'Something else');
const person = (x) => [x.name || 'No name', x.age, x.city].filter(Boolean).join(', ');
const state = (x) => (x.status === 'closed' ? ['closed', 'Finished'] : x.waiting ? ['waiting', 'Needs a reply'] : ['replied', 'Replied']);

export default function Desk() {
  const { data, error, reload } = useLive(() => api('GET', '/desk/threads'), 'desk');
  if (error && error.status === 401) return <DeskLogin onDone={reload} />;
  if (!data) return <ErrorNote error={error} />;
  const waiting = data.threads.filter((x) => state(x)[0] === 'waiting').length;
  return (
    <>
      <div className="row head">
        <h1><Link to="/desk">Consultant’s desk</Link></h1>
        <button className="link" onClick={async () => { await api('POST', '/desk/logout').catch(() => {}); reload(); }}>Sign out</button>
      </div>
      <ErrorNote error={error} />
      <Routes>
        <Route index element={(
          <>
            <p role="status">{waiting ? `${waiting} waiting for a reply` : 'Everyone has been answered.'}</p>
            <ul className="threads">
              {data.threads.map((x) => (
                <li key={x.id}>
                  <Link to={x.id}>
                    <span className="row"><strong>{person(x)}</strong><span className={`status ${state(x)[0]}`}>{state(x)[1]}</span></span>
                    <span>{topic(x.topic)}</span>
                    <span className="last">{x.last_body}</span>
                    <time>{when(x.last_ts, 'en')}</time>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )} />
        <Route path=":id" element={<DeskThread onChange={reload} />} />
      </Routes>
    </>
  );
}

function DeskLogin({ onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setError(null);
    try { await api('POST', '/desk/login', { password }); await onDone(); } catch (err) { setError(err); }
  };
  return (
    <>
      <h1>Consultant’s desk</h1>
      <form className="narrow" onSubmit={submit}>
        <Field label="Desk password">{(id) => (
          <input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        )}</Field>
        <ErrorNote error={error} />
        <button className="btn">Open the desk</button>
      </form>
    </>
  );
}

function DeskThread({ onChange }) {
  const { id } = useParams();
  const url = `/desk/threads/${encodeURIComponent(id)}`;
  const { data, error, set } = useLive(() => api('GET', url), id);
  const [actionError, setActionError] = useState(null);
  if (!data) return <ErrorNote error={error} />;
  const x = data.thread;
  const closed = x.status === 'closed';
  const apply = (d) => { set(d); onChange(); };
  return (
    <>
      <h2>{person(x)}</h2>
      <p>{topic(x.topic)} · <a href={`tel:+91${x.phone}`}>+91 {x.phone}</a></p>
      <Conversation messages={data.messages} mine="consultant" lang="en"
        names={{ patient: x.name || 'Patient', consultant: 'You', automatic: 'Automatic reply from the old version' }} />
      <ErrorNote error={error || actionError} />
      <Composer label="Your reply" button="Send reply"
        onSend={async (body) => apply(await api('POST', `${url}/messages`, { body }))} />
      <p><button className="link" onClick={async () => {
        setActionError(null);
        try { apply(await api('PATCH', url, { status: closed ? 'open' : 'closed' })); } catch (err) { setActionError(err); }
      }}>{closed ? 'Reopen this conversation' : 'Mark as finished'}</button></p>
    </>
  );
}
