# Air Ambulance Booking App

React/Vite client for the web and Android app, with an Express and MongoDB API.

## Server setup

Copy `server/.env.example` to `server/.env`, configure `MONGO_URI`, and set `JWT_SECRET` to a long random value. Add deployed web origins to `ALLOWED_ORIGINS` as a comma-separated list. Start the API with `cd server && npm start`; seed demo records with `npm run seed`.

Demo sign-in uses OTP `123456`:

- Rider: `9000000001`
- Driver: `9000000002`
- Air operator: `9000000003`
- Admin: `9000000004`

Tokens expire after 30 days. The hospital search and journey calculation endpoints remain public.

## Scheduled bookings

Riders can schedule pickup from 2 hours to 30 days ahead. `DISPATCH_LEAD_MINUTES` controls when the database sweeper starts dispatch (defaults to 60); due bookings are recovered after a server restart. Scheduled bookings do not reserve the selected aircraft in advance, so an aircraft that is unavailable at dispatch time is replaced using the normal same-airport operator fallback. Set `DEMO_SCHEDULE_TOOLS=true` or `DEMO_BOTS=true` on the server to show the rider's **Dispatch now** demo control.

## Testing the third ground leg

The air duty dispatches ground leg 3 automatically when the operator marks the flight **In flight**. To test the driver offer:

1. Create an air booking and accept its air duty from `/operator` with an available aircraft and pilot.
2. Advance the operator duty through **Crew briefed**, **Departed**, and **In flight**. The booking's live tracking page should show leg 3 as **Finding ambulance** while dispatch offers it.
3. Sign in to `/driver` as a seeded driver based in the arrival airport's city. Run `cd server && npm run seed` to print every seeded driver's phone and city. All seeded driver accounts use OTP `123456`.

Alternatively, open Chrome DevTools on the driver window, choose **More tools → Sensors**, set **Location** to the arrival airport coordinates, then go online. The driver must be within 25 km of the arrival airport (or match its city) to receive the offer. The leg 3 test script runs this flow against the database and prints the phone and city of the driver who received the offer:

```sh
node scripts/leg3-test.js
```

## Client

Set `VITE_API_URL` to the API origin (including `/api` if the deployment does not rewrite API requests), then run `cd client && npm run dev`. The same build supports Vercel and Capacitor Android.

## Deploy

### Render API

- Root directory: `server`
- Build command: `npm install`
- Start command: `npm start`
- Runtime: Node 22 (`NODE_VERSION=22.15.0` in Render; `package.json` requires Node `>=22.12.0 <23`)
- Health check path: `/api/health` (for example, `https://<render-service>.onrender.com/api/health`)

Set these Render environment variables:

| Variable | Required | Value |
| --- | --- | --- |
| `MONGO_URI` | Yes | MongoDB connection string |
| `JWT_SECRET` | Yes | Long, random signing secret |
| `ALLOWED_ORIGINS` | Yes for browser access | Comma-separated Vercel site origins, including the production domain and any preview origins that need API access |
| `PUBLIC_TRACKING_BASE_URL` | Recommended | Public Vercel origin used in shareable tracking links |
| `PORT` | No | Render provides this automatically |
| `NODE_ENV` | No | Set to `production` |
| `DISPATCH_LEAD_MINUTES` | No | Scheduled dispatch lead time in minutes; defaults to 60 |
| `DEMO_SCHEDULE_TOOLS` | No | Set `true` only to enable demo scheduling controls |
| `DEMO_BOTS` | No | Set `true` only when demo bot behavior is wanted |
| `DEMO_OPERATOR_PHONE` | No | Demo operator phone; defaults to `9000000003` |
| `DEMO_FORCE_OPERATOR` | No | Independent demo first-offer switch; defaults off |
| `COMPLIANCE_BLOCK_EXPIRED` | No | Optional expired-document dispatch block; defaults off |
| `TRACKING_LINK_GRACE_HOURS` | No | Tracking-link grace period; defaults to 2 |
| `NOTIFY_RETENTION_DAYS` | No | Notification retention; defaults to 90 |
| `TRACKING_STALE_MINUTES` | No | Tracking staleness threshold; defaults to 10 |
| `TRACKING_SOURCE` | No | Tracking adapter source; defaults to `demo` |
| `RETENTION_DRY_RUN` | No | Keep `true` for dry-run retention processing |
| `FARE_GST_RATE` | No | Optional fare GST rate override |

