/** The driver's car and the traffic cars, drawn with three.js inside MapLibre as one custom layer. */
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MLMap } from 'maplibre-gl';
import { heroCar, motoModel, shadowMesh, thingParts, walkerModel, type ThingKind } from './car-model.ts';

export interface TrafficCar { lng: number; lat: number; heading: number; color: number; kind?: ThingKind; accent?: number; trueSize?: boolean }
export interface CarLayer extends CustomLayerInterface {
  setPose(lng: number, lat: number, headingDeg: number): void;
  setTraffic(cars: TrafficCar[]): void;
  /** People, vendors and stalls along the streets. */
  setLife(things: TrafficCar[]): void;
  setMarkers(things: TrafficCar[]): void;
  setDaylight(sunAzimuthDeg: number, sunElevationDeg: number, night: boolean): void;
  setVehicle(kind: 'car' | 'moto' | 'foot'): void;
  setHeroVisible(v: boolean): void;
}

const MAX_PER_KIND = 220;

/** `scale` enlarges every car the same amount so it reads well from the chase camera. */
export function carLayer(scale = 1.8): CarLayer {
  let map: MLMap | undefined, renderer: THREE.WebGLRenderer | undefined;
  const camera = new THREE.Camera(), scene = new THREE.Scene();
  const models = { car: heroCar(), moto: motoModel(), foot: walkerModel() };
  const shadows3 = { car: shadowMesh(), moto: shadowMesh(2.2, 0.9), foot: shadowMesh(0.8, 0.8) };
  // Yellow ring marks "you" among the other cars.
  const ring = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.9, 40), new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.95, side: THREE.DoubleSide, depthWrite: false }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06;
  const heroRoot = new THREE.Group(); heroRoot.add(models.car, shadows3.car, ring); scene.add(heroRoot);

  // One InstancedMesh per part of each kind of thing (taxi, minibus, wewa, people, stalls…).
  const kinds = thingParts();
  const glowMats: THREE.MeshStandardMaterial[] = [];
  const groups = new Map<ThingKind, { meshes: { mesh: THREE.InstancedMesh; tint: 'main' | 'accent' | null }[] }>();
  for (const [kind, parts] of Object.entries(kinds) as [ThingKind, ReturnType<typeof thingParts>[ThingKind]][]) {
    const meshes = parts.map(p => {
      const material = p.glass
        ? new THREE.MeshStandardMaterial({ color: p.color as number, metalness: 0.6, roughness: 0.15 })
        : new THREE.MeshStandardMaterial({ color: typeof p.color === 'number' ? p.color : 0xffffff, metalness: 0.08, roughness: 0.55, side: THREE.DoubleSide,
            emissive: p.glow ? (typeof p.color === 'number' ? p.color : 0xffffff) : 0x000000, emissiveIntensity: p.glow ? 0.35 : 0 });
      if (p.glow) glowMats.push(material);
      const mesh = new THREE.InstancedMesh(p.geo, material, MAX_PER_KIND);
      mesh.count = 0; mesh.frustumCulled = false; scene.add(mesh);
      return { mesh, tint: typeof p.color === 'number' ? null : p.color };
    });
    groups.set(kind, { meshes });
  }
  const shadowGeo = shadowMesh(4.6, 2.2);
  const shadows = new THREE.InstancedMesh(shadowGeo.geometry, shadowGeo.material as THREE.Material, MAX_PER_KIND * 2);
  shadows.count = 0; shadows.frustumCulled = false; scene.add(shadows);

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.2);
  // Scene axes are mercator: x east, y south, z up.
  hemi.position.set(0, 0, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 2.6); sun.position.set(40, -30, 80);
  scene.add(hemi, sun);

  let pose = { lng: 15.3, lat: -4.33, heading: 0 };
  let traffic: TrafficCar[] = [], life: TrafficCar[] = [], markers: TrafficCar[] = [];
  const tmp = new THREE.Matrix4(), rotX = new THREE.Matrix4().makeRotationX(Math.PI / 2), col = new THREE.Color();

  /** Matrix placing a car at lng/lat, heading clockwise from north, relative to the mercator origin. */
  function place(out: THREE.Matrix4, lng: number, lat: number, heading: number, origin: maplibregl.MercatorCoordinate, k = 1) {
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    const s = mc.meterInMercatorCoordinateUnits() * scale * k;
    return out.makeTranslation(mc.x - origin.x, mc.y - origin.y, 0)
      .scale(new THREE.Vector3(s, -s, s)).multiply(rotX)
      .multiply(tmp.makeRotationY(((90 - heading) * Math.PI) / 180));
  }

  return {
    id: 'kf-car', type: 'custom', renderingMode: '3d',
    setPose(lng, lat, heading) { pose = { lng, lat, heading }; map?.triggerRepaint(); },
    setHeroVisible(v) { heroRoot.visible = v; },
    setVehicle(kind) {
      heroRoot.clear(); heroRoot.add(models[kind], shadows3[kind], ring); map?.triggerRepaint();
    },
    setTraffic(cars) { traffic = cars; map?.triggerRepaint(); },
    setLife(things) { life = things; map?.triggerRepaint(); },
    setMarkers(things) { markers = things; map?.triggerRepaint(); },
    setDaylight(az, elev, night) {
      const a = (az * Math.PI) / 180, e = (Math.max(5, elev) * Math.PI) / 180;
      sun.position.set(Math.sin(a) * Math.cos(e) * 100, -Math.cos(a) * Math.cos(e) * 100, Math.sin(e) * 100);
      sun.intensity = night ? 0.4 : 2.6; hemi.intensity = night ? 0.8 : 2.2;
      for (const g of glowMats) g.emissiveIntensity = night ? 1.6 : 0.35;
      map?.triggerRepaint();
    },
    onAdd(m, gl) {
      map = m;
      // The layer is added again when the style changes (night mode): keep one renderer per canvas.
      renderer ??= new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
    },
    render(_gl, args) {
      if (!renderer) return;
      const origin = maplibregl.MercatorCoordinate.fromLngLat([pose.lng, pose.lat], 0);
      heroRoot.matrixAutoUpdate = false;
      place(heroRoot.matrix, pose.lng, pose.lat, pose.heading, origin);
      const m = new THREE.Matrix4(), counts = new Map<ThingKind, number>();
      let nShadow = 0;
      // From the driver's seat nothing may stand inside the camera: skip anything within 6 m of the eyes.
      const eye = !heroRoot.visible, kx = 111_320 * Math.cos((pose.lat * Math.PI) / 180);
      for (const c of [...traffic, ...life, ...markers]) {
        if (eye && c.kind !== 'beacon' && c.kind !== 'tower' && Math.hypot((c.lng - pose.lng) * kx, (c.lat - pose.lat) * 110_540) < 6) continue;
        const kind = c.kind ?? 'car', g = groups.get(kind)!, i = counts.get(kind) ?? 0;
        if (i >= MAX_PER_KIND) continue;
        counts.set(kind, i + 1);
        place(m, c.lng, c.lat, c.heading, origin, c.trueSize || kind === 'tower' ? 1 / scale : 1);
        for (const { mesh, tint } of g.meshes) {
          mesh.setMatrixAt(i, m);
          if (tint) mesh.setColorAt(i, col.setHex(tint === 'main' ? c.color : c.accent ?? c.color));
        }
        if ((kind === 'car' || kind === 'taxi' || kind === 'bus') && nShadow < MAX_PER_KIND * 2) shadows.setMatrixAt(nShadow++, m);
      }
      for (const [kind, g] of groups) for (const { mesh } of g.meshes) {
        mesh.count = counts.get(kind) ?? 0; mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      shadows.count = nShadow; shadows.instanceMatrix.needsUpdate = true;
      const proj = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      camera.projectionMatrix = proj.multiply(new THREE.Matrix4().makeTranslation(origin.x, origin.y, 0));
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
