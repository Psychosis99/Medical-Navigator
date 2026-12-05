/**
 * Six cards shown once after sign-up and re-openable from Me. First run ends
 * on the consultant, which card two has just told the patient to start with.
 */
import { useNavigate, useSearchParams } from 'react-router-dom';

import { api } from '../api.js';
import Screen from '../components/Screen.jsx';
import { BrandMark, Button } from '../components/ui.jsx';
import { useApp } from '../state.jsx';

const PAGES = [
  { icon: '✚', key: 'guide_1' },
  { icon: '⚕', key: 'guide_2', primary: true },
  { icon: '⌕', key: 'guide_3' },
  { icon: '₹', key: 'guide_4' },
  { icon: '⛨', key: 'guide_5' },
  { icon: '⚿', key: 'guide_6' }
];

export default function Guide() {
  const { t, saveProfile } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const firstRun = params.get('first') === '1';
  const page = Math.min(PAGES.length - 1, Math.max(0, Number(params.get('page')) || 0));
  const spec = PAGES[page];
  const isLast = page === PAGES.length - 1;

  const go = (p) => setParams({ page: String(p), ...(firstRun ? { first: '1' } : {}) }, { replace: true });

  const finish = async () => {
    api.track('guide_finished', `firstRun=${firstRun ? 1 : 0}`);
    if (firstRun) {
      await saveProfile({ guide_seen: '1' }).catch(() => {});
      navigate('/consult', { replace: true });
    } else {
      navigate(-1);
    }
  };

  return (
    <Screen
      title={t('guide_title')}
      root={firstRun}
      action={firstRun ? <button type="button" className="lang-btn" onClick={finish}>{t('guide_skip')}</button> : null}
    >
      <div className="progress" aria-label={`${page + 1} / ${PAGES.length}`}>
        {PAGES.map((p, i) => <span key={p.key} className={i <= page ? 'on' : ''} />)}
      </div>
      <div className={`guide-card${spec.primary ? ' primary' : ''}`}>
        {page === 0
          ? <BrandMark className="lead on-card" />
          : <div className="guide-icon" aria-hidden="true">{spec.icon}</div>}
        <h2 className="guide-title">{t(`${spec.key}_title`)}</h2>
        <p className="guide-body">{t(`${spec.key}_body`)}</p>
        {spec.primary ? <div className="guide-flag">{t('first_consult_free')}</div> : null}
      </div>
      <p className="tiny muted center">{page + 1} / {PAGES.length}</p>
      <Button block onClick={() => (isLast ? finish() : go(page + 1))}>
        {isLast ? t('guide_finish') : t('next')}
      </Button>
      {page > 0 ? (
        <>
          <div style={{ height: 8 }} />
          <Button block variant="outline" onClick={() => go(page - 1)}>{t('back')}</Button>
        </>
      ) : null}
      {page === 0 ? (
        <p className="tiny muted center" style={{ marginTop: 14 }}>
          {t('company_line')} · {t('not_medical_advice')}
        </p>
      ) : null}
    </Screen>
  );
}
