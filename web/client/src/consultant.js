/** The GitHub Pages build: no server, so email is the only way in. See vite.config.js. */
export const EMAIL_ONLY = import.meta.env.VITE_EMAIL_ONLY === 'true';

export const EMAIL = 'do3rs.and.th1nkers@gmail.com';

/**
 * Facts about the consultancy, in one place.
 *
 * Fill in the empty ones when they are settled and true: the site shows a line
 * only when it has something to say, and patients rely on what it says. Each is
 * either plain text or { en, hi, bn }.
 */
export const FACTS = {
  qualification: '', // e.g. 'MBBS, MD (General Medicine), registration no. ...'
  hours: '',         // e.g. 'Monday to Saturday, 9 am to 6 pm'
  replyTime: '',     // e.g. 'Usually within one working day'
  fee: ''            // e.g. 'First consultation free'
};
