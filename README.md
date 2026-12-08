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
