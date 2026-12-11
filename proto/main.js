// Kinshasa Flow 3D — prototype with mock data (schematic map, fictional traffic).
import * as THREE from 'three';

const $ = s => document.querySelector(s);
const DEMO = 7; // the demo drive runs 7x faster than real time

// ───────── Traffic levels ─────────
const LV = {
  fluide:  { c: 0x22c55e, css: '#22c55e', label: 'Fluide',        kmh: 45, h: 10 },
  modere:  { c: 0xf59e0b, css: '#f59e0b', label: 'Ralenti',       kmh: 24, h: 24 },
  bouchon: { c: 0xef4444, css: '#ef4444', label: 'Embouteillage', kmh: 9,  h: 38 },
  bloque:  { c: 0xb91c1c, css: '#dc2626', label: 'Bloqué',        kmh: 3,  h: 46 },
};
const LVL = ['fluide', 'modere', 'bouchon', 'bloque'];

// ───────── Schematic network (metres; x = east, z = south) ─────────
const N = {
  gombe: [-1400, 0], gare: [0, 0], kauka: [900, 0], ech: [1800, 700], pascal: [3200, 1100], ndjili: [4400, 1500],
  pl1: [1900, -250], pl2: [3300, 350], bp1: [0, 1600], bp2: [1800, 1750],
};
const NAME = {
  gombe: 'Rond-point Mandela (Gombe)', gare: 'Gare Centrale', kauka: 'Carrefour Kauka', ech: 'Échangeur de Limete',
  pascal: 'Rond-point Pascal', ndjili: "Aéroport de N'djili", pl1: 'Port public', pl2: 'Kingabwa', bp1: 'Triangle By-Pass', bp2: 'Lemba Super',
};
// Fictional "now" (17:40) and hour-by-hour profile, index into LVL
const STREETS = [
  { id: '30juin', name: 'Boulevard du 30 Juin', path: ['gombe', 'gare', 'kauka'], seg: ['modere', 'modere'],
    usual: 'modere', minNow: 9, minUsual: 8, src: '214 conducteurs, 2 capteurs',
    hours: [0,0,0,0,0,1,2,2,2,1,1,1,1,1,1,1,2,2,2,1,1,0,0,0] },
  { id: 'lumumba', name: 'Boulevard Lumumba', path: ['kauka', 'ech', 'pascal', 'ndjili'], seg: ['modere', 'bouchon', 'modere'],
    usual: 'modere', minNow: 41, minUsual: 26, src: '389 conducteurs, 3 capteurs',
    hours: [0,0,0,0,0,1,2,3,3,2,1,1,1,1,1,2,2,3,3,2,1,1,0,0] },
  { id: 'poids', name: 'Avenue des Poids Lourds', path: ['kauka', 'pl1', 'pl2', 'pascal'], seg: ['fluide', 'fluide', 'modere'],
    usual: 'modere', minNow: 17, minUsual: 19, src: '96 conducteurs',
    hours: [0,0,0,0,0,0,1,2,2,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0] },
  { id: 'bypass', name: 'Avenue By-Pass', path: ['gare', 'bp1', 'bp2', 'ech'], seg: ['bouchon', 'modere', 'modere'],
    usual: 'modere', minNow: 34, minUsual: 22, src: '141 conducteurs, 1 capteur',
    hours: [0,0,0,0,0,1,1,2,2,1,1,1,1,1,1,1,2,2,2,1,1,0,0,0] },
];
const NOW_HOUR = 17;
const INCIDENTS = [
  { id: 'i1', kind: 'Embouteillage', where: 'Bd Lumumba, Échangeur de Limete', detail: '+6 min · mesuré par 38 conducteurs', at: [2500, 900], level: 'bouchon', street: 'lumumba' },
  { id: 'i2', kind: 'Inondation', where: 'Av. By-Pass, près du Triangle', detail: 'Signalée par 6 conducteurs il y a 12 min', at: [0, 1200], level: 'bouchon', street: 'bypass' },
  { id: 'i3', kind: 'Barrage de police', where: 'Bd du 30 Juin, Gare Centrale', detail: 'Signalé par 3 conducteurs il y a 25 min', at: [-150, 0], level: 'modere', street: '30juin' },
  { id: 'i4', kind: 'Accident', where: 'Av. des Poids Lourds, Kingabwa', detail: 'Voie de droite gênée · 4 confirmations', at: [3000, 230], level: 'modere', street: 'poids' },
];

