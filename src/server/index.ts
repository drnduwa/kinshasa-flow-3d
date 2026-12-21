/** Starts the API. Settings come from environment variables (see .env.example). */
import { googleTraffic } from './google-traffic.ts';
import { googleRoads } from './google-roads.ts';
import { googleExtras } from './google-extras.ts';
import { docCache, firestoreDocs, type DocStore } from './persist.ts';
import { carryRules, oldSite, originalSettings, type OldSite } from './original.ts';
import { buildApp } from './app.ts';
import { httpOsrm } from './osrm.ts';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Store } from './store.ts';
import { loadHeights } from './heights.ts';
import { nominatim } from './streets.ts';
import { firestoreWallet, type WalletStore } from './wallet.ts';
import { firebaseAccounts, type AccountRemover } from './account.ts';
import { optgatewayProvider, testProvider } from './payments.ts';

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
// With the original site's keys (FIREBASE_ORIGINAL_API_KEY and FIREBASE_ORIGINAL_SERVICE_ACCOUNT), members sign in on the
// old site's Firebase project with the accounts they already have, and this app's data goes in its own "kf_" collections there.
const original = await originalSettings(process.env, m => console.error(m));
const own = process.env.FIREBASE_API_KEY && process.env.FIREBASE_PROJECT_ID ? {
  apiKey: process.env.FIREBASE_API_KEY, projectId: process.env.FIREBASE_PROJECT_ID,
  authDomain: process.env.FIREBASE_AUTH_DOMAIN || `${process.env.FIREBASE_PROJECT_ID}.firebaseapp.com`,
  appId: process.env.FIREBASE_APP_ID || '', messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || '',
  storageBucket: process.env.FIREBASE_STORAGE_BUCKET || '',
} : null;
const fb = original?.firebase ?? own;
const serviceAccount = original?.serviceAccount ?? process.env.FIREBASE_SERVICE_ACCOUNT;
const dataPrefix = original?.prefix ?? '';
if (original) console.warn(`Sign-in: the original site's accounts (${original.firebase.projectId}); this app's data in "${dataPrefix}" collections`);
// Phone-number sign-in: Firebase sends codes by SMS, billed per SMS beyond the free ones. On the original site's project it
// is on (Dr's yes, 21 Dec 2026: some old members only have a phone account; PHONE_SIGNIN=0 turns it off); on this app's
// own project it stays off unless PHONE_SIGNIN=1.
const phoneSignIn = original ? process.env.PHONE_SIGNIN !== '0' : process.env.PHONE_SIGNIN === '1';
const publicConfig = { maptilerKey: process.env.MAPTILER_KEY || undefined, googleKey: process.env.GOOGLE_MAPS_KEY || undefined, firebase: fb, phoneSignIn, dataPrefix };
// Street search: an OpenStreetMap geocoder. Nominatim's public server allows light use only.
const geocoder = process.env.GEOCODER_URL ? nominatim(process.env.GEOCODER_URL) : null;
// Token balances in Firestore when a Firebase service account is given (JSON in FIREBASE_SERVICE_ACCOUNT), else in the SQLite file.
let wallet: WalletStore | undefined;
if (serviceAccount) {
  try { wallet = await firestoreWallet(serviceAccount, dataPrefix); console.warn('Token wallets: Firestore'); }
  catch (e) { console.error('FIREBASE_SERVICE_ACCOUNT unusable, token wallets stay in SQLite:', (e as Error).message); }
}
// Account deletion from the app: the member's profile and Firebase sign-in account (admin rights of the service account).
let accounts: AccountRemover | null = null;
if (serviceAccount) {
  try { accounts = await firebaseAccounts(serviceAccount, dataPrefix, m => console.warn(m)); }
  catch (e) { console.error('Account deletion by the server is off:', (e as Error).message); }
}
// Payments: OPTGateway when its settings are present, otherwise the in-app test checkout (no money moves).
// Real money only when nothing can be lost: balances and payment records in Firestore (the free server's SQLite file
// is wiped on every restart) and a webhook secret, so each payment is confirmed by OPTGateway's signed message.
let payments = optgatewayProvider(process.env) ?? testProvider;
if (payments.live && (wallet?.kind !== 'firestore' || !process.env.OPTGATEWAY_WEBHOOK_SECRET)) {
  console.error(`Live payments held back: ${wallet?.kind !== 'firestore' ? 'FIREBASE_SERVICE_ACCOUNT is not working' : ''}${wallet?.kind !== 'firestore' && !process.env.OPTGATEWAY_WEBHOOK_SECRET ? ' and ' : ''}${!process.env.OPTGATEWAY_WEBHOOK_SECRET ? 'OPTGATEWAY_WEBHOOK_SECRET is missing' : ''}. Using the test checkout.`);
  payments = testProvider;
}
console.warn(`Payments: ${payments.id}${payments.live ? ' (LIVE)' : ' (test)'}`);
// Google traffic: an optional extra source beside members' trips and reports. Off unless GOOGLE_TRAFFIC_KEY is set (a server key
// limited to the Routes API). GOOGLE_TRAFFIC_DAILY_MAX caps Google calls a day; 30 keeps a month under Google's 1,000 free calls.
// Traffic data kept for good in Firestore (same service account as the wallet), so restarts lose nothing.
let docs: DocStore | null = null;
if (serviceAccount) {
  try { docs = await firestoreDocs(serviceAccount, dataPrefix); }
  catch (e) { console.error('Traffic data stays on this server only:', (e as Error).message); }
}
// Of those calls, GOOGLE_TRAFFIC_ROADS_DAILY (default 18: 6 main roads, 3 times a day) colour the main roads on the map;
// the rest (12) serve members' routes. Set it to 0 to keep every call for routes.
const roadsDaily = Number(process.env.GOOGLE_TRAFFIC_ROADS_DAILY ?? 18);
const google = process.env.GOOGLE_TRAFFIC_KEY ? googleTraffic({ key: process.env.GOOGLE_TRAFFIC_KEY,
  dailyMax: Number(process.env.GOOGLE_TRAFFIC_DAILY_MAX) || 30, roadsMax: Number.isFinite(roadsDaily) ? roadsDaily : 18,
  log: m => console.warn(m), shared: docs ? docCache(docs) : null }) : null;
