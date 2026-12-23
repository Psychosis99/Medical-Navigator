#!/usr/bin/env node
/**
 * End to end in headless Chromium against the real server and a throwaway
 * database: a patient writes, the consultant answers at the desk, the patient
 * reads it. Then a second patient, phone and desktop layout, and all languages.
 * Fails on console errors and on failed API calls it did not cause on purpose.
 * Screenshots land in web/test-results/.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

import { createApp } from '../server/src/app.js';
import { openDb } from '../server/src/db.js';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(WEB, 'test-results');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });

const db = await openDb(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mednav-')), 'e2e.db'));
const app = createApp(db, { env: { NODE_ENV: 'test', AUTH_RATE_LIMIT: '1000', DESK_PASSWORD: 'correct horse battery' } });
const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();

const problems = [];
let done = 0;
const check = (name, ok = true) => { assert.ok(ok, name); done++; console.log(`  ok ${name}`); };

async function visitor(name, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push(`${name}: ${m.text()}`);
  });
  page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.request().method()} ${new URL(r.url()).pathname} ${r.status()}`); });
  return {
    page,
    async open(p) { await page.goto(BASE + p); await page.locator('.splash').waitFor({ state: 'detached' }); },
    click: (role, n) => page.getByRole(role, { name: n, exact: true }).first().click(),
    fill: (l, v) => page.getByLabel(l, { exact: true }).fill(v),
    see: (txt) => page.locator('main').getByText(txt).first().waitFor(),
    async shot(f) { await page.screenshot({ path: path.join(SHOTS, `${f}.png`), fullPage: true }); },
    async fits() { return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth); }
  };
}
const expected = (line) => { const i = problems.indexOf(line); assert.ok(i >= 0, `expected ${line}, got ${problems}`); problems.splice(i, 1); };

try {
  const p = await visitor('Sunita');
  await p.page.goto(BASE);
  const splash = p.page.locator('.splash');
  await splash.waitFor();
  check('loading screen is unchanged', (await splash.innerText()).includes('An initiative of Doers and Thinkers Pvt. Ltd.')
    && await p.page.locator('.splash-logo').evaluate((i) => i.decode().then(() => i.naturalWidth > 0)));
  await p.page.screenshot({ path: path.join(SHOTS, 'splash.png') });
  await splash.waitFor({ state: 'detached' });

  await p.see('Talk to a medical consultant');
  const mail = decodeURIComponent(await p.page.getByRole('link', { name: 'Send an email' }).getAttribute('href'));
  check('email opens a draft to the consultancy, without signing in', mail.startsWith('mailto:do3rs.and.th1nkers@gmail.com?'));
  const home = await p.page.locator('main').innerText();
  check('costs and insurance are topics to ask about, with no clinic listings or prices',
    ['What will this cost me?', 'Using my insurance', 'Costs and cover nobody explains'].every((x) => home.includes(x))
    && !/clinics? near|hospital|₹|estimate/i.test(home));
  await p.shot('home');

  await p.click('link', 'What my report means');
  await p.fill('Your message', 'My HbA1c is 8.4. What does it mean?');
  await p.shot('message');
  await p.click('button', 'Send a message');
  await p.fill('Mobile number', '9876543210');
  await p.click('button', 'Get a code');
  const code = (await p.page.getByTestId('code').textContent()).trim();
  await p.fill('4-digit code', code === '0000' ? '1111' : '0000');
  await p.click('button', 'Confirm');
  await p.see('That code does not match');
  expected('POST /api/auth/verify 400');
  await p.fill('4-digit code', code);
  await p.click('button', 'Confirm');
  await p.fill('Name', 'Sunita Devi');
  await p.fill('Age', '45');
  await p.fill('Town or city (optional)', 'Siliguri');
  await p.click('button', 'Next');
  await p.see('The gaps we aim to close');
  await p.click('button', 'Next');
  await p.see('How to reach the consultant');
  await p.click('button', 'Continue');
  check('both guides follow sign-up, and the draft survives it',
    await p.page.getByLabel('Your message', { exact: true }).inputValue() === 'My HbA1c is 8.4. What does it mean?'
    && await p.page.getByLabel('What my report means').isChecked());
  await p.click('button', 'Send a message');
  await p.see('Sent. The consultant’s reply will appear here.');
  check('the message is sent and nothing answers automatically', await p.page.locator('.chat .said').count() === 1);
  const threadPath = new URL(p.page.url()).pathname;

  const d = await visitor('consultant', { width: 1280, height: 800 });
  await d.open('/desk');
  await d.fill('Desk password', 'wrong');
  await d.click('button', 'Open the desk');
  await d.see('Wrong password');
  expected('GET /api/desk/threads 401');
  expected('POST /api/desk/login 400');
  await d.page.waitForTimeout(100);
  while (problems.includes('GET /api/desk/threads 401')) expected('GET /api/desk/threads 401'); // StrictMode / polling
  await d.fill('Desk password', 'correct horse battery');
  await d.click('button', 'Open the desk');
  await d.see('1 waiting for a reply');
  await d.shot('desk');
  await d.page.getByText('Sunita Devi, 45, Siliguri').click();
  await d.fill('Your reply', 'It is your average sugar over three months.\nHave you started any medicine?');
  await d.click('button', 'Send reply');
  await d.page.locator('.chat .mine').waitFor();
  await d.shot('desk-thread');
  await d.click('link', 'Consultant’s desk');
  await d.see('Everyone has been answered.');
  check('the consultant sees who is asking and answers');

  await p.page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await p.see('It is your average sugar over three months.');
  check('the reply appears without reloading');
  await p.fill('Write a message', 'Yes, metformin.');
  await p.click('button', 'Send');
  await p.page.locator('.said', { hasText: 'Yes, metformin.' }).waitFor();
  await p.shot('conversation');
  await p.click('link', 'Messages');
  await p.see('Waiting for a reply');
  check('the conversation continues and is listed');

  const r = await visitor('Ravi');
  await r.open('/doctor/d_001');
  await r.see('Talk to a medical consultant');
  check('old directory links land on the consultant');
  await r.open(threadPath);
  await r.see('Sign in with your phone number');
  await r.page.evaluate(async (u) => fetch(`/api/me${u.replace('messages', 'threads')}`), threadPath);
  await r.page.waitForTimeout(100);
  expected(`GET /api/me${threadPath.replace('messages', 'threads')} 401`);
  check('a stranger with the link sees nothing');

  for (const [lang, title] of [['Hindi', 'चिकित्सा सलाहकार से बात करें'], ['Bengali', 'চিকিৎসা পরামর্শদাতার সঙ্গে কথা বলুন']]) {
    await r.open('/');
    await r.page.locator('header select').selectOption(lang === 'Hindi' ? 'hi' : 'bn');
    await r.see(title);
    for (const url of ['/', '/guide', '/message', '/signin']) {
      await r.open(url);
      assert.ok(await r.fits(), `${lang} ${url} overflows`);
      const rest = (await r.page.locator('main').innerText()).replace(/do3rs\S+/g, '').match(/[A-Za-z]{3,}/g);
      assert.equal(rest, null, `${lang} ${url} still has English: ${rest}`);
    }
    await r.open('/');
    await r.shot(`home-${lang.toLowerCase()}`);
    await r.open('/guide');
    await r.shot(`guide-${lang.toLowerCase()}`);
    check(`${lang}: every page translated, nothing overflows`);
  }
  await r.page.setViewportSize({ width: 320, height: 640 });
  for (const url of ['/', '/guide', '/message']) { await r.open(url); assert.ok(await r.fits(), `${url} overflows at 320px`); }
  check('fits a 320px phone');
  await d.open('/');
  await d.shot('home-desktop');
  assert.ok(await d.fits());
  await d.open('/guide');
  await d.shot('guide');

  await p.click('link', 'Account');
  await p.click('button', 'Delete my account');
  await p.click('button', 'Delete everything');
  await p.see('Talk to a medical consultant');
  assert.equal((await db.get('SELECT COUNT(*) n FROM messages')).n, 0);
  check('deleting the account removes every message');

  assert.deepEqual(problems, []);
  check('no console errors or unexpected failed calls');
  console.log(`\n${done} passed`);
} finally {
  await browser.close();
  await new Promise((r) => server.close(r));
  await db.close();
}