// Edge lookup
const EDGE = new Map();
const ek = (a, b) => a < b ? `${a}|${b}` : `${b}|${a}`;
for (const s of STREETS) for (let i = 0; i < s.path.length - 1; i++) EDGE.set(ek(s.path[i], s.path[i + 1]), { street: s, level: s.seg[i] });

const ROUTES = {
  main: ['gombe', 'gare', 'kauka', 'ech', 'pascal', 'ndjili'],
  alt:  ['gombe', 'gare', 'kauka', 'pl1', 'pl2', 'pascal', 'ndjili'],
};
function buildRoute(nodes) {
  const legs = []; let s = 0;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = N[nodes[i]], b = N[nodes[i + 1]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const e = EDGE.get(ek(nodes[i], nodes[i + 1]));
    legs.push({ from: nodes[i], to: nodes[i + 1], a, b, len, s0: s, level: e.level, street: e.street });
    s += len;
  }
  return { nodes, legs, total: s };
}
function minutesLeft(route, s) {
  let m = 0;
  for (const l of route.legs) {
    const left = Math.max(0, Math.min(l.len, l.s0 + l.len - s));
    m += (left / 1000) / LV[l.level].kmh * 60;
  }
  return m;
}

// ───────── Three.js scene ─────────
const canvas = $('#c'), stage = $('#stage');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
} catch (e) {
  $('#loading').textContent = "Ce téléphone ne peut pas afficher la 3D. L'application passerait en mode léger 2D.";
  throw e;
}
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc6e3);
scene.fog = new THREE.Fog(0x9fc6e3, 900, 3800);
const camera = new THREE.PerspectiveCamera(55, 1, 2, 9000);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a55, 1.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.6); sun.position.set(-800, 1400, 600); scene.add(sun);

// Ground, river
const ground = new THREE.Mesh(new THREE.PlaneGeometry(14000, 9000), new THREE.MeshLambertMaterial({ color: 0xc9b48a }));
ground.rotation.x = -Math.PI / 2; ground.position.set(1500, -0.5, 1000); scene.add(ground);
const river = new THREE.Mesh(new THREE.PlaneGeometry(14000, 3200), new THREE.MeshLambertMaterial({ color: 0x3f87b8 }));
river.rotation.x = -Math.PI / 2; river.position.set(1500, 0, -2050); scene.add(river);

// Deterministic random
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// Road helpers
function strip(a, b, width, color, y, emissive = 0) {
  const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, 0.6, width),
    new THREE.MeshLambertMaterial({ color, emissive: emissive ? color : 0x000000, emissiveIntensity: emissive }));
  m.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
  m.rotation.y = -Math.atan2(dz, dx);
  scene.add(m); return m;
}
// Minor street grid
const minorMat = 0x8d8a83;
for (let x = -1800; x <= 4800; x += 400) strip([x, -380], [x, 2300], 9, minorMat, 0.1);
for (let z = -200; z <= 2300; z += 400) strip([-1800, z], [4800, z], 9, minorMat, 0.1);

// Main streets: asphalt + traffic band
const bands = new Map(); // street id -> meshes
for (const s of STREETS) {
  bands.set(s.id, []);
  for (let i = 0; i < s.path.length - 1; i++) {
    const a = N[s.path[i]], b = N[s.path[i + 1]];
    strip(a, b, 40, 0x2b3340, 0.4);
    const band = strip(a, b, 12, LV[s.seg[i]].c, 1.0, 0.45);
    band.userData = { base: LV[s.seg[i]].c };
    bands.get(s.id).push(band);
  }
}
for (const p of Object.values(N)) {
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(24, 24, 0.8, 24), new THREE.MeshLambertMaterial({ color: 0x2b3340 }));
  disc.position.set(p[0], 0.45, p[1]); scene.add(disc);
}

