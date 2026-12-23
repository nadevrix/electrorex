// "Dinner": a hungry robot T-Rex, its board asks for food, its wallet pays, and the machine that sells batteries
// delivers. Ten seconds that repeat. Every frame is the average of many moments, as in a real camera.
import * as THREE from "three";
import { OBJECTS, M, T, add, box, cyl, mat, tube } from "./objects.js";
import { dino } from "./dino.js";
import { studio } from "./studio.js";

export const SECONDS = 10;
const q = new URLSearchParams(location.search);
const W = Number(q.get("w") ?? 1600), H = Math.round((W * 9) / 16);
const s = await studio(W, H, { exposure: 1.12, bloom: 0.55, corners: 0.34, grain: 0.022 });
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (x) => ((x = clamp(x)), x * x * (3 - 2 * x));
const span = (t, a, b) => clamp((t - a) / (b - a));
const lerp = (a, b, k) => a + (b - a) * k;
const TAU = Math.PI * 2;
const bounce = (x) => {
  x = clamp(x);
  const n = 7.5625, d = 2.75;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75;
  if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375;
  return n * (x -= 2.625 / d) * x + 0.984375;
};

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0d190c, 46, 92);
scene.background = new THREE.Color(0x0d1710);
// The clearing: slate on the floor, the forest of the home page behind.
const load = async (f) => {
  const t = await new THREE.TextureLoader().loadAsync(`./art/${f}.webp`);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
const forest = add(scene, new THREE.PlaneGeometry(68, 38), new THREE.MeshBasicMaterial({ map: await load("forest"), fog: false, color: 0xb9c9b4 }), 0, 15.5, -17);
forest.castShadow = forest.receiveShadow = false;
const pbr = async (name, repeat, o = {}) => {
  const get = async (k, srgb) => {
    const t = await new THREE.TextureLoader().loadAsync(`./art/${name}-${k}.jpg`);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
    t.anisotropy = 16;
    return t;
  };
  return new THREE.MeshStandardMaterial({ map: await get("diffuse", true), normalMap: await get("nor_gl"), roughnessMap: await get("rough"), ...o });
};
const wave = (x, z) => Math.sin(x * 0.55 + 1) * Math.cos(z * 0.6) * 0.5 + Math.sin(x * 1.7 + z * 1.2) * 0.22 + Math.sin(x * 3.9 - z * 3.1) * 0.08;
const earth = await pbr("brown_mud_leaves_01", 1, { normalScale: new THREE.Vector2(1.5, 1.5) });
for (const m of [earth.map, earth.normalMap, earth.roughnessMap]) m.repeat.set(11, 8);
const land = new THREE.PlaneGeometry(130, 90, 260, 180);
land.rotateX(-Math.PI / 2);
{
  // Uneven earth, flat where things stand, and rising towards the forest.
  const q = land.attributes.position;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i), z = q.getZ(i) - 6, away = clamp((Math.hypot(Math.max(0, Math.abs(x) - 12), Math.max(0, Math.abs(z) - 6)) - 0.5) / 7);
    q.setY(i, wave(x, z) * (0.06 + away * 0.9) - 0.06 );
  }
  land.computeVertexNormals();
}
const floor = add(scene, land, earth, 0, 0, -6);
floor.castShadow = false;
const fern = await load("fern-b");
for (const [x, z, s, f] of [[-15.5, -5, 8, 1], [15.8, -4.5, 9, -1], [-9.5, -9, 7, -1], [3.2, -10, 6.5, 1], [18, 3, 8, 1]]) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.83 * s * 0.6, s * 0.6), new THREE.MeshBasicMaterial({ map: fern, transparent: true, color: 0x9fb39a, alphaTest: 0.05, side: THREE.DoubleSide }));
  m.scale.x = f;
  m.position.set(x, s * 0.27 + Math.max(0, -z - 11) * 0.16, z);
  scene.add(m);
}

{
  const c = document.createElement("canvas");
  c.width = 8;
  c.height = 256;
  const k = c.getContext("2d"), g = k.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, "rgba(120,160,110,0)");
  g.addColorStop(0.6, "rgba(96,130,84,.07)");
  g.addColorStop(1, "rgba(120,160,110,0)");
  k.fillStyle = g;
  k.fillRect(0, 0, 8, 256);
  const mist = new THREE.Mesh(new THREE.PlaneGeometry(120, 13), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, fog: false }));
  mist.position.set(0, 1.2, -15.5);
  scene.add(mist);
}

