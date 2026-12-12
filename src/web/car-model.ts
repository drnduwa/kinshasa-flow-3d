/**
 * Car models drawn in code with three.js (no downloaded asset, nothing to license).
 * Units are metres, x forward, y up, z to the right. The hero car is detailed; traffic cars
 * are low-poly so dozens can be drawn at once.
 */
import * as THREE from 'three';

const mat = {
  paint: (color: number) => new THREE.MeshStandardMaterial({ color, metalness: 0.15, roughness: 0.38 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x0f1b2a, metalness: 0.9, roughness: 0.08, transparent: true, opacity: 0.88, side: THREE.DoubleSide }),
  tyre: new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.9 }),
  rim: new THREE.MeshStandardMaterial({ color: 0xc9ccd2, metalness: 0.9, roughness: 0.25 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x1b1d21, roughness: 0.6 }),
  head: new THREE.MeshStandardMaterial({ color: 0xfff6d5, emissive: 0xfff2c2, emissiveIntensity: 0.6 }),
  tail: new THREE.MeshStandardMaterial({ color: 0xb3121b, emissive: 0xff1a1a, emissiveIntensity: 0.5 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }),
};

/** Side profile of a hatchback (x forward, y up), extruded across the car's width. */
function bodyGeometry(len: number, width: number) {
  const h = len / 2;
  const p = new THREE.Shape();
  p.moveTo(-h, 0.35);
  p.lineTo(-h, 0.95);                              // rear bumper up to boot
  p.quadraticCurveTo(-h + 0.05, 1.05, -h + 0.25, 1.08);
  p.lineTo(-h + 0.55, 1.45);                       // rear window base to roof
  p.quadraticCurveTo(-h + 0.7, 1.55, -h + 1.0, 1.55);
  p.lineTo(h - 1.95, 1.55);                        // roof
  p.quadraticCurveTo(h - 1.6, 1.53, h - 1.35, 1.25);
  p.lineTo(h - 0.95, 1.0);                         // windscreen to bonnet
  p.quadraticCurveTo(h - 0.2, 0.95, h - 0.05, 0.85);
  p.quadraticCurveTo(h, 0.7, h, 0.5);              // nose
  p.lineTo(h - 0.05, 0.35);
  p.lineTo(-h, 0.35);
  const g = new THREE.ExtrudeGeometry(p, { depth: width - 0.16, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.08, bevelSegments: 3, curveSegments: 10 });
  g.translate(0, 0, -(width - 0.16) / 2);
  return g;
}

function wheel(r = 0.33, w = 0.24) {
  const g = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 20), mat.tyre);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.02, 12), mat.rim);
  g.add(tyre, rim); g.rotation.x = Math.PI / 2;
  return g;
}

/** Detailed car for the driver: about 4.2 m long, 1.8 m wide. */
export function heroCar(color = 0xd71f3a) {
  const len = 4.2, width = 1.8, g = new THREE.Group();
  g.add(new THREE.Mesh(bodyGeometry(len, width), mat.paint(color)));
  // Glass: side windows, windscreen and rear window as thin dark panels on the cabin.
  const side = new THREE.Shape();
  side.moveTo(-1.45, 1.12); side.lineTo(-1.15, 1.48); side.lineTo(0.2, 1.48); side.lineTo(0.62, 1.12); side.lineTo(-1.45, 1.12);
  for (const z of [width / 2 + 0.01, -width / 2 - 0.01]) {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(side), mat.glass); m.position.z = z; g.add(m);
  }
  const screen = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.02, width - 0.3), mat.glass);
  screen.position.set(0.66 + 0.015, 1.28 + 0.027, 0); screen.rotation.z = -0.503; g.add(screen);
  const rear = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.02, width - 0.35), mat.glass);
  rear.position.set(-1.7 - 0.023, 1.265 + 0.019, 0); rear.rotation.z = 0.89; g.add(rear);
  // Wheels, bumpers, lights, mirrors, plate.
  for (const [x, z] of [[1.3, 0.83], [1.3, -0.83], [-1.25, 0.83], [-1.25, -0.83]]) { const w = wheel(); w.position.set(x, 0.33, z); g.add(w); }
  const bumper = (x: number) => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, width - 0.05), mat.trim); b.position.set(x, 0.42, 0); g.add(b); };
  bumper(len / 2 + 0.02); bumper(-len / 2 - 0.04);
  for (const z of [0.6, -0.6]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.42), mat.head); hl.position.set(len / 2 + 0.03, 0.78, z); g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.36), mat.tail); tl.position.set(-len / 2 - 0.05, 0.92, z); g.add(tl);
    const mir = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.12, 0.2), mat.paint(color)); mir.position.set(0.55, 1.12, Math.sign(z) * (width / 2 + 0.12)); g.add(mir);
  }
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.5), mat.plate); plate.position.set(-len / 2 - 0.09, 0.6, 0); g.add(plate);
  return g;
}