// Distance from point to the main network (to keep buildings off roads)
const SEGS = []; for (const s of STREETS) for (let i = 0; i < s.path.length - 1; i++) SEGS.push([N[s.path[i]], N[s.path[i + 1]]]);
function distToSeg(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
const nearRoad = p => SEGS.some(([a, b]) => distToSeg(p, a, b) < 48);

// Buildings and trees (instanced)
const bGeo = new THREE.BoxGeometry(1, 1, 1); bGeo.translate(0, 0.5, 0);
const bMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
const MAXB = 1500;
const buildings = new THREE.InstancedMesh(bGeo, bMat, MAXB);
const tGeo = new THREE.ConeGeometry(9, 26, 6); tGeo.translate(0, 13, 0);
const trees = new THREE.InstancedMesh(tGeo, new THREE.MeshLambertMaterial({ color: 0x3f7d3a }), 700);
const tones = [0xe8e2d4, 0xd9cfbd, 0xf2ede4, 0xc9d3db, 0xe6c9a8, 0xd4dccf, 0xf0d9b5];
const dummy = new THREE.Object3D(); const col = new THREE.Color();
let nb = 0, nt = 0;
for (let cx = -1800; cx < 4800; cx += 400) for (let cz = -200; cz < 2300; cz += 400) {
  for (let k = 0; k < 9 && nb < MAXB; k++) {
    const x = cx + 30 + rnd() * 340, z = cz + 30 + rnd() * 340;
    if (nearRoad([x, z])) continue;
    const gombe = x < 300 && z < 500;
    const w = 26 + rnd() * 46, d = 26 + rnd() * 46, h = gombe ? 22 + rnd() * 70 : 6 + rnd() * 12;
    dummy.position.set(x, 0, z); dummy.scale.set(w, h, d); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
    buildings.setMatrixAt(nb, dummy.matrix); buildings.setColorAt(nb, col.setHex(tones[Math.floor(rnd() * tones.length)])); nb++;
  }
  for (let k = 0; k < 4 && nt < 700; k++) {
    const x = cx + 10 + rnd() * 380, z = cz + 10 + rnd() * 380;
    if (nearRoad([x, z])) continue;
    dummy.position.set(x, 0, z); const s = 0.7 + rnd() * 0.8; dummy.scale.set(s, s, s); dummy.updateMatrix();
    trees.setMatrixAt(nt++, dummy.matrix);
  }
}
buildings.count = nb; trees.count = nt;
scene.add(buildings, trees);

// Text labels (generated canvas textures)
function label(text, x, z, y = 70, size = 1, bg = 'rgba(11,22,34,.85)', fg = '#fff') {
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  const fs = 44; ctx.font = `700 ${fs}px Inter, sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 40; cv.width = w; cv.height = fs + 30;
  ctx.font = `700 ${fs}px Inter, sans-serif`;
  ctx.fillStyle = bg; ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(0, 0, w, fs + 30, 18); else ctx.rect(0, 0, w, fs + 30);
  ctx.fill();
  ctx.fillStyle = fg; ctx.textBaseline = 'middle'; ctx.fillText(text, 20, (fs + 30) / 2 + 2);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  sp.scale.set(w * 0.55 * size, (fs + 30) * 0.55 * size, 1); sp.position.set(x, y, z); scene.add(sp); return sp;
}
const roadLabels = [];
for (const s of STREETS) {
  const i = Math.floor((s.path.length - 1) / 2), a = N[s.path[i]], b = N[s.path[i + 1]];
  roadLabels.push(label(s.name, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 60, 1));
}
label('Fleuve Congo', 600, -900, 30, 1.6, 'rgba(30,80,120,.0)', '#e0f2fe');
label("Aéroport de N'djili", N.ndjili[0], N.ndjili[1] + 80, 90, 1.2, 'rgba(250,204,21,.95)', '#111');

// Incident markers (pins)
const pins = new Map();
for (const inc of INCIDENTS) {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(14, 40, 4), new THREE.MeshLambertMaterial({ color: LV[inc.level].c, emissive: LV[inc.level].c, emissiveIntensity: .4 }));
  cone.rotation.x = Math.PI; cone.position.y = 40;
  g.add(cone); g.position.set(inc.at[0], 0, inc.at[1]); scene.add(g); pins.set(inc.id, g);
  label(inc.kind, inc.at[0], inc.at[1], 92, 0.8, LV[inc.level].css, '#111');
}

// Ego car (game-style, exaggerated size)
function makeCar(body = 0xe11d48) {
  const g = new THREE.Group();
  const b = new THREE.Mesh(new THREE.BoxGeometry(20, 6, 9.5), new THREE.MeshLambertMaterial({ color: body }));
  b.position.y = 5; g.add(b);
  const cab = new THREE.Mesh(new THREE.BoxGeometry(10, 4.5, 8.4), new THREE.MeshLambertMaterial({ color: 0x1e293b }));
  cab.position.set(-1.5, 10, 0); g.add(cab);
  const wg = new THREE.CylinderGeometry(2.2, 2.2, 1.6, 12); wg.rotateX(Math.PI / 2);
  const wm = new THREE.MeshLambertMaterial({ color: 0x111111 });
  for (const [x, z] of [[6.5, 4.9], [6.5, -4.9], [-6.5, 4.9], [-6.5, -4.9]]) { const w = new THREE.Mesh(wg, wm); w.position.set(x, 2.2, z); g.add(w); }
  const hl = new THREE.MeshLambertMaterial({ color: 0xfff7cc, emissive: 0xfff7cc, emissiveIntensity: 1 });
  for (const z of [3, -3]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.4, 2), hl); l.position.set(10.1, 6, z); g.add(l); }
  const halo = new THREE.Mesh(new THREE.RingGeometry(16, 19, 32), new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: .9 }));
  halo.rotation.x = -Math.PI / 2; halo.position.y = 1.4; g.add(halo);
  return g;
}
const car = makeCar(); scene.add(car);

// Other traffic (instanced), more and slower on red edges
const TRAFFIC = [];
for (const s of STREETS) for (let i = 0; i < s.path.length - 1; i++) {
  const a = N[s.path[i]], b = N[s.path[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const lv = LV[s.seg[i]], perKm = { fluide: 5, modere: 11, bouchon: 26, bloque: 32 }[s.seg[i]];
  const n = Math.round(perKm * len / 1000);
  for (let k = 0; k < n; k++) TRAFFIC.push({ a, b, len, t: rnd(), dir: k % 2 ? 1 : -1, v: (lv.kmh / 3.6) * DEMO * (0.7 + rnd() * 0.5) });
}
const tcGeo = new THREE.BoxGeometry(14, 6, 7.5); tcGeo.translate(0, 3, 0);
const tcars = new THREE.InstancedMesh(tcGeo, new THREE.MeshLambertMaterial({ color: 0xffffff }), TRAFFIC.length);
const carTones = [0xfacc15, 0xf8fafc, 0x64748b, 0x1d4ed8, 0x0f172a, 0xfacc15, 0xdc2626];
TRAFFIC.forEach((t, i) => tcars.setColorAt(i, col.setHex(carTones[i % carTones.length])));
scene.add(tcars);
function updateTraffic(dt) {
  TRAFFIC.forEach((t, i) => {
    t.t = (t.t + t.dir * t.v * dt / t.len + 1) % 1;
    const dx = t.b[0] - t.a[0], dz = t.b[1] - t.a[1];
    const nx = -dz / t.len, nz = dx / t.len, off = 9 * t.dir;
    dummy.position.set(t.a[0] + dx * t.t + nx * off, 0.6, t.a[1] + dz * t.t + nz * off);
    dummy.rotation.set(0, -Math.atan2(dz * t.dir, dx * t.dir), 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    tcars.setMatrixAt(i, dummy.matrix);
  });
  tcars.instanceMatrix.needsUpdate = true;
}

// ───────── Drive state ─────────
let route = buildRoute(ROUTES.main), routeName = 'main';
let s = 0, playing = true, lite = false, view = 'drive', voiceOn = false, alertState = 'none', shownInfo = new Set();
let heading = 0, speedKmh = 0, finished = false;
const routeLine = new THREE.Group(); scene.add(routeLine);
function drawRoute() {
  routeLine.clear();
  for (const l of route.legs) {
    const m = strip(l.a, l.b, 4, 0x38bdf8, 1.6, 0.8); scene.remove(m); routeLine.add(m);
  }
}
drawRoute();
function legAt(r, d) { return r.legs.find(l => d < l.s0 + l.len) || r.legs[r.legs.length - 1]; }
function posAt(r, d) {
  const l = legAt(r, d), t = Math.max(0, Math.min(1, (d - l.s0) / l.len));
  return { x: l.a[0] + (l.b[0] - l.a[0]) * t, z: l.a[1] + (l.b[1] - l.a[1]) * t, hd: Math.atan2(l.b[1] - l.a[1], l.b[0] - l.a[0]), leg: l };
}

// Instructions
function nextTurn() {
  const i = route.legs.indexOf(legAt(route, s));
  for (let k = i; k < route.legs.length - 1; k++) {
    const a = route.legs[k], b = route.legs[k + 1];
    const d1 = [a.b[0] - a.a[0], a.b[1] - a.a[1]], d2 = [b.b[0] - b.a[0], b.b[1] - b.a[1]];
    const ang = Math.atan2(d1[0] * d2[1] - d1[1] * d2[0], d1[0] * d2[0] + d1[1] * d2[1]) * 180 / Math.PI;
    if (a.street === b.street && Math.abs(ang) < 25) continue;
    const kind = Math.abs(ang) < 25 ? 'straight' : ang > 0 ? 'right' : 'left';
    return { dist: a.s0 + a.len - s, kind, road: b.street.name };
  }
  return { dist: route.total - s, kind: 'arrive', road: NAME.ndjili };
}
const ICON = {
  straight: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M12 20V4M6 10l6-6 6 6"/></svg>',
  right: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M6 20v-7a4 4 0 0 1 4-4h9M14 4l5 5-5 5"/></svg>',
  left: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M18 20v-7a4 4 0 0 0-4-4H5M10 4 5 9l5 5"/></svg>',
  arrive: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true"><path d="M5 21V4h11l-2 4 2 4H5"/></svg>',
};
const fmtDist = m => m >= 1000 ? `${(m / 1000).toFixed(1).replace('.', ',')} km` : `${Math.max(10, Math.round(m / 50) * 50)} m`;
const fmtClock = min => { const t = 17 * 60 + 40 + Math.round(min); return `${Math.floor(t / 60) % 24} h ${String(t % 60).padStart(2, '0')}`; };
const KIND_TXT = { straight: 'Continuez sur', right: 'Tournez à droite sur', left: 'Tournez à gauche sur', arrive: 'Arrivée :' };

function say(text) {
  if (!voiceOn || !('speechSynthesis' in window)) return;
  try { const u = new SpeechSynthesisUtterance(text); u.lang = 'fr-FR'; speechSynthesis.cancel(); speechSynthesis.speak(u); } catch (e) { /* voice unavailable */ }
}

// Alerts ahead
const ALT_SAVES = () => Math.round(minutesLeft(buildRoute(ROUTES.main), s) - minutesLeft(buildRoute(ROUTES.alt), s));
function checkAlerts() {
  const jam = route.legs.find(l => (l.level === 'bouchon' || l.level === 'bloque') && l.s0 + l.len > s);
  const divert = route.legs.find(l => l.to === 'kauka');
  if (routeName === 'main' && alertState === 'none' && jam && jam.s0 - s < 2600 && s < divert.s0 + divert.len - 120) {
    alertState = 'shown';
    const gain = ALT_SAVES();
    $('#alertTitle').textContent = `Embouteillage dans ${fmtDist(jam.s0 - s)}`;
    const extra = Math.round((jam.len / 1000) * 60 * (1 / LV[jam.level].kmh - 1 / LV.modere.kmh));
    $('#alertText').textContent = `${jam.street.name}, ${NAME[jam.from]} : environ +${extra} min de retard. L'Avenue des Poids Lourds est fluide et vous fait gagner ${gain} min.`;
    $('#takeAlt').textContent = `Prendre l'itinéraire bis (−${gain} min)`;
    $('#alert').classList.add('show');
    say(`Attention, embouteillage dans ${fmtDist(jam.s0 - s)} sur le ${jam.street.name}. Itinéraire bis disponible, ${gain} minutes de gagnées.`);
  }
  if (alertState === 'shown' && s >= divert.s0 + divert.len - 120) { $('#alert').classList.remove('show'); alertState = 'missed'; }
  for (const inc of INCIDENTS) {
    if (shownInfo.has(inc.id)) continue;
    const onRoute = route.legs.some(l => distToSeg(inc.at, l.a, l.b) < 60 && l.s0 + l.len > s);
    if (!onRoute) continue;
    const p = posAt(route, s), d = Math.hypot(inc.at[0] - p.x, inc.at[1] - p.z);
    if (d < 700 && inc.id !== 'i1') {
      shownInfo.add(inc.id);
      $('#infoTitle').textContent = `${inc.kind} dans ${fmtDist(d)}`;
      $('#infoText').textContent = `${inc.where} · ${inc.detail}`;
      if (alertState !== 'shown') { $('#info').classList.add('show'); say(`${inc.kind} dans ${fmtDist(d)}.`); }
      setTimeout(() => $('#info').classList.remove('show'), 6000);
    }
  }
}
let gainAtSwitch = 0;
$('#takeAlt').onclick = () => {
  gainAtSwitch = ALT_SAVES();
  route = buildRoute(ROUTES.alt); routeName = 'alt'; drawRoute(); alertState = 'taken';
  $('#alert').classList.remove('show');
  $('#etaSub').textContent = "Itinéraire bis par l'Avenue des Poids Lourds";
  say("D'accord, nouvel itinéraire par l'Avenue des Poids Lourds.");
};
$('#stay').onclick = () => { alertState = 'dismissed'; $('#alert').classList.remove('show'); };