const moss = await pbr("mossy_rock", 0.32, { normalScale: new THREE.Vector2(1.3, 1.3), color: 0xd9dccb });
const rock = (x, z, w, h, d, s = 1) => {
  // A boulder with a flat top: a ball squeezed into a box and then broken.
  const g = new THREE.SphereGeometry(1, 96, 64), q = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3();
  for (let i = 0; i < q.count; i++) {
    v.fromBufferAttribute(q, i);
    const k = 1 / Math.pow(Math.abs(v.x) ** 5 + Math.abs(v.y) ** 5 + Math.abs(v.z) ** 5, 1 / 5);
    v.multiplyScalar(k);
    const n = 1 + 0.05 * Math.sin(v.x * 5 * s + v.y * 3) + 0.045 * Math.sin(v.z * 7 + v.x * 3 * s) + 0.03 * Math.sin(v.y * 11 + v.z * 9 * s);
    const px = v.x * n * w * 0.5 * (1.08 - 0.1 * v.y), pz = v.z * n * d * 0.5 * (1.08 - 0.1 * v.y), py = v.y > 0.9 ? h : (v.y * n * 0.5 + 0.5) * h - 0.1;
    q.setXYZ(i, px, Math.min(h, py), pz);
    uv.setXY(i, (px + pz * 0.5) * 0.9 + s, (py * 1.2 - pz * 0.8) * 0.9);
  }
  g.computeVertexNormals();
  return add(scene, g, moss, x, 0, z);
};
for (const [x, z, w, h, d, r] of [[-17.5, 4.6, 3.4, 1.5, 2.6, 2], [15.4, 3.2, 3.2, 2.1, 2.6, 3], [3.4, -6.5, 4.2, 2.0, 3, 1.4], [-9.2, -7.5, 5.2, 2.8, 3.4, 2.4], [17.4, -4, 5, 3.4, 3.8, 1.7], [-1.5, -8.5, 3, 1.2, 2.2, 1.1], [12.9, 5.4, 1.8, 0.9, 1.5, 2.7]]) rock(x, z, w, h, d, r).rotation.y = r;

const rex = dino();
rex.scale.setScalar(1.06);
scene.add(rex);
const machine = OBJECTS.shop();
machine.position.set(9.6, 0, -0.8);
machine.rotation.y = -0.3;
machine.scale.setScalar(1.04);
scene.add(machine);

// ---- the wallet, inside amber, up where we keep it
const orb = new THREE.Group();
const purse = OBJECTS.wallet();
purse.scale.setScalar(0.56);
purse.position.y = -1.15;
orb.add(purse);
const shell = new THREE.Mesh(new THREE.SphereGeometry(2.25, 96, 64), new THREE.ShaderMaterial({
  uniforms: { power: { value: 1 } }, transparent: true, depthWrite: false,
  vertexShader: "varying vec3 n, e; void main() { vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; e = -p.xyz; gl_Position = projectionMatrix * p; }",
  fragmentShader: `uniform float power; varying vec3 n, e;
    void main() {
      vec3 N = normalize(n), E = normalize(e);
      float f = pow(1.0 - max(dot(N, E), 0.0), 2.3);
      float spot = pow(max(dot(reflect(-normalize(vec3(-0.45, 0.85, 0.5)), N), E), 0.0), 60.0) + 0.35 * pow(max(dot(reflect(-normalize(vec3(0.7, -0.5, 0.4)), N), E), 0.0), 22.0);
      vec3 c = mix(vec3(0.9, 0.34, 0.03), vec3(1.0, 0.62, 0.16), f) * (0.5 + 1.5 * f) * power + vec3(1.0, 0.93, 0.78) * spot * 1.6;
      gl_FragColor = vec4(c, clamp(0.16 + 0.75 * f + spot, 0.0, 1.0));
    }`,
}));
shell.scale.set(1.12, 0.95, 1);
orb.add(shell);
scene.add(orb);
const orbLight = new THREE.PointLight(0xffa640, 0, 26, 1.4);
scene.add(orbLight);

// ---- how much battery is left, over its back
const sign = new THREE.Group();
const lampOf = (c, p = 1) => mat(c, { emissive: c, emissiveIntensity: p });
box(sign, 3.1, 1.42, 0.12, mat(0x8d9a92, { metalness: 0.6, roughness: 0.4 }), 0, -0.71, -0.06, 0.2);
box(sign, 2.9, 1.24, 0.2, M.black, 0, -0.62, 0, 0.2);
box(sign, 0.2, 0.5, 0.18, M.black, 1.53, -0.25, 0, 0.06);
const bars = [0, 1, 2, 3].map((i) => box(sign, 0.5, 0.86, 0.1, mat(0x222222), -0.99 + i * 0.66, -0.43, 0.1, 0.07).material);
scene.add(sign);
const low = new THREE.Color(0xff3010), full = new THREE.Color(0x35ff8f), off = new THREE.Color(0x1c2220);

