/**
 * Every screen renders inside <Screen>: the app bar, the scrolling view and,
 * on tabbed screens, the bottom tabs - the same chrome as the Android app.
 *
 * The app bar's leading slot shows the brand mark at the root of a tab and a
 * back arrow everywhere else. A tab screen reached from inside another flow
 * (the cost estimate opened from a doctor, say) is not a root, so it gets the
 * back arrow too: navigate there with state { child: true }.
 */
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';

import { useApp } from '../state.jsx';
import { BrandMark, Sheet } from './ui.jsx';
import { tap } from '../device.js';

const TABS = [
  { id: 'home', to: '/home', icon: '⌂', label: 'nav_home' },
  { id: 'consult', to: '/consult', icon: '⚕', label: 'nav_consult' },
  { id: 'find', to: '/find', icon: '⌕', label: 'nav_find' },
  { id: 'cost', to: '/cost', icon: '₹', label: 'nav_cost' },
  { id: 'insurance', to: '/insurance', icon: '⛨', label: 'nav_insurance' },
  { id: 'me', to: '/me', icon: '☺', label: 'nav_me' }
];

export function LanguageSheet({ onClose }) {
  const { t, lang, setLang, languageName } = useApp();
  return (
    <Sheet title={t('choose_language')} onClose={onClose}>
      <div className="lang-grid">
        {['en', 'hi', 'bn'].map((code) => (
          <button
            key={code} type="button" className={`lang-opt${lang === code ? ' active' : ''}`}
            onClick={() => { setLang(code); onClose(); }}
          >
            {languageName(code)}
          </button>
        ))}
      </div>
    </Sheet>
  );
}

export default function Screen({ title, subtitle, tab, root, action, fullBleed, children }) {
  const { t, lang, languageName } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [langOpen, setLangOpen] = useState(false);
  const isRoot = root && !(location.state && location.state.child);

  const goBack = () => {
    // A deep link has no in-app history to return to.
    if (window.history.state && window.history.state.idx > 0) navigate(-1);
    else navigate('/home');
  };

  return (
    <>
      <header className="appbar">
        {isRoot
          ? <BrandMark alt={t('company')} />
          : <button type="button" className="icon-btn" aria-label={t('back')} onClick={goBack}>{'‹'}</button>}
        <h1 className="appbar-title">
          <span>{title}</span>
          {subtitle ? <span className="appbar-sub">{subtitle}</span> : null}
        </h1>
        {action !== undefined ? action : (
          <button type="button" className="lang-btn" onClick={() => setLangOpen(true)}
            aria-label={`${t('language')}: ${languageName(lang)}`}>
            {languageName(lang)}
          </button>
        )}
      </header>

      <main className={`view${tab ? '' : ' no-tabs'}${fullBleed ? ' full' : ''}`} id="view">
        {children}
      </main>

      {tab ? (
        <nav className="tabs" aria-label="Main">
          {TABS.map((item) => (
            <Link
              key={item.id} to={item.to} className={`tab${tab === item.id ? ' active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined} onClick={() => tap(10)}
            >
              <span className="tab-icon" aria-hidden="true">{item.icon}</span>
              <span>{t(item.label)}</span>
            </Link>
          ))}
        </nav>
      ) : null}

      {langOpen ? <LanguageSheet onClose={() => setLangOpen(false)} /> : null}
    </>
  );
}

/** Reusable banners every screen can drop in. */
export function DemoBanner() {
  const { t } = useApp();
  return (
    <div className="banner warn">
      <span className="banner-icon" aria-hidden="true">{'⚠'}</span>
      <span>{t('demo_banner')}</span>
    </div>
  );
}

export function AdviceBanner() {
  const { t } = useApp();
  return (
    <div className="banner info">
      <span className="banner-icon" aria-hidden="true">{'ℹ'}</span>
      <span>{t('not_medical_advice')}</span>
    </div>
  );
}
