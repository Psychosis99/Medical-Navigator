/**
 * Thin fetch wrapper. The session lives in an httpOnly cookie the browser
 * sends by itself, so nothing here ever touches a token.
 */
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

let onUnauthorised = () => {};
export function setUnauthorisedHandler(fn) { onUnauthorised = fn; }

async function request(method, path, body) {
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  if (!res.ok || (data && data.ok === false)) {
    if (res.status === 401) onUnauthorised();
    throw new ApiError(res.status, (data && data.error) || `Request failed (${res.status})`);
  }
  return data;
}

function qs(params) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null || v === '' || v === false || v === 0) continue;
    p.set(k, Array.isArray(v) ? v.join(',') : String(v));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
}

export const api = {
  config: () => request('GET', '/api/config'),
  bootstrap: () => request('GET', '/api/bootstrap'),

  requestOtp: (phone) => request('POST', '/api/auth/otp', { phone }),
  verifyOtp: (phone, otp) => request('POST', '/api/auth/verify', { phone, otp }),
  logout: () => request('POST', '/api/auth/logout', {}),

  saveProfile: (patch) => request('PUT', '/api/me/profile', patch),

  searchDoctors: (params) => request('GET', `/api/doctors${qs(params)}`),
  doctor: (id) => request('GET', `/api/doctors/${encodeURIComponent(id)}`),
  hospitals: (params) => request('GET', `/api/hospitals${qs(params)}`),
  estimate: (params) => request('GET', `/api/estimate${qs(params)}`),
  triage: (text) => request('POST', '/api/triage', { text }),

  bookings: () => request('GET', '/api/me/bookings'),
  createBooking: (b) => request('POST', '/api/me/bookings', b),
  updateBooking: (id, status) =>
    request('PATCH', `/api/me/bookings/${encodeURIComponent(id)}`, { status }),

  messages: (threadId) => request('GET', `/api/me/threads/${encodeURIComponent(threadId)}/messages`),
  sendMessage: (threadId, body) =>
    request('POST', `/api/me/threads/${encodeURIComponent(threadId)}/messages`, { body }),

  consultTeam: () => request('GET', '/api/consult'),
  consultRequests: () => request('GET', '/api/me/consult/requests'),
  createConsultRequest: (r) => request('POST', '/api/me/consult/requests', r),

  rate: (r) => request('POST', '/api/me/ratings', r),

  insuranceCheck: (params) => request('GET', `/api/insurance/check${qs(params)}`),
  policy: (params) => request('GET', `/api/insurance/policy${qs(params)}`),
  claims: () => request('GET', '/api/me/claims'),
  saveClaim: (c) => request('POST', '/api/me/claims', c),

  records: () => request('GET', '/api/me/records'),
  saveRecord: (r) => request('POST', '/api/me/records', r),
  deleteRecord: (id) => request('DELETE', `/api/me/records/${encodeURIComponent(id)}`),

  metrics: () => request('GET', '/api/me/metrics'),
  track: (name, props) => request('POST', '/api/me/events', { name, props }).catch(() => {}),
  eraseAccount: () => request('DELETE', '/api/me/account')
};
