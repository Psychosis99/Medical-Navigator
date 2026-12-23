# Medical Navigator — web app

The Android app, rebuilt as a web application: **React** in the browser, a
**Node.js / Express** API, and **SQLite** (through the `sqlite3` driver) for
storage. Same features, same screens, same data, same three languages — and
the patient's records now live under their account on the server, so they
follow them from phone to laptop.

*An initiative of Doers and Thinkers Pvt. Ltd.*

| Consultant | Search | Cost estimate | On a desktop |
|---|---|---|---|
| ![Consultant](../docs/screenshots/web/03-consult.png) | ![Search](../docs/screenshots/web/06-search.png) | ![Cost](../docs/screenshots/web/08-cost.png) | ![Desktop](../docs/screenshots/web/desktop.png) |

> **Pilot/demo build.** Every doctor, hospital, lab, insurer and policy clause is
> fictional sample data, labelled as such in the app. With demo sign-in on (the
> default outside production) **anyone can sign in as any phone number** — do not
> put real patient information on a demo server. See [Sign-in](#sign-in).

---

## Run it

Requirements: **Node.js 20+** (22 recommended) and npm. Nothing else — SQLite
is embedded, and `sqlite3` installs a prebuilt binary for your platform.

```bash
cd web
npm install

npm run dev        # API on :3001 + React dev server on :5173 -> open http://localhost:5173
```

Production — one process serves the API and the built app:

```bash
npm run build
NODE_ENV=production DEMO_OTP=true npm start      # http://localhost:3001
```

Drop `DEMO_OTP=true` once a real SMS gateway is wired in (see below); without
it, a production server refuses to issue sign-in codes rather than show them.

### Host it live

The app is one long-running Node process with a database file, so the host must
offer a **persistent disk**. Vercel and Netlify do not fit, and free plans that
wipe the disk lose every account on restart.

`render.yaml` in the repository root sets everything up on [Render](https://render.com):

1. Sign in to Render with GitHub and give it access to this repository.
2. **New -> Blueprint**, pick the repository and its branch, then **Apply**.
3. Open the `https://...onrender.com` address it gives you. HTTPS is included.
4. Optional: add your own domain under **Settings -> Custom Domains**.

Each push to that branch deploys again; the disk, and so the data, is kept. Run
a single instance: the SQLite file cannot be shared between two.

On any other host with a disk (a VPS, Railway, Fly.io), run
`npm ci --include=dev && npm run build` then `npm start` in `web/`, with
`NODE_ENV=production`, `TRUST_PROXY=1`, `DB_PATH` on the disk, and HTTPS in front.

**Before real patients use it:** connect an SMS sender and remove `DEMO_OTP`,
replace the sample doctors, hospitals and policies, have a clinician answer the
consultant chat, set up off-site backups, and get advice on India's data
protection law (DPDP Act), since this stores health information.

### Configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Port the server listens on |
| `DB_PATH` | `web/server/data/mednav.db` | SQLite file (created on first start) |
| `NODE_ENV` | — | `production` turns on `Secure` cookies, HSTS, and hides error details |
| `DEMO_OTP` | on unless production | `true` shows sign-in codes on screen; `false` forces SMS |
| `TRUST_PROXY` | — | Express `trust proxy` setting when behind a load balancer (needed for rate limiting by client IP) |
| `ALLOWED_ORIGINS` | dev server, outside production | Extra origins allowed to make write requests |
| `AUTH_RATE_LIMIT` | `20` | Sign-in requests per IP per 15 minutes |
| `INSECURE_COOKIES` | — | `true` drops `Secure` in production, for plain-HTTP testing on a LAN |

---

## What carries over from the Android app

Everything — the feature list in the [main README](../README.md#1-what-it-does)
applies here unchanged:

- **Consultant first.** In-app messaging or email to `do3rs.and.th1nkers@gmail.com`, identified by role, never by a personal name.
- Splash with the Doers and Thinkers logo, mobile-OTP sign-up, and the six-card **welcome guide**.
- Plain-language **triage** with red flags, **doctor search** with every filter and sort, doctor profiles with an **estimated total**.
- **Cost estimate** against the cheapest partner lab; **insurance** coverage check, network list, policy reader and claim tracker.
- Booking, teleconsult chat, **ratings**, records, emergency helplines, pilot metrics.
- **English, हिन्दी and বাংলা.**

The two apps share one source of truth. `npm run sync` regenerates the web
app's copies from the Android sources — the seed from `SeedData.java`, the UI
strings from `i18n.js`, and the logo — and `npm test` fails if they have drifted.
The stylesheet is the Android one, with a short block of web layout on top.

## What changed because it is a server

A phone holds one patient; a server holds many. That changed more than storage:

| | Android app | Web app |
|---|---|---|
| **Where data lives** | SQLite on the phone | SQLite on the server, one account per phone number |
| **Sign-in** | OTP shown on screen, harmless: the data never left the phone | Same flow, but a shown code would let anyone in, so it is **off by default in production** |
| **Ratings** | Re-ranked results only on the phone that gave them | **Reach every patient** — the product thesis, finally true |
| **Rating abuse** | Not a risk on a personal device | One rating per visit per target; the target comes from the patient's own booking, never from the request |
| **Privacy between patients** | n/a | Every patient query is scoped to the signed-in user; threads, bookings, records and claims are refused for anyone else |
| **Navigation** | In-memory stack and the hardware back button | Real URLs: back/forward, reload and shared links all work; search filters live in the URL |
| **Hand-offs** | Android intents | `tel:` and `mailto:` links, the Web Share API, clipboard fallback for WhatsApp |
| **Erase my data** | Cleared the phone's tables | Deletes the account, which cascades to everything the patient created — including their ratings' effect on scores |
| **Consultant hours** | The phone's own clock | Evaluated in India time, whatever time zone the server runs in |

## Architecture

```
browser ── React (Vite) ── fetch /api ──► Express ──► repo.js ──► sqlite3 ──► mednav.db
                                           │
                                           ├─ auth.js     OTP + cookie sessions
                                           ├─ helmet      CSP, HSTS, frame-ancestors
                                           └─ rate limit  on sign-in
```

| Path | Role |
|---|---|
| `server/src/app.js` | Routes, security headers, CSRF origin check, error handling, serving the built client |
| `server/src/repo.js` | Every query and mutation — a port of `Repo.java`, same logic and response shapes, scoped per user |
| `server/src/auth.js` | One-time codes (hashed, 5-minute expiry, 5 attempts) and sessions (random tokens, stored hashed, `HttpOnly` `SameSite=Lax` cookies) |
| `server/src/db.js` | The `sqlite3` connection, a serial queue so concurrent requests never interleave inside one another's transactions, and content-hashed re-seeding |
| `server/src/schema.js` | Tables and migrations (`PRAGMA user_version`); `doctors_live` / `hospitals_live` views fold patient ratings into scores at read time |
| `server/src/seed.json` | Generated from `SeedData.java` — do not edit |
| `client/src/screens/` | One file per area, mirroring the Android screens |
| `client/src/components/` | The app bar and tabs (`Screen`), shared cards, and small UI pieces |
| `client/src/i18n/` | `strings.json` generated from the Android app, plus `extra.js` for web-only strings |

### API

Reference data is public; anything a patient creates is under `/api/me` and
needs a session.

```
POST /api/auth/otp          { phone }           -> demo code (demo mode) or SMS
POST /api/auth/verify       { phone, otp }      -> sets the session cookie
POST /api/auth/logout
GET  /api/config | /api/bootstrap
GET  /api/doctors?specialty&city&q&maxFee&insurerId&teleOnly&govtSchemeOnly&minRating&maxDistance&sort
GET  /api/doctors/:id | /api/hospitals | /api/labs | /api/estimate?city&tests&doctorId
POST /api/triage            { text }
GET  /api/consult | /api/insurance/check | /api/insurance/policy

GET/PUT          /api/me/profile
GET/POST/PATCH   /api/me/bookings[/:id]
GET/POST         /api/me/threads/:id/messages
GET/POST/PATCH   /api/me/consult/requests[/:id]
POST             /api/me/ratings
GET/POST         /api/me/claims
GET/POST/DELETE  /api/me/records[/:id]
POST /api/me/events | GET /api/me/metrics | DELETE /api/me/account
```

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

runs, in order:

1. **Shared-data check** — the seed, strings and logo still match the Android sources.
2. **API tests** (`server/test/`, Node's built-in runner, 28 tests) — the OTP flow including lockout and replay, session revocation, the CSRF origin check, demo OTP being off in production, result parity with the Android app for the same seed, isolation between two patients, ratings that reach everyone but cannot be stacked or misdirected, erase-account, and 24 parallel writes from 8 patients.
3. **End-to-end** (`tests/e2e.mjs`, 61 checks) — builds the client, starts the real server on a throwaway database, and drives it in headless Chromium through the whole patient journey, then as a second patient checks that nothing leaks between them and that ratings carry across. It fails on any console error and on **any failed API call it did not cause on purpose**. Screenshots land in `web/test-results/`.

The end-to-end test needs Playwright's Chromium: `npx playwright install chromium`
if your machine does not have it.

## Honest limitations

All of the Android app's limitations apply — sample data, rule-table replies, no
payments, no ABDM, no policy parsing. On top of those:

- **Demo sign-in is not authentication.** Wire an SMS gateway before real patients use it.
- **Single server, single SQLite file.** Right for a pilot of a few hundred patients; a larger rollout wants Postgres and more than one instance. Every query lives in `repo.js`, so that is a contained change.
- **No backups are configured.** `mednav.db` (and its `-wal` file) is the whole state; back it up.
- **The mailbox is not monitored by the software.** The email button opens a real draft to the published address; answering it is an operational job.
- **Not tested on real devices or browsers beyond headless Chromium.** Check iOS Safari in particular before a pilot — `mailto:` and the share sheet behave differently there.
