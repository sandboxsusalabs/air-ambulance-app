*# Air Ambulance Booking App*



*Uber-like web app for patient medical transport in India.*



*Tech stack (already installed, do not reinstall):*

*- /client: React (Vite, JavaScript, JSX) + Tailwind CSS v4 + MapLibre GL JS + react-map-gl + axios + react-router-dom + zustand + lucide-react*

*- /server: Node.js + Express + Mongoose (CommonJS) + cors + dotenv + axios*

*- Database: MongoDB (URI in server/.env)*

*- Map: MapLibre GL JS + OpenFreeMap. Ground routes via OSRM public API. Location search via Nominatim. No map API keys.*



*Rules:*

*- Use plain JavaScript only, no TypeScript.*

*- Server runs on port 5000, client on 5173.*

*- Keep code clean: controllers, routes, models in separate folders.*

*- UI: clean, modern, professional, responsive. Blue/white theme, red for emergency. Rounded cards, soft shadows.*

*- Do not break existing working code when adding new features.*

*- All costs are estimates (sample data).*



## Dispatch system (new)
Roles: rider, driver, operator (air company), admin.
A booking creates 3 duties (ground leg 1, air leg, ground leg 3).
Each duty is offered to ONE candidate at a time with a countdown
(ground 30 s, air 60 s). Accept, decline or timeout moves it to the
next candidate. Do not break the existing search, journey, fleet and
booking flows.

Platforms: one React codebase serves BOTH the website (Vercel) and the
Android APK (Capacitor). Every feature must work on both. Use
Capacitor.isNativePlatform() only where behaviour differs (push,
geolocation plugin, back button). Layouts must be responsive from 360px
phones to 1920px desktops. Driver, operator, admin and tracking screens
are real routes: /driver, /operator, /admin, /track/:bookingId. They
must work when opened directly or refreshed (BrowserRouter plus the
vercel.json rewrite).

Rules: Capacitor packages are pinned to 8.x, never upgrade them.
Auth is demo only: phone + fixed OTP 123456, JWT with env JWT_SECRET.
Realtime: Socket.IO with REST polling fallback. The server may sleep
on Render free, so timers must be DB-based, not only in memory.
CORS for REST and Socket.IO uses the same ALLOWED_ORIGINS list.
All money values are estimates, all data is demo data.