// HUD
function updateHud() {
  const t = nextTurn();
  $('#turnIcon').innerHTML = ICON[t.kind];
  $('#turnDist').textContent = t.kind === 'arrive' && t.dist < 30 ? 'Arrivé' : `Dans ${fmtDist(t.dist)}`;
  $('#turnText').textContent = `${KIND_TXT[t.kind]} ${t.road}`;
  const left = minutesLeft(route, s);
  $('#eta').textContent = `${Math.max(1, Math.round(left))} min · arrivée ${fmtClock(left)}`;
  $('#spd').textContent = Math.round(speedKmh);
}

// ───────── Camera ─────────
const camPos = new THREE.Vector3(-1500, 300, 200), camLook = new THREE.Vector3();
let flyTarget = null;
function overview() { return { pos: new THREE.Vector3(1500, 3300, 3300), look: new THREE.Vector3(1500, 0, 700) }; }
function followCam(p, hd) {
  const dx = Math.cos(hd), dz = Math.sin(hd);
  if (lite) return { pos: new THREE.Vector3(p.x - dx * 40, 520, p.z - dz * 40 + 1), look: new THREE.Vector3(p.x + dx * 60, 0, p.z + dz * 60) };
  const back = 95 + speedKmh * 1.2, up = 42 + speedKmh * 0.5;
  return { pos: new THREE.Vector3(p.x - dx * back, up, p.z - dz * back), look: new THREE.Vector3(p.x + dx * 70, 6, p.z + dz * 70) };
}

