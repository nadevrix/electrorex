// Pictures of one object, still or in motion, with the shadow it leaves on the floor.
import * as THREE from "three";
import { OBJECTS, metalKey } from "./objects.js";
import "./dino.js";
import "./mosquito.js";
import { studio } from "./studio.js";

const size = Number(new URLSearchParams(location.search).get("size") ?? 1000);
const s = await studio(size, size, { alpha: true, exposure: 1.02, bloom: 0 });

export function draw(name, { n = 48, u = null, pose = null, view = null, floor: shadow = true } = {}) {
  const make = name === "metalkey" ? metalKey : OBJECTS[name];
  const scene = new THREE.Scene();
  const g = make();
  scene.add(g);
  g.position.y -= new THREE.Box3().setFromObject(g).min.y;
  if (u !== null) g.userData.pose?.(name === "dino" ? { step: u, walk: 1, light: 1 } : u);
  if (pose) g.userData.pose(pose);
  // framed at rest, so that nothing jumps from one frame to the next
  const rest = make();
  rest.position.y = g.position.y;
  const b = new THREE.Box3().setFromObject(rest), c = b.getCenter(new THREE.Vector3()), R = b.getSize(new THREE.Vector3()).length() / 2;
  const light = s.lights(scene, c, R * 1.25);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(R * 12, R * 12), new THREE.ShadowMaterial({ opacity: 0.62, color: 0x140f04 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  if (shadow) scene.add(floor);
  const cam = new THREE.PerspectiveCamera(18, 1, 1, 400);
  cam.position.copy(c).addScaledVector(new THREE.Vector3(...(view ?? g.userData.view ?? [0.55, 0.72, 1])).normalize(), (R * 1.24) / Math.sin((9 * Math.PI) / 180));
  cam.lookAt(c);
  // Wings are too fast to be seen sharp: each picture holds a sixth of their beat.
  s.shoot(scene, cam, n, g.userData.blurred ? (i, of) => (light(i, of), g.userData.pose((u ?? 0) + i / of / 6)) : light);
  scene.traverse((o) => o.geometry?.dispose());
}

/** Which moment of its movement the still picture shows. It has to match SHEETS in apps/web/src/lib/art.ts. */
const REST = { coin: 0, coinbox: 0.34, charger: 0.1, barrier: 0.45, meter: 0.6, sensor: 0, key: 0, padlock: 0, power: 0, dino: 0.2, mosquito: 0 };
const FRAMES = { meter: 36, padlock: 36, key: 36, power: 36, coin: 36, bell: 36, charger: 36, barrier: 36, coinbox: 36, sensor: 24, dino: 24, mosquito: 6 };
/** They fly: no shadow under them. */
const FLIES = ["metalkey", "mosquito"];

/** One picture of each thing, or only of the ones asked for. */
export async function stills(only) {
  for (const name of only ?? Object.keys(OBJECTS)) {
    draw(name, { n: 64, u: REST[name] ?? null, floor: !FLIES.includes(name) });
    await s.save(`png/${name}.png`);
  }
}
/** Every frame of the ones that move. Open it with ?size=640. */
export async function moves(only) {
  for (const name of only ?? Object.keys(FRAMES))
    for (let i = 0; i < FRAMES[name]; i++) {
      draw(name, { n: 40, u: i / FRAMES[name], floor: !FLIES.includes(name) });
      await s.save(`seq/${name}-${String(i).padStart(2, "0")}.png`);
    }
}
