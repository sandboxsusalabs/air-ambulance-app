# Air Ambulance Booking App

An Uber-like web app for booking patient medical transport in India. The client is built with React, Vite, JavaScript, Tailwind CSS, Zustand, and Axios. The API is an Express/MongoDB service in `../server`.

## Run locally

Start the API from `server` with `npm run dev`, then start the client from `client` with `npm run dev`. The client uses port 5173 and the API uses port 5000.

## Maps and location services

- **Map rendering:** MapLibre GL JS through `react-map-gl/maplibre`.
- **Map style and tiles:** OpenFreeMap Liberty (`https://tiles.openfreemap.org/styles/liberty`). No API key is required.
- **Optional style override:** set `VITE_MAP_STYLE_URL` in the client environment. It defaults to the OpenFreeMap Liberty style URL above.
- **Road routing:** OSRM public demo API (`router.project-osrm.org`). It is a best-effort demo service with no uptime guarantee. Keep usage reasonable and at or below one request per second; see the [OSRM demo usage policy](https://github.com/Project-OSRM/osrm-backend/wiki/Demo-server).
- **Location search and reverse geocoding:** the public Nominatim API (`nominatim.openstreetmap.org`). Its policy sets an absolute maximum of one request per second per application and prohibits client-side autocomplete. See the [Nominatim Usage Policy](https://operations.osmfoundation.org/policies/nominatim/).

The pickup search currently queries Nominatim while the user types. That behavior does not meet the public Nominatim no-autocomplete policy; use a compliant search flow or another provider before deploying this integration publicly. Both public services may change their policies, throttle requests, or become unavailable.

## Attributions

Map data © OpenStreetMap contributors. Map style and tiles © OpenFreeMap.