// ───────── Views and sheets ─────────
function setView(v) {
  view = v;
  for (const [id, name] of [['#tabDrive', 'drive'], ['#tabTraffic', 'traffic'], ['#tabSearch', 'search']]) {
    $(id).toggleAttribute('aria-current', name === v); if (name === v) $(id).setAttribute('aria-current', 'page');
  }
  $('#sheetTraffic').classList.toggle('show', v === 'traffic');
  $('#sheetSearch').classList.toggle('show', v === 'search');
  const drive = v === 'drive';
  for (const id of ['#turn', '#hud']) $(id).style.display = drive ? '' : 'none';
  $('#legend').style.display = drive ? 'none' : 'flex';
  if (!drive) { $('#alert').classList.remove('show'); $('#info').classList.remove('show'); $('#done').classList.remove('show'); }
  else if (finished) $('#done').classList.add('show');
  else if (alertState === 'shown') $('#alert').classList.add('show');
  flyTarget = drive ? null : overview();
  if (v === 'search') { renderStreets(); setTimeout(() => $('#q').focus({ preventScroll: true }), 50); }
}
$('#tabDrive').onclick = () => setView('drive');
$('#tabTraffic').onclick = () => setView('traffic');
$('#tabSearch').onclick = () => setView('search');
$('#openSearch').onclick = () => setView('search');

