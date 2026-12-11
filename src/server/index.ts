/** Starts the API. Settings come from environment variables (see .env.example). */
import { buildApp } from './app.ts';
import { httpOsrm } from './osrm.ts';
import { Store } from './store.ts';

const port = Number(process.env.PORT ?? 8787);
const salt = process.env.PROBE_SALT;
if (!salt || salt.length < 16) {
  console.error('PROBE_SALT is missing or shorter than 16 characters. Set a long random value.');
  process.exit(1);
}
const store = new Store(process.env.DB_FILE ?? 'traffic.db');
const osrm = process.env.OSRM_URL ? httpOsrm(process.env.OSRM_URL) : null;
if (!osrm) console.warn('OSRM_URL not set: routing and map matching are off.');

const app = buildApp({ store, osrm, salt, logger: true });
setInterval(() => store.prune(Date.now()), 6 * 3_600_000).unref();
await app.listen({ port, host: '0.0.0.0' });
