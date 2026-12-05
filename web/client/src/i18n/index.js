import extra from './extra.js';
import strings from './strings.json';

/** en / hi / bn, generated from the Android app plus the web-only extras. */
export const CODES = ['en', 'hi', 'bn'];

const TABLES = Object.fromEntries(CODES.map((c) => [c, { ...strings[c], ...extra[c] }]));

export function translate(lang, key) {
  const table = TABLES[lang] || TABLES.en;
  if (table[key] !== undefined) return table[key];
  if (TABLES.en[key] !== undefined) return TABLES.en[key];
  return key;
}

export const languageName = (code) => TABLES[code].lang_name;

const STORAGE_KEY = 'mednav_lang';
export function savedLanguage() {
  try {
    const v = window.localStorage.getItem(STORAGE_KEY);
    return CODES.includes(v) ? v : 'en';
  } catch {
    return 'en';
  }
}
export function rememberLanguage(code) {
  try { window.localStorage.setItem(STORAGE_KEY, code); } catch { /* private mode */ }
}
