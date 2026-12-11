/** The 3D car, drawn with three.js inside MapLibre as a custom layer. */
import * as THREE from 'three';
import * as maplibregl from 'maplibre-gl';
import type { CustomLayerInterface, Map as MLMap } from 'maplibre-gl';

function buildCar() {
  const g = new THREE.Group();
  const mat = (color: number, emissive = 0) => new THREE.MeshLambertMaterial({ color, emissive: emissive ? color : 0, emissiveIntensity: emissive });
  const body = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.2, 1.9), mat(0xe11d48)); body.position.y = 0.95; g.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 1.7), mat(0x1e293b)); cabin.position.set(-0.3, 1.95, 0); g.add(cabin);
  const wheel = new THREE.CylinderGeometry(0.45, 0.45, 0.35, 12); wheel.rotateX(Math.PI / 2);
  for (const [x, z] of [[1.4, 0.95], [1.4, -0.95], [-1.4, 0.95], [-1.4, -0.95]]) {
    const w = new THREE.Mesh(wheel, mat(0x111111)); w.position.set(x, 0.45, z); g.add(w);
  }
  for (const z of [0.6, -0.6]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.3, 0.4), mat(0xfff7cc, 1)); l.position.set(2.22, 1.1, z); g.add(l); }
  const ring = new THREE.Mesh(new THREE.RingGeometry(3.4, 4, 32), new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.05; g.add(ring);
  return g;
}

/** Car model in metres, x forward. `scale` enlarges it so it reads well from the chase camera. */
export function carLayer(scale = 3): CustomLayerInterface & { setPose(lng: number, lat: number, headingDeg: number): void } {
  let map: MLMap, renderer: THREE.WebGLRenderer;
  const camera = new THREE.Camera(), scene = new THREE.Scene(), car = buildCar();
  scene.add(car, new THREE.HemisphereLight(0xffffff, 0x777777, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(30, 80, 40); scene.add(sun);
  let pose = { lng: 15.3, lat: -4.33, heading: 0 };
  return {
    id: 'kf-car', type: 'custom', renderingMode: '3d',
    setPose(lng, lat, heading) { pose = { lng, lat, heading }; map?.triggerRepaint(); },
    onAdd(m, gl) {
      map = m;
      renderer = new THREE.WebGLRenderer({ canvas: m.getCanvas(), context: gl, antialias: true });
      renderer.autoClear = false;
    },
    render(_gl, args) {
      const mc = maplibregl.MercatorCoordinate.fromLngLat([pose.lng, pose.lat], 0);
      const s = mc.meterInMercatorCoordinateUnits() * scale;
      // Heading: 0 = north, clockwise. Model faces +x (east) → rotate about the vertical axis.
      const rot = new THREE.Matrix4().makeRotationY(((90 - pose.heading) * Math.PI) / 180);
      const m = new THREE.Matrix4()
        .makeTranslation(mc.x, mc.y, mc.z)
        .scale(new THREE.Vector3(s, -s, s))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2))
        .multiply(rot);
      const proj = new THREE.Matrix4().fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]);
      camera.projectionMatrix = proj.multiply(m);
      renderer.resetState();
      renderer.render(scene, camera);
    },
  };
}
