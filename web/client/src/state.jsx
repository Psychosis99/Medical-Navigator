/**
 * App-wide state: reference data, the signed-in patient's profile, language,
 * and the snack message. Everything else is fetched by the screen that needs it.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { api, setUnauthorisedHandler } from './api.js';
import { languageName, rememberLanguage, savedLanguage, translate } from './i18n/index.js';

const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [boot, setBoot] = useState(null);
  const [profile, setProfile] = useState({});
  const [config, setConfig] = useState({ demoOtp: true });
  const [lang, setLangState] = useState(savedLanguage);
  const [snackState, setSnackState] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const snackTimer = useRef(null);

  const load = useCallback(async () => {
    try {
      const [b, c] = await Promise.all([api.bootstrap(), api.config()]);
      setBoot(b);
      setProfile(b.profile || {});
      setConfig(c);
      if (b.profile && b.profile.lang) setLangState(b.profile.lang);
      setLoadError(null);
    } catch (err) {
      setLoadError(err);
    }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setUnauthorisedHandler(() => setProfile({})); }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const t = useCallback((key) => translate(lang, key), [lang]);

  const snack = useCallback((msg) => {
    clearTimeout(snackTimer.current);
    setSnackState({ msg, id: Date.now() });
    snackTimer.current = setTimeout(() => setSnackState(null), 2400);
  }, []);

  const signedIn = !!profile.phone;

  const saveProfile = useCallback(async (patch) => {
    const res = await api.saveProfile(patch);
    setProfile(res.profile);
    return res.profile;
  }, []);

  const setLang = useCallback((code) => {
    rememberLanguage(code);
    setLangState(code);
    // Before sign-in there is no account to save to or count against.
    if (signedIn) {
      saveProfile({ lang: code }).catch(() => {});
      api.track('language_changed', code);
    }
  }, [signedIn, saveProfile]);

  const value = useMemo(() => {
    const insurers = boot ? boot.insurers : [];
    const insurer = (id) => insurers.find((i) => i.id === (id ?? profile.insurer_id)) || null;
    return {
      boot,
      config,
      profile,
      setProfile,
      saveProfile,
      reload: load,
      loadError,
      signedIn,
      onboarded: String(profile.onboarded || '') === '1',
      guideSeen: String(profile.guide_seen || '') === '1',
      lang,
      setLang,
      languageName,
      t,
      snack,
      snackState,
      city: profile.city || '',
      insurerId: profile.insurer_id || '',
      insurer,
      insurerName: (id) => (insurer(id) || {}).name || '',
      test: (code) => (boot ? boot.tests.find((x) => x.code === code) : null) || { code, name: code }
    };
  }, [boot, config, profile, saveProfile, load, loadError, signedIn, lang, setLang, t, snack, snackState]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}

/**
 * Loads data for a screen: returns { data, error, loading, reload }.
 * `deps` re-runs the loader, like useEffect.
 */
export function useLoad(loader, deps) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const run = useCallback(() => {
    const mine = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    Promise.resolve()
      .then(loader)
      .then(
        (data) => { if (mine === seq.current) setState({ data, error: null, loading: false }); },
        (error) => { if (mine === seq.current) setState({ data: null, error, loading: false }); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run };
}
