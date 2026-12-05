/**
 * Entry point: routes, the sign-in gate, the launch splash and the snack bar.
 *
 * Every route maps to a screen of the Android app. Where the phone kept a
 * navigation stack in memory, the web uses real URLs, so the browser's back
 * button, reloads and shared links all work.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';

import Screen from './components/Screen.jsx';
import { BrandMark, Button, Empty } from './components/ui.jsx';
import Consult, { ConsultantProfile, ConsultHistory } from './screens/Consult.jsx';
import Cost from './screens/Cost.jsx';
import Find, { Booking, Bookings, Chat, Doctor, Hospitals, Rate, Search, Triage } from './screens/Find.jsx';
import Guide from './screens/Guide.jsx';
import Home, { Emergency } from './screens/Home.jsx';
import Insurance, { Claims, InsuranceCheck, Network, Policy } from './screens/Insurance.jsx';
import Me, { About, Metrics, Profile, Records } from './screens/Me.jsx';
import Onboarding from './screens/Onboarding.jsx';
import { AppProvider, useApp } from './state.jsx';
import './styles.css';

/** Everything behind sign-in also needs a finished profile and the guide seen once. */
function Gate({ children, allowGuide }) {
  const { signedIn, onboarded, guideSeen } = useApp();
  if (!signedIn || !onboarded) return <Navigate to="/welcome" replace />;
  if (!guideSeen && !allowGuide) return <Navigate to="/guide?first=1" replace />;
  return children;
}

function NotFound() {
  const { t } = useApp();
  return (
    <Screen title={t('app_name')}>
      <Empty>{t('page_not_found')}</Empty>
      <Button block onClick={() => { window.location.href = '/home'; }}>{t('go_home')}</Button>
    </Screen>
  );
}

const guarded = (el, opts = {}) => <Gate allowGuide={opts.allowGuide}>{el}</Gate>;

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/home" replace />} />
      <Route path="/welcome" element={<Onboarding />} />
      <Route path="/guide" element={guarded(<Guide />, { allowGuide: true })} />

      <Route path="/home" element={guarded(<Home />)} />
      <Route path="/emergency" element={guarded(<Emergency />)} />

      <Route path="/consult" element={guarded(<Consult />)} />
      <Route path="/consult/profile/:id" element={guarded(<ConsultantProfile />)} />
      <Route path="/consult/history" element={guarded(<ConsultHistory />)} />
      <Route path="/chat/:threadId" element={guarded(<Chat />)} />

      <Route path="/find" element={guarded(<Find />)} />
      <Route path="/triage" element={guarded(<Triage />)} />
      <Route path="/search" element={guarded(<Search />)} />
      <Route path="/doctor/:id" element={guarded(<Doctor />)} />
      <Route path="/hospitals" element={guarded(<Hospitals />)} />
      <Route path="/booking/:doctorId/:kind" element={guarded(<Booking />)} />
      <Route path="/rate/:bookingId" element={guarded(<Rate />)} />

      <Route path="/cost" element={guarded(<Cost />)} />

      <Route path="/insurance" element={guarded(<Insurance />)} />
      <Route path="/insurance/check" element={guarded(<InsuranceCheck />)} />
      <Route path="/insurance/network" element={guarded(<Network />)} />
      <Route path="/insurance/policy" element={guarded(<Policy />)} />
      <Route path="/insurance/claims" element={guarded(<Claims />)} />

      <Route path="/me" element={guarded(<Me />)} />
      <Route path="/me/bookings" element={guarded(<Bookings />)} />
      <Route path="/me/records" element={guarded(<Records />)} />
      <Route path="/me/profile" element={guarded(<Profile />)} />
      <Route path="/me/metrics" element={guarded(<Metrics />)} />
      <Route path="/about" element={guarded(<About />)} />

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** Same picture as the Android launch screen: logo, name, company line. */
function Splash({ leaving }) {
  return (
    <div className={`splash${leaving ? ' gone' : ''}`} aria-hidden={leaving}>
      <BrandMark className="splash-logo" alt="Doers and Thinkers" />
      <div className="splash-name">Medical Navigator</div>
      <div className="splash-note">An initiative of Doers and Thinkers Pvt. Ltd.</div>
      <div className="splash-tag">Find care · Know the cost · Use your cover</div>
    </div>
  );
}

function Shell() {
  const { boot, loadError, reload, snackState, t } = useApp();
  const location = useLocation();
  const [minElapsed, setMinElapsed] = useState(false);
  const [splashGone, setSplashGone] = useState(false);
  useEffect(() => { const id = setTimeout(() => setMinElapsed(true), 700); return () => clearTimeout(id); }, []);
  const ready = !!boot && minElapsed;
  useEffect(() => {
    if (!ready) return undefined;
    const id = setTimeout(() => setSplashGone(true), 340);
    return () => clearTimeout(id);
  }, [ready]);
  // Each new screen starts at the top, like the phone.
  useEffect(() => { document.getElementById('view')?.scrollTo?.(0, 0); }, [location.pathname]);

  return (
    <div className="app">
      {loadError ? (
        <div style={{ padding: 24 }}>
          <div className="banner danger" role="alert">
            <span className="banner-icon" aria-hidden="true">{'⚠'}</span>
            <span>Could not reach the Medical Navigator server: {loadError.message}</span>
          </div>
          <Button block onClick={reload}>Try again</Button>
        </div>
      ) : boot ? <AppRoutes /> : null}
      {snackState ? <div className="snack" role="status" key={snackState.id}>{snackState.msg}</div> : null}
      {!splashGone && !loadError ? <Splash leaving={ready} /> : null}
      <span className="sr-only" aria-live="polite">{ready ? t('app_name') : ''}</span>
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider>
        <Shell />
      </AppProvider>
    </BrowserRouter>
  </StrictMode>
);