Seed a new database from the `server` directory in this order. Keep `MONGO_URI` set in the shell or Render environment before running these commands:

```sh
npm run seed
npm run seed:fare
npm run seed:hospital
npm run seed:admin-console
npm run seed:admin-console-b
npm run seed:consent
npm run seed:privacy
npm run seed:public-data
npm run seed:feasibility
npm run seed:operator-portal
```

### Vercel client

- Root directory: `client`
- Build command: `npm run build`
- Output directory: `dist`
- Install command: `npm install` (the committed lockfile also supports `npm ci`)
- Framework preset: Vite

Set these Vercel environment variables for Production and any Preview deployment that needs a working API:

| Variable | Value |
| --- | --- |
| `VITE_API_URL` | `https://<render-service>.onrender.com/api` |
| `VITE_SITE_URL` | The canonical public origin, such as `https://<your-domain>` (no trailing slash) |

The client build prerenders `/about`, `/services`, `/coverage`, and `/partners`, then writes `sitemap.xml` and `robots.txt` into `dist`. The existing Vercel SPA rewrite serves application routes while generated static files take precedence. Set the exact deployed Vercel origins in Render's `ALLOWED_ORIGINS`.

Both package lockfiles are committed. Copy the corresponding `.env.example` to a local `.env` for development; examples contain variable names and descriptions only. Do not commit deployment secrets.



## New modules (additive only)
Rule: existing features are NOT to be changed. That means the current
booking ("Book now" and "Schedule for later"), dispatch, tracking,
journey calculation, fleet, popups and all current screens and APIs.
Only ADD new files, routes, models and screens. If a small hook into
existing code is unavoidable, keep it minimal and tell me exactly what
you touched. Works on website and Android app, phones and desktops.
Customers never see the operator charge or the Aeromed share separately.
All prices are estimates until the operator confirms a quote.


## Hospital portal (new module, additive only)
New role "hospital". Hospital users only see their own hospital's data.
They never see fares, quotes or operator commercial data, and only the
minimum patient information needed for a referral (no phone number, no
name unless the hospital accepts). Bed availability and referral
acceptance are two separate things: a bed count is never an admission
commitment. Every availability value shows who updated it and when, and
stale data is flagged and never shown as available. Existing features
(booking, quote flow, dispatch, tracking, fleet, popups, admin
dashboard, pricing) must not change. Only add new files, routes,
models and screens. If a tiny hook into existing code is unavoidable,
keep it to a few lines and tell me exactly what you touched.


## Admin console (new module, additive only)
Admin-only pages under /admin/console. Every admin action (create,
suspend, change role, verify, edit settings, export) is written to an
append-only audit log with actor, action, target, reason and time. The
existing admin pages (/admin, /admin/pricing, /admin/hospitals,
/admin/referrals), booking, quote, dispatch, tracking, fleet, hospital
portal and popups must not change behaviour. Only add new files, routes,
models and screens. Hooks into existing code are allowed ONLY where this
prompt lists them; keep each to a few lines, wrap in try/catch, and tell
me exactly what you touched. Admin pages never show patient names or
phone numbers beyond what the existing admin screens already show.


## Consent and privacy (new module, additive only)
Collect only the minimum data. Consent or lawful authority is recorded
with the notice version, purpose, who gave it (patient or
representative and their relationship), time and method. The consent
record is append-only and tamper-evident (hash chain). In a real
emergency the requester can use an "emergency authority" option: the
booking is never blocked, but it is flagged for admin review. Erasure
means anonymisation of identifying fields, not deleting bookings, audit
logs or legal-hold records. Notice and terms texts are draft placeholders
until legal review. The existing booking, quote, dispatch, tracking,
fleet, referral, admin and pricing behaviour must not change, except for
the one consent step listed in the prompt. Only add new files, routes,
models and screens. Hooks into existing code are allowed ONLY where the
prompt lists them, each a few lines, wrapped in try/catch, and tell me
exactly what you touched.



## Booking options (new module, additive only)
Mission type controls the extra questions and warnings, only enabled
types are shown, and an unlisted case goes to manual ops review. Pickup
location changes are recorded with who, when, old and new values, and
estimates are recalculated; a large change needs admin approval and
never silently reassigns drivers or aircraft. Pickup ETA is an estimate
with a breakdown (dispatch preparation, aircraft positioning, ground
access), a timestamp and assumptions, and never a guarantee. Existing
booking, quote, dispatch, tracking, fleet, referral, consent, admin and
pricing behaviour must not change. Only add new files, routes, models
and screens. Hooks into existing code are allowed ONLY where the prompt
lists them, each a few lines, wrapped in try/catch, and tell me exactly
what you touched. Do not touch the incoming duty ring overlay.


