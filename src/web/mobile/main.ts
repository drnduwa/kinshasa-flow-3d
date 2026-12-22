/**
 * Kinshasa Flow mobile app: sign-up, home (the city now), congestion map with routes, street reports,
 * chat between members by commune, and a profile. One page with a bottom menu, made for phones.
 */
import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { demoColouredClasses, demoLevelExpression } from '../traffic-sim.ts';
import { LEVELS, type Level, type ServedRoute } from '../../shared/traffic.ts';
import { forecastLevel } from '../../shared/forecast.ts';
import { AuthError, pickBackend, type Backend, type ChatMessage, type MediaRef, type User } from './backend.ts';
import { getLang, setLang, t, type Key, type Lang } from './i18n.ts';
import { showWelcome, WORDMARK } from './welcome.ts';
import { aiPanel } from './ai.ts';
import { checkUi, type CheckResult } from './check.ts';
import { mapCars } from './cars.ts';
import { walletUi } from './wallet.ts';
import { inIosApp } from './platform.ts';
/** Inside the App Store app: no Google pop-up and no token sales (Apple guidelines 4 and 3.1.1). */
const IOS_APP = inIosApp();
import { social } from './social.ts';

maplibregl.setWorkerUrl(workerUrl);
const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const GOMBE: [number, number] = [15.3045, -4.3125];   // [lng, lat]
const KIN_BOX = { w: 15.05, s: -4.65, e: 15.75, n: -4.2 };
const inKin = (p: [number, number]) => p[0] > KIN_BOX.w && p[0] < KIN_BOX.e && p[1] > KIN_BOX.s && p[1] < KIN_BOX.n;
const COMMUNES = ['Bandalungwa', 'Barumbu', 'Bumbu', 'Gombe', 'Kalamu', 'Kasa-Vubu', 'Kimbanseke', 'Kinshasa', 'Kintambo', 'Kisenso', 'Lemba', 'Limete', 'Lingwala',
  'Makala', 'Maluku', 'Masina', 'Matete', 'Mont-Ngafula', "N'djili", 'Ngaba', 'Ngaliema', 'Ngiri-Ngiri', 'Nsele', 'Selembao'];
const VEHICLES = ['car', 'taxi', 'moto', 'bus', 'foot'] as const;
const ROOMS = ['kinshasa', 'gombe', 'limete', 'lemba', 'ngaliema', 'masina', 'kalamu'] as const;
const KINDS = ['accident', 'police', 'works', 'pothole', 'flood', 'other'] as const;
const KIND_ICO: Record<string, [string, string]> = { accident: ['💥', '#7f1d1d'], police: ['👮', '#1e3a8a'], works: ['🚧', '#78350f'], pothole: ['🕳️', '#44403c'], flood: ['🌊', '#155e75'], other: ['🚦', '#7c2d12'] };
const LV_COL: Record<Level, string> = { fluide: LEVELS.fluide.color, modere: LEVELS.modere.color, bouchon: LEVELS.bouchon.color, bloque: LEVELS.bloque.color };

let backend: Backend, user: User | null = null, stats: Stats | null = null, myPos: [number, number] | null = null, myAcc = 9999, myAt = 0;
interface Incident { id: string; kind: string; lat: number; lng: number; createdAt: number; expiresAt: number; confirms: number }
interface Stats {
  congestion: number; hour: number; curve: number[]; hotspots: Array<{ id: string; name: string; lat: number; lng: number; ratio: number; level: Level; reports: number }>;
  reports: { open: number; latest: Incident[] }; community: { members: number; messages: number; today: Record<string, number> }; demoTraffic: boolean;
}

