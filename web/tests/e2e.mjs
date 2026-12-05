#!/usr/bin/env node
/**
 * End-to-end test of the web app: the real API server with a throwaway SQLite
 * file, serving the built React client, driven in headless Chromium.
 *
 * It walks the same patient journey as the Android app's UI test - splash,
 * onboarding, guide, consultant, triage, search, doctor, booking, chat, cost,
 * insurance, rating, records, metrics, about, emergency - and then checks what
 * only a server can get wrong: a second patient cannot see the first one's
 * data, ratings reach other patients, and reloading or deep-linking works.
 *
 *   npm run test:e2e            (builds the client first)
 *   node tests/e2e.mjs --headed
 *
 * Screenshots land in web/test-results/.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright';

import { createApp } from '../server/src/app.js';
import { openDb } from '../server/src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(here, '..');
const SHOTS = path.join(WEB, 'test-results');
const EMAIL = 'do3rs.and.th1nkers@gmail.com';

const passes = [];
const failures = [];
function check(name, ok, detail) {
  (ok ? passes : failures).push(ok ? name : `${name}${detail ? ` :: ${detail}` : ''}`);
  console.log(`  ${ok ? '✓' : '✗'} ${name}${!ok && detail ? ` :: ${detail}` : ''}`);
}

async function main() {
  if (!fs.existsSync(path.join(WEB, 'client/dist/index.html'))) {
    throw new Error('Build the client first: npm run build');
  }
  fs.rmSync(SHOTS, { recursive: true, force: true });
  fs.mkdirSync(SHOTS, { recursive: true });

  const dbFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mednav-e2e-')), 'e2e.db');
  const db = await openDb(dbFile);
  const app = createApp(db, { env: { NODE_ENV: 'test', AUTH_RATE_LIMIT: '1000' }, version: 'e2e' });
  const server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  const BASE = `http://127.0.0.1:${server.address().port}`;

  const browser = await chromium.launch({ headless: !process.argv.includes('--headed') });
  const errors = [];
  const failedCalls = [];
  const newPatient = async () => {
    const context = await browser.newContext({ viewport: { width: 412, height: 892 }, deviceScaleFactor: 2 });
    // Record mailto:/tel: hand-offs (the app announces each one with an event).
    await context.addInitScript(() => {
      window.__mailto = [];
      window.addEventListener('mednav:handoff', (e) => window.__mailto.push(e.detail));
    });
    const page = await context.newPage();
    page.on('console', (m) => {
      if (m.type() !== 'error') return;
      // No mail app or dialler exists in a test browser; that is not an app error.
      if (/Failed to launch '(mailto|tel):/.test(m.text())) return;
      // Chromium logs every 4xx/5xx; those are judged precisely below, by URL.
      if (/^Failed to load resource/.test(m.text())) return;
      errors.push(m.text());
    });
    page.on('response', (r) => {
      if (r.status() >= 400) {
        failedCalls.push(`${r.request().method()} ${new URL(r.url()).pathname.replace(/[a-z]{2}_[0-9a-f-]{36}/, ':id')} ${r.status()}`);
      }
    });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    return { context, page };
  };

  const { context, page } = await newPatient();
  const body = () => page.textContent('body');
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const btn = (name) => page.getByRole('button', { name }).first().click({ timeout: 5000 });
  const sheetBtn = (name) => page.locator('.sheet').getByRole('button', { name }).first().click({ timeout: 5000 });
  const settle = () => page.waitForTimeout(250);
  const gotoApp = async (p) => {
    await page.goto(BASE + p);
    await page.waitForSelector('.splash', { state: 'detached', timeout: 5000 });
  };
  const see = (txt) => page.locator('#view').getByText(txt).first().waitFor({ timeout: 5000 });

  try {
    // ---------------------------------------------------------------- splash
    console.log('\nSplash');
    await page.goto(BASE + '/');
    await page.waitForSelector('.splash', { timeout: 5000 });
    const splash = await page.textContent('.splash');
    check('splash names the app', splash.includes('Medical Navigator'));
    check('splash credits the company', splash.includes('An initiative of Doers and Thinkers Pvt. Ltd.'));
    check('splash logo loads', await page.evaluate(() => {
      const i = document.querySelector('.splash-logo'); return !!i && i.complete && i.naturalWidth > 0;
    }));
    await shot('00-splash');
    await page.waitForSelector('.splash', { state: 'detached', timeout: 5000 });
    check('unsigned visitors land on onboarding', page.url().endsWith('/welcome'));

    // ------------------------------------------------------------ onboarding
    console.log('\nOnboarding');
    check('language step shown', (await body()).includes('Choose your language'));
    await btn('हिन्दी');
    check('Hindi labels applied', (await body()).includes('शुरू करें'));
    await btn('English');
    await btn('Get started');
    check('OTP step shown', (await body()).includes('Verify your mobile number'));
    await page.getByLabel('Mobile number', { exact: true }).fill('9876543210');
    await btn('Send OTP');
    const otp = (await page.getByTestId('demo-otp').textContent()).trim();
    check('demo OTP comes back from the server', /^\d{4}$/.test(otp));
    check('demo OTP is labelled as a demo', (await body()).includes('Do not use real patient data'));
    await page.getByLabel('Enter the 4-digit OTP', { exact: true }).fill(otp === '0000' ? '1111' : '0000');
    await btn('Verify');
    await settle();
    check('a wrong code is refused', (await body()).includes('does not match'));
    await page.getByLabel('Enter the 4-digit OTP', { exact: true }).fill(otp);
    await btn('Verify');
    await page.getByLabel('Full name', { exact: true }).waitFor({ timeout: 5000 });
    check('profile step shown', (await body()).includes('Your details'));
    await page.getByLabel('Full name', { exact: true }).fill('Sunita Devi');
    await page.getByLabel('Age', { exact: true }).fill('45');
    await page.getByLabel('City', { exact: true }).selectOption('Siliguri');
    await btn('High blood sugar / diabetes');
    await page.getByLabel('Insurer or scheme', { exact: true }).selectOption({ label: 'Sanjeevani Health Insurance' });
    await page.getByLabel('Plan', { exact: true }).fill('Silver');
    await shot('01-profile');
    await btn('Save');

    // ----------------------------------------------------------------- guide
    console.log('\nWelcome guide');
    await page.waitForURL(/\/guide/, { timeout: 5000 });
    check('guide follows sign-up', (await body()).includes('A guide, not a hospital'));
    await btn('Next');
    await see('Start with our consultant');
    check('guide page 2 leads with the consultant', true);
    await shot('02-guide-consultant');
    for (let i = 0; i < 4; i++) await btn('Next');
    await see('Your data stays here');
    check('guide ends on the data page', true);
    await btn('Start using the app');
    await page.waitForURL(/\/consult$/, { timeout: 5000 });

    // ------------------------------------------------------------ consultant
    console.log('\nConsultant');
    await page.getByText('Our Lead Consultant').first().waitFor({ timeout: 5000 });
    let text = await body();
    check('guide hands over to the consultant', text.includes('Our Lead Consultant'));
    check('consultant is shown by role with no personal name',
      !/\b(Sashanka|Ipsita|Sengupta|Arnab|Tamang|Mitra)\b/.test(text));
    check('consultant email published', text.includes(EMAIL));
    check('only chat and email are offered',
      text.includes('Start a chat') && text.includes('Email the consultant')
      && !text.includes('Request a call back') && !text.includes('WhatsApp'));
    check('app bar carries the logo at a tab root', await page.evaluate(() => {
      const i = document.querySelector('.appbar .brand-mark'); return !!i && i.complete && i.naturalWidth > 0;
    }));
    await shot('03-consult');

    await btn('Which doctor should I see?');
    await page.locator('.sheet textarea').fill('sugar is high and I do not know which doctor to see');
    await sheetBtn('Start a chat');
    await page.waitForURL(/\/chat\//, { timeout: 5000 });
    await page.getByText('you are through to the').waitFor({ timeout: 5000 });
    text = await body();
    check('consult thread greets by name, from the desk', text.includes('Namaskar Sunita, you are through to the Medical Navigator Care Desk'));
    check('the routing question is answered', text.includes('start with a physician'));
    await page.getByLabel('Type your message', { exact: true }).fill('is this test needed, they advised 6 tests');
    await btn('Send');
    await page.getByText('which ones change the treatment').waitFor({ timeout: 5000 });
    check('follow-up gets a reply', true);
    await shot('04-consult-chat');

    await page.goBack();
    await page.getByRole('button', { name: 'Email the consultant' }).first().waitFor();
    await btn('Email the consultant');
    await page.locator('.sheet textarea').fill('please advise about my mother');
    await sheetBtn('Send request');
    await page.waitForFunction(() => window.__mailto.length > 0, null, { timeout: 5000 });
    const mail = decodeURIComponent(await page.evaluate(() => window.__mailto[0]));
    check('email opens a draft to the published inbox', mail.startsWith(`mailto:${EMAIL}`));
    check('the draft carries the note and patient context',
      mail.includes('please advise about my mother') && mail.includes('Sunita Devi') && mail.includes('Siliguri'));
    await sheetBtn('Done');
    await settle();
    check('both consultations are listed', (await page.getByText('Open conversation').count()) === 2);

    // ------------------------------------------------------- home + triage
    console.log('\nHome, triage and search');
    await page.getByRole('link', { name: 'Home' }).click();
    await page.getByText('Namaskar, Sunita').waitFor({ timeout: 5000 });
    await see('Talk to our consultant');
    text = await body();
    check('home leads with the consultant', text.includes('Our Lead Consultant'));
    check('home shows city and insurer', text.includes('Siliguri · Sanjeevani Health Insurance'));
    await shot('05-home');
    await page.getByLabel('What is troubling you?', { exact: true }).fill('sugar high and always thirsty');
    await btn('Check');
    await page.waitForURL(/\/triage/, { timeout: 5000 });
    await see('You typed');
    await see('go to an emergency room now');
    text = await body();
    check('triage routes to Endocrinology', text.includes('Endocrinology'));
    check('triage shows a red flag', text.includes('emergency room'));
    await page.getByRole('button', { name: 'Find a doctor' }).first().click();
    await page.getByText('Dr. Ananya Basu').waitFor({ timeout: 5000 });
    text = await body();
    check('search shows the Siliguri endocrinologists', text.includes('Dr. Meenakshi Rai') && text.includes('Dr. Rajib Sarkar'));
    check('cashless badges reflect the insurer', text.includes('Cashless possible'));
    check('filters live in the URL', page.url().includes('specialty=Endocrinology') && page.url().includes('city=Siliguri'));
    await shot('06-search');

    await page.locator('header').getByRole('button', { name: 'Filters' }).click();
    // Under ₹300 keeps the ₹10 district OPD and drops both ₹450+ specialists.
    // (The filter is opd_fee_min <= limit, so a ₹500 doctor rightly passes "under ₹500".)
    await page.locator('.sheet').getByLabel('Maximum OPD fee', { exact: true }).selectOption({ label: 'Under ₹300' });
    await sheetBtn('Apply');
    await see('1 doctor');
    text = await body();
    check('fee filter applied', text.includes('≤ ₹300') && text.includes('Dr. Meenakshi Rai')
      && !text.includes('Dr. Ananya Basu') && !text.includes('Dr. Rajib Sarkar'));
    await page.reload();
    await page.waitForSelector('.splash', { state: 'detached', timeout: 5000 });
    await see('1 doctor');
    check('filters survive a reload', !(await body()).includes('Dr. Ananya Basu'));
    await page.getByRole('button', { name: /Remove ≤/ }).click();
    await page.getByText('Dr. Ananya Basu').waitFor();

    await page.locator('.card', { hasText: 'Dr. Ananya Basu' }).getByRole('button', { name: 'Details' }).click();
    await page.getByText('DM (Endocrinology)').waitFor({ timeout: 5000 });
    await see('Total if done nearby');
    text = await body();
    check('doctor detail shows the estimated total', text.includes('Estimated total'));
    check('doctor detail lists advised tests', text.includes('HbA1c'));
    await shot('07-doctor');

    // ------------------------------------------------ booking + teleconsult
    console.log('\nBooking and teleconsult');
    await page.getByRole('button', { name: 'Book teleconsult' }).first().click();
    await page.getByText('First 10 minutes free').first().waitFor({ timeout: 5000 });
    await page.getByLabel('Reason for the consult', { exact: true }).fill('Sugar high for 2 weeks, taking metformin');
    await btn('Confirm booking');
    await page.waitForURL(/\/chat\//, { timeout: 5000 });
    await page.getByText('Namaskar, I am Dr. Ananya Basu').waitFor({ timeout: 5000 });
    await page.getByLabel('Type your message', { exact: true }).fill('my hba1c is 8.4, what tests do I need?');
    await btn('Send');
    await page.getByText('If HbA1c is above 8%').waitFor({ timeout: 5000 });
    check('doctor thread answers with the specialty rule', true);
    const doctorThread = page.url();

    // ------------------------------------------------------------------ cost
    console.log('\nCost estimate');
    await gotoApp('/cost');
    await page.getByText('Total if done nearby').waitFor({ timeout: 5000 });
    text = await body();
    check('cost shows the total band', text.includes('₹890 – ₹1,750'));
    check('cost compares partner labs', text.includes('Himalayan Mission Lab'));
    check('cost shows the saving', text.includes('You could save ₹860'));
    await shot('08-cost');

    // ------------------------------------------------------------- insurance
    console.log('\nInsurance');
    await page.getByRole('link', { name: 'Insurance' }).click();
    await btn('Check insurance coverage');
    await page.getByLabel('Hospital', { exact: true }).selectOption({ label: 'Teesta Valley Multispeciality · Siliguri' });
    await page.getByText('Cashless possible with pre-authorisation').waitFor({ timeout: 5000 });
    text = await body();
    check('network hospital is cashless', text.includes('Network hospital'));
    check('what-to-carry checklist rendered', text.includes('Insurance card or policy number'));
    await shot('09-insurance-check');
    await page.getByLabel('Hospital', { exact: true }).selectOption({ label: 'Himalayan Mission Trust Hospital · Siliguri' });
    await page.getByText('Not in your network').waitFor({ timeout: 5000 });
    check('non-network hospital offers cashless alternatives', (await body()).includes('Cashless alternatives'));
    await btn('Track a claim');
    await page.waitForURL(/\/insurance\/claims/);
    await page.locator('.sheet').getByLabel('Amount', { exact: true }).fill('42000');
    await sheetBtn('Save');
    await page.getByText('₹42,000').waitFor({ timeout: 5000 });
    check('claim tracked from the coverage check', (await body()).includes('reimbursement'));

    // ----------------------------------------------------- visits + rating
    console.log('\nVisits, rating, records, metrics');
    await gotoApp('/me/bookings');
    await page.getByText('Mark as completed').click();
    await page.waitForURL(/\/rate\//);
    await page.getByRole('radiogroup', { name: 'Doctor' }).getByRole('radio', { name: '5 stars' }).click();
    await page.getByRole('radiogroup', { name: 'Hospital' }).getByRole('radio', { name: '4 stars' }).click();
    await page.getByLabel('Comment', { exact: true }).fill('Explained every test before ordering it');
    await btn('Submit rating');
    await page.waitForURL(/\/me\/bookings/);
    await page.getByRole('button', { name: 'Rated' }).waitFor({ timeout: 5000 });
    check('visit marked as rated', true);

    await gotoApp('/me/records');
    await btn('Add a note');
    await page.locator('.sheet').getByLabel('Title', { exact: true }).fill('Fasting sugar 142');
    await page.locator('.sheet').getByLabel('Details', { exact: true }).fill('Morning, before breakfast');
    await sheetBtn('Save');
    await page.getByText('Fasting sugar 142').waitFor({ timeout: 5000 });
    check('record saved', true);

    await gotoApp('/me/metrics');
    await page.getByText('Search → booking').waitFor({ timeout: 5000 });
    text = await body();
    check('metrics count consult requests', text.includes('Consult requests'));
    await shot('10-metrics');

    await gotoApp('/about');
    await see('An initiative of Doers and Thinkers Pvt. Ltd.');
    text = await body();
    check('about credits the company and publishes the email', text.includes(EMAIL));
    check('deeper screens show a back arrow, not the logo', await page.evaluate(() =>
      !document.querySelector('.appbar .brand-mark') && !!document.querySelector('.appbar .icon-btn')));

    await gotoApp('/emergency');
    await page.getByText('Ambulance (108)').waitFor({ timeout: 5000 });
    check('ambulance helpline dials 108', (await page.getByRole('link', { name: 'Call now' }).first().getAttribute('href')) === 'tel:108');

    // ------------------------------------------------- language + reload
    console.log('\nLanguage, reload and deep links');
    await gotoApp('/home');
    await page.locator('header .lang-btn').click();
    await page.locator('.sheet').getByRole('button', { name: 'বাংলা' }).click();
    await page.getByText('চিকিৎসা খুঁজুন').waitFor({ timeout: 5000 });
    check('Bengali applied', true);
    await page.reload();
    await page.getByText('চিকিৎসা খুঁজুন').waitFor({ timeout: 5000 });
    check('language is saved to the account', true);
    await page.locator('header .lang-btn').click();
    await page.locator('.sheet').getByRole('button', { name: 'English' }).click();
    await gotoApp(doctorThread.replace(BASE, ''));
    await page.getByText('If HbA1c is above 8%').waitFor({ timeout: 5000 });
    check('a deep link to a thread reloads with its history', true);

    // ---------------------------------------- what only a server can get wrong
    console.log('\nA second patient');
    const ravi = await newPatient();
    const rp = ravi.page;
    await rp.goto(BASE + doctorThread.replace(BASE, ''));
    await rp.waitForURL(/\/welcome/, { timeout: 5000 });
    check('signed-out visitors are sent to sign-in', true);
    const threadId = doctorThread.split('/chat/')[1];
    const leak = await rp.evaluate(async (id) => (await fetch(`/api/me/threads/${id}/messages`)).status, threadId);
    check("the API refuses another patient's thread", leak === 401);

    // Ravi signs up and opens the same doctor.
    await rp.getByRole('button', { name: 'Get started' }).click();
    await rp.getByLabel('Mobile number', { exact: true }).fill('9123456780');
    await rp.getByRole('button', { name: 'Send OTP' }).click();
    const rOtp = (await rp.getByTestId('demo-otp').textContent()).trim();
    await rp.getByLabel('Enter the 4-digit OTP', { exact: true }).fill(rOtp);
    await rp.getByRole('button', { name: 'Verify' }).click();
    await rp.getByLabel('Full name', { exact: true }).fill('Ravi Kumar');
    await rp.getByRole('button', { name: 'Save' }).click();
    await rp.getByRole('button', { name: 'Skip' }).click();
    await rp.waitForURL(/\/consult$/);
    const sees = await rp.evaluate(async (id) => (await fetch(`/api/me/threads/${id}/messages`)).status, threadId);
    check("a signed-in patient still cannot open someone else's thread", sees === 404);
    await rp.goto(BASE + '/doctor/d_001');
    await rp.getByText('Explained every test before ordering it').waitFor({ timeout: 5000 });
    check("Sunita's rating reaches Ravi", true);
    await rp.goto(BASE + '/me/bookings');
    await rp.getByText('No visits booked yet.').waitFor({ timeout: 5000 });
    check("Ravi sees none of Sunita's visits", true);
    await ravi.context.close();

    // ---------------------------------------------------------- sign out
    await gotoApp('/me');
    await btn('Sign out');
    await page.waitForURL(/\/welcome/);
    const after = await page.evaluate(async () => (await fetch('/api/me/profile')).status);
    check('signing out ends the session', after === 401);

    check('no console or page errors', errors.length === 0, errors.slice(0, 5).join(' | '));
    // Every failed request must be one this test caused on purpose.
    const EXPECTED = new Set([
      'POST /api/auth/verify 400',          // the deliberately wrong code
      'GET /api/me/threads/:id/messages 401', // signed-out probe of Sunita's thread
      'GET /api/me/threads/:id/messages 404', // Ravi's probe of Sunita's thread
      'GET /api/me/profile 401'              // probe after signing out
    ]);
    const unexpected = failedCalls.filter((c) => !EXPECTED.has(c));
    check('no unexpected failed API calls', unexpected.length === 0, unexpected.join(' | '));
  } catch (err) {
    failures.push(`crashed: ${err.message.split('\n')[0]}`);
    console.error(err);
    await shot('zz-failure').catch(() => {});
  } finally {
    await context.close();
    await browser.close();
    await new Promise((r) => server.close(r));
    await db.close();
  }

  console.log(`\n${passes.length} passed, ${failures.length} failed`);
  if (failures.length) {
    failures.forEach((f) => console.log(`  - ${f}`));
    process.exit(1);
  }
  console.log(`Screenshots in ${path.relative(process.cwd(), SHOTS) || SHOTS}/`);
}

main().catch((err) => { console.error(err); process.exit(1); });
