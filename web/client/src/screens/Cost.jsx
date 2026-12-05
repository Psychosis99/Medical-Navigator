/** Cost estimate and partner-lab comparison. */
import { useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import { api } from '../api.js';
import { LabCard } from '../components/cards.jsx';
import Screen from '../components/Screen.jsx';
import { Banner, Button, Card, Check, Chip, Empty, ErrorBanner, LinkButton, Loading, Section, Sheet } from '../components/ui.jsx';
import { share } from '../device.js';
import { band, csv, rupees } from '../format.js';
import { useApp, useLoad } from '../state.jsx';

const DEFAULT_TESTS = 'hba1c,fbs,lipid';

export default function Cost() {
  const { t, boot, city: myCity } = useApp();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tests = csv(params.get('tests') || DEFAULT_TESTS);
  const city = params.has('city') ? params.get('city') : myCity;
  const doctorId = params.get('doctorId') || '';
  const [picking, setPicking] = useState(false);
  const [shareNote, setShareNote] = useState('');

  const { data: est, error } = useLoad(
    () => api.estimate({ city, tests, doctorId }), [city, tests.join(','), doctorId]);

  const update = (patch) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === '' || v === null) next.delete(k); else next.set(k, v);
    }
    // Keep { child: true } so a cost screen opened from a doctor keeps its back arrow.
    setParams(next, { replace: true, state: location.state });
  };

  const labs = est ? [...est.labs].sort((a, b) => (!a.total ? 1 : !b.total ? -1 : a.total - b.total)) : [];

  const doShare = async () => {
    const lines = [`Medical Navigator - estimate for ${city || 'my city'}`];
    if (est.doctor) lines.push(`Doctor: ${est.doctor.name} (OPD ${band(est.opdMin, est.opdMax)})`);
    for (const x of est.tests) {
      lines.push(`- ${x.name}: ${x.bestPrice ? rupees(x.bestPrice) : band(x.typical_min, x.typical_max)}`);
    }
    lines.push(`Estimated total: ${band(est.totalMin, est.totalMax)}`, '(Sample pilot data, not a quotation.)');
    setShareNote(await share(lines.join('\n')));
  };

  return (
    <Screen title={t('cost_estimate')} subtitle={city || 'All cities'} tab="cost" root>
      <Banner tone="info">Indicative price bands for the pilot cities, so you know roughly what to carry before you leave home.</Banner>
      <div className="wrap" style={{ marginBottom: 10 }}>
        {boot.cities.map((c) => <Chip key={c} active={city === c} onClick={() => update({ city: c })}>{c}</Chip>)}
      </div>
      <ErrorBanner error={error} />
      {!est ? <Loading /> : (
        <>
          <div className="total-card">
            <div className="sub">{t('total_if_done_nearby')}{est.doctor ? ` · with ${est.doctor.name}` : ''}</div>
            <div className="amount">{band(est.totalMin, est.totalMax)}</div>
            <div className="sub">
              {est.opdMax ? `${t('opd_fee')} ${band(est.opdMin, est.opdMax)}  +  ` : ''}tests {band(est.testsBestTotal, est.testsTypicalMax)}
            </div>
          </div>
          {est.savings > 0 ? (
            <Banner tone="warn" icon={'₹'}>
              {t('you_could_save')} {rupees(est.savings)} on the same tests by choosing the cheapest partner lab in {city || 'your city'}.
            </Banner>
          ) : null}

          {est.doctor ? (
            <Card>
              <div className="row">
                <div className="row-left">
                  <div className="strong">{est.doctor.name}</div>
                  <div className="small muted">{est.doctor.specialty}</div>
                </div>
                <div className="row-right">
                  <div className="fee-label">{t('opd_fee')}</div>
                  <div className="fee">{band(est.opdMin, est.opdMax)}</div>
                  <LinkButton onClick={() => update({ doctorId: '' })}>remove</LinkButton>
                </div>
              </div>
            </Card>
          ) : (
            <Card>
              <p className="small muted" style={{ margin: '0 0 8px' }}>Add a doctor to include the OPD fee in this estimate.</p>
              <Button block variant="ghost" onClick={() => navigate('/find')}>{t('find_doctor')}</Button>
            </Card>
          )}

          <Section title={t('select_tests')}>
            <Card>
              {est.tests.length ? (
                <table className="ctable">
                  <thead><tr><th>Test</th><th className="num">Usual band</th><th className="num">Best partner</th></tr></thead>
                  <tbody>
                    {est.tests.map((x) => (
                      <tr key={x.code}>
                        <td>
                          <div>{x.name}</div>
                          {Number(x.fasting) === 1 ? <div className="tiny muted">fasting needed</div> : null}
                        </td>
                        <td className="num">{band(x.typical_min, x.typical_max)}</td>
                        <td className="num">
                          <div className="strong">{x.bestPrice ? rupees(x.bestPrice) : '--'}</div>
                          {x.bestLab ? <div className="tiny muted">{x.bestLab}</div> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : <p className="small muted">No tests selected yet.</p>}
              <Button block variant="ghost" onClick={() => setPicking(true)}>{t('select_tests')}</Button>
            </Card>
          </Section>

          <Section title="Common test sets">
            <Card>
              <p className="small muted" style={{ margin: '0 0 8px' }}>Pick the usual set for a condition, then compare labs.</p>
              <div className="wrap">
                {boot.conditions.map((c) => <Chip key={c.id} onClick={() => update({ tests: c.tests })}>{c.label}</Chip>)}
              </div>
            </Card>
          </Section>

          <Section title={t('cheapest_partner_lab')}>
            {labs.length ? labs.map((l, i) => <LabCard key={l.id} l={l} hideTests={i > 1} />)
              : <Empty>No partner lab listed for this city yet.</Empty>}
          </Section>

          <Card>
            <Button block variant="ghost" onClick={doShare}>{t('share_app')}</Button>
            {shareNote === 'copied' ? <p className="tiny muted center" role="status">{t('copied_for_whatsapp')}</p> : null}
          </Card>
          <p className="tiny muted center">Prices are indicative bands, not quotations. Confirm with the lab or hospital.</p>
        </>
      )}

      {picking ? (
        <TestPicker selected={tests} onClose={() => setPicking(false)}
          onApply={(codes) => { update({ tests: codes.join(',') }); setPicking(false); }} />
      ) : null}
    </Screen>
  );
}

function TestPicker({ selected, onClose, onApply }) {
  const { t, boot } = useApp();
  const [chosen, setChosen] = useState(selected);
  const toggle = (code, on) => setChosen((c) => (on ? [...new Set([...c, code])] : c.filter((x) => x !== code)));
  return (
    <Sheet title={t('select_tests')} onClose={onClose} actions={[
      <Button key="c" variant="outline" onClick={onClose}>{t('cancel')}</Button>,
      <Button key="a" onClick={() => onApply(chosen)}>{t('apply')}</Button>
    ]}>
      {boot.tests.map((x) => (
        <Check key={x.code} checked={chosen.includes(x.code)} onChange={(on) => toggle(x.code, on)}>
          <span>
            <div>{x.name}</div>
            <div className="tiny muted">{band(x.typical_min, x.typical_max)}{Number(x.fasting) === 1 ? ' · fasting' : ''}</div>
          </span>
        </Check>
      ))}
    </Sheet>
  );
}
