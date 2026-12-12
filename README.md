# Kinshasa Flow 3D

A new, separate Kinshasa Flow app: a game-like 3D driving view with live traffic street by street,
built to the technical plan approved on 11 December 2026. It runs beside the current app until it
proves better.

This is **phase 1**: the foundations.

| Part | What it does |
| --- | --- |
| Map | MapLibre with OpenStreetMap tiles (OpenFreeMap), 3D buildings |
| Driving view | Camera tilted 60°, turning with the car, zooming out with speed; a 3D car drawn with three.js; 2D lite mode for weak phones |
| Street traffic | Every street segment coloured green, orange, red or dark red from measured speeds; dashed when it is the usual speed for this hour |
| Routes | OSRM on our own server; routes costed with known street speeds |
| Alerts ahead | Jam in the next 3 km announced on screen and by voice in French; offers a faster route when it saves 5 min or more |
| GPS sharing | Only with consent, only while navigating; batches every 30 s; kept on the phone when offline |
| Privacy | First and last 300 m of each trip dropped; raw points never stored; trip IDs hashed with a daily salt; a street shows live only after 3 different trips |

## How live traffic is computed

1. The phone sends GPS fixes for the drive (random trip ID per drive).
2. The server trims the start and holds back the last 300 m (`src/server/trips.ts`).
3. OSRM matches the fixes to OpenStreetMap street segments; the speed of each matched leg is its length over the real time between the two fixes (`src/server/osrm.ts`).
4. Speeds are summed per segment in 5-minute buckets, with distinct trips counted (`src/server/store.ts`).
5. A segment's colour is its speed against its free-flow speed (85th percentile of night speeds, else OSRM's default): green ≥ 70%, orange ≥ 40%, red ≥ 15%, dark red below (`src/shared/traffic.ts`).
6. Live = last 10 minutes from at least 3 trips; otherwise the usual speed for this hour of the week over 6 weeks.

## Run it

Requires Node 22.13 or later.

```
npm install
cp .env.example .env          # set PROBE_SALT and OSRM_URL
docker build -t kf3d-osrm infra/osrm && docker run -p 5000:5000 kf3d-osrm   # routing server
npm run server                # API on :8787
npm run dev                   # app on :5173, /api proxied to :8787
```

`npm test` runs the server tests (fake OSRM, no network). `npm run build` typechecks and builds the app into `dist/`.

The **Démo** button drives the route for you, so the 3D view and alerts can be tried without being in a car.

## Test it

See [TESTING.md](TESTING.md): `render.yaml` puts a free test version on Render (branch `phase-1`, sample traffic for the Démo button, routes from the public OSRM demo server). Cloud Run (`deploy/cloudrun.sh`) is the other option when Google billing is open.

## Prototype

`proto/` holds the clickable mock-up with a schematic map and fictional traffic, shown before the build.
Build it with `npx vite build --config vite.proto.config.js`.

## Next phases (from the plan)

2. 3D car polish, night mode, measured data use on low-end phones.
3. Routing on live speeds inside OSRM (traffic updates) rather than costing OSRM's routes.
4. Street traffic search: now vs usual, busy hours, "watch this street".
5. Telraam sensors, per-segment forecasts, Lingala voice.

## Realism layer

- Cars are drawn in code with three.js (`src/web/car-model.ts`); sample traffic cars drive real streets from the map tiles (`src/web/traffic-sim.ts`). They are decoration, not data.
- Building heights: `data/kinshasa-heights.*` is a 9 m grid made by `infra/buildings/make_heights.py` from Google Open Buildings 2.5D Temporal, 2023 (CC BY 4.0). The API answers `POST /api/heights`.
- Day and night follow the sun over Kinshasa (OpenFreeMap "liberty" and "dark" styles).
- Optional, switched on by environment keys: `MAPTILER_KEY` (satellite ground) and `GOOGLE_MAPS_KEY` (Google Photorealistic 3D Tiles through deck.gl). `GET /api/config` tells the app which are set.

## Modes and languages

- `GET /api/route?mode=car|moto|foot`: moto times assume it slips through jams; walking uses `OSRM_FOOT_URL` when set (else the road route at 1.3 m/s).
- On-screen text in Lingala (default) and French (`src/web/i18n.ts`); the Lingala is a draft to be reviewed by a fluent speaker. Voice announcements stay in French.
- Sample cars (off by default) drive only streets with a known traffic level, per 50 m stretch, one lane per direction, one-way streets respected.

## Kinshasa street life (style inspired by Kinshasa street scenes, nothing copied)

- Shop fronts and sign bands on ground floors facing busy streets (`realism.ts`), warm-lit at night.
- Sample traffic mix: yellow taxis with a blue band, minibuses, wewa motos, private cars (`car-model.ts` `thingParts`).
- People, vendors and parasol stalls on pavements (`street-life.ts`), more near landmarks and junctions.
- Rain from Open-Meteo's current weather for Kinshasa (`rain.ts`; free for non-commercial use).
