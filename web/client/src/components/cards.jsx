/** Shared list items, so a doctor or hospital looks identical everywhere. */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { api } from '../api.js';
import { dial } from '../device.js';
import { feeBand, initials, rupees } from '../format.js';
import { useApp } from '../state.jsx';
import { Badge, Button, Card, LinkButton, Sheet, Stars } from './ui.jsx';

export function DoctorCard({ d, compact }) {
  const { t } = useApp();
  const navigate = useNavigate();
  const open = () => navigate(`/doctor/${d.id}`);
  return (
    <Card tappable onClick={compact ? open : undefined}>
      <div className="doc">
        <div className="avatar" aria-hidden="true">{initials(d.name)}</div>
        <div className="row-left">
          <div className="doc-name">{d.name}</div>
          <div className="doc-meta">{d.specialty} · {d.exp_years} {t('years')}</div>
          <div className="doc-meta">{d.hospital_name}{d.area ? ` · ${d.area}` : ''}</div>
          <div className="small" style={{ marginTop: 3 }}>
            <Stars value={d.rating} />
            <span className="muted"> {Number(d.rating).toFixed(1)} ({d.rating_count})</span>
            {d.distance_km ? <span className="muted"> · {d.distance_km} km</span> : null}
          </div>
        </div>
        <div className="row-right">
          <div className="fee-label">{t('opd_fee')}</div>
          <div className="fee">{feeBand(d)}</div>
          {d.teleAvailable
            ? <div className="tiny muted">{t('teleconsult')} {rupees(d.tele_fee)}</div>
            : null}
        </div>
      </div>
      <div className="wrap" style={{ marginTop: 6 }}>
        {d.cashlessForYou ? <Badge tone="good">{t('cashless_possible')}</Badge> : null}
        {Number(d.govt_scheme) === 1 ? <Badge tone="flat">{t('govt_scheme')}</Badge> : null}
        {d.teleAvailable ? <Badge>{t('teleconsult')}</Badge> : null}
        {d.sample ? <Badge tone="warn">{t('sample_data')}</Badge> : null}
      </div>
      {compact ? null : (
        <div className="btn-grid" style={{ marginTop: 10 }}>
          <Button
            variant={d.teleAvailable ? 'ghost' : 'outline'} disabled={!d.teleAvailable}
            onClick={() => navigate(`/booking/${d.id}/tele`)}
          >
            {t('book_teleconsult')}
          </Button>
          <Button onClick={open}>Details</Button>
        </div>
      )}
    </Card>
  );
}

const HOSPITAL_TYPE = { govt: 'Government', trust: 'Trust run' };

export function HospitalCard({ h, hideCoverage }) {
  const { t } = useApp();
  const navigate = useNavigate();
  return (
    <Card>
      <div className="doc">
        <div className="avatar hosp" aria-hidden="true">{initials(h.name)}</div>
        <div className="row-left">
          <div className="doc-name">{h.name}</div>
          <div className="doc-meta">{h.area ? `${h.area} · ` : ''}{h.city} · {h.distance_km} km</div>
          <div className="small" style={{ marginTop: 3 }}>
            <Stars value={h.rating} />
            <span className="muted"> {Number(h.rating).toFixed(1)} · {h.beds} beds</span>
          </div>
        </div>
      </div>
      <div className="wrap" style={{ marginTop: 6 }}>
        <Badge tone="flat">{HOSPITAL_TYPE[h.type] || 'Private'}</Badge>
        {Number(h.emergency) === 1 ? <Badge tone="bad">24x7 emergency</Badge> : null}
        {Number(h.abdm) === 1 ? <Badge>ABDM linked</Badge> : null}
        {h.cashlessForYou ? <Badge tone="good">{t('network_hospital')}</Badge> : null}
        {h.sample ? <Badge tone="warn">{t('sample_data')}</Badge> : null}
      </div>
      {h.address ? <div className="small muted" style={{ marginTop: 6 }}>{h.address}</div> : null}
      {hideCoverage ? (
        <Button block variant="ghost" style={{ marginTop: 10 }} onClick={() => dial(h.phone)}>
          {t('call_now')}
        </Button>
      ) : (
        <div className="btn-grid" style={{ marginTop: 10 }}>
          <Button variant="ghost" onClick={() => dial(h.phone)}>{t('call_now')}</Button>
          <Button onClick={() => navigate(`/insurance/check?hospitalId=${h.id}`)}>
            {t('check_coverage')}
          </Button>
        </div>
      )}
    </Card>
  );
}

