/** Language -> mobile OTP -> profile, then the welcome guide. */
import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';

import { api } from '../api.js';
import { Banner, BrandMark, Button, Card, Chip, ErrorBanner, Field, Section, Select } from '../components/ui.jsx';
import Screen from '../components/Screen.jsx';
import { tap } from '../device.js';
import { csv } from '../format.js';
import { useApp } from '../state.jsx';

export default function Onboarding() {
  const app = useApp();
  const { t, signedIn, onboarded, guideSeen } = app;
  // A signed-in patient who has not finished the profile resumes at step 3.
  const [step, setStep] = useState(signedIn ? 2 : 0);

  if (signedIn && onboarded) return <Navigate to={guideSeen ? '/home' : '/guide?first=1'} replace />;

  return (
    <Screen title={t('app_name')} root>
      <div className="progress" aria-label={`Step ${step + 1} of 3`}>
        <span className="on" /><span className={step >= 1 ? 'on' : ''} /><span className={step >= 2 ? 'on' : ''} />
      </div>
      {step === 0 ? <StepLanguage onNext={() => setStep(1)} /> : null}
      {step === 1 ? <StepOtp onNext={() => setStep(2)} /> : null}
      {step === 2 ? <StepProfile /> : null}
    </Screen>
  );
}

function StepLanguage({ onNext }) {
  const { t, lang, setLang, languageName } = useApp();
  return (
    <>
      <div className="hero">
        <div className="hero-row">
          <BrandMark className="lead" />
          <div className="row-left">
            <h1>{t('app_name')}</h1>
            <p>{t('company_line')}</p>
          </div>
        </div>
        <p style={{ marginTop: 10 }}>{t('tagline')}</p>
      </div>
      <Section title={t('choose_language')}>
        <div className="lang-grid">
          {['en', 'hi', 'bn'].map((code) => (
            <button key={code} type="button" className={`lang-opt${lang === code ? ' active' : ''}`}
              aria-pressed={lang === code} onClick={() => { setLang(code); tap(12); }}>
              {languageName(code)}
            </button>
          ))}
        </div>
      </Section>
      <Button block onClick={onNext}>{t('get_started')}</Button>
      <p className="tiny muted center" style={{ marginTop: 14 }}>{t('not_medical_advice')}</p>
    </>
  );
}

function StepOtp({ onNext }) {
  const { t, setProfile, config } = useApp();
  const navigate = useNavigate();
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      setSent(await api.requestOtp(phone));
      setCode('');
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await api.verifyOtp(sent.phone, code);
      setProfile(res.profile);
      // A returning patient on a new device skips the profile step.
      if (String(res.profile.onboarded) === '1') {
        navigate(String(res.profile.guide_seen) === '1' ? '/home' : '/guide?first=1', { replace: true });
      } else {
        onNext();
      }
    } catch (err) {
      setError(err);
      tap(40);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <h1 style={{ fontSize: 20 }}>{t('phone_login')}</h1>
      <p className="small muted">{t('phone_hint')}</p>
      <Card>
        <form onSubmit={(e) => { e.preventDefault(); if (!sent) send(); else verify(); }}>
          <Field label={t('mobile_number')} render={(id) => (
            <input id={id} className="input" type="tel" inputMode="numeric" autoComplete="tel-national"
              maxLength={14} placeholder="9876543210" value={phone}
              onChange={(e) => { setPhone(e.target.value); setSent(null); }} />
          )} />
          <ErrorBanner error={error} />
          {!sent ? (
            <Button block type="submit" disabled={busy}>{t('send_otp')}</Button>
          ) : (
            <>
              {sent.demo ? (
                <Banner tone="info">{config.demoOtp ? t('demo_server_otp') : t('demo_otp_note')}  OTP: <strong data-testid="demo-otp">{sent.demoOtp}</strong></Banner>
              ) : null}
              <Field label={t('enter_otp')} render={(id) => (
                <input id={id} className="input" type="tel" inputMode="numeric" autoComplete="one-time-code"
                  maxLength={4} placeholder="• • • •" value={code} onChange={(e) => setCode(e.target.value)} />
              )} />
              <Button block type="submit" disabled={busy}>{t('verify')}</Button>
              <div style={{ height: 8 }} />
              <Button block variant="ghost" disabled={busy} onClick={send}>{t('send_otp')}</Button>
            </>
          )}
        </form>
      </Card>
    </>
  );
}

