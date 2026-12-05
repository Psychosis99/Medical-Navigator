/** Rupee formatting with Indian digit grouping: 125000 -> ₹1,25,000. */
export function rupees(n) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return '--';
  const s = String(Math.round(Number(n)));
  if (s.length <= 3) return `₹${s}`;
  const last3 = s.slice(-3);
  const rest = s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${rest},${last3}`;
}

export function band(min, max) {
  if (!min && !max) return '--';
  if (!max || min === max) return rupees(min);
  return `${rupees(min)} – ${rupees(max)}`;
}

/** The API's "Rs 450-700" fee band, rendered with the rupee sign. */
export const feeBand = (d) => band(d.opd_fee_min, d.opd_fee_max);

export function timeAgo(ts) {
  const diff = Date.now() - Number(ts);
  if (Number.isNaN(diff)) return '';
  const mins = Math.round(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  if (days < 30) return `${days} d ago`;
  return new Date(Number(ts)).toLocaleDateString();
}

export function clock(ts) {
  return new Date(Number(ts)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function initials(name) {
  const parts = String(name || '').replace(/^Dr\.?\s*/i, '').trim().split(/\s+/);
  return parts.filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('') || '?';
}

export const csv = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);