// Street View photos, places nearby, address search, weather and air use the same server key, each with a hard daily cap.
const extrasKey = process.env.GOOGLE_SERVER_KEY || process.env.GOOGLE_TRAFFIC_KEY;
const extras = extrasKey && process.env.GOOGLE_EXTRAS !== '0' ? googleExtras({ key: extrasKey, docs, log: m => console.warn(m),
  streetView: process.env.GOOGLE_STREETVIEW === '1', airQuality: process.env.GOOGLE_AIR_QUALITY === '1' }) : null;
const roads = google && roadsDaily > 0 ? googleRoads({ google, docs, log: m => console.warn(m) }) : null;
if (extras) console.warn(`Google extras on: places nearby, address search, weather${extras.streetViewOn ? ', Street View' : ''}${extras.airOn ? ', air quality' : ''} (capped daily)`);
console.warn(`Traffic sources: members' trips, street reports${google ? ', Google (extra)' : ''}${roads ? `, Google main roads (${roadsDaily} calls a day)` : ''}`);
// The old site's member profiles: their FC, stars and pass, carried into tokens once a rate is set (CARRYOVER_*).
let old: OldSite | null = null;
if (original) {
  try { old = await oldSite(original.serviceAccount, carryRules(process.env)); console.warn(`Old site balances: ${old.rules ? `carried over (${old.rules.move ? 'moved' : 'copied'})` : 'shown, not carried over yet'}`); }
  catch (e) { console.error('Old site profiles unreadable:', (e as Error).message); }
}
const app = buildApp({ store, osrm, osrmFoot, geocoder, salt, logger: true, demoTraffic, webRoot: existsSync(dist) ? dist : undefined, heights, publicConfig,
  wallet, payments, geminiKey: process.env.GEMINI_API_KEY || undefined, publicBaseUrl: process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || '', google, roads, extras, docs, old, accounts });
setInterval(() => store.prune(Date.now()), 6 * 3_600_000).unref();
// On Cloud Run the server only has CPU while it answers someone, so timers can stall when nobody is on the app:
// visits also start the 15-minute Google road round and the 5-minute save when they are due.
let lastRoads = 0, lastSave = Date.now();
app.addHook('onRequest', async req => {
  const t = Date.now();
  if (roads && t - lastRoads > 15 * 60_000) {
    lastRoads = t;
    // The map's traffic request waits for the round (a few seconds at most), so Google's answers arrive while there is CPU.
    const round = roads.tick(t).catch(() => false);
    if (req.url.startsWith('/api/traffic')) await round;
  }
  if (app.persistence && t - lastSave > 5 * 60_000) { lastSave = t; void app.persistence.flush(t).catch(() => {}); }
});
if (roads) {
  // First look 20 s after start (after Firestore has loaded), then every 15 minutes; a round runs once per window.
  setTimeout(() => void roads.tick(Date.now()).catch(e => console.warn(`Google main roads: ${(e as Error).message}`)), 20_000).unref();
  setInterval(() => void roads.tick(Date.now()).catch(() => {}), 15 * 60_000).unref();
}
if (app.persistence) {
  try { const r = await app.persistence.load(Date.now()); console.warn(`Traffic data loaded from Firestore: ${r.hours} segment-hours, ${r.segments} segments, ${r.reports} reports, ${r.days} days of counters`); }
  catch (e) { console.error('Loading saved traffic data failed:', (e as Error).message); }
  // On a deploy, the old server saves its last changes just after this one has started: load once more a little later.
  setTimeout(() => void app.persistence!.load(Date.now()).then(r => console.warn(`Traffic data loaded again: ${r.hours} segment-hours, ${r.reports} reports`)).catch(() => {}), 90_000).unref();
  setInterval(() => void app.persistence!.flush(Date.now()).then(n => { if (n) console.warn(`Traffic data saved: ${n} documents`); }), 5 * 60_000).unref();
  // Render stops the server with SIGTERM on each deploy or restart: save what is pending first.
  for (const sig of ['SIGTERM', 'SIGINT'] as const) process.once(sig, () => {
    void app.persistence!.flush(Date.now()).then(n => console.warn(`Saved ${n} documents before stopping`)).catch(() => {}).finally(() => process.exit(0));
  });
}
await app.listen({ port, host: '0.0.0.0' });