$('#legend').innerHTML = LVL.map(k => `<span class="lg"><span class="sw" style="background:${LV[k].css}"></span>${LV[k].label}</span>`).join('') +
  '<span class="lg" style="color:#a9bacb">Carte schématique · données fictives</span>';

const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const worst = st => st.seg.reduce((w, l) => LVL.indexOf(l) > LVL.indexOf(w) ? l : w, 'fluide');
const pill = lv => `<span class="pill" style="background:${LV[lv].css}">${LV[lv].label}</span>`;

$('#incidents').innerHTML = INCIDENTS.map(i => `<li><button class="item" data-inc="${i.id}"><span><strong>${esc(i.kind)}</strong><span class="meta">${esc(i.where)} · ${esc(i.detail)}</span></span>${pill(i.level)}</button></li>`).join('');
$('#incidents').onclick = e => {
  const b = e.target.closest('[data-inc]'); if (!b) return;
  const inc = INCIDENTS.find(i => i.id === b.dataset.inc);
  flyTarget = { pos: new THREE.Vector3(inc.at[0] - 260, 520, inc.at[1] + 620), look: new THREE.Vector3(inc.at[0], 0, inc.at[1]) };
  highlight(inc.street);
};

function renderStreets() {
  const q = $('#q').value.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const list = STREETS.filter(st => !q || st.name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q));
  $('#streets').innerHTML = list.length ? list.map(st => `<li><button class="item" data-st="${st.id}"><span><strong>${esc(st.name)}</strong><span class="meta">${st.minNow} min de bout en bout · habituel ${st.minUsual} min</span></span>${pill(worst(st))}</button></li>`).join('')
    : '<li class="sub">Aucune rue trouvée dans ce prototype. Essayez Lumumba, 30 Juin, By-Pass ou Poids Lourds.</li>';
  $('#streets').hidden = false; $('#detail').hidden = true;
}
$('#q').oninput = renderStreets;
let watched = {};
try { watched = JSON.parse(localStorage.getItem('kf3d-watch') || '{}'); } catch (e) { watched = {}; }
$('#streets').onclick = e => {
  const b = e.target.closest('[data-st]'); if (b) showStreet(b.dataset.st);
};
function showStreet(id) {
  const st = STREETS.find(x => x.id === id), lv = worst(st);
  const bars = st.hours.map((h, i) => `<i class="${i === NOW_HOUR ? 'now' : ''}" title="${i} h : ${LV[LVL[h]].label}" style="height:${LV[LVL[h]].h}px;background:${LV[LVL[h]].css}"></i>`).join('');
  const best = st.hours.map((h, i) => [h, i]).filter(([, i]) => i > NOW_HOUR).sort((a, b) => a[0] - b[0] || a[1] - b[1])[0];
  $('#detail').innerHTML = `
    <button class="btn" id="back" style="margin-bottom:10px">← Toutes les rues</button>
    <h2>${esc(st.name)}</h2>
    <p class="sub">Maintenant : ${pill(lv)} &nbsp;Habituel à 17 h 40 : ${pill(st.usual)}</p>
    <div class="compare"><div><b>${st.minNow} min</b><span>Traversée maintenant</span></div><div><b>${st.minUsual} min</b><span>D'habitude à cette heure</span></div></div>
    <p class="sub" style="margin:4px 0 0">Aujourd'hui, heure par heure</p>
    <div class="strip" aria-label="Trafic heure par heure">${bars}</div>
    <div class="hours"><span>0 h</span><span>6 h</span><span>12 h</span><span>18 h</span><span>23 h</span></div>
    <p class="sub" style="margin-top:10px">Meilleur moment ce soir : vers ${best ? best[1] : 21} h. Source : ${esc(st.src)}.</p>
    <label class="switch"><span>Surveiller cette rue<br><span class="sub" style="font-size:12px">Alerte quand elle passe au rouge, de 6 h à 20 h</span></span><input type="checkbox" id="watch" ${watched[id] ? 'checked' : ''}></label>
    <button class="btn pri" id="seeMap" style="width:100%">Voir sur la carte</button>`;
  $('#streets').hidden = true; $('#detail').hidden = false;
  $('#back').onclick = renderStreets;
  $('#watch').onchange = e => { watched[id] = e.target.checked; try { localStorage.setItem('kf3d-watch', JSON.stringify(watched)); } catch (err) { /* private mode */ } };
  $('#seeMap').onclick = () => {
    const mids = st.path.map(p => N[p]), cx = mids.reduce((a, p) => a + p[0], 0) / mids.length, cz = mids.reduce((a, p) => a + p[1], 0) / mids.length;
    flyTarget = { pos: new THREE.Vector3(cx - 300, 1500, cz + 1500), look: new THREE.Vector3(cx, 0, cz) };
    $('#sheetSearch').scrollTop = 0; $('#sheetSearch').classList.remove('show');
    $('#legend').style.display = 'flex'; highlight(id);
  };
  highlight(id);
}
let hl = null, hlT = 0;
function highlight(id) { hl = id; hlT = 0; }