export function BookingCard({ b, onChange }) {
  const { t, snack } = useApp();
  const navigate = useNavigate();
  const [addressOpen, setAddressOpen] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const tone = b.status === 'completed' ? 'good' : b.status === 'cancelled' ? 'bad' : '';

  const complete = async () => {
    await api.updateBooking(b.id, 'completed');
    snack('Marked completed. Please rate the visit.');
    navigate(`/rate/${b.id}`);
  };
  const cancel = async () => {
    await api.updateBooking(b.id, 'cancelled');
    setConfirmCancel(false);
    onChange && onChange();
  };

  return (
    <Card>
      <div className="row">
        <div className="row-left">
          <div className="strong">{b.doctor_name || 'Doctor'}</div>
          <div className="small muted">
            {b.specialty} · {b.kind === 'tele' ? t('teleconsult') : 'OPD'}{b.slot ? ` · ${b.slot}` : ''}
          </div>
          <div className="tiny muted">{b.hospital_name}</div>
        </div>
        <div className="row-right">
          <Badge tone={tone}>{b.status}</Badge>
          <div className="small strong" style={{ marginTop: 4 }}>{rupees(b.fee)}</div>
        </div>
      </div>
      <div className="btn-grid" style={{ marginTop: 10 }}>
        {b.kind === 'tele' ? (
          <Button variant="ghost" onClick={() => navigate(`/chat/${b.id}`)}>
            {t('chat_with_doctor')}{b.messageCount ? ` (${b.messageCount})` : ''}
          </Button>
        ) : (
          <Button variant="ghost" onClick={() => setAddressOpen(true)}>{t('directions')}</Button>
        )}
        {Number(b.rated) === 1
          ? <Button variant="outline" disabled>Rated</Button>
          : <Button disabled={b.status === 'cancelled'} onClick={() => navigate(`/rate/${b.id}`)}>{t('rate_visit')}</Button>}
      </div>
      {b.status === 'confirmed' ? (
        <div className="small" style={{ marginTop: 8 }}>
          <LinkButton onClick={complete}>Mark as completed</LinkButton>
          <span className="muted"> · </span>
          <LinkButton onClick={() => setConfirmCancel(true)}>{t('cancel')}</LinkButton>
        </div>
      ) : null}

      {addressOpen ? (
        <Sheet title={b.hospital_name || t('hospital')} onClose={() => setAddressOpen(false)}>
          <p>{b.address || 'Address not listed'}</p>
          <Button block onClick={() => dial(b.hospital_phone)}>{t('call_now')}</Button>
        </Sheet>
      ) : null}
      {confirmCancel ? (
        <Sheet
          title={t('cancel')} onClose={() => setConfirmCancel(false)}
          actions={[
            <Button key="n" variant="ghost" onClick={() => setConfirmCancel(false)}>{t('back')}</Button>,
            <Button key="y" variant="danger" onClick={cancel}>{t('cancel')}</Button>
          ]}
        >
          <p className="muted">Cancel this booking?</p>
        </Sheet>
      ) : null}
    </Card>
  );
}

export function LabCard({ l, hideTests }) {
  const { t } = useApp();
  return (
    <Card>
      <div className="row">
        <div className="row-left">
          <div className="strong">{l.name}</div>
          <div className="small muted">
            {l.city}{Number(l.nabl) === 1 ? ' · NABL listed' : ''}
            {Number(l.home_collection) === 1 ? ' · home collection' : ''}
          </div>
          <div className="small"><Stars value={l.rating} /><span className="muted"> {Number(l.rating).toFixed(1)}</span></div>
        </div>
        <div className="row-right">
          <div className="fee-label">Partner rate</div>
          <div className="fee">{l.total ? rupees(l.total) : '--'}</div>
          <div className="tiny muted">{l.discount}% network discount</div>
        </div>
      </div>
      {hideTests ? null : (
        <div>
          {(l.tests || []).map((x) => (
            <div className="kv" key={x.code}>
              <span className="k">{x.name}</span>
              <span className="v">{x.price === null ? 'not offered' : rupees(x.price)}</span>
            </div>
          ))}
        </div>
      )}
      {l.missing ? <div className="tiny muted">{l.missing} of the selected tests are not offered here.</div> : null}
      <Button block variant="ghost" onClick={() => dial(l.phone)}>{t('call_now')}</Button>
    </Card>
  );
}

const CLAUSE_TONE = { covered: 'good', limit: 'warn', waiting: 'warn', excluded: 'bad', process: 'flat' };

export function ClauseCard({ c }) {
  const { t } = useApp();
  const label = {
    covered: t('covered'), waiting: t('waiting'), excluded: t('excluded'),
    limit: t('limits'), process: t('process')
  }[c.kind] || c.kind;
  return (
    <Card>
      <div className="spread">
        <div className="strong">{c.heading}</div>
        <Badge tone={CLAUSE_TONE[c.kind] || 'flat'}>{label}</Badge>
      </div>
      <p className="small muted" style={{ margin: '6px 0 0' }}>{c.body}</p>
    </Card>
  );
}

