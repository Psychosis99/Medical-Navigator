/** Insurance hub: coverage check, network list, policy reader, claim tracker. */
import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { api } from '../api.js';
import { ClauseCard, HospitalCard } from '../components/cards.jsx';
import Screen from '../components/Screen.jsx';
import { Badge, Banner, Button, Card, Chip, Empty, ErrorBanner, Field, Loading, Section, Select, Sheet } from '../components/ui.jsx';
import { dial, share } from '../device.js';
import { rupees, timeAgo } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

function Step({ n, title, detail }) {
  return (
    <div className="step">
      <div className="step-num" aria-hidden="true">{n}</div>
      <div className="row-left">
        <div className="step-title">{title}</div>
        <div className="step-detail">{detail}</div>
      </div>
    </div>
  );
}

function Act({ icon, label, sub, onClick }) {
  return (
    <button type="button" className="action" onClick={onClick}>
      <span className="action-icon" aria-hidden="true">{icon}</span>
      <span className="action-label">{label}</span>
      <span className="action-sub">{sub}</span>
    </button>
  );
}

export default function Insurance() {
  const { t, insurer, profile } = useApp();
  const navigate = useNavigate();
  const ins = insurer();
  return (
    <Screen title={t('insurance_help')} subtitle={ins ? ins.name : 'No insurer added'} tab="insurance" root>
      <Banner tone="warn">Policy text in this build is illustrative sample wording. Always check your own policy document and insurer helpline.</Banner>
      {!ins ? (
        <Card>
          <div className="strong">Add your insurance or scheme</div>
          <p className="small muted">Then the app can tell you which hospitals are cashless for you and what to carry.</p>
          <Button block onClick={() => navigate('/me/profile')}>{t('profile')}</Button>
        </Card>
      ) : (
        <Card>
          <div className="row">
            <div className="row-left">
              <div className="strong">{ins.name}</div>
              <div className="small muted">{ins.kind === 'scheme' ? 'Government scheme' : 'Private insurer'}{profile.plan ? ` · ${profile.plan}` : ''}</div>
              <div className="tiny muted">{ins.note}</div>
            </div>
            <div className="row-right"><Button variant="ghost" onClick={() => dial(ins.helpline)}>{t('call_now')}</Button></div>
          </div>
        </Card>
      )}
      <Section>
        <div className="action-grid">
          <Act icon={'✓'} label={t('check_coverage')} sub="Is this hospital cashless for me?" onClick={() => navigate('/insurance/check')} />
          <Act icon={'⛨'} label={t('network_hospital')} sub="Hospitals that settle your cover" onClick={() => navigate('/insurance/network')} />
          <Act icon={'☷'} label={t('policy_points')} sub="What is covered, what is not" onClick={() => navigate('/insurance/policy')} />
          <Act icon={'✉'} label="Claim tracker" sub="Keep a claim on the rails" onClick={() => navigate('/insurance/claims')} />
        </div>
      </Section>
      <Section title="Before any planned admission">
        <Card>
          <div className="steps">
            <Step n="1" title="Check the hospital is in your network" detail="Cashless only works at an empanelled hospital. The network list changes, so confirm on the day." />
            <Step n="2" title="Ask the insurance desk to raise pre-authorisation" detail="At least 48 hours before a planned admission, or within 24 hours of an emergency." />
            <Step n="3" title="Carry your card, ID and old reports" detail="Missing documents are the most common reason a claim stalls." />
            <Step n="4" title="Get the approved amount in writing" detail="And ask what is excluded - consumables and room upgrades usually are." />
          </div>
        </Card>
      </Section>
    </Screen>
  );
}

