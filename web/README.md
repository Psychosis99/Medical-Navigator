# Medical Navigator — web app

One job: **put a patient in touch with a medical consultant**, by in-app message
or by email. **React** in the browser, a **Node.js / Express** API, and
**SQLite** (through the `sqlite3` driver) for storage. In English, हिन्दी and বাংলা.

*An initiative of Doers and Thinkers Pvt. Ltd.*

| Home | A conversation | The guide |
|---|---|---|
| ![Home](../docs/screenshots/web/home.png) | ![Conversation](../docs/screenshots/web/conversation.png) | ![Guide](../docs/screenshots/web/guide.png) |

> **Pilot build.** With demo sign-in on (the default outside production)
> **anyone can sign in as any phone number** and read that person's messages.
> Do not put real patient information on a demo server. See [Sign-in](#sign-in).

## What it does

**For patients**

- **Send a message.** Pick a topic, write, sign in with a mobile number. The reply appears under Messages.
- **Send an email** to `do3rs.and.th1nkers@gmail.com`. Best for reports and prescriptions, since in-app messages are text only. No sign-in needed.
- **Guide.** How to reach the consultant, what to write, what we cannot do, and the six gaps the consultancy aims to close. New users see it once after signing up; it stays under Guide.
- **Emergency numbers** (108, 112, 14416) wherever a message is written.
- **Account.** Edit details, or delete the account and every message with it.

**For the consultant: `/desk`**

The desk lists every conversation, longest wait first, and is where replies are
written. It needs `DESK_PASSWORD`. Patients see the sender as "Consultant", never
a name. Nothing is answered automatically, and **the desk sends no alerts**:
someone has to open it regularly.

### Look

Mint on deep green with pill buttons; tokens are at the top of
`client/src/styles.css`. Titles mark their accent words with `*stars*` in
`strings.js`. Fonts (Hanken Grotesk, Lora, Tiro Devanagari Hindi and Tiro
Bangla, all under the SIL Open Font License) are served by the app itself, and the Hindi and Bengali
ones load only when used. The logo and loading screen are fixed by design.

### Facts to fill in

Qualification, reply time and fee are blank, and the hours are provisional, in
[`client/src/consultant.js`](client/src/consultant.js). Fill them in when they
are settled; the site shows each line only once it has a value.

---

## Run it

Requirements: **Node.js 20+** (22 recommended) and npm. Nothing else — SQLite
is embedded, and `sqlite3` installs a prebuilt binary for your platform.

```bash
cd web
npm install

DESK_PASSWORD=choose-a-long-one npm run dev   # API on :3001 + React dev server on :5173 -> open http://localhost:5173
```

Production — one process serves the API and the built app:

```bash
npm run build
NODE_ENV=production DEMO_OTP=true DESK_PASSWORD=choose-a-long-one npm start      # http://localhost:3001
```

Drop `DEMO_OTP=true` once a real SMS gateway is wired in (see below); without
it, a production server refuses to issue sign-in codes rather than show them.

### The email-only site on GitHub Pages

GitHub Pages is free but serves only fixed files, so it gets a smaller site from
the same code: the home page, the guide and email, with no messages, sign-in or
desk. It stores nothing about anyone.

1. Once, by the repository owner: **Settings -> Pages -> Build and deployment ->
   Source -> GitHub Actions**.
2. Then **Actions -> Publish website -> Run workflow**. After that, every push that
   changes the site publishes it (`.github/workflows/pages.yml`).

The address is <https://psychosis99.github.io/Medical-Navigator/>. To build it
yourself: `npm run build:pages`, which writes `client/dist-pages/`. `BASE_PATH`
sets the folder it is served from (default `/Medical-Navigator`).

Its wording differs where it would mention messages: see `EMAIL_ONLY_STRINGS` in
`client/src/strings.js`.

### Host the full app live

The app is one long-running Node process with a database file, so the host must
offer a **persistent disk**. Vercel and Netlify do not fit, and free plans that
wipe the disk lose every account on restart.

`render.yaml` in the repository root sets everything up on [Render](https://render.com):

1. Sign in to Render with GitHub and give it access to this repository.
2. **New -> Blueprint**, pick the repository and its branch, then **Apply**.
3. Open the `https://...onrender.com` address it gives you. HTTPS is included.
4. In the service's **Environment** page, copy the generated `DESK_PASSWORD`. Open
   `/desk` on your site and sign in with it to read and answer messages.
5. Optional: add your own domain under **Settings -> Custom Domains**.

Each push to that branch deploys again; the disk, and so the data, is kept. Run
a single instance: the SQLite file cannot be shared between two.

On any other host with a disk (a VPS, Railway, Fly.io), run
`npm ci --include=dev && npm run build` then `npm start` in `web/`, with
`NODE_ENV=production`, `TRUST_PROXY=1`, `DB_PATH` on the disk, a `DESK_PASSWORD`,
and HTTPS in front.

**Before real patients use it:** connect an SMS sender and remove `DEMO_OTP`,
decide who checks the desk and how often, fill in the consultant's facts, have
native speakers read the Hindi and Bengali, set up off-site backups, and get
advice on telemedicine rules and India's data protection law (DPDP Act), since
this stores health information.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Port the server listens on |
| `DB_PATH` | `web/server/data/mednav.db` | SQLite file (created on first start) |
| `NODE_ENV` | — | `production` turns on `Secure` cookies, HSTS, and hides error details |
| `DESK_PASSWORD` | — | Opens `/desk`. 12+ characters; without it the desk stays shut. Changing it signs everyone out of the desk |
| `DEMO_OTP` | on unless production | `true` shows sign-in codes on screen; `false` forces SMS |
| `TRUST_PROXY` | — | Express `trust proxy` setting when behind a load balancer (needed for rate limiting by client IP) |
| `ALLOWED_ORIGINS` | dev server, outside production | Extra origins allowed to make write requests |
| `AUTH_RATE_LIMIT` | `20` | Sign-in requests per IP per 15 minutes |
| `MESSAGE_RATE_LIMIT` | `30` | Messages per patient per 10 minutes |
| `INSECURE_COOKIES` | — | `true` drops `Secure` in production, for plain-HTTP testing on a LAN |

---

## Architecture

```
patient    ── /      ─┐
                      ├─ React ── fetch /api ──► Express ──► repo.js ──► sqlite3 ──► mednav.db
consultant ── /desk  ─┘
```

| Path | Role |
|---|---|
| `server/src/app.js` | Routes, security headers, origin check on writes, rate limits, serving the built client |
| `server/src/repo.js` | Every query: profile, conversations, the desk, account deletion |
| `server/src/auth.js` | One-time codes, patient sessions and desk sessions (tokens stored hashed, `HttpOnly` cookies) |
| `server/src/db.js`, `schema.js` | The connection, a serial queue for transactions, and migrations (`PRAGMA user_version`) |
| `client/src/screens.jsx` | The patient's pages |
| `client/src/desk.jsx` | The consultant's desk |
| `client/src/strings.js` | Every patient-facing sentence, in three languages |
| `client/src/consultant.js` | The email address and the facts to fill in |

### API

```
POST   /api/auth/otp | /api/auth/verify | /api/auth/logout
GET    /api/session
PUT    /api/me/profile
GET    /api/me/threads[/:id]
POST   /api/me/threads                     start a conversation
POST   /api/me/threads/:id/messages
DELETE /api/me/account

POST   /api/desk/login | /api/desk/logout
GET    /api/desk/threads[/:id]
POST   /api/desk/threads/:id/messages      reply
PATCH  /api/desk/threads/:id               mark finished or reopen
GET    /api/health
```

### Coming from version 1

Version 1 also had doctor search, cost estimates, insurance checks, bookings and
records. An existing database upgrades itself on first start: accounts and
conversations carry over, old automatic replies are labelled as automatic, and
the sample directory is dropped. Old bookings, records and claims stay in the
file unused, and are deleted with the account. The Android app still has all of
those features.

## Sign-in

The flow matches the phone: enter a mobile number, get a 4-digit code, enter it.
**No SMS gateway is connected yet**, so in demo mode the server returns the code
and the screen shows it, clearly labelled.

That is fine on a laptop and wrong on a public server: anyone could type any
number and read the code. So demo mode is **on by default only outside
production**. A production server shows no codes and refuses to issue them,
until either `DEMO_OTP=true` is set deliberately (it prints a warning at
startup) or a real sender is plugged into `sendCode()` in `server/src/auth.js`.

## Tests

```bash
npm test
```

1. **API tests** (`server/test/`, 19): sign-in, lockout and replay, demo codes off in production, desk access, privacy between patients, conversations, account deletion, and upgrading a version 1 database.
2. **End to end** (`tests/e2e.mjs`, 15 checks): the built app on a throwaway database in headless Chromium, as a patient and as the consultant, in all three languages and at 320 px wide. Screenshots land in `web/test-results/`.

3. **The Pages site** (`tests/pages.mjs`, 10 checks): the email-only build, served from a subfolder as GitHub does it.

The last two need Playwright's Chromium: `npx playwright install chromium`.

## Limitations

- **Demo sign-in is not authentication.** Connect an SMS gateway before real patients use it.
- **No alerts, either way.** The consultant has to check the desk, and patients have to come back for the reply.
- **One shared desk password.** There are no separate staff accounts and no record of who wrote which reply.
- **Text only in the app.** Files go by email, and the software does not read that mailbox.
- **One server, one SQLite file**, and no backups are configured. Back up `mednav.db` with its `-wal` file.
- **Tested only in headless Chromium.** Try real phones, iOS Safari in particular.