/** Low-poly traffic car: body + cabin + wheels, merged per material for instancing. */
export function trafficParts() {
  const body = new THREE.BoxGeometry(4.1, 0.75, 1.75); body.translate(0, 0.72, 0);
  const cabin = new THREE.BoxGeometry(2.1, 0.62, 1.6); cabin.translate(-0.25, 1.4, 0);
  const windows = new THREE.BoxGeometry(2.14, 0.34, 1.63); windows.translate(-0.25, 1.36, 0);   // dark band round the cabin
  const tyres: THREE.BufferGeometry[] = [];
  for (const [x, z] of [[1.3, 0.8], [1.3, -0.8], [-1.25, 0.8], [-1.25, -0.8]]) {
    const t = new THREE.CylinderGeometry(0.33, 0.33, 0.22, 10); t.rotateX(Math.PI / 2); t.translate(x, 0.33, z); tyres.push(t);
  }
  return { body, cabin, windows, tyres: mergeAll(tyres), glass: mat.glass, tyre: mat.tyre };
}

function mergeAll(gs: THREE.BufferGeometry[]) {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  let off = 0;
  for (const g of gs) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), i = g.getIndex()!;
    for (let k = 0; k < p.count; k++) { pos.push(p.getX(k), p.getY(k), p.getZ(k)); nor.push(n.getX(k), n.getY(k), n.getZ(k)); }
    for (let k = 0; k < i.count; k++) idx.push(i.getX(k) + off);
    off += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

/** Soft dark ellipse under a car, standing in for a shadow. */
export function shadowMesh(len = 4.8, width = 2.3) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d')!, gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(len, width),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.03;
  return m;
}

/** Motorbike with its rider (a "wewa"), about 2 m long; same axes as the car. */
export function motoModel(color = 0xd71f3a) {
  const g = new THREE.Group();
  for (const x of [0.72, -0.72]) {
    const w = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.09, 8, 20), mat.tyre); w.position.set(x, 0.33, 0); g.add(w);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.1, 10), mat.rim); hub.rotation.x = Math.PI / 2; hub.position.set(x, 0.33, 0); g.add(hub);
  }
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.32, 0.36), mat.paint(color)); tank.position.set(0.15, 0.78, 0); g.add(tank);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.32), mat.trim); seat.position.set(-0.4, 0.9, 0); g.add(seat);
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.32, 0.3), mat.rim); engine.position.set(0, 0.48, 0); g.add(engine);
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, 0.08), mat.rim); fork.position.set(0.65, 0.65, 0); fork.rotation.z = 0.35; g.add(fork);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.7), mat.trim); bar.position.set(0.55, 1.02, 0); g.add(bar);
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.16), mat.head); lamp.position.set(0.78, 0.92, 0); g.add(lamp);
  // Rider: jacket, legs, helmet.
  const jacket = new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.8 });
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.55, 0.42), jacket); torso.position.set(-0.25, 1.25, 0); torso.rotation.z = -0.25; g.add(torso);
  for (const z of [0.15, -0.15]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.13), mat.trim); leg.position.set(-0.05, 0.92, z); g.add(leg); }
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), mat.paint(0xfacc15)); helmet.position.set(-0.12, 1.66, 0); g.add(helmet);
  return g;
}

/** Someone walking: body, head, legs; about 1.7 m tall. */
export function walkerModel() {
  const g = new THREE.Group();
  const shirt = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.8 }), skin = new THREE.MeshStandardMaterial({ color: 0x6b4226, roughness: 0.7 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 4, 10), shirt); body.position.y = 1.15; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), skin); head.position.y = 1.62; g.add(head);
  for (const z of [0.1, -0.1]) { const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.6, 4, 8), mat.trim); leg.position.set(0, 0.42, z); g.add(leg); }
  return g;
}

// ───────── Kinshasa street life, drawn with instancing (one draw call per part) ─────────
export type ThingKind = 'car' | 'taxi' | 'bus' | 'moto' | 'walker' | 'vendor' | 'stall' | 'beacon' | 'tower';
/** A part of a thing: geometry plus a fixed colour, or 'main' / 'accent' for the per-instance colours. */
export interface Part { geo: THREE.BufferGeometry; color: number | 'main' | 'accent'; glass?: boolean; glow?: boolean }

