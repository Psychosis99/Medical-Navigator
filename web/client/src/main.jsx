import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';

import Desk from './desk.jsx';
import { AppProvider, asset, ErrorNote, useApp } from './lib.jsx';
import { Account, Guide, Home, Messages, NewMessage, Private, SignIn, Thread, useMailto, Welcome } from './screens.jsx';
import { LANGS } from './strings.js';
import { EMAIL, EMAIL_ONLY } from './consultant.js';
import './styles.css';

/** Unchanged since the Android app: logo, name, company line, then a fade. */
function Splash({ leaving }) {
  return (
    <div className={`splash${leaving ? ' gone' : ''}`} aria-hidden={leaving}>
      <img className="splash-logo" src={asset('logo.jpg')} alt="Doers and Thinkers" />
      <div className="splash-name">Medical Navigator</div>
      <div className="splash-note">An initiative of Doers and Thinkers Pvt. Ltd.</div>
      <div className="splash-tag">Find care · Know the cost · Use your cover</div>
    </div>
  );
}

function Nav() {
  const { t } = useApp();
  return (
    <nav aria-label="Main">
      {[['/', 'nav_home'], ['/messages', 'nav_messages'], ['/guide', 'nav_guide'], ['/account', 'nav_account']]
        .filter(([to]) => !EMAIL_ONLY || to === '/' || to === '/guide')
        .map(([to, k]) => <NavLink key={to} to={to} end={to === '/'}>{t(k)}</NavLink>)}
    </nav>
  );
}

function Shell() {
  const { t, ready, error, load, lang, setLang } = useApp();
  const mailto = useMailto();
  const pathname = useLocation().pathname.replace(/(.)\/$/, '$1'); // Pages adds a trailing slash
  const desk = !EMAIL_ONLY && pathname.startsWith('/desk');
  const wide = ['/', '/guide', '/welcome'].includes(pathname);
  const [minElapsed, setMinElapsed] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  const leaving = minElapsed && (ready || !!error);
  useEffect(() => { const id = setTimeout(() => setMinElapsed(true), 700); return () => clearTimeout(id); }, []);
  useEffect(() => {
    if (!leaving) return undefined;
    const id = setTimeout(() => setSplashGone(true), 340);
    return () => clearTimeout(id);
  }, [leaving]);
  useEffect(() => { window.scrollTo(0, 0); }, [pathname]);

  return (
    <>
      <header>
        <Link className="brand" to="/">
          <img src={asset('logo.jpg')} alt="" width="52" height="52" /><span>{t('app')}</span>
        </Link>
        {desk ? null : <Nav />}
        {desk ? null : (
          <select aria-label={t('language')} value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}
          </select>
        )}
        {desk ? null : EMAIL_ONLY
          ? <a className="btn cta" href={mailto}>{t('send_email')}</a>
          : <Link className="btn cta" to="/message">{t('send_message')}</Link>}
      </header>
      <main className={wide ? 'wide' : undefined}>
        {error && !ready ? <><ErrorNote error={error} /><button className="btn" onClick={load}>{t('retry')}</button></> : null}
        {ready ? (
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/guide" element={<Guide />} />
            {EMAIL_ONLY ? null : (
              <>
                <Route path="/message" element={<NewMessage />} />
                <Route path="/messages" element={<Private><Messages /></Private>} />
                <Route path="/messages/:id" element={<Private><Thread /></Private>} />
                <Route path="/signin" element={<SignIn />} />
                <Route path="/welcome" element={<Welcome />} />
                <Route path="/account" element={<Private><Account /></Private>} />
                <Route path="/desk/*" element={<Desk />} />
              </>
            )}
            {/* Links to the old directory pages land on the consultant. */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        ) : null}
      </main>
      {desk ? null : (
        <footer>
          <div>
            <img src={asset('logo.jpg')} alt="" width="64" height="64" />
            <p><strong>{t('app')}</strong><br />{t('company')}</p>
            <a href={`mailto:${EMAIL}`}>{EMAIL}</a>
          </div>
        </footer>
      )}
      {splashGone ? null : <Splash leaving={leaving} />}
    </>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter basename={import.meta.env.BASE_URL}><AppProvider><Shell /></AppProvider></BrowserRouter></StrictMode>
);
