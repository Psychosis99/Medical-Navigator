/** API calls, app-wide state (session, language) and the few shared pieces of UI. */
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';

import { EMAIL_ONLY } from './consultant.js';
import { EMAIL_ONLY_STRINGS, LANGS, STRINGS as BASE } from './strings.js';

const STRINGS = EMAIL_ONLY ? { ...BASE, ...EMAIL_ONLY_STRINGS } : BASE;

/** A file from public/, wherever the site is mounted. */
export const asset = (name) => import.meta.env.BASE_URL + name;

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined
    });
  } catch {
    throw Object.assign(new Error('offline'), { offline: true });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw Object.assign(new Error((data && data.error) || `Error ${res.status}`), { status: res.status });
  }
  return data;
}

const store = {
  get(k) { try { return window.localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { window.localStorage.setItem(k, v); } catch { /* private mode */ } }
};

/** An unsent message survives the detour through sign-in, for this tab only. */
export const draft = {
  read() { try { return JSON.parse(window.sessionStorage.getItem('draft')) || {}; } catch { return {}; } },
  save(d) { try { window.sessionStorage.setItem('draft', JSON.stringify(d)); } catch { /* private mode */ } },
  clear() { try { window.sessionStorage.removeItem('draft'); } catch { /* private mode */ } }
};

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const [session, setSession] = useState(EMAIL_ONLY ? { profile: null } : null); // { profile, demoOtp }
  const [error, setError] = useState(null);
  const [lang, setLangState] = useState(() => {
    const saved = store.get('mednav_lang');
    return LANGS.some(([c]) => c === saved) ? saved : 'en';
  });

  const load = useCallback(() => {
    if (EMAIL_ONLY) return;
    setError(null);
    api('GET', '/session').then((s) => {
      setSession(s);
      if (s.profile && LANGS.some(([c]) => c === s.profile.lang)) setLangState(s.profile.lang);
    }, setError);
  }, []);
  useEffect(load, [load]);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const value = useMemo(() => {
    const i = LANGS.findIndex(([c]) => c === lang);
    const profile = session && session.profile;
    const setProfile = (p) => setSession((s) => ({ ...s, profile: p }));
    const saveProfile = async (patch) => setProfile((await api('PUT', '/me/profile', patch)).profile);
    return {
      ready: !!session,
      error,
      load,
      demoOtp: !!session && session.demoOtp,
      profile,
      ready4messages: !!profile && !!profile.name,
      setProfile,
      saveProfile,
      lang,
      setLang(code) {
        store.set('mednav_lang', code);
        setLangState(code);
        if (profile) saveProfile({ lang: code }).catch(() => {});
      },
      t: (key) => STRINGS[key][i].replaceAll('*', ''),
      raw: (key) => STRINGS[key][i],
      pick: (v) => (typeof v === 'string' ? v : v[lang] || v.en)
    };
  }, [session, error, load, lang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Loads on mount and when `key` changes, then keeps fresh while the tab is visible. */
export function useLive(load, key, everyMs = 15000) {
  const [state, setState] = useState({ data: null, error: null });
  const latest = useRef(0);
  const run = useCallback(() => {
    const mine = ++latest.current;
    return load().then(
      (data) => { if (mine === latest.current) setState({ data, error: null }); },
      (error) => { if (mine === latest.current) setState((s) => ({ ...s, error })); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  // A result we already hold (say, from sending) wins over any refresh in flight.
  const set = useCallback((data) => { latest.current++; setState({ data, error: null }); }, []);
  useEffect(() => {
    setState({ data: null, error: null });
    run();
    const id = setInterval(() => { if (!document.hidden) run(); }, everyMs);
    const onShow = () => { if (!document.hidden) run(); };
    document.addEventListener('visibilitychange', onShow);
    return () => {
      latest.current++;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onShow);
    };
  }, [run, everyMs]);
  return { ...state, set, reload: run };
}

/** A title, with its *starred* words in the accent face. */
export function T({ k }) {
  const { raw } = useApp();
  return raw(k).split('*').map((part, i) => (i % 2 ? <em key={i}>{part}</em> : part));
}

export function ErrorNote({ error }) {
  const { t } = useApp();
  if (!error) return null;
  return <p className="note bad" role="alert">{error.offline ? t('offline') : error.message}</p>;
}

export function Field({ label, children }) {
  const id = useId();
  return <div className="field"><label htmlFor={id}>{label}</label>{children(id)}</div>;
}

export const when = (ts, lang) => new Date(Number(ts)).toLocaleString(`${lang}-IN`,
  { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** Messages oldest first, with who wrote each one in words as well as colour. */
export function Conversation({ messages, mine, names, lang }) {
  const end = useRef(null);
  const count = messages.length;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [count]);
  return (
    <ol className="chat" aria-live="polite">
      {messages.map((m) => (
        <li key={m.id} className={m.sender === mine ? 'mine' : 'theirs'}>
          <p className="who">{names[m.sender]} <time>{when(m.ts, lang)}</time></p>
          <p className="said">{m.body}</p>
        </li>
      ))}
      <li ref={end} aria-hidden="true" className="end" />
    </ol>
  );
}

/** Keeps the text if sending fails, so nobody retypes a long message. */
export function Composer({ label, button, onSend }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try { await onSend(text); setText(''); } catch (err) { setError(err); } finally { setBusy(false); }
  };
  return (
    <form className="composer" onSubmit={submit}>
      <ErrorNote error={error} />
      <Field label={label}>{(id) => (
        <textarea id={id} rows={3} maxLength={4000} value={text} onChange={(e) => setText(e.target.value)} />
      )}</Field>
      <button className="btn" disabled={busy}>{button}</button>
    </form>
  );
}