// ---- the request, by Wi-Fi
const arcs = [0, 1, 2, 3].map(() => {
  const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.075, 12, 48, 1.7), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x4dffa5).multiplyScalar(2.6), transparent: true, depthWrite: false, fog: false }));
  m.geometry.rotateZ(-0.85);
  scene.add(m);
  return m;
});
const askLight = new THREE.PointLight(0x3dff9a, 0, 14, 1.6);
const okLight = new THREE.PointLight(0x4dffa5, 0, 18, 1.4);
okLight.position.set(9.4, 6.6, 4.6);
const shopGlow = new THREE.PointLight(0xffe2ab, 30, 15, 1.5);
shopGlow.position.set(7.8, 4.8, 4.6);
const eyeLight = new THREE.PointLight(0x4dffa5, 0, 16, 1.5);
scene.add(askLight, okLight, shopGlow, eyeLight);

const coin = OBJECTS.coin();
coin.scale.setScalar(0.52);
coin.position.y = -2 * 0.52;
const coinPivot = new THREE.Group();
coinPivot.add(coin);
scene.add(coinPivot);
const food = OBJECTS.battery(0.6);
food.position.y = -2.1 * 0.6;
const foodPivot = new THREE.Group();
foodPivot.add(food);
scene.add(foodPivot);

// ---- fireflies
const dot = document.createElement("canvas");
dot.width = dot.height = 64;
const k2 = dot.getContext("2d"), gr = k2.createRadialGradient(32, 32, 0, 32, 32, 32);
gr.addColorStop(0, "rgba(255,240,190,1)");
gr.addColorStop(0.25, "rgba(255,200,90,.6)");
gr.addColorStop(1, "rgba(255,180,60,0)");
k2.fillStyle = gr;
k2.fillRect(0, 0, 64, 64);
let seed = 9;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const dotMap = new THREE.CanvasTexture(dot);
const flies = Array.from({ length: 46 }, () => {
  const f = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotMap, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  f.userData = { x: -21 + rnd() * 42, y: 0.8 + rnd() * 13, z: -14 + rnd() * 21, p: rnd() * TAU, n: 1 + Math.floor(rnd() * 2), r: 0.12 + rnd() * 0.3 };
  scene.add(f);
  return f;
});