// ───────── Text ─────────
function applyText() {
  for (const el of document.querySelectorAll<HTMLElement>('[data-t]')) el.textContent = t(el.dataset.t as Key);
  $<HTMLInputElement>('#q').placeholder = t('where');
  $<HTMLInputElement>('#msgIn').placeholder = t('chat.ph');
  for (const b of document.querySelectorAll<HTMLElement>('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === getLang()));
  $('#authGo').textContent = authWay === 'phone' ? t(phoneStep === 'code' ? 'auth.go.code' : 'auth.go.sms') : t(authMode === 'up' ? 'auth.go.up' : 'auth.go.in');
  $('#secureTxt').textContent = t(backend?.kind === 'firebase' ? 'auth.secure' : 'auth.local');
  renderVehicles(); renderModes(); renderLegend(); renderRooms(); renderKinds(); renderNear(); if (extrasOn) void loadWeather();
  if (user || isGuest()) { renderHome(); renderMe(); }
}
for (const b of document.querySelectorAll<HTMLElement>('[data-lang]')) b.addEventListener('click', () => { setLang(b.dataset.lang as Lang); applyText(); });

function toast(msg: string) {
  document.querySelector('.toast')?.remove();
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; $('#phone').append(d);
  setTimeout(() => d.remove(), 3200);
}
const ago = (ms: number) => { const m = Math.max(1, Math.round((Date.now() - ms) / 60_000)); return m < 60 ? t('ago', { n: m }) : t('agoh', { n: Math.round(m / 60) }); };
const initials = (n: string) => n.split(/\s+/).map(w => w.match(/\p{L}/u)?.[0] ?? '').filter(Boolean).slice(0, 2).join('').toUpperCase() || 'K';
const isGuest = () => localStorage.getItem('kf-guest') === '1';

// ───────── Tokens and the AI assistant ─────────
let balance: number | null = null;
function setBalance(n: number | null) {
  balance = n;
  $('#hWal').hidden = n === null; $('#hBal').textContent = String(n ?? '–'); $('#mBal').textContent = String(n ?? '–');
}
function askSignin() { toast(t('wal.signin')); setTimeout(() => { localStorage.removeItem('kf-guest'); showAuth(); setAuthMode('up'); }, 1200); }
const wallet = walletUi({ lang: getLang, auth: () => backend.auth(), onBalance: setBalance, toast, signedIn: () => !!user, needSignin: askSignin, noSales: IOS_APP });
const ai = aiPanel({ lang: getLang, auth: () => backend.auth(), pos: () => (myPos && inKin(myPos) ? myPos : null), mode: () => travel, signedIn: () => !!user,
  onRoute: (pos, name) => { go('map'); void routeTo(pos, name); }, onBalance: setBalance, needTokens: () => void wallet.empty(), needSignin: askSignin,
  onCheck: c => chk.open(undefined, c as CheckResult) });
/** Vérifier trafic: one street or place, fluide to bloqué, from the home screen, the map search, hot spots, places and K-Flow. */
const chk = checkUi({ lang: getLang, colors: LV_COL, onMap: pos => { go('map'); setTimeout(() => map?.flyTo({ center: pos, zoom: 15.5 }), 250); },
  onRoute: (pos, name) => { go('map'); void routeTo(pos, name); } });
$('#chkOpen').onclick = () => chk.open();
const soc = social({ lang: getLang, auth: () => backend.auth(), toast, signedIn: () => !!user, goTo: (pos, name) => { go('map'); void routeTo(pos, name); } });
$('#bell').onclick = () => soc.open();
/** The server's id for a member: Firebase accounts and demo-server accounts are kept apart. */
const uidOf = (id: string) => `${backend.kind === 'firebase' ? 'fb' : 'local'}:${id}`;
function paintAvatar(el: HTMLElement) { el.innerHTML = soc.avatar(user ? uidOf(user.id) : null, user ? initials(user.name) : 'K', 'x').replace(/^<span class="x">|<\/span>$/g, ''); }
soc.watchOnline(o => {
  $('#online').querySelector('span')!.textContent = soc.onlineText(o.online);
  for (const b of document.querySelectorAll<HTMLElement>('#rooms [data-room]')) {
    const n = o.rooms[b.dataset.room!] ?? 0, sm = b.querySelector('small');
    if (n) { if (sm) sm.textContent = `● ${n}`; else b.insertAdjacentHTML('beforeend', `<small>● ${n}</small>`); } else sm?.remove();
  }
});
$('#aiCard').onclick = () => ai.open();
$('#aiFab').onclick = () => ai.open();
$('#hWal').onclick = () => void wallet.open();
$('#mWallet').onclick = () => void wallet.open();

// ───────── Sign-up and sign-in ─────────
let authMode: 'up' | 'in' = 'up', vehicle = 'car';
/** Phone (SMS code) or e-mail; phone comes first when it is switched on, since most people in Kinshasa sign up with a number. */
let authWay: 'phone' | 'email' = 'email', phoneStep: 'number' | 'code' = 'number', phoneSentTo = '';
function setAuthWay(w: 'phone' | 'email') {
  authWay = backend?.phone ? w : 'email';
  $('#wPhone').setAttribute('aria-pressed', String(authWay === 'phone')); $('#wEmail').setAttribute('aria-pressed', String(authWay === 'email'));
  showAuthFields(); applyText();
}
function showAuthFields() {
  const phone = authWay === 'phone', code = phone && phoneStep === 'code';
  for (const el of document.querySelectorAll<HTMLElement>('#auth .em')) el.hidden = phone;
  for (const el of document.querySelectorAll<HTMLElement>('#auth .ph')) el.hidden = !phone || code;
  for (const el of document.querySelectorAll<HTMLElement>('#auth .ph2')) el.hidden = !code;
  for (const el of document.querySelectorAll<HTMLElement>('#auth .up')) el.hidden = authMode !== 'up' || code;
}
/** A Congolese mobile number as +243 and nine digits, from what people usually type (0812345678, 812345678, +243 81…). */
function drcNumber(raw: string): string | null {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00243')) d = d.slice(5); else if (d.startsWith('243')) d = d.slice(3);
  if (d.startsWith('0')) d = d.slice(1);
  return /^[89]\d{8}$/.test(d) ? `+243${d}` : null;
}
$('#wPhone').onclick = () => setAuthWay('phone'); $('#wEmail').onclick = () => setAuthWay('email');
$('#codeAgain').onclick = () => { phoneStep = 'number'; $<HTMLInputElement>('#fCode').value = ''; $('#authErr').hidden = true; showAuthFields(); applyText(); };
function renderVehicles() {
  $('#fVehicle').innerHTML = VEHICLES.map(v => `<button type="button" class="chip" data-v="${v}" aria-pressed="${v === vehicle}">${t(`v.${v}` as Key)}</button>`).join('');
  for (const b of $('#fVehicle').querySelectorAll<HTMLElement>('button')) b.onclick = () => { vehicle = b.dataset.v!; renderVehicles(); };
}
$<HTMLSelectElement>('#fCommune').innerHTML = COMMUNES.map(c => `<option${c === 'Gombe' ? ' selected' : ''}>${c}</option>`).join('');
function setAuthMode(m: 'up' | 'in') {
  authMode = m; $('#aUp').setAttribute('aria-pressed', String(m === 'up')); $('#aIn').setAttribute('aria-pressed', String(m === 'in'));
  phoneStep = 'number'; showAuthFields();
  $<HTMLInputElement>('#fPw').autocomplete = m === 'up' ? 'new-password' : 'current-password';
  $('#authErr').hidden = true; applyText();
}
$('#aUp').onclick = () => setAuthMode('up'); $('#aIn').onclick = () => setAuthMode('in');
function authFail(e: unknown) {
  const code = e instanceof AuthError ? e.code : 'other';
  $('#authErr').textContent = t(`auth.err.${code}` as Key); $('#authErr').hidden = false;
}
$('#authForm').addEventListener('submit', async ev => {
  ev.preventDefault();
  const go = $<HTMLButtonElement>('#authGo'); go.disabled = true; go.textContent = t('loading');
  try {
    if (authWay === 'phone' && backend.phone) {
      if (phoneStep === 'number') {
        if (authMode === 'up' && $<HTMLInputElement>('#fName').value.trim().length < 2) throw new AuthError('name');
        const n = drcNumber($<HTMLInputElement>('#fPhone').value); if (!n) throw new AuthError('phone');
        await backend.phone.send(n);
        phoneSentTo = `+243 ${n.slice(4, 6)} ${n.slice(6, 9)} ${n.slice(9)}`; phoneStep = 'code';
        $('#codeInfo').textContent = t('auth.code.sent', { n: phoneSentTo }); $('#authErr').hidden = true; showAuthFields();
        setTimeout(() => $<HTMLInputElement>('#fCode').focus(), 50);
        return;
      }
      const code = $<HTMLInputElement>('#fCode').value; if (code.replace(/\D/g, '').length < 6) throw new AuthError('code');
      user = await backend.phone.confirm(code, authMode === 'up' ? { name: $<HTMLInputElement>('#fName').value, commune: $<HTMLSelectElement>('#fCommune').value, vehicle } : undefined);
      phoneStep = 'number'; localStorage.removeItem('kf-guest'); enterApp(); return;
    }
    const email = $<HTMLInputElement>('#fEmail').value, password = $<HTMLInputElement>('#fPw').value;
    user = authMode === 'up'
      ? await backend.signUp({ name: $<HTMLInputElement>('#fName').value, email, password, commune: $<HTMLSelectElement>('#fCommune').value, vehicle })
      : await backend.signIn(email, password);
    localStorage.removeItem('kf-guest'); enterApp();
  } catch (e) { authFail(e); } finally { go.disabled = false; applyText(); }
});
$('#googleGo').onclick = async () => { try { user = await backend.google!(); localStorage.removeItem('kf-guest'); enterApp(); } catch (e) { authFail(e); } };
$('#guestGo').onclick = () => { localStorage.setItem('kf-guest', '1'); enterApp(); };

function welcome() {
  $('#auth').hidden = true; $('#tabs').hidden = true; for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.hidden = true;
  showWelcome($('#welcome'), {
    signUp: () => { $('#welcome').hidden = true; showAuth(); setAuthMode('up'); },
    signIn: () => { $('#welcome').hidden = true; showAuth(); setAuthMode('in'); },
    guest: dest => { $('#welcome').hidden = true; localStorage.setItem('kf-guest', '1'); enterApp(); if (dest) { go('map'); void routeTo(dest.pos, dest.name); } },
  }, l => { setLang(l); applyText(); });
}
$('#authBack').onclick = () => welcome();
function showAuth() { $('#welcome').hidden = true; $('#auth').hidden = false; $('#tabs').hidden = true; for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.hidden = true; setAuthMode(authMode); }
function enterApp() { $('#welcome').hidden = true; $('#auth').hidden = true; $('#tabs').hidden = false; applyText(); go('home'); void loadStats(); soc.start(); if (user) void wallet.load(); else setBalance(null); }

// ───────── Bottom menu ─────────
type Tab = 'home' | 'map' | 'chat' | 'me';
let tab: Tab = 'home';
function go(to: Tab) {
  tab = to;
  for (const s of document.querySelectorAll<HTMLElement>('.screen')) s.hidden = s.id !== `s-${to}`;
  for (const b of document.querySelectorAll<HTMLElement>('#tabs [data-tab]')) { if (b.dataset.tab === to) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  if (to === 'map') openMap();
  cars?.setOn(to === 'map');
  if (to === 'chat') openRoom(room);
  if (to === 'me') renderMe();
}
for (const b of document.querySelectorAll<HTMLElement>('#tabs [data-tab]')) b.onclick = () => go(b.dataset.tab as Tab);

// ───────── Home ─────────
async function loadStats() {
  try {
    stats = await fetch('/api/stats').then(r => r.json()) as Stats;
    if (backend.memberCount) { try { stats.community.members = await backend.memberCount(); } catch { /* keep the server's count */ } }
  } catch { /* offline: keep the last numbers */ }
  renderHome();
}
setInterval(() => { if (tab === 'home' && (user || isGuest())) void loadStats(); }, 30_000);
// Google extras: on when the server has its key. Weather and air refresh every 10 minutes.
fetch('/api/config').then(r => r.json()).then((c: { extras?: boolean; streetView?: boolean }) => { extrasOn = !!c.extras; svOn = !!c.streetView; renderNear(); if (stats) renderHome(); if (extrasOn) void loadWeather(); }).catch(() => {});
setInterval(() => { if (extrasOn && !document.hidden) void loadWeather(); }, 10 * 60_000);

function levelOfIndex(v: number): Level { return v < 30 ? 'fluide' : v < 55 ? 'modere' : v < 78 ? 'bouchon' : 'bloque'; }
function renderHome() {
  $('#hHello').textContent = user ? t('hello', { name: user.name.split(' ')[0] }) : t('hello.guest');
  paintAvatar($('#hAvatar'));
  $('#hClock').textContent = new Intl.DateTimeFormat(getLang() === 'fr' ? 'fr-FR' : 'fr-CD', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kinshasa' }).format(new Date());
  if (!stats) return;
  const v = stats.congestion, lv = levelOfIndex(v);
  $('#gVal').textContent = String(v);
  const arc = $('#gArc'); arc.style.strokeDashoffset = String(314 * (1 - v / 100)); arc.setAttribute('stroke', LV_COL[lv]);
  $('#gSay').textContent = t(v < 30 ? 'idx.low' : v < 55 ? 'idx.mid' : v < 78 ? 'idx.high' : 'idx.max');
  const next = (h: number) => stats!.curve[(stats!.hour + h) % 24];
  $('#gLvl').innerHTML = [[t('fc.now'), v], [t('fc.60'), next(1)], ['+2 h', next(2)]]
    .map(([l, x]) => `<span class="pill"><span class="dot" style="background:${LV_COL[levelOfIndex(Number(x))]}"></span>${l}</span>`).join('');
  const c = stats.community, td = c.today ?? {};
  $('#stM').textContent = String(c.members); $('#stR').textContent = String(stats.reports.open);
  $('#stC').textContent = String(backend.kind === 'firebase' ? (td.message ?? 0) : c.messages); $('#stN').textContent = String(td.route ?? 0);
  // Hot spots
  $('#hot').innerHTML = stats.hotspots.slice(0, 5).map(h => `<div class="card row"><span class="dot" style="width:12px;height:12px;background:${LV_COL[h.level]}"></span>
    <div class="grow"><div class="t">${esc(h.name)}</div><div class="s">${t(`lvl.${h.level}` as Key)} · ${t('speedpct', { n: Math.round(h.ratio * 100) })}${h.reports ? ` · ${h.reports} ⚠️` : ''}</div>
    <div class="bar"><i style="width:${Math.round(100 - h.ratio * 100)}%;background:${LV_COL[h.level]}"></i></div></div>
    ${svOn ? `<button class="hotph" data-ph="${h.lat},${h.lng}" aria-label="${esc(t('photo'))}">📷</button>` : ''}
    <button class="go" data-chkat="${h.lat},${h.lng}" data-name="${esc(h.name)}" aria-label="${esc(t('chk.title'))}">🔎</button>
    <button class="go" data-go="${h.lng},${h.lat}" data-name="${esc(h.name)}">${t('go.there')} ›</button></div>`).join('');
  for (const b of $('#hot').querySelectorAll<HTMLElement>('[data-chkat]')) b.onclick = () => { const [la, ln] = b.dataset.chkat!.split(',').map(Number); void chk.at(la, ln, b.dataset.name!); };
  for (const b of $('#hot').querySelectorAll<HTMLElement>('[data-ph]')) b.onclick = () => { const [la, ln] = b.dataset.ph!.split(',').map(Number); showPhoto(la, ln); };
  $('#quick').innerHTML = stats.hotspots.slice().sort((a, b) => a.name.localeCompare(b.name)).map(h =>
    `<button data-go="${h.lng},${h.lat}" data-name="${esc(h.name)}"><span class="dot" style="background:${LV_COL[h.level]}"></span>${esc(h.name.replace(/\s*\(.*\)/, ''))}</button>`).join('');
  for (const b of document.querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => { const [x, y] = b.dataset.go!.split(',').map(Number); go('map'); routeTo([x, y], b.dataset.name!); };
  // Curve of the day
  const w = 340, hgt = 110, pts = stats.curve.map((y, i) => [i * (w / 23), hgt - 10 - (y / 100) * (hgt - 22)]);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
  const nx = pts[stats.hour][0], ny = pts[stats.hour][1];
  $('#curve').innerHTML = `<defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ef4444" stop-opacity=".45"/><stop offset="1" stop-color="#22c55e" stop-opacity="0"/></linearGradient></defs>
    <path d="${path}L${w},${hgt}L0,${hgt}Z" fill="url(#cg)"/><path d="${path}" fill="none" stroke="#facc15" stroke-width="2.2"/>
    <line x1="${nx}" x2="${nx}" y1="0" y2="${hgt}" stroke="#f1f5f9" stroke-dasharray="3 3" stroke-opacity=".6"/><circle cx="${nx}" cy="${ny}" r="5" fill="#facc15" stroke="#0b1622" stroke-width="2"/>
    ${[0, 6, 12, 18].map(h => `<text x="${h * (w / 23) + 2}" y="${hgt - 1}" fill="#6b8199" font-size="9" font-family="Inter">${h}h</text>`).join('')}`;
  // Reports feed
  const feed = stats.reports.latest;
  $('#feed').innerHTML = feed.length ? feed.slice(0, 5).map(i => `<div class="card row"><span class="ico" style="background:${KIND_ICO[i.kind]?.[1]}">${KIND_ICO[i.kind]?.[0]}</span>
    <div class="grow"><div class="t">${t(`inc.${i.kind}` as Key)}</div><div class="s">${ago(i.createdAt)}${i.confirms ? ' · ' + t('confirms', { n: i.confirms }) : ''}</div></div>
    <button class="go" data-go="${i.lng},${i.lat}" data-name="${esc(t(`inc.${i.kind}` as Key))}">${t('go.there')} ›</button></div>`).join('')
    : `<div class="card row muted small">${t('feed.none')}</div>`;
  for (const b of $('#feed').querySelectorAll<HTMLElement>('[data-go]')) b.onclick = () => { const [x, y] = b.dataset.go!.split(',').map(Number); go('map'); map?.flyTo({ center: [x, y], zoom: 15 }); };
  $('#demoNote').hidden = !stats.demoTraffic;
  applyDemo(); renderLegend();
}
/** Sample street colours only when the server runs demonstration traffic; otherwise the map shows real data alone. */
function applyDemo() {
  if (!map?.getLayer('kf-streets')) return;
  const v = stats?.demoTraffic ? 'visible' : 'none';
  map.setLayoutProperty('kf-streets', 'visibility', v); map.setLayoutProperty('kf-glow', 'visibility', v);
}

// ───────── Map ─────────
let cars: ReturnType<typeof mapCars> | null = null;
let map: MLMap | null = null, fcAhead = 0, travel: 'car' | 'moto' | 'foot' = 'car';
const incMarkers = new Map<string, maplibregl.Marker>();
let meMarker: maplibregl.Marker | null = null;
function openMap() {
  if (map) { requestAnimationFrame(() => map!.resize()); return; }
  map = new maplibregl.Map({ container: 'map', style: 'https://tiles.openfreemap.org/styles/dark', center: [15.31, -4.34], zoom: 12.2, attributionControl: { compact: true }, pitchWithRotate: false });
  map.on('style.load', () => {
    const m = map!;
    // Make the base map calmer so the traffic colours stand out.
    for (const l of m.getStyle().layers ?? []) if (l.type === 'line' && (l as { source?: string }).source === 'openmaptiles' && /road|highway|transportation/.test(l.id)) m.setPaintProperty(l.id, 'line-opacity', 0.35);
    const filter: maplibregl.FilterSpecification = ['all', ['match', ['get', 'class'], demoColouredClasses, true, false], ['!=', ['get', 'brunnel'], 'tunnel']];
    const w = (k: number): maplibregl.ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 10, 1.2 * k, 13, 2.6 * k, 16, 8 * k, 19, 22 * k];
    const vis = stats?.demoTraffic ? 'visible' : 'none';
    m.addLayer({ id: 'kf-glow', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': demoLevelExpression(LV_COL), 'line-opacity': 0.18, 'line-width': w(3), 'line-blur': 4 } });
    m.addLayer({ id: 'kf-streets', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', filter, layout: { 'line-cap': 'round', 'line-join': 'round', visibility: vis },
      paint: { 'line-color': demoLevelExpression(LV_COL), 'line-opacity': 0.6, 'line-width': w(1) } });
    m.addSource('traffic', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    // Measured traffic sits above the demonstration colours: a dark edge hides the demo line under it, Google is dashed,
    // and members' trips are drawn last so they win where both exist.
    const lvCol: maplibregl.ExpressionSpecification = ['match', ['get', 'level'], 'fluide', LV_COL.fluide, 'modere', LV_COL.modere, 'bouchon', LV_COL.bouchon, LV_COL.bloque];
    m.addLayer({ id: 'traffic-case', type: 'line', source: 'traffic', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#0b1622', 'line-width': w(2.4) } });
    m.addLayer({ id: 'traffic-google', type: 'line', source: 'traffic', filter: ['==', ['get', 'source'], 'google'], layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': lvCol, 'line-width': w(1.4), 'line-dasharray': [2, 0.8] } });
    m.addLayer({ id: 'traffic-live', type: 'line', source: 'traffic', filter: ['!=', ['get', 'source'], 'google'], layout: { 'line-cap': 'round' },
      paint: { 'line-color': lvCol, 'line-width': w(1.4) } });
    m.addSource('routes', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'alts', type: 'line', source: 'routes', filter: ['==', ['get', 'main'], false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#64748b', 'line-width': w(2.2), 'line-opacity': 0.85 } });
    m.addLayer({ id: 'route-case', type: 'line', source: 'routes', filter: ['==', ['get', 'main'], true], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#facc15', 'line-width': w(3.6) } });
    m.addSource('spans', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    m.addLayer({ id: 'route', type: 'line', source: 'spans', layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['match', ['get', 'level'], 'fluide', LV_COL.fluide, 'modere', LV_COL.modere, 'bouchon', LV_COL.bouchon, 'bloque', LV_COL.bloque, '#38bdf8'], 'line-width': w(2.2) } });
    applyForecast(); applyDemo(); void loadIncidents(); void loadTraffic();
    cars?.addLayers();
  });
  cars = mapCars(map, { layers: () => ['traffic-live', 'traffic-google', 'kf-streets'] });
  map.on('moveend', () => { void loadIncidents(); void loadTraffic(); });
  // While the map is moved by hand the chips step aside and an open route sheet slims to a bar.
  let panTimer = 0;
  map.on('dragstart', () => {
    clearTimeout(panTimer); $('#s-map').classList.add('panning');
    if (!$('#routeSheet').hidden && routes.length && sheetSize() !== 'peek') setSheet('peek');
  });
  map.on('dragend', () => { clearTimeout(panTimer); panTimer = window.setTimeout(() => $('#s-map').classList.remove('panning'), 1200); });
  map.on('click', 'alts', e => { const i = Number(e.features?.[0]?.properties?.i); if (Number.isFinite(i)) pickRoute(i); });
  if (location.search.includes('debug')) (window as unknown as { kfMap: MLMap }).kfMap = map;
  locate(false);
}
function applyForecast() {
  if (!map?.getLayer('kf-streets')) return;
  const lv = ['fluide', 'modere', 'bouchon', 'bloque'] as const;
  const to = Object.fromEntries(lv.map(l => [l, LV_COL[forecastLevel(l, new Date(), fcAhead)]])) as Record<Level, string>;
  map.setPaintProperty('kf-streets', 'line-color', demoLevelExpression(to)); map.setPaintProperty('kf-glow', 'line-color', demoLevelExpression(to));
}
function bbox() { const b = map!.getBounds(); return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(n => n.toFixed(5)).join(','); }
async function loadTraffic() {
  if (!map?.getSource('traffic') || map.getZoom() < 11.5) return;
  const b = map.getBounds(); if (b.getEast() - b.getWest() > 0.9) return;
  try { (map.getSource('traffic') as GeoJSONSource).setData(await fetch(`/api/traffic?bbox=${bbox()}`).then(r => r.json())); cars?.refresh(); } catch { /* keep */ }
}
async function loadIncidents() {
  if (!map) return;
  let list: Incident[] = [];
  try { list = (await fetch(`/api/incidents?bbox=${bbox()}`).then(r => r.json()) as { incidents: Incident[] }).incidents; } catch { return; }
  const keep = new Set(list.map(i => i.id));
  for (const [id, mk] of incMarkers) if (!keep.has(id)) { mk.remove(); incMarkers.delete(id); }
  for (const i of list) {
    if (incMarkers.has(i.id)) continue;
    const el = document.createElement('div'); el.className = 'inc-pin'; el.style.background = KIND_ICO[i.kind]?.[1] ?? '#333'; el.textContent = KIND_ICO[i.kind]?.[0] ?? '⚠️';
    const pop = new maplibregl.Popup({ offset: 20, closeButton: false }).setHTML(`${svImg(i.lat, i.lng)}<b>${t(`inc.${i.kind}` as Key)}</b><div class="small muted">${ago(i.createdAt)}${i.confirms ? ' · ' + t('confirms', { n: i.confirms }) : ''}</div>
      <div style="display:flex;gap:6px;margin-top:8px"><button class="chip" data-still="${i.id}">👍 ${t('still')}</button><button class="chip" data-gone="${i.id}">✋ ${t('gone')}</button></div>`);
    const vote = async (still: boolean) => {
      await fetch(`/api/incidents/${i.id}/vote`, { method: 'POST', headers: { 'content-type': 'application/json', ...(await backend.auth()) }, body: JSON.stringify({ still, gps: gps() }) }).catch(() => {});
      pop.remove(); toast(t('vote.thanks')); void loadIncidents();
    };
    pop.on('open', () => {
      const a = document.querySelector<HTMLElement>(`[data-still="${i.id}"]`), b = document.querySelector<HTMLElement>(`[data-gone="${i.id}"]`);
      if (a) a.onclick = () => void vote(true); if (b) b.onclick = () => void vote(false);
    });
    incMarkers.set(i.id, new maplibregl.Marker({ element: el }).setLngLat([i.lng, i.lat]).setPopup(pop).addTo(map));
  }
}
function locate(fly: boolean) {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => {
    const pos: [number, number] = [p.coords.longitude, p.coords.latitude];
    myPos = pos; myAcc = p.coords.accuracy; myAt = Date.now();
    if (!map) return;
    if (!meMarker) { const el = document.createElement('div'); el.className = 'me-pin'; meMarker = new maplibregl.Marker({ element: el }); }
    meMarker.setLngLat(pos).addTo(map);
    if (fly && inKin(pos)) map.flyTo({ center: pos, zoom: 15 });
  }, () => { if (fly) toast(getLang() === 'fr' ? 'Position introuvable : autorisez la localisation.' : 'Esika ozali emonani te.'); }, { enableHighAccuracy: true, timeout: 8000 });
}
$('#locate').onclick = () => locate(true);

function renderModes() {
  const fc: Array<[number, Key]> = [[0, 'fc.now'], [30, 'fc.30'], [60, 'fc.60']];
  $('#modes').innerHTML = (['car', 'moto', 'foot'] as const).map(m => `<button class="chip" data-mode="${m}" aria-pressed="${m === travel}">${m === 'car' ? '🚗' : m === 'moto' ? '🏍️' : '🚶'} ${t(`mode.${m}` as Key)}</button>`).join('')
    + `<span class="sep"></span>` + fc.map(([n, k]) => `<button class="chip" data-fc="${n}" aria-pressed="${n === fcAhead}">${t(k)}</button>`).join('');
  for (const b of $('#modes').querySelectorAll<HTMLElement>('[data-mode]')) b.onclick = () => { travel = b.dataset.mode as typeof travel; renderModes(); if (lastDest) routeTo(lastDest.pos, lastDest.name); };
  for (const b of $('#modes').querySelectorAll<HTMLElement>('[data-fc]')) b.onclick = () => { fcAhead = Number(b.dataset.fc); renderModes(); applyForecast(); };
  // With a route open the options fold into one small button in the route sheet.
  $('#rOpts').textContent = `${travel === 'car' ? '🚗' : travel === 'moto' ? '🏍️' : '🚶'} ${t((fc.find(([n]) => n === fcAhead) ?? fc[0])[1])} ▾`;
  $('#rOpts').setAttribute('aria-pressed', String($('#s-map').classList.contains('opts')));
}
function renderLegend() {
  $('#legend').style.bottom = '34px';
  $('#legend').innerHTML = `<div class="lrow">${(['fluide', 'modere', 'bouchon', 'bloque'] as const).map(l => `<span><i style="background:${LV_COL[l]}"></i>${t(`lvl.${l}` as Key)}</span>`).join('')}</div>`
    + `<div class="lrow lsrc"><span><i class="s-mem"></i>${t('leg.members')}</span><span><i class="s-g"></i>${t('leg.google')}</span>${stats?.demoTraffic ? `<span><i class="s-demo"></i>${t('leg.demo')}</span>` : ''}</div>`;
  $('#locate').style.bottom = '84px';
}

// Search: landmarks first, then streets from the geocoder.
let searchTimer = 0;
$<HTMLInputElement>('#q').addEventListener('input', () => {
  const q = $<HTMLInputElement>('#q').value.trim(); $('#qClear').hidden = !q;
  clearTimeout(searchTimer); searchTimer = window.setTimeout(() => void suggest(q, false), 450);
});
// Street search goes to OpenStreetMap's geocoder, which asks for searches on submit only, never while typing.
$<HTMLInputElement>('#q').addEventListener('keydown', e => { if (e.key === 'Enter') void suggest($<HTMLInputElement>('#q').value.trim(), true); });
$<HTMLInputElement>('#q').addEventListener('focus', () => void suggest($<HTMLInputElement>('#q').value.trim(), false));
$('#qClear').onclick = () => { $<HTMLInputElement>('#q').value = ''; $('#qClear').hidden = true; $('#sugg').hidden = true; };
async function suggest(q: string, streets: boolean) {
  const items: Array<{ name: string; sub: string; pos: [number, number] }> = [];
  try { for (const p of (await fetch(`/api/places?q=${encodeURIComponent(q)}`).then(r => r.json())).places) items.push({ name: p.name, sub: '📍 Kinshasa', pos: [p.lng, p.lat] }); } catch { /* none */ }
  if (streets && q.length >= 3) try {
    const r = await fetch(`/api/streets?q=${encodeURIComponent(q)}`); if (r.ok) for (const s of (await r.json()).streets ?? []) {
      const g = s.geometry; const c = g?.type === 'LineString' ? g.coordinates[Math.floor(g.coordinates.length / 2)] : g?.type === 'MultiLineString' ? g.coordinates[0][0] : null;
      if (c) items.push({ name: s.name, sub: `🛣️ ${s.commune ?? 'Kinshasa'}`, pos: [c[0], c[1]] });
    }
  } catch { /* street search not set up */ }
  // Google address search: on Enter, or when the typed words match no known place.
  if (extrasOn && q.length >= 4 && (streets || !items.length)) try {
    for (const g of (await fetch(`/api/geocode?q=${encodeURIComponent(q)}`).then(r => r.json())).results ?? []) items.push({ name: g.name, sub: `🏠 ${t('addr')}`, pos: [g.lng, g.lat] });
  } catch { /* none */ }
  if (q !== $<HTMLInputElement>('#q').value.trim() && !streets) return;
  const box = $('#sugg');
  const chkRow = q.length >= 3 ? `<button data-chkq><span class="ico" style="width:32px;height:32px;background:var(--yel);font-size:15px">🔎</span><span><div style="font-weight:700">${esc(t('chk.row', { q }))}</div><div class="small muted">${esc(t('chk.sub'))}</div></span></button>` : '';
  box.innerHTML = chkRow + items.slice(0, 10).map((it, i) => `<button data-i="${i}"><span class="ico" style="width:32px;height:32px;background:var(--panel2);font-size:15px">${it.sub.slice(0, 2)}</span><span><div style="font-weight:600">${esc(it.name)}</div><div class="small muted">${esc(it.sub.slice(2).trim())}</div></span></button>`).join('');
  box.hidden = !items.length && !chkRow;
  const cr = box.querySelector<HTMLElement>('[data-chkq]'); if (cr) cr.onclick = () => { box.hidden = true; $<HTMLInputElement>('#q').blur(); chk.open(q); };
  for (const b of box.querySelectorAll<HTMLElement>('button[data-i]')) b.onclick = () => { const it = items[Number(b.dataset.i)]; box.hidden = true; $<HTMLInputElement>('#q').value = it.name; $<HTMLInputElement>('#q').blur(); routeTo(it.pos, it.name); };
}

// ───────── Google extras: street photos, places nearby, weather and air ─────────
/** A Street View photo of a spot, when Google has one; the image removes itself where there is none. */
function svImg(lat: number, lng: number) {
  return svOn ? `<img class="svph" src="/api/streetview.jpg?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}" alt="" loading="lazy" onerror="this.remove()">` : '';
}
function showPhoto(lat: number, lng: number) {
  const z = document.createElement('div'); z.className = 'zoom';
  const img = new Image(); img.alt = t('photo'); img.src = `/api/streetview.jpg?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`;
  img.onerror = () => { z.remove(); toast(t('photo.none')); };
  z.append(img); z.onclick = () => z.remove(); document.body.append(z);
}
let extrasOn = false, svOn = false;
async function loadWeather() {
  try {
    const { weather: w, air: a } = await fetch('/api/weather').then(r => r.json()) as { weather: { tempC: number | null; feelsC: number | null; text: string | null; icon: string | null; rainChance: number | null } | null; air: { aqi: number | null; category: string | null; color: string | null } | null };
    if (!w) { $('#wx').hidden = true; return; }
    const tmp = w.tempC != null ? `${Math.round(w.tempC)}°` : '–';
    const sub = [w.feelsC != null ? t('wx.feels', { n: Math.round(w.feelsC) }) : '', w.rainChance != null ? t('wx.rain', { n: w.rainChance }) : ''].filter(Boolean).join(' · ');
    $('#wx').innerHTML = `${w.icon ? `<img class="wi" src="${esc(w.icon)}.svg" alt="">` : ''}<span class="tmp">${tmp}</span><span class="grow"><div class="d">Kinshasa · ${esc(w.text ?? '')}</div><div class="s">${esc(sub)}</div></span>`
      + (a?.aqi != null ? `<span class="aq"><b style="background:${esc(a.color ?? '#94a3b8')}">${a.aqi}</b>${esc(t('wx.air'))}<br>${esc((a.category ?? '').split(' ')[0])}</span>` : '');
    $('#wx').hidden = false;
  } catch { /* keep the last card */ }
}
const NEAR_KINDS = ['fuel', 'hospital', 'pharmacy', 'market', 'bank'] as const;
const NEAR_ICO: Record<string, string> = { fuel: '⛽', hospital: '🏥', pharmacy: '💊', market: '🛒', bank: '🏦' };
let nearKind: string | null = null, nearMarkers: maplibregl.Marker[] = [];
function renderNear() {
  $('#near').hidden = !extrasOn;
  $('#near').innerHTML = NEAR_KINDS.map(k => `<button class="chip" data-near="${k}" aria-pressed="${k === nearKind}">${t(`near.${k}` as Key)}</button>`).join('');
  for (const b of $('#near').querySelectorAll<HTMLElement>('[data-near]')) b.onclick = () => void showNear(b.dataset.near === nearKind ? null : b.dataset.near!);
}
async function showNear(kind: string | null) {
  nearKind = kind; renderNear();
  for (const m of nearMarkers) m.remove(); nearMarkers = [];
  if (!kind || !map) return;
  const c = lastDest ? { lng: lastDest.pos[0], lat: lastDest.pos[1] } : map.getCenter();
  let j: { places: Array<{ id: string; name: string; lat: number; lng: number; address: string | null }>; available: boolean };
  try { j = await fetch(`/api/nearby?kind=${kind}&lat=${c.lat.toFixed(4)}&lng=${c.lng.toFixed(4)}`).then(r => r.json()); } catch { return; }
  if (nearKind !== kind) return;
  if (!j.available) { toast(t('near.busy')); return; }
  if (!j.places.length) { toast(t('near.none')); return; }
  const b = new maplibregl.LngLatBounds();
  for (const p of j.places) {
    const el = document.createElement('div'); el.className = 'np-pin'; el.textContent = NEAR_ICO[kind];
    const pop = new maplibregl.Popup({ offset: 18, closeButton: false, maxWidth: '250px' }).setHTML(`${svImg(p.lat, p.lng)}<b>${esc(p.name)}</b>${p.address ? `<div class="small muted">${esc(p.address)}</div>` : ''}
      <div style="display:flex;gap:6px;margin-top:8px"><button class="chip" data-npchk="${p.id}">🔎 ${t('chk.title')}</button><button class="chip" data-npgo="${p.id}">${t('go.there')} ›</button></div>`);
    pop.on('open', () => {
      const g = document.querySelector<HTMLElement>(`[data-npgo="${p.id}"]`); if (g) g.onclick = () => { pop.remove(); void routeTo([p.lng, p.lat], p.name); };
      const c = document.querySelector<HTMLElement>(`[data-npchk="${p.id}"]`); if (c) c.onclick = () => { pop.remove(); void chk.at(p.lat, p.lng, p.name); };
    });
    nearMarkers.push(new maplibregl.Marker({ element: el }).setLngLat([p.lng, p.lat]).setPopup(pop).addTo(map)); b.extend([p.lng, p.lat]);
  }
  if (!lastDest) map.fitBounds(b, { padding: { top: 190, bottom: 120, left: 40, right: 40 }, maxZoom: 15, duration: 700 });
}

// Routes with traffic.
let routes: ServedRoute[] = [], picked = 0, lastDest: { pos: [number, number]; name: string } | null = null;
let lastFrom: { pos: [number, number]; gps: boolean } | null = null;
/** "Conduire en 3D": hand the chosen route (and its alternatives) to the 3D page, which starts the drive on it at once. */
$('#r3d').addEventListener('click', () => {
  if (!lastDest || !routes[picked]) return;
  try {
    sessionStorage.setItem('kf-trip', JSON.stringify({ v: 1, at: Date.now(), dest: { name: lastDest.name, lng: lastDest.pos[0], lat: lastDest.pos[1] }, mode: travel,
      from: lastFrom?.pos ?? routes[picked].coords[0], fromGps: !!lastFrom?.gps, route: routes[picked], routes }));
  } catch { /* storage full or blocked: the 3D page opens as usual */ }
});
function along(coords: Array<[number, number]>) {
  const d = [0]; for (let i = 1; i < coords.length; i++) {
    const [x1, y1] = coords[i - 1], [x2, y2] = coords[i], k = Math.cos((y1 * Math.PI) / 180);
    d.push(d[i - 1] + Math.hypot((x2 - x1) * k, y2 - y1) * 111_320);
  } return d;
}
function slice(coords: Array<[number, number]>, d: number[], from: number, to: number) {
  const out: Array<[number, number]> = [];
  for (let i = 0; i < coords.length; i++) if (d[i] >= from && d[i] <= to) out.push(coords[i]);
  return out.length >= 2 ? out : null;
}
async function routeTo(dest: [number, number], name: string) {
  lastDest = { pos: dest, name };
  if (!map) openMap();
  const fromGps = !!(myPos && inKin(myPos)), from = fromGps ? myPos! : GOMBE;
  lastFrom = { pos: from, gps: fromGps };
  $('#s-map').classList.add('routing'); setSheet('half');
  $('#routeSheet').hidden = false; $('#rTitle').textContent = name; $('#rSum').textContent = ''; $('#rList').innerHTML = `<p class="muted">${t('loading')}</p>`;
  try {
    const r = await fetch(`/api/route?from=${from[1]},${from[0]}&to=${dest[1]},${dest[0]}&mode=${travel}`, { headers: await backend.auth() });
    if (r.status === 402) { $('#routeSheet').hidden = true; void wallet.empty(); return; }
    if (r.status === 401) { $('#routeSheet').hidden = true; askSignin(); return; }
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json(); routes = j.routes as ServedRoute[];
    if (typeof j.balance === 'number') setBalance(j.balance);
  } catch { $('#rList').innerHTML = `<p class="muted">${t('err.route')}</p>`; return; }
  const draw = () => {
    if (!map!.getSource('routes')) { map!.once('style.load', draw); return; }
    pickRoute(0);
    requestAnimationFrame(fitRoute);
  };
  draw();
}
/** Where the chosen route's traffic comes from: members' trips, their street reports, and Google when it is set up. */
function sourcesLine(r: ServedRoute) {
  const s = r.sources; if (!s) return '';
  const total = Math.max(1, r.distanceM), pct = (m: number) => Math.round(m / total * 100);
  const parts: string[] = [];
  if (s.live) parts.push(`<span><i style="background:#38bdf8"></i>${t('src.live')} ${pct(s.live)} %</span>`);
  if (s.usual) parts.push(`<span><i style="background:#a78bfa"></i>${t('src.usual')} ${pct(s.usual)} %</span>`);
  if (s.google) parts.push(`<span><i style="background:#94a3b8"></i>${t('src.google')} ${pct(s.google)} %</span>`);
  if (s.sample) parts.push(`<span><i style="background:#475569"></i>${t('src.sample')} ${pct(s.sample)} %</span>`);
  if (s.reports) parts.push(`<span><i style="background:#f59e0b"></i>${t('src.reports', { n: s.reports })}</span>`);
  return `<div class="srcs small muted">${parts.length ? `<b>${t('src.title')} :</b> ${parts.join('')}` : t('src.none')}</div>`;
}
function pickRoute(i: number) {
  picked = i;
  (map!.getSource('routes') as GeoJSONSource).setData({ type: 'FeatureCollection', features: routes.map((r, k) => ({ type: 'Feature', properties: { main: k === i, i: k }, geometry: { type: 'LineString', coordinates: r.coords } })) });
  const r = routes[i], d = along(r.coords);
  const feats: GeoJSON.Feature[] = [{ type: 'Feature', properties: { level: 'none' }, geometry: { type: 'LineString', coordinates: r.coords } }];
  for (const s of r.spans) { const c = slice(r.coords, d, s.fromM, s.toM); if (c) feats.push({ type: 'Feature', properties: { level: s.level }, geometry: { type: 'LineString', coordinates: c } }); }
  (map!.getSource('spans') as GeoJSONSource).setData({ type: 'FeatureCollection', features: feats });
  $('#rList').innerHTML = routes.map((x, k) => {
    const min = Math.round(x.trafficDurationS / 60), delay = Math.max(0, Math.round((x.trafficDurationS - x.durationS) / 60));
    const bar = x.spans.map(s => `<i style="flex:${Math.max(1, s.toM - s.fromM)};background:${LV_COL[s.level]}"></i>`).join('') || `<i style="flex:1;background:${LV_COL.fluide}"></i>`;
    return `<button class="rt" data-r="${k}" aria-pressed="${k === i}"><div class="m">${min}<small>${t('min')}</small></div>
      <div style="flex:1"><div style="display:flex;gap:6px;align-items:center"><b>${(x.distanceM / 1000).toFixed(1)} km</b>${k === 0 ? `<span class="badge">${t('fastest')}</span>` : ''}</div>
      <div class="small muted">${delay ? t('delay', { n: delay }) : t('nodelay')}</div><div class="spans">${bar}</div></div></button>`;
  }).join('');
  $('#rList').insertAdjacentHTML('beforeend', sourcesLine(r));
  const mins = Math.round(r.trafficDurationS / 60), late = Math.max(0, Math.round((r.trafficDurationS - r.durationS) / 60));
  $('#rSum').textContent = `${mins} ${t('min')} · ${(r.distanceM / 1000).toFixed(1)} km · ${late ? t('delay', { n: late }) : t('nodelay')}`;
  renderMore();
  for (const b of $('#rList').querySelectorAll<HTMLElement>('[data-r]')) b.onclick = () => pickRoute(Number(b.dataset.r));
  $<HTMLAnchorElement>('#r3d').href = '/index.html?trip=1';
  if (lastDest) {
    const ph = $<HTMLImageElement>('#rPhoto'), src = `/api/streetview.jpg?lat=${lastDest.pos[1].toFixed(5)}&lng=${lastDest.pos[0].toFixed(5)}`;
    if (!svOn) ph.hidden = true;
    else if (ph.dataset.src !== src) { ph.hidden = true; ph.dataset.src = src; ph.onload = () => { ph.hidden = false; }; ph.onerror = () => { ph.hidden = true; }; ph.src = src; }
  }
}
// ───────── The route sheet: a slim bar, the chosen route, or everything; drag or tap to change ─────────
type SheetSize = 'peek' | 'half' | 'full';
const sheetSize = () => ($('#routeSheet').dataset.state ?? 'half') as SheetSize;
function setSheet(s: SheetSize) { $('#routeSheet').dataset.state = s; renderMore(); }
function renderMore() {
  const s = sheetSize(), others = routes.length - 1;
  $('#rMore').hidden = s === 'peek' || !routes.length;
  $('#rMore').textContent = s === 'full' ? t('r.less') : others > 0 ? t('r.more', { n: others }) : t('r.src');
}
/** The whole route in the space the search bar and the sheet leave free. */
function fitRoute() {
  if (!map || !routes[picked]) return;
  const b = new maplibregl.LngLatBounds(); for (const c of routes[picked].coords) b.extend(c);
  const sheet = $('#routeSheet').hidden ? 0 : $('#routeSheet').offsetHeight;
  map.fitBounds(b, { padding: { top: 80, bottom: Math.min(innerHeight * 0.6, sheet + 24), left: 36, right: 36 }, duration: 800 });
}
$('#rMore').onclick = () => { setSheet(sheetSize() === 'full' ? 'half' : 'full'); if (sheetSize() === 'half') requestAnimationFrame(fitRoute); };
$('#rOpts').onclick = e => { e.stopPropagation(); $('#s-map').classList.toggle('opts'); renderModes(); };
{
  let y0: number | null = null;
  const down = (e: PointerEvent) => { if ((e.target as HTMLElement).closest('button')) return; y0 = e.clientY; };
  const up = (e: PointerEvent) => {
    if (y0 == null) return; const dy = e.clientY - y0; y0 = null;
    const s = sheetSize(), order: SheetSize[] = ['peek', 'half', 'full'], i = order.indexOf(s);
    if (Math.abs(dy) < 10) setSheet(s === 'half' ? 'full' : 'half');           // a tap: open more, or back to the chosen route
    else setSheet(order[Math.max(0, Math.min(2, i + (dy < 0 ? 1 : -1)))]);
    if (sheetSize() !== 'full') requestAnimationFrame(fitRoute);
  };
  for (const id of ['#rGrab', '#rHead']) { $(id).addEventListener('pointerdown', down); }
  addEventListener('pointerup', up); addEventListener('pointercancel', () => { y0 = null; });
}
$('#rClear').onclick = () => {
  $('#s-map').classList.remove('routing', 'opts'); renderModes();
  $('#routeSheet').hidden = true; routes = []; lastDest = null; $<HTMLInputElement>('#q').value = '';
  for (const s of ['routes', 'spans']) (map?.getSource(s) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: [] });
};

// ───────── Reports ─────────
function renderKinds() {
  $('#kinds').innerHTML = KINDS.map(k => `<button data-k="${k}"><span class="ico" style="background:${KIND_ICO[k][1]}">${KIND_ICO[k][0]}</span>${t(`inc.${k}` as Key)}</button>`).join('');
  for (const b of $('#kinds').querySelectorAll<HTMLElement>('[data-k]')) b.onclick = () => void sendReport(b.dataset.k!);
}
$('#repTab').onclick = () => { $('#rep').hidden = false; locate(false); };
$('#rep').addEventListener('click', e => { if (e.target === $('#rep')) $('#rep').hidden = true; });
/** The phone's own position, sent with reports and votes so rewards go to people who are really there. */
function gps() { return myPos && Date.now() - myAt < 10 * 60_000 ? { lat: myPos[1], lng: myPos[0], acc: Math.round(myAcc) } : null; }
async function sendReport(kind: string) {
  const at = myPos && inKin(myPos) ? myPos : map ? (map.getCenter().toArray() as [number, number]) : GOMBE;
  $('#rep').hidden = true;
  try {
    const r = await fetch('/api/incidents', { method: 'POST', headers: { 'content-type': 'application/json', ...(await backend.auth()) }, body: JSON.stringify({ kind, lat: at[1], lng: at[0], gps: gps() }) });
    if (!r.ok) throw new Error();
    const j = await r.json(); if (typeof j.balance === 'number') setBalance(j.balance);
    // Tokens are paid once another member at the spot confirms the report.
    const why: Record<string, Key> = { pending: 'rep.pending', 'confirmed-other': 'rep.merged', 'not-at-spot': 'rep.far', limit: 'rep.limit' };
    toast(why[j.reward] ? t(why[j.reward], { n: j.pending ?? 0 }) : t('rep.sent')); void loadStats(); if (map) { void loadIncidents(); map.flyTo({ center: at, zoom: Math.max(map.getZoom(), 14) }); }
  } catch { toast(t('rep.fail')); }
}

// ───────── Chat ─────────
let room: string = 'kinshasa', stopRoom: (() => void) | null = null;
function renderRooms() {
  $('#rooms').innerHTML = ROOMS.map(r => `<button class="chip" data-room="${r}" aria-pressed="${r === room}"># ${t(`room.${r}` as Key)}</button>`).join('');
  for (const b of $('#rooms').querySelectorAll<HTMLElement>('[data-room]')) b.onclick = () => openRoom(b.dataset.room!);
}
function openRoom(r: string) {
  room = r; renderRooms(); soc.inRoom(r); stopRoom?.(); $('#msgs').innerHTML = `<p class="muted small" style="text-align:center">${t('loading')}</p>`;
  stopRoom = backend.watchRoom(r, renderMsgs);
}
function mediaHtml(m: ChatMessage): string {
  const md = m.media, id = md && /^[A-Za-z0-9_-]{8,20}$/.test(md.id) ? md.id : null;
  if (id && md!.kind === 'image') return `<img class="pic" src="/api/media/${id}" loading="lazy" alt="${esc(t('chat.photo'))}">`;
  if (id && md!.kind === 'voice') return `<audio controls preload="none" src="/api/media/${id}"></audio><div class="dur">🎤 ${fmtDur(md!.durS ?? 0)}</div>`;
  return `<div class="x">${esc(m.text)}</div>`;
}
const fmtDur = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
$('#msgs').addEventListener('click', e => {
  const img = (e.target as HTMLElement).closest<HTMLImageElement>('img.pic'); if (!img) return;
  const z = document.createElement('div'); z.className = 'zoom'; z.innerHTML = `<img src="${img.src}" alt="">`; z.onclick = () => z.remove(); document.body.append(z);
});
/** Members a person has blocked and messages they reported: hidden on this phone (App Store guideline 1.2). */
const hidden = { get users(): string[] { try { return JSON.parse(localStorage.getItem('kf-blocked') ?? '[]'); } catch { return []; } },
  get msgs(): string[] { try { return JSON.parse(localStorage.getItem('kf-reported') ?? '[]'); } catch { return []; } },
  add(key: 'kf-blocked' | 'kf-reported', v: string) { const l = key === 'kf-blocked' ? this.users : this.msgs; if (!l.includes(v)) localStorage.setItem(key, JSON.stringify([...l, v].slice(-500))); } };
let lastMsgs: ChatMessage[] = [];
function msgMenu(m: ChatMessage, at: HTMLElement) {
  document.getElementById('msgMenu')?.remove();
  const el = document.createElement('div'); el.id = 'msgMenu'; el.className = 'msgmenu';
  el.innerHTML = `<button data-a="report">🚩 ${esc(t('chat.report'))}</button><button data-a="block">🚫 ${esc(t('chat.block', { n: m.name }))}</button><button data-a="x">${esc(t('chat.cancel'))}</button>`;
  at.after(el);
  el.onclick = async e => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset.a; if (!a) return;
    el.remove(); if (a === 'x') return;
    if (!user) { toast(t('chat.signin')); return; }
    if (a === 'block') { hidden.add('kf-blocked', m.userId); toast(t('chat.blocked')); renderMsgs(lastMsgs); return; }
    hidden.add('kf-reported', m.id); renderMsgs(lastMsgs);
    try {
      const r = await fetch('/api/chat/report', { method: 'POST', headers: { 'content-type': 'application/json', ...(await backend.auth()) }, body: JSON.stringify({ room, messageId: m.id, userId: m.userId, name: m.name, text: m.text, reason: 'member' }) });
      toast(t(r.ok ? 'chat.reported' : 'auth.err.other'));
    } catch { toast(t('auth.err.other')); }
  };
}
$('#msgs').addEventListener('click', e => {
  const b = (e.target as HTMLElement).closest<HTMLElement>('[data-more]'); if (!b) return;
  const m = lastMsgs.find(x => x.id === b.dataset.more); if (m) msgMenu(m, b.closest('.msgrow') as HTMLElement);
});
function renderMsgs(all: ChatMessage[]) {
  lastMsgs = all;
  const bu = hidden.users, bm = hidden.msgs;
  const msgs = all.filter(m => !bu.includes(m.userId) && !bm.includes(m.id));
  const box = $('#msgs'), atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  box.innerHTML = msgs.map(m => {
    const mine = user && m.userId === user.id;
    const time = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Kinshasa' }).format(new Date(m.createdAt));
    return `<div class="msgrow${mine ? ' mine' : ''}">${soc.avatar(m.sample ? null : uidOf(m.userId), initials(m.name))}<div class="msg${mine ? ' mine' : ''}"><div class="n">${esc(m.name)}<em>${time}</em>${m.sample ? `<span class="tag">${t('chat.sample')}</span>` : ''}${!mine && !m.sample ? `<button class="more" data-more="${esc(m.id)}" aria-label="${esc(t('chat.more'))}">⋯</button>` : ''}</div>${mediaHtml(m)}</div></div>`;
  }).join('') || `<p class="muted small" style="text-align:center">💬</p>`;
  if (atEnd || msgs.at(-1)?.userId === user?.id) box.scrollTop = box.scrollHeight;
}
$('#compose').addEventListener('submit', async e => {
  e.preventDefault();
  const inp = $<HTMLInputElement>('#msgIn'), text = inp.value.trim(); if (!text) return;
  if (!user) { toast(t('chat.signin')); return; }
  inp.value = '';
  try { await backend.send(room, user, text); } catch { inp.value = text; toast(t('auth.err.other')); }
});
// Pictures and voice notes: the file goes to the server first, then a message that points to it.
async function sendMedia(kind: 'image' | 'voice', data: string, durS: number | null) {
  if (!user) { toast(t('chat.signin')); return; }
  toast(t('chat.sending'));
  const r = await fetch('/api/media', { method: 'POST', headers: { 'content-type': 'application/json', ...(await backend.auth()) }, body: JSON.stringify({ kind, data, durS }) });
  if (!r.ok) { const e = await r.json().catch(() => ({})) as { error?: string }; toast(t(e.error === 'too_big' || e.error === 'too_long' ? 'chat.big' : e.error === 'too_many' ? 'chat.many' : e.error === 'signin' ? 'chat.signin' : 'auth.err.other')); return; }
  const { media } = await r.json() as { media: MediaRef };
  const label = kind === 'image' ? `📷 ${t('chat.photo')}` : `🎤 ${t('chat.voice')} (${fmtDur(durS ?? 0)})`;
  try { await backend.send(room, user, label, media); } catch { toast(t('auth.err.other')); }
}
/** Shrink a picture on the phone before it is sent: longest side 1280 px, JPEG. */
async function shrinkPhoto(f: File): Promise<string> {
  const bmp = await createImageBitmap(f).catch(() => null);
  const src: CanvasImageSource & { width: number; height: number } = bmp ?? await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = URL.createObjectURL(f); });
  for (const [max, q] of [[1280, .72], [1024, .65], [800, .6]] as const) {
    const k = Math.min(1, max / Math.max(src.width, src.height)), c = document.createElement('canvas');
    c.width = Math.round(src.width * k); c.height = Math.round(src.height * k);
    c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length * .75 < 420_000 || max === 800) return url;
  }
  throw new Error('unreachable');
}
$('#photoBtn').onclick = () => { if (!user) { toast(t('chat.signin')); return; } $<HTMLInputElement>('#photoIn').click(); };
$<HTMLInputElement>('#photoIn').onchange = async e => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0]; inp.value = ''; if (!f) return;
  try { await sendMedia('image', await shrinkPhoto(f), null); } catch { toast(t('auth.err.other')); }
};
let rec: { mr: MediaRecorder; chunks: Blob[]; start: number; timer: number; stop: number; cancel: boolean } | null = null;
const VOICE_MAX = 60;
function endRec(cancel: boolean) { if (!rec) return; rec.cancel = cancel; clearInterval(rec.timer); clearTimeout(rec.stop); if (rec.mr.state !== 'inactive') rec.mr.stop(); }
$('#micBtn').onclick = async () => {
  if (!user) { toast(t('chat.signin')); return; }
  if (rec) { endRec(false); return; }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast(t('chat.nomic')); return; }
  let stream: MediaStream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); } catch { toast(t('chat.mic')); return; }
  const type = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'].find(x => MediaRecorder.isTypeSupported?.(x));
  const mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 32_000 });
  const r = rec = { mr, chunks: [] as Blob[], start: Date.now(), timer: 0, stop: 0, cancel: false };
  mr.ondataavailable = ev => { if (ev.data.size) r.chunks.push(ev.data); };
  mr.onstop = async () => {
    stream.getTracks().forEach(tr => tr.stop()); rec = null; $('#recBar').hidden = true; $('#compose').hidden = false;
    const durS = Math.min(VOICE_MAX, (Date.now() - r.start) / 1000);
    if (r.cancel || durS < 1) return;
    const blob = new Blob(r.chunks, { type: (mr.mimeType || 'audio/webm').split(';')[0] });
    const data = await new Promise<string>(ok => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result).replace(/^data:([^;,]+)(;[^,]*)?;base64,/, 'data:$1;base64,')); fr.readAsDataURL(blob); });
    await sendMedia('voice', data, Math.round(durS)).catch(() => toast(t('auth.err.other')));
  };
  mr.start(1000);
  $('#recHint').textContent = t('chat.rec'); $('#recCancel').textContent = t('chat.cancel'); $('#recTime').textContent = '0:00';
  $('#recBar').hidden = false; $('#compose').hidden = true;
  r.timer = window.setInterval(() => { $('#recTime').textContent = `${fmtDur((Date.now() - r.start) / 1000)} / 1:00`; }, 250);
  r.stop = window.setTimeout(() => endRec(false), VOICE_MAX * 1000);
};
$('#recStop').onclick = () => endRec(false);
$('#recCancel').onclick = () => endRec(true);