function box(w: number, h: number, d: number, x: number, y: number, z = 0) { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; }
function wheels(xs: number[], half: number, r = 0.33) {
  const gs: THREE.BufferGeometry[] = [];
  for (const x of xs) for (const z of [half, -half]) { const t = new THREE.CylinderGeometry(r, r, 0.22, 10); t.rotateX(Math.PI / 2); t.translate(x, r, z); gs.push(t); }
  return mergeAll(gs);
}

export function thingParts(): Record<ThingKind, Part[]> {
  const car = trafficParts();
  return {
    car: [{ geo: car.body, color: 'main' }, { geo: car.cabin, color: 'main' }, { geo: car.windows, color: 0x0f1b2a, glass: true }, { geo: car.tyres, color: 0x151515 }],
    // Kinshasa taxi: yellow body with a blue band along the side.
    taxi: [{ geo: car.body, color: 'main' }, { geo: car.cabin, color: 'main' }, { geo: car.windows, color: 0x0f1b2a, glass: true },
      { geo: box(4.14, 0.18, 1.79, 0, 0.85), color: 'accent' }, { geo: car.tyres, color: 0x151515 }],
    // Minibus (the old Mercedes 207 kind): tall box, window band, roof rack.
    bus: [{ geo: box(5.4, 1.5, 2.0, 0, 1.15), color: 'main' }, { geo: box(4.6, 0.5, 2.03, -0.3, 1.55), color: 0x0f1b2a, glass: true },
      { geo: box(5.42, 0.16, 2.04, 0, 0.75), color: 'accent' }, { geo: box(3.2, 0.12, 1.7, -0.4, 2.0), color: 0x3f3f46 }, { geo: wheels([1.8, -1.8], 0.95, 0.38), color: 0x151515 }],
    // Wewa: moto taxi with its rider.
    moto: [{ geo: box(1.0, 0.35, 0.34, 0.1, 0.7), color: 'main' }, { geo: wheels([0.7, -0.7], 0, 0.3), color: 0x151515 },
      { geo: box(0.3, 0.6, 0.42, -0.25, 1.2), color: 'accent' }, { geo: box(0.3, 0.3, 0.3, -0.15, 1.65), color: 0xfacc15 }],
    walker: [{ geo: box(0.3, 0.75, 0.42, 0, 1.15), color: 'main' }, { geo: box(0.22, 0.25, 0.22, 0, 1.68), color: 0x5b3a22 },
      { geo: box(0.2, 0.75, 0.36, 0, 0.38), color: 0x1f2937 }],
    // Street vendor with a basin of goods on the head.
    vendor: [{ geo: box(0.34, 0.95, 0.46, 0, 0.75), color: 'main' }, { geo: box(0.22, 0.25, 0.22, 0, 1.36), color: 0x5b3a22 },
      { geo: new THREE.CylinderGeometry(0.36, 0.26, 0.16, 12).translate(0, 1.56, 0), color: 'accent' }],
    // Stall: table with goods and a big parasol.
    stall: [{ geo: box(1.6, 0.08, 0.9, 0, 0.85), color: 0x8b5a2b }, { geo: box(1.5, 0.18, 0.8, 0, 0.98), color: 'accent' },
      { geo: new THREE.CylinderGeometry(0.03, 0.03, 2.2, 6).translate(0, 1.1, 0), color: 0x52525b },
      { geo: new THREE.ConeGeometry(1.4, 0.55, 10, 1, true).translate(0, 2.3, 0), color: 'main' }],
    // Marker over an important place: a slim gold mast with a turning diamond on top, seen from far.
    beacon: [{ geo: new THREE.CylinderGeometry(0.25, 0.25, 26, 8).translate(0, 13, 0), color: 'main' },
      { geo: new THREE.OctahedronGeometry(2.2).translate(0, 29, 0), color: 'main', glow: true }],
    // The Tour de l'Échangeur (about 210 m): concrete shaft and its flared top, at true size.
    tower: [{ geo: new THREE.CylinderGeometry(4, 9, 190, 4).translate(0, 95, 0), color: 0xd6d3cb },
      { geo: new THREE.CylinderGeometry(12, 5, 14, 4).translate(0, 197, 0), color: 0xc9c3b6 },
      { geo: new THREE.CylinderGeometry(0.6, 0.6, 20, 6).translate(0, 214, 0), color: 0xdc2626, glow: true }],
  };
}