// Controls
const PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
const PAUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
function syncPlay() { $('#play').innerHTML = playing ? PAUSE : PLAY; $('#play').setAttribute('aria-label', playing ? 'Pause' : 'Reprendre'); }
$('#play').onclick = () => { playing = !playing; syncPlay(); };
$('#voice').onclick = () => {
  voiceOn = !voiceOn; $('#voice').setAttribute('aria-pressed', String(voiceOn));
  if (voiceOn) say('Annonces vocales activées.'); else try { speechSynthesis.cancel(); } catch (e) { /* none */ }
};
$('#lite').onclick = () => {
  lite = !lite; $('#lite').setAttribute('aria-pressed', String(lite));
  buildings.visible = trees.visible = !lite; scene.fog.far = lite ? 9000 : 3800;
};
function restart() {
  route = buildRoute(ROUTES.main); routeName = 'main'; drawRoute(); s = 0; finished = false; alertState = 'none'; shownInfo = new Set();
  $('#done').classList.remove('show'); $('#alert').classList.remove('show'); $('#info').classList.remove('show');
  $('#etaSub').textContent = "Gombe → Aéroport de N'djili"; playing = true; syncPlay();
}
$('#restart2').onclick = restart;
syncPlay();

// ───────── Loop ─────────
function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); camera.aspect = w / Math.max(1, h); camera.updateProjectionMatrix();
}
const ro = new ResizeObserver(resize); ro.observe(stage); resize();

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  updateTraffic(dt);
  if (playing && !finished && view === 'drive') {
    const leg = legAt(route, s);
    const target = LV[leg.level].kmh * (0.9 + 0.2 * Math.sin(now / 900));
    speedKmh += (target - speedKmh) * Math.min(1, dt * 1.5);
    s += (speedKmh / 3.6) * DEMO * dt;
    if (s >= route.total) {
      s = route.total; finished = true; speedKmh = 0;
      const saved = routeName === 'alt' ? ` L'itinéraire bis vous a fait gagner environ ${gainAtSwitch} minutes.` : '';
      $('#doneText').textContent = `Aéroport de N'djili.${saved}`;
      $('#done').classList.add('show'); say("Vous êtes arrivé à l'aéroport de N'djili.");
    }
    checkAlerts();
  }
  const p = posAt(route, s);
  let dh = p.hd - heading; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); heading += dh * Math.min(1, dt * 4);
  car.position.set(p.x, 0.6, p.z); car.rotation.y = -heading;
  car.children[car.children.length - 1].scale.setScalar(1 + 0.08 * Math.sin(now / 250));
  const want = view === 'drive' ? followCam(p, heading) : (flyTarget || overview());
  const k = Math.min(1, dt * (view === 'drive' ? 3 : 2.2));
  camPos.lerp(want.pos, k); camLook.lerp(want.look, k);
  camera.position.copy(camPos); camera.lookAt(camLook);
  // highlight pulse on searched street
  for (const [id, meshes] of bands) for (const m of meshes) {
    const on = id === hl && view !== 'drive';
    m.material.emissiveIntensity = on ? 0.45 + 0.45 * (0.5 + 0.5 * Math.sin(now / 200)) : 0.45;
    m.scale.z = on ? 1.8 : 1;
  }
  for (const l of roadLabels) l.visible = view !== 'drive' || !lite;
  if (view === 'drive') updateHud();
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}
$('#loading').remove();
requestAnimationFrame(frame);
