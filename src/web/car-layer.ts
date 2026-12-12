/** The driver's car and the traffic cars, drawn with three.js inside MapLibre as one custom layer. */
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MLMap } from 'maplibre-gl';
import { heroCar, motoModel, shadowMesh, trafficParts, walkerModel } from './car-model.ts';

export interface TrafficCar { lng: number; lat: number; heading: number; color: number }
export interface CarLayer extends CustomLayerInterface {
  setPose(lng: number, lat: number, headingDeg: number): void;
  setTraffic(cars: TrafficCar[]): void;
  setDaylight(sunAzimuthDeg: number, sunElevationDeg: number, night: boolean): void;
  setVehicle(kind: 'car' | 'moto' | 'foot'): void;
}

const MAX_TRAFFIC = 160;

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

  const parts = trafficParts();
  const bodyMat = new THREE.MeshStandardMaterial({ metalness: 0.1, roughness: 0.5 });
  const bodies = new THREE.InstancedMesh(parts.body, bodyMat, MAX_TRAFFIC);
  const cabins = new THREE.InstancedMesh(parts.cabin, bodyMat, MAX_TRAFFIC);
  const windows = new THREE.InstancedMesh(parts.windows, parts.glass, MAX_TRAFFIC);
  const tyres = new THREE.InstancedMesh(parts.tyres, parts.tyre, MAX_TRAFFIC);
  const shadowGeo = shadowMesh(4.6, 2.2);
  const shadows = new THREE.InstancedMesh(shadowGeo.geometry, shadowGeo.material as THREE.Material, MAX_TRAFFIC);
  for (const m of [bodies, cabins, windows, tyres, shadows]) { m.count = 0; m.frustumCulled = false; scene.add(m); }

  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8a8a, 2.2);
  // Scene axes are mercator: x east, y south, z up.
  hemi.position.set(0, 0, 1);
  const sun = new THREE.DirectionalLight(0xffffff, 2.6); sun.position.set(40, -30, 80);
  scene.add(hemi, sun);

  let pose = { lng: 15.3, lat: -4.33, heading: 0 };
  let traffic: TrafficCar[] = [];
  const tmp = new THREE.Matrix4(), rotX = new THREE.Matrix4().makeRotationX(Math.PI / 2), col = new THREE.Color();

  /** Matrix placing a car at lng/lat, heading clockwise from north, relative to the mercator origin. */
  function place(out: THREE.Matrix4, lng: number, lat: number, heading: number, origin: maplibregl.MercatorCoordinate) {
    const mc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat], 0);
    const s = mc.meterInMercatorCoordinateUnits() * scale;
    return out.makeTranslation(mc.x - origin.x, mc.y - origin.y, 0)
      .scale(new THREE.Vector3(s, -s, s)).multiply(rotX)
      .multiply(tmp.makeRotationY(((90 - heading) * Math.PI) / 180));
  }

  return {
    id: 'kf-car', type: 'custom', renderingMode: '3d',
    setPose(lng, lat, heading) { pose = { lng, lat, heading }; map?.triggerRepaint(); },
    setVehicle(kind) {
      heroRoot.clear(); heroRoot.add(models[kind], shadows3[kind], ring); map?.triggerRepaint();
    },
    setTraffic(cars) { traffic = cars.slice(0, MAX_TRAFFIC); map?.triggerRepaint(); },
    setDaylight(az, elev, night) {
      const a = (az * Math.PI) / 180, e = (Math.max(5, elev) * Math.PI) / 180;
      sun.position.set(Math.sin(a) * Math.cos(e) * 100, -Math.cos(a) * Math.cos(e) * 100, Math.sin(e) * 100);
      sun.intensity = night ? 0.4 : 2.6; hemi.intensity = night ? 0.8 : 2.2;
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
      const m = new THREE.Matrix4();
      traffic.forEach((c, i) => {
        place(m, c.lng, c.lat, c.heading, origin);
        bodies.setMatrixAt(i, m); cabins.setMatrixAt(i, m); windows.setMatrixAt(i, m); tyres.setMatrixAt(i, m); shadows.setMatrixAt(i, m);
        bodies.setColorAt(i, col.setHex(c.color)); cabins.setColorAt(i, col);
      });
      for (const im of [bodies, cabins, windows, tyres, shadows]) { im.count = traffic.length; im.instanceMatrix.needsUpdate = true; }
      for (const im of [bodies, cabins]) if (im.instanceColor) im.instanceColor.needsUpdate = true;
      const proj = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      camera.projectionMatrix = proj.multiply(new THREE.Matrix4().makeTranslation(origin.x, origin.y, 0));
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