const sparks = Array.from({ length: 34 }, () => {
  const p = new THREE.Sprite(new THREE.SpriteMaterial({ map: dotMap, color: new THREE.Color(1.2, 3, 1.8), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  p.userData = { a: rnd() * TAU, v: 0.35 + rnd() * 0.9 };
  scene.add(p);
  return p;
});
const biteLight = new THREE.PointLight(0x7dffb8, 0, 16, 1.5);
scene.add(biteLight);
const mouth = new THREE.Vector3();

const cam = new THREE.PerspectiveCamera(24, W / H, 0.5, 200);
const light = s.lights(scene, new THREE.Vector3(0, 4, 0), 19, { key: 2.5, sky: 0.85, rim: 2.8, ambient: 0.42, softness: 0.12, map: 3072, from: [-0.62, 1.25, 1.0] });
const STOP = -5.1, BOW = 0.5;
const slot = new THREE.Vector3(11.0, 5.2, 1.7);
const world = new THREE.Vector3();

function pose(t) {
  const loop = (t / SECONDS) * TAU;
  // ---- 1. it walks in, hungry
  const w = span(t, -0.3, 2.7), go = 1 - (1 - w) ** 1.7;
  const x = lerp(-16.5, STOP, go);
  const walking = 1 - ease(span(t, 2.15, 2.7));
  const bow = ease(span(t, 6.1, 6.6)) * (1 - ease(span(t, 6.85, 7.35)));
  const bite = ease(span(t, 6.15, 6.5)) * (1 - 0.42 * ease(span(t, 6.68, 6.8))) * (1 - ease(span(t, 7.36, 7.44)));
  const chew = Math.max(0, Math.sin(span(t, 7.44, 8.05) * TAU * 1.5)) * 0.22;
  const hungry = Math.sin(span(t, 2.75, 3.2) * Math.PI) * 0.34;
  const roar = ease(span(t, 8.15, 8.4)) * (1 - ease(span(t, 9.15, 9.55)));
  const awake = ease(span(t, 7.5, 7.95));
  const flicker = 0.3 + 0.14 * Math.sin(t * 9) * Math.sin(t * 23);
  rex.position.x = x;
  rex.userData.pose({ step: x / (3.6 * 1.06), walk: walking, bow: bow * BOW, jaw: clamp(bite * 0.95 + chew + hungry + roar + roar * Math.sin(t * 60) * 0.03), look: -0.35 * walking - 0.12 * (1 - awake) + roar * 0.8 + ease(span(t, 6.9, 7.35)) * (1 - ease(span(t, 7.5, 7.9))) * 0.55 + ease(span(t, 3.6, 4.2)) * (1 - ease(span(t, 4.9, 5.4))) * 0.5, sway: t * 0.35, light: lerp(flicker * 0.5, 1, awake) + roar * 0.5, breathe: Math.sin(t * 3) });
  const { esp, eye, head } = rex.userData.parts;
  rex.updateMatrixWorld(true);

  // the battery sign
  const charge = lerp(1, 4, ease(span(t, 7.45, 8.15)));
  const blink = charge > 1.02 ? 1 : 0.35 + 0.65 * (Math.sin(t * TAU * 1.5) > -0.2 ? 1 : 0);
  bars.forEach((m, i) => {
    const on = clamp(charge - i) * (i === 0 ? blink : 1), c = charge < 1.7 ? low : full;
    m.color.copy(off).lerp(c, on);
    m.emissive.copy(c).multiplyScalar(on * 1.7);
  });
  sign.position.set(x - 1.4, 9.0 + Math.sin(loop * 2) * 0.12 - bow * 0.8, 0.6);
  sign.rotation.y = 0.1;

  // ---- 2. it asks by Wi-Fi, and the wallet pays
  orb.position.set(6.1, 12.0 + Math.sin(loop * 2 + 1) * 0.18, -0.6);
  const ask = ease(span(t, 2.7, 3.0)) * (1 - ease(span(t, 3.7, 4.1)));
  esp.getWorldPosition(world);
  const a = world.clone().add(new THREE.Vector3(0.4, 0.4, 0.6)), b = orb.position.clone();
  const dir = Math.atan2(b.y - a.y, b.x - a.x);
  arcs.forEach((m, i) => {
    const u = span(t, 2.75 + i * 0.17, 3.55 + i * 0.17);
    m.visible = u > 0 && u < 1;
    m.position.lerpVectors(a, b, u * 0.8);
    m.position.z = lerp(1.9, 1.2, u);
    m.rotation.z = dir;
    m.scale.setScalar(0.5 + Math.sin(u * Math.PI) * 0.9);
    m.material.opacity = Math.sin(u * Math.PI) ** 0.6;
  });
  askLight.position.set(a.x, a.y + 0.4, a.z + 1.6);
  askLight.intensity = ask * 26;
  const pay = ease(span(t, 3.45, 3.8)) * (1 - ease(span(t, 4.7, 5.3)));
  shell.material.uniforms.power.value = 0.85 + pay * 0.55;
  const hop = Math.sin(span(t, 3.55, 3.95) * Math.PI);
  orb.scale.setScalar(0.8 * (1 + hop * 0.09));
  purse.rotation.y = Math.sin(loop) * 0.22;
  orbLight.position.copy(orb.position).add(new THREE.Vector3(-1.5, 2.2, 5.5));
  orbLight.intensity = 9 + pay * 4;
  const rise = ease(span(t, 3.7, 4.15)), fly = ease(span(t, 4.1, 5.0));
  coinPivot.visible = t > 3.7 && t < 5.05;
  coinPivot.position.lerpVectors(new THREE.Vector3(orb.position.x + rise * 1.2, orb.position.y - 0.3 + rise * 0.3, orb.position.z + rise * 2.6), slot, fly);
  coinPivot.position.y += Math.sin(fly * Math.PI) * 1.3;
  coinPivot.position.z += Math.sin(fly * Math.PI) * 1.6;
  coinPivot.rotation.y = rise * Math.PI + fly * TAU * 1.5;
  coinPivot.scale.setScalar(Math.max(0.001, ease(span(t, 3.7, 3.95)) * lerp(1, 0.4, ease(span(t, 4.7, 5.02)))));

  // ---- 3. the machine was paid: it delivers
  const ok = ease(span(t, 5.0, 5.15)) * (1 - ease(span(t, 6.1, 7.0)));
  okLight.intensity = ok * 60;
  shopGlow.intensity = 30 + ok * 26;
  machine.userData.pose(ok > 0 ? 0.25 * ok : 0);
  machine.rotation.z = Math.sin(span(t, 5.05, 5.5) * Math.PI * 4) * 0.009 * (1 - span(t, 5.05, 5.5));
  const o = span(t, 5.3, 6.3), roll = 1 - (1 - o) ** 2, stand = ease(span(t, 6.2, 6.5));
  const FX = 1.55;
  foodPivot.visible = t > 5.3 && t < 7.42;
  foodPivot.position.set(lerp(8.4, FX, roll), lerp(1.9, 0.76, bounce(span(t, 5.3, 5.95))), lerp(1.3, 1.5, roll));
  foodPivot.rotation.set(Math.PI / 2, roll * TAU * 1.4, 0);
  if (stand > 0) {
    foodPivot.rotation.set(lerp(Math.PI / 2, 0, stand), roll * TAU * 1.4, 0);
    foodPivot.position.y = lerp(0.76, 1.28, stand) + Math.sin(stand * Math.PI) * 0.5;
    foodPivot.position.z = lerp(1.5, 0.1, stand);
  }
  foodPivot.scale.setScalar(ease(span(t, 5.3, 5.42)));
  // caught between the teeth, lifted and crunched
  const grab = ease(span(t, 6.52, 6.72));
  mouth.set(2.05, -0.72, 0);
  head.localToWorld(mouth);
  if (grab > 0) {
    foodPivot.position.lerp(mouth, grab);
    foodPivot.rotation.set(0, roll * TAU * 1.4, grab * 1.25);
    foodPivot.scale.setScalar(lerp(1, 0.8, grab));
  }
  const crunch = span(t, 7.4, 7.95);
  sparks.forEach((p, i) => {
    p.visible = crunch > 0 && crunch < 1;
    const { a, v } = p.userData;
    p.position.set(mouth.x + Math.cos(a) * v * crunch * 4, mouth.y + Math.sin(a) * v * crunch * 4 - crunch * crunch * 3.5, 1.2 + (i % 5) * 0.2);
    p.scale.setScalar((1 - crunch) * (0.5 + (i % 3) * 0.25));
  });
  biteLight.position.set(mouth.x, mouth.y, 3);
  biteLight.intensity = Math.sin(clamp(crunch * 1.6) * Math.PI) * 70;

  head.getWorldPosition(world);
  eyeLight.position.set(world.x + 2, world.y + 0.6, 3.2);
  eyeLight.intensity = awake * 9 + roar * 34;

  for (const f of flies) {
    const u = f.userData, k = loop * u.n + u.p;
    // the roar pushes them away
    const dx = u.x - world.x, dy = u.y - world.y, dd = Math.hypot(dx, dy) + 0.001, push = roar * 3.4 * Math.exp(-dd / 9);
    f.position.set(u.x + Math.sin(k) * 0.7 + (dx / dd) * push, u.y + Math.cos(k) * 0.5 + (dy / dd) * push, u.z);
    f.scale.setScalar(u.r * (0.7 + 0.5 * Math.sin(k * 2) + roar * 0.5));
  }

  // the camera follows a little, and trembles with the roar
  const shake = roar * 0.05;
  cam.position.set(lerp(-1.6, 0.7, ease(span(t, 0, 5.5))) - ease(span(t, 7.3, 8.4)) * 1.3 + Math.sin(t * 71) * shake, 7.6 + Math.sin(t * 83) * shake, 42 - ease(span(t, 7.3, 8.4)) * 2.2);
  cam.lookAt(lerp(-0.6, 0.35, ease(span(t, 0, 5.5))) - ease(span(t, 7.3, 8.4)) * 1.1, 5.75, 0);
}

export function frame(t, n = 14, blur = 0.5 / 30) {
  const fade = ease(span(t, 0, 0.45)) * (1 - ease(span(t, SECONDS - 0.4, SECONDS - 0.02)));
  s.shoot(scene, cam, n, (i, c) => {
    pose(t + (blur * i) / c);
    light(i, c);
  }, { lens: 0.13, focus: 41, time: t, fade });
}

/** Saves the frames from, from + step… Three tabs with step 3 finish sooner than one. */
export async function film(from = 0, step = 1) {
  for (let i = from; i < SECONDS * 30; i += step) {
    frame(i / 30, 18);
    await s.save(`frames/${String(i).padStart(4, "0")}.jpg`, "image/jpeg", 0.95);
  }
}
