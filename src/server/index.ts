/** Starts the API. Settings come from environment variables (see .env.example). */
import { buildApp } from './app.ts';
import { httpOsrm } from './osrm.ts';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';
import { loadHeights } from './heights.ts';
import { nominatim } from './streets.ts';

const port = Number(process.env.PORT ?? 8787);
const salt = process.env.PROBE_SALT;
if (!salt || salt.length < 16) {
  console.error('PROBE_SALT is missing or shorter than 16 characters. Set a long random value.');
  process.exit(1);
}
const store = new Store(process.env.DB_FILE ?? 'traffic.db');
const osrm = process.env.OSRM_URL ? httpOsrm(process.env.OSRM_URL) : null;
if (!osrm) console.warn('OSRM_URL not set: routing and map matching are off.');
// Optional foot router for walking routes, e.g. https://routing.openstreetmap.de/routed-foot (FOSSGIS, light test use only).
const osrmFoot = process.env.OSRM_FOOT_URL ? httpOsrm(process.env.OSRM_FOOT_URL) : null;

const demoTraffic = process.env.DEMO_TRAFFIC === '1';
if (demoTraffic) console.warn('DEMO_TRAFFIC=1: routes get sample traffic for testing.');
// Serve the built app (dist/) from the same address when it exists.
const dist = fileURLToPath(new URL('../../dist/', import.meta.url));
const heights = loadHeights(fileURLToPath(new URL('../../data/kinshasa-heights', import.meta.url)));
if (!heights) console.warn('No building-height grid in data/: buildings use map heights.');
// Firebase web app settings (public by design; protect data with Firestore rules and authorised domains).
const fb = process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID ? {
  apiKey: process.env.FIREBASE_API_KEY, projectId: process.env.FIREBASE_PROJECT_ID,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`,
  appId: process.env.FIREBASE_APP_ID || '', messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
} : null;
const publicConfig = { maptilerKey: process.env.MAPTILER_KEY || undefined, googleKey: process.env.GOOGLE_MAPS_KEY || undefined, firebase: fb };
// Street search: an OpenStreetMap geocoder. Nominatim's public server allows light use only.
const geocoder = process.env.GEOCODER_URL ? nominatim(process.env.GEOCODER_URL) : null;
const app = buildApp({ store, osrm, osrmFoot, geocoder, salt, logger: true, demoTraffic, webRoot: existsSync(dist) ? dist : undefined, heights, publicConfig });
setInterval(() => store.prune(Date.now()), 6 * 3_600_000).unref();
await app.listen({ port, host: '0.0.0.0' });