$('#shareTraffic').onclick = () => {
  const at = myPos && inKin(myPos) ? myPos : GOMBE;
  const near = stats?.hotspots.slice().sort((a, b) => Math.hypot(a.lng - at[0], a.lat - at[1]) - Math.hypot(b.lng - at[0], b.lat - at[1]))[0];
  if (!near) return;
  $<HTMLInputElement>('#msgIn').value = `🚦 ${near.name} : ${t(`lvl.${near.level}` as Key)}`; $<HTMLInputElement>('#msgIn').focus();
};

// ───────── Profile ─────────
function renderMe() {
  paintAvatar($('#mAvatar'));
  const pl = soc.photoLabels(), hasPhoto = !!$('#mAvatar').querySelector('img');
  $('#mPhoto').innerHTML = user ? `<button class="chip" data-ph="set">📷 ${hasPhoto ? pl.change : pl.add}</button><button class="chip" data-ph="rm">🗑️ ${pl.rm}</button>` : '';
  const rm = $('#mPhoto').querySelector<HTMLElement>('[data-ph=rm]');
  $('#mAvatar').querySelector('img')?.addEventListener('error', () => { if (rm) rm.hidden = true; });
  for (const b of $('#mPhoto').querySelectorAll<HTMLElement>('[data-ph]')) b.onclick = async () => { if (b.dataset.ph === 'set') await soc.changePhoto(); else await soc.removePhoto(); renderMe(); paintAvatar($('#hAvatar')); };
  $('#mName').textContent = user?.name ?? 'Kinshasa Flow';
  $('#mSub').textContent = user ? `${user.email || user.phone || ''}${user.createdAt ? ' · ' + t('me.since', { d: new Date(user.createdAt).toLocaleDateString('fr-FR') }) : ''}` : t('me.guest');
  $('#mTags').innerHTML = user ? [user.commune && `📍 ${esc(user.commune)}`, `${t(`v.${user.vehicle}` as Key)}`].filter(Boolean).map(x => `<span class="pill">${x}</span>`).join('') : '';
  $('#mJoin').hidden = !!user; $('#mOut').hidden = !user; $('#mWallet').hidden = !user;
  $('#mDel').hidden = !user; $('#mDelInfo').hidden = !user; delArmed = false; $('#mDelTxt').textContent = t('me.del');
  $('#mMode').textContent = backend.kind === 'firebase' ? 'Firebase' : 'serveur démo';
}
$('#mOut').onclick = async () => { await backend.signOut(); user = null; setBalance(null); ai.close(); wallet.close(); localStorage.removeItem('kf-guest'); stopRoom?.(); welcome(); };
/** Account deletion from the profile: a first tap asks to confirm, the second deletes. */
let delArmed = false;
$('#mDel').onclick = async () => {
  if (!user) return;
  if (!delArmed) { delArmed = true; $('#mDelTxt').textContent = t('me.delSure'); return; }
  ($('#mDel') as HTMLButtonElement).disabled = true;
  try {
    await backend.deleteAccount();
    user = null; setBalance(null); ai.close(); wallet.close(); localStorage.removeItem('kf-guest'); stopRoom?.();
    toast(t('me.delDone')); welcome();
  } catch (e) {
    const recent = e instanceof AuthError && e.code === 'recent';
    toast(t(recent ? 'me.delRecent' : 'auth.err.other'));
    if (recent) { user = null; setBalance(null); showAuth(); setAuthMode('in'); }
  } finally { ($('#mDel') as HTMLButtonElement).disabled = false; delArmed = false; $('#mDelTxt').textContent = t('me.del'); }
};
$('#mJoin').onclick = () => { localStorage.removeItem('kf-guest'); showAuth(); setAuthMode('up'); };

// ───────── Start ─────────
(async () => {
  $('#authMark').innerHTML = WORDMARK;
  setLang(getLang());
  backend = await pickBackend();
  $('#googleBox').hidden = !backend.google || IOS_APP;
  if (IOS_APP) { $('#mDash').hidden = true; for (const el of document.querySelectorAll<HTMLElement>('#mWallet .wchip')) el.dataset.t = 'wal.view'; for (const el of document.querySelectorAll<HTMLElement>('#mWallet [data-t="wal.sub"]')) el.dataset.t = 'wal.subIos'; }
  $('#aWay').hidden = !backend.phone; setAuthWay(backend.phone ? 'phone' : 'email');
  try { user = await backend.current(); } catch { user = null; }
  applyText();
  $('#splash').hidden = true;
  if (user || isGuest()) enterApp(); else welcome();
  // Back from OPTGateway's payment page: ?pay=KF-…&session_id=cs_…&status=…
  const back = new URLSearchParams(location.search), payId = back.get('pay');
  if (payId) { history.replaceState(null, '', location.pathname); if (user) void wallet.returned(payId, back.get('session_id') ?? ''); }
  if (location.hash === '#map') go('map');
})();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
