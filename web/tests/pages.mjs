#!/usr/bin/env node
/**
 * The email-only GitHub Pages site in headless Chromium, served the way Pages
 * does it: static files under /Medical-Navigator/, 404.html for the rest.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(WEB, 'client/dist-pages');
const SHOTS = path.join(WEB, 'test-results-pages');
fs.rmSync(SHOTS, { recursive: true, force: true });
fs.mkdirSync(SHOTS, { recursive: true });
const BASE = '/Medical-Navigator/';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  let file = p.startsWith(BASE) ? path.join(DIST, p.slice(BASE.length)) : '';
  if (file && fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(301, { location: `${p}/` }).end(); return; }
    file = path.join(file, 'index.html');
  }
  const found = file && fs.existsSync(file);
  if (!found) file = path.join(DIST, '404.html');
  res.writeHead(found ? 200 : 404, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ROOT = `http://127.0.0.1:${server.address().port}${BASE}`;
const browser = await chromium.launch();
let done = 0;
const check = (name, ok = true) => { assert.ok(ok, name); done++; console.log(`  ok ${name}`); };

try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['clipboard-read', 'clipboard-write'] });
  context.setDefaultTimeout(6000);
  const page = await context.newPage();
  const problems = [];
  const requests = [];
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('response', (r) => { requests.push(r.url()); if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
  const open = async (p) => { const r = await page.goto(ROOT + p); await page.locator('.splash').waitFor({ state: 'detached' }); return r; };
  const main = () => page.locator('main').innerText();
  const shot = (f) => page.screenshot({ path: path.join(SHOTS, `${f}.png`), fullPage: true });

  await page.goto(ROOT);
  await page.locator('.splash').waitFor();
  await page.locator('.splash-logo').evaluate((i) => i.decode());
  await page.screenshot({ path: path.join(SHOTS, 'splash.png') });
  check('loading screen shows, logo included', (await page.locator('.splash').innerText()).includes('Doers and Thinkers Pvt. Ltd.'));
  await page.locator('.splash').waitFor({ state: 'detached' });
  await shot('home');

  const hrefs = await page.locator('a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
  check('every link is an email, a phone call, or a page that exists',
    hrefs.every((h) => /^(mailto:do3rs\.and\.th1nkers@gmail\.com|tel:)/.test(h) || [BASE, `${BASE}guide`].includes(h)));
  const topic = decodeURIComponent(await page.getByRole('link', { name: 'Using my insurance' }).getAttribute('href'));
  check('a topic becomes the email subject', topic.includes('subject=Using my insurance&'));
  await page.getByRole('button', { name: 'Copy our address' }).click();
  await page.getByRole('button', { name: 'Copied' }).waitFor();
  check('the address can be copied', await page.evaluate(() => navigator.clipboard.readText()) === 'do3rs.and.th1nkers@gmail.com');

  check('working hours are shown', (await main()).includes('Monday to Saturday, 9 am to 6 pm'));

  const words = /send a message|sign in|under messages|open messages|in this app|account/i;
  const text = async () => (await page.locator('body').innerText()).replaceAll('You do not need an account.', '');
  assert.doesNotMatch(await text(), words);
  await page.getByRole('link', { name: 'Read the guide' }).click();
  await page.getByText('Watch your inbox').waitFor();
  assert.doesNotMatch(await text(), words);
  check('nothing mentions in-app messages or signing in');

  check('the guide opens from a direct link', (await open('guide')).status() === 200 && (await main()).includes('How to reach the consultant'));
  await page.setViewportSize({ width: 1280, height: 800 });
  await shot('guide');
  await open('');
  await shot('home-desktop');
  assert.deepEqual(problems, []);
  await open('desk');
  check('other addresses go to the home page', page.url() === ROOT && (await main()).includes('Talk to a medical consultant'));
  assert.deepEqual(problems.splice(0), [`404 ${ROOT}desk`]);

  await page.setViewportSize({ width: 320, height: 640 });
  for (const lang of ['hi', 'bn', 'en']) {
    await page.locator('header select').selectOption(lang);
    for (const p of ['', 'guide/']) {
      await open(p);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${lang} ${p} overflows`);
      const rest = lang === 'en' ? null : (await main()).replace(/do3rs\S+/g, '').match(/[A-Za-z]{3,}/g);
      assert.equal(rest, null, `${lang} ${p} still has English: ${rest}`);
    }
  }
  check('all three languages are complete and fit a 320px phone');
  assert.deepEqual(problems, []);
  check('nothing is fetched from a server or another site', requests.every((u) => u.startsWith(ROOT)));
  console.log(`\n${done} passed`);
} finally {
  await browser.close();
  server.close();
}