export function InsuranceCheck() {
  const { t, boot, insurerId, profile } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const hospitalId = params.get('hospitalId') || '';
  const chosenInsurer = params.get('insurerId') || insurerId || (boot.insurers[0] || {}).id;
  const [shared, setShared] = useState('');
  const all = useLoad(() => api.hospitals({}), []);
  const res = useLoad(() => (hospitalId
    ? api.insuranceCheck({ insurerId: chosenInsurer, hospitalId, plan: profile.plan || '' }) : null),
  [chosenInsurer, hospitalId]);

  const set = (k, v) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v); else next.delete(k);
    setParams(next, { replace: true });
  };
  const r = res.data;

  return (
    <Screen title={t('check_coverage')}>
      <Card>
        <Field label={t('insurer')} render={(id) => (
          <Select id={id} value={chosenInsurer} onChange={(v) => set('insurerId', v)}
            options={boot.insurers.map((i) => ({ value: i.id, label: i.name }))} />
        )} />
        <Field label={t('hospital')} render={(id) => (
          <Select id={id} value={hospitalId} onChange={(v) => set('hospitalId', v)} options={[
            { value: '', label: '-- pick a hospital --' },
            ...((all.data && all.data.hospitals) || []).map((h) => ({ value: h.id, label: `${h.name} · ${h.city}` }))]} />
        )} />
      </Card>
      <ErrorBanner error={res.error} />
      {!hospitalId ? <Empty icon={'⛨'}>Pick a hospital to check cashless status.</Empty> : !r ? <Loading /> : (
        <>
          <Banner tone={r.network ? 'info' : 'warn'} icon={r.network ? '✓' : '⚠'}>
            {r.network
              ? `${t('network_hospital')} — ${t('cashless_possible')} with pre-authorisation.`
              : `${t('not_in_network')} — you will likely pay first and claim later.`}
          </Banner>
          {r.hospital ? <HospitalCard h={{ ...r.hospital, cashlessForYou: r.network }} hideCoverage /> : null}
          <Section title={t('steps_to_follow')}>
            <Card><div className="steps">{r.steps.map((s) => <Step key={s.n} {...s} />)}</div></Card>
          </Section>
          <Section title={t('what_to_carry')}>
            <Card><ul className="checklist">{r.checklist.map((c) => <li key={c}><span>{c}</span></li>)}</ul></Card>
          </Section>
          {r.clauses.length ? (
            <Section title={t('policy_points')}>{r.clauses.map((c) => <ClauseCard key={c.heading} c={c} />)}</Section>
          ) : null}
          <div className="btn-grid">
            <Button variant="ghost" onClick={() => navigate('/insurance/claims', {
              state: { newClaim: { hospitalId, insurerId: chosenInsurer, route: r.route } }
            })}>Track a claim</Button>
            <Button variant="outline" onClick={async () => setShared(await share([
              'Medical Navigator - insurance check',
              `Hospital: ${r.hospital ? r.hospital.name : '-'}`,
              `Cover: ${r.insurer ? r.insurer.name : '-'}`,
              `Status: ${r.network ? 'in network (cashless possible)' : 'not in network (reimbursement)'}`,
              `Carry: ${r.checklist.join(', ')}`,
              '(Sample pilot data.)'].join('\n')))}>{t('share_app')}</Button>
          </div>
          {shared === 'copied' ? <p className="tiny muted center" role="status">{t('copied_for_whatsapp')}</p> : null}
          {!r.network && r.networkHospitals.length ? (
            <Section title="Cashless alternatives near you">
              {r.networkHospitals.slice(0, 4).map((h) => <HospitalCard key={h.id} h={{ ...h, cashlessForYou: true }} hideCoverage />)}
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}

export function Network() {
  const { t, boot, insurerId, insurerName } = useApp();
  const [params, setParams] = useSearchParams();
  const city = params.get('city') || '';
  const { data } = useLoad(() => (insurerId ? api.hospitals({ city, insurerId }) : null), [city, insurerId]);
  return (
    <Screen title={t('network_hospital')} subtitle={insurerName()}>
      {!insurerId ? <Empty icon={'⛨'}>Add your insurer in Profile to see your network.</Empty> : (
        <>
          <div className="wrap" style={{ marginBottom: 10 }}>
            {['', ...boot.cities].map((c) => (
              <Chip key={c || 'all'} active={city === c} onClick={() => setParams(c ? { city: c } : {}, { replace: true })}>{c || 'All cities'}</Chip>
            ))}
          </div>
          {!data ? <Loading /> : data.hospitals.length
            ? data.hospitals.map((h) => <HospitalCard key={h.id} h={h} />)
            : <Empty>No cashless hospital listed for this cover here yet.</Empty>}
        </>
      )}
    </Screen>
  );
}

const GROUPS = ['covered', 'limit', 'waiting', 'excluded', 'process'];

export function Policy() {
  const { t, boot, insurerId, snack } = useApp();
  const [chosen, setChosen] = useState(insurerId || (boot.insurers[0] || {}).id);
  const { data } = useLoad(() => api.policy({ insurerId: chosen }), [chosen]);
  const labels = {
    covered: t('covered'), limit: t('limits'), waiting: t('waiting'), excluded: t('excluded'), process: t('process')
  };
  return (
    <Screen title={t('policy_points')}>
      <Card>
        <Field label={t('insurer')} render={(id) => (
          <Select id={id} value={chosen} onChange={setChosen} options={boot.insurers.map((i) => ({ value: i.id, label: i.name }))} />
        )} />
      </Card>
      <Card>
        <div className="strong">Upload your policy PDF</div>
        <p className="small muted" style={{ margin: '4px 0 8px' }}>
          In this build the reader shows pre-parsed sample clauses instead of parsing your file, exactly as scoped for
          the MVP. Document parsing is a Phase-II item.
        </p>
        <Button block variant="ghost" onClick={() => { api.track('policy_reader_opened', chosen); snack('Showing sample clauses for this cover'); }}>
          Use sample clauses
        </Button>
      </Card>
      {!data ? <Loading /> : !data.clauses.length ? <Empty>No clause text available for this cover.</Empty>
        : GROUPS.map((g) => {
          const items = data.clauses.filter((c) => c.kind === g);
          return items.length ? <Section key={g} title={labels[g]}>{items.map((c) => <ClauseCard key={c.heading} c={c} />)}</Section> : null;
        })}
    </Screen>
  );
}

const STAGES = ['started', 'pre-auth sent', 'approved', 'submitted', 'settled'];

export function Claims() {
  const { t } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [prefill] = useState(() => (location.state && location.state.newClaim) || null);
  const [sheet, setSheet] = useState(prefill);
  const { data, reload } = useLoad(() => api.claims(), []);

  const advance = async (c, idx) => {
    await api.saveClaim({
      id: c.id, hospitalId: c.hospital_id, insurerId: c.insurer_id, plan: c.plan, route: c.route,
      amount: c.amount, notes: c.notes, status: STAGES[Math.min(idx + 1, STAGES.length - 1)]
    });
    reload();
  };

  return (
    <Screen title="Claim tracker">
      <Button block variant="ghost" onClick={() => setSheet({})}>Add a claim</Button>
      {!data ? <Loading /> : !data.claims.length ? <Empty icon={'✉'}>No claim being tracked yet.</Empty>
        : data.claims.map((c) => {
          const idx = STAGES.indexOf(c.status);
          return (
            <Card key={c.id}>
              <div className="row">
                <div className="row-left">
                  <div className="strong">{c.hospital_name || 'Hospital'}</div>
                  <div className="small muted">{c.insurer_name} · {c.route}</div>
                  <div className="tiny muted">{timeAgo(c.created_ts)}</div>
                </div>
                <div className="row-right">
                  <Badge tone={idx >= 2 ? 'good' : 'warn'}>{c.status}</Badge>
                  {c.amount ? <div className="small strong" style={{ marginTop: 4 }}>{rupees(c.amount)}</div> : null}
                </div>
              </div>
              <div className="progress" style={{ margin: '10px 0 6px' }} aria-label={`Stage ${idx + 1} of ${STAGES.length}`}>
                {STAGES.map((s, i) => <span key={s} className={i <= idx ? 'on' : ''} />)}
              </div>
              <div className="tiny muted">{STAGES.join('  →  ')}</div>
              {c.notes ? <p className="small" style={{ marginTop: 8 }}>{c.notes}</p> : null}
              <div className="btn-grid" style={{ marginTop: 10 }}>
                <Button variant="ghost" disabled={idx >= STAGES.length - 1} onClick={() => advance(c, idx)}>Next stage</Button>
                <Button variant="outline" disabled={!c.helpline} onClick={() => dial(c.helpline)}>Call insurer</Button>
              </div>
            </Card>
          );
        })}
      {sheet ? <ClaimSheet prefill={sheet} onClose={() => { setSheet(null); navigate('.', { replace: true, state: null }); }} onSaved={reload} /> : null}
    </Screen>
  );
}

function ClaimSheet({ prefill, onClose, onSaved }) {
  const { t, boot, insurerId, profile } = useApp();
  const hospitals = useLoad(() => api.hospitals({}), []);
  const [f, setF] = useState({
    hospitalId: prefill.hospitalId || '', insurerId: prefill.insurerId || insurerId || '',
    route: prefill.route || 'cashless', amount: '', notes: ''
  });
  const [error, setError] = useState(null);
  const set = (k) => (v) => setF((x) => ({ ...x, [k]: v }));
  const hs = (hospitals.data && hospitals.data.hospitals) || [];
  const hospitalValue = f.hospitalId || (hs[0] || {}).id || '';

  const save = async () => {
    try {
      await api.saveClaim({ ...f, hospitalId: hospitalValue, plan: profile.plan || '', status: 'started', amount: Number(f.amount) || 0 });
      onSaved();
      onClose();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Sheet title="Track a claim" onClose={onClose} actions={[
      <Button key="c" variant="outline" onClick={onClose}>{t('cancel')}</Button>,
      <Button key="s" onClick={save}>{t('save')}</Button>
    ]}>
      <Field label={t('hospital')} render={(id) => (
        <Select id={id} value={hospitalValue} onChange={set('hospitalId')} options={hs.map((h) => ({ value: h.id, label: h.name }))} />
      )} />
      <Field label={t('insurer')} render={(id) => (
        <Select id={id} value={f.insurerId} onChange={set('insurerId')} options={boot.insurers.map((i) => ({ value: i.id, label: i.name }))} />
      )} />
      <Field label="Route" render={(id) => (
        <Select id={id} value={f.route} onChange={set('route')} options={[
          { value: 'cashless', label: 'Cashless (network hospital)' },
          { value: 'reimbursement', label: 'Reimbursement (pay and claim)' }]} />
      )} />
      <Field label="Amount" render={(id) => (
        <input id={id} className="input" type="tel" inputMode="numeric" placeholder="Estimated bill amount"
          value={f.amount} onChange={(e) => set('amount')(e.target.value)} />
      )} />
      <Field label="Notes" render={(id) => (
        <textarea id={id} className="input" placeholder="Notes, claim number, TPA name" value={f.notes}
          onChange={(e) => set('notes')(e.target.value)} />
      )} />
      <ErrorBanner error={error} />
    </Sheet>
  );
}