## Operator portal additions (new module, additive only)
Operators declare aircraft position and availability; the platform
records source, time and actor and flags stale data. A position update is
a declared record, never live tracking, and exact aircraft coordinates
are never public: only the operator, admin and authorised parties of an
active mission may see them. Operator documents (permits, insurance,
crew credentials) are stored privately (MongoDB GridFS, small size
limit, allow-listed types), are visible only to the owning operator and
admin reviewers, every view is logged, and expiry dates drive alerts.
The feasibility checklist records the operator's checks; it does not
replace the operator's own operational release and, by default, it does
not block the existing operator flow (gate setting off). Existing
booking, quote, dispatch ring, tracking, fleet, referral, consent, admin,
pricing and demo tracking behaviour must not change. Only add new files,
routes, models and screens. Hooks into existing code are allowed ONLY
where the prompt lists them, each a few lines, wrapped in try/catch, and
tell me exactly what you touched. Do not touch the incoming duty ring
overlay.


## Shareable tracking link (new module, additive only)
A rider can share a read-only tracking link with family. The link needs
no login. The token is long, random and unguessable; only its hash is
stored. Links expire, can be revoked at any time, and are limited per
booking. The public page and API never show patient name, phone,
diagnosis, driver identity, vehicle numbers, fares, quotes, consent or
any internal ID, and never put anything sensitive in the URL. Public
positions are coarse (rounded), clearly labelled "Demo data" while the
source is simulated or sample, and are never inferred when a position
is missing or stale. All position data is read through ONE adapter
(trackingProvider) so a sample or real dataset can replace the demo
source later without changing the link module. Existing booking, quote,
dispatch ring, tracking, fleet, referral, consent, admin, pricing,
operator portal and demo tracking behaviour must not change. Only add
new files, routes, models and screens. Hooks into existing code are
allowed ONLY where the prompt lists them, each a few lines, wrapped in
try/catch, and tell me exactly what you touched. Do not touch the
incoming duty ring overlay.

## Public website pages (new module, additive only)
Public pages: /about, /services, /coverage, /partners. They need no
login, work on the website and in the app, and never redirect a logged-in
user to a role home. The existing "/" (booking flow) and every existing
screen stay unchanged. Content rules: no invented numbers, awards,
testimonials, reviews, logos, "24/7", "fastest", "best" or guarantee
claims; nothing implies guaranteed dispatch, availability or prices;
clinical decisions stay with doctors; helicopters are not bookable
online; partner listing never implies endorsement. Only verified
partners with explicit listing permission appear publicly, and public
data never includes tail numbers, positions, fares, quotes, bed counts,
phone numbers, patient data or internal IDs. All wording lives in one
content file; unknown facts are left as empty placeholders that hide the
field (never fake data). Every public page has an emergency notice (call
108 for a life-threatening emergency). SEO: static prerendered HTML for
public pages, unique meta, canonical, sitemap, robots, structured data,
and noindex for every private route. Existing booking, quote, dispatch,
tracking, fleet, referral, consent, admin, pricing, operator portal and
tracking-link behaviour must not change. Only add new files, routes,
models and screens. Hooks into existing code are allowed ONLY where the
prompt lists them, each a few lines, wrapped in try/catch, and tell me
exactly what you touched.


## Notifications (new module, additive only, in-platform only)
Notifications exist ONLY inside the platform: a bell with an unread badge,
an inbox page and in-app toasts. There is NO email, SMS, push, provider,
queue, retry, preference matrix or escalation. Every process stage creates
a notification for each party involved so everyone can see how far the
process has progressed. Content is generic: a booking reference, city
names and a status, never patient name, diagnosis, phone, driver identity,
vehicle numbers or fares. Existing booking, quote, dispatch ring, tracking,
fleet, referral, consent, admin, pricing, operator portal, tracking links
and public pages must not change, and existing alerts, toasts and badges
keep working. Only add new files, routes, models and screens. Hooks into
existing code are allowed ONLY where the prompt lists them, each a few
lines, wrapped in try/catch, and tell me exactly what you touched. Do not
change the incoming duty ring overlay.
