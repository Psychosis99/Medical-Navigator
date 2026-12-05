/**
 * The web equivalents of the Android NativeBridge's device hand-offs.
 * Each one degrades to something useful when the browser cannot do it.
 */
/**
 * Leaves the page for a phone or mail app. A `mednav:handoff` event goes out
 * first, so tests (and analytics, if ever wanted) can see what was handed off
 * without a mail client or dialler being present.
 */
function handOff(url) {
  window.dispatchEvent(new CustomEvent('mednav:handoff', { detail: url }));
  window.location.href = url;
}

export function dial(number) {
  const digits = String(number || '').replace(/[^0-9+]/g, '');
  if (digits) handOff(`tel:${digits}`);
  return !!digits;
}

/** Opens the user's mail app on a pre-filled draft. */
export function email(to, subject = '', body = '') {
  handOff(`mailto:${encodeURIComponent(to)}`
    + `?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
}

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * The system share sheet where there is one (most phones), otherwise the text
 * goes to the clipboard so it can be pasted into WhatsApp. Resolves to
 * 'shared' | 'copied' | 'failed'.
 */
export async function share(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text, title: 'Medical Navigator' });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'shared';
    }
  }
  return (await copy(text)) ? 'copied' : 'failed';
}

export function tap(ms = 15) {
  try { navigator.vibrate?.(ms); } catch { /* haptics are a nicety */ }
}