function StepProfile() {
  const { t, boot, profile, saveProfile, snack, lang } = useApp();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    name: profile.name || '',
    age: profile.age || '',
    sex: profile.sex || 'female',
    city: profile.city || (boot ? boot.cities[0] : ''),
    insurer_id: profile.insurer_id || '',
    plan: profile.plan || '',
    abha: profile.abha || ''
  });
  const [conditions, setConditions] = useState(csv(profile.conditions));
  const [error, setError] = useState(null);
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const toggle = (id) => setConditions((cs) => (cs.includes(id) ? cs.filter((c) => c !== id) : [...cs, id]));
  const ins = boot.insurers.find((i) => i.id === form.insurer_id);

  const save = async () => {
    if (!form.name.trim()) { snack('Please enter your name'); return; }
    try {
      await saveProfile({
        ...form, name: form.name.trim(), conditions: conditions.join(','), lang, onboarded: '1'
      });
      api.track('onboarding_complete', `city=${form.city}`);
      snack(`Welcome, ${form.name.trim().split(' ')[0]}`);
      navigate('/guide?first=1', { replace: true });
    } catch (err) {
      setError(err);
    }
  };

  return (
    <>
      <h1 style={{ fontSize: 20 }}>{t('your_details')}</h1>
      <p className="small muted">Used to filter doctors by city, cost and your insurance. Only you can see it.</p>
      <Card>
        <Field label={t('full_name')} render={(id) => (
          <input id={id} className="input" autoComplete="name" placeholder="e.g. Sunita Devi"
            value={form.name} onChange={(e) => set('name')(e.target.value)} />
        )} />
        <div className="field-grid">
          <Field label={t('age')} render={(id) => (
            <input id={id} className="input" type="tel" inputMode="numeric" maxLength={3} placeholder="45"
              value={form.age} onChange={(e) => set('age')(e.target.value)} />
          )} />
          <Field label={t('sex')} render={(id) => (
            <Select id={id} value={form.sex} onChange={set('sex')} options={[
              { value: 'female', label: t('female') }, { value: 'male', label: t('male') },
              { value: 'other', label: t('other') }]} />
          )} />
        </div>
        <Field label={t('city')} render={(id) => (
          <Select id={id} value={form.city} onChange={set('city')} options={boot.cities} />
        )} />
      </Card>

      <Section title={t('conditions_you_have')}>
        <Card>
          <div className="wrap">
            {boot.conditions.map((c) => (
              <Chip key={c.id} active={conditions.includes(c.id)} onClick={() => toggle(c.id)}>{c.label}</Chip>
            ))}
          </div>
        </Card>
      </Section>

      <Section title={t('insurance_optional')}>
        <Card>
          <Field label={t('insurer')} render={(id) => (
            <Select id={id} value={form.insurer_id} onChange={set('insurer_id')}
              options={[{ value: '', label: '-- none --' }, ...boot.insurers.map((i) => ({ value: i.id, label: i.name }))]} />
          )} />
          {ins && ins.kind === 'insurer' ? (
            <Field label={t('plan')} render={(id) => (
              <input id={id} className="input" placeholder="e.g. Silver" value={form.plan}
                onChange={(e) => set('plan')(e.target.value)} />
            )} />
          ) : null}
          <Field label={t('abha_optional')} hint="Used later to link records under ABDM. Optional in this build."
            render={(id) => (
              <input id={id} className="input" placeholder="14-digit ABHA number" value={form.abha}
                onChange={(e) => set('abha')(e.target.value)} />
            )} />
        </Card>
      </Section>
      <ErrorBanner error={error} />
      <Button block onClick={save}>{t('save')}</Button>
    </>
  );
}
