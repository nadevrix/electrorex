// Objects of the Electrorex website, modelled with code. The same models are in the pictures of the site
// (tools/art draws them) and, alive, in the simulator of the dashboard (machineScene.ts).
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const loader = new THREE.TextureLoader();
const tex = async (name, rx = 1, ry = 1) => {
  const t = await loader.loadAsync(`/art/${name}.webp`);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  return t;
};
const T = { amber: await tex("amber"), slate: await tex("slate", 0.5, 0.5), stone: await tex("limestone", 0.5, 0.5), bone: await tex("bone", 0.6, 0.6), clay: await tex("strata", 0.5, 0.5) };

const mat = (color, o = {}) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.55, metalness: 0, ...o });
/** Resin: it glows from inside and gets darker and redder where it turns away from the eye. */
const resinous = (m) => {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
      float facing = clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
      float lum = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1));
      diffuseColor.rgb = mix(vec3(0.30, 0.085, 0.004), diffuseColor.rgb * vec3(0.92, 1.45, 1.6), smoothstep(0.0, 0.8, facing));
      totalEmissiveRadiance += vec3(1.0, 0.46, 0.04) * lum * 0.6 * smoothstep(0.3, 1.0, facing);`);
  };
  return m;
};
const M = {
  black: mat(0x14191a, { roughness: 0.5 }),
  rubber: mat(0x1b2021, { roughness: 0.75 }),
  dark: mat(0x232b27, { roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
  slate: mat(0xb9c4bb, { map: T.slate, roughness: 0.8 }),
  stone: mat(0xffffff, { map: T.stone, roughness: 0.9 }),
  white: mat(0xf1efe6, { roughness: 0.45, clearcoat: 0.3 }),
  steel: mat(0xd5d8d6, { metalness: 0.95, roughness: 0.28 }),
  shield: mat(0xc3c7c5, { metalness: 0.85, roughness: 0.38 }),
  gold: mat(0xe0b04a, { metalness: 0.95, roughness: 0.25 }),
  green: mat(0x1f9a5b, { metalness: 0.35, roughness: 0.35, clearcoat: 0.6 }),
  leaf: mat(0x2ca866, { roughness: 0.4, clearcoat: 0.5 }),
  rust: mat(0xb03a20, { roughness: 0.45, clearcoat: 0.4 }),
  glow: mat(0x35ff8f, { emissive: 0x2bff88, emissiveIntensity: 1.6 }),
  amber: resinous(mat(0xffb84d, { map: T.amber, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.06 })),
  resin: mat(0x5a2703, { roughness: 0.3, clearcoat: 0.8 }),
};

const add = (g, geo, m, x = 0, y = 0, z = 0) => {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  g.add(mesh);
  return mesh;
};
/** Box standing on y. */
const box = (g, w, h, d, m, x = 0, y = 0, z = 0, r = 0.05) => add(g, new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), m, x, y + h / 2, z);
const cyl = (g, r, h, m, x = 0, y = 0, z = 0, r2 = r) => add(g, new THREE.CylinderGeometry(r2, r, h, 64), m, x, y + h / 2, z);
const lathe = (g, pts, m, x = 0, y = 0, z = 0) => add(g, new THREE.LatheGeometry(pts.map(([a, b]) => new THREE.Vector2(a, b)), 96), m, x, y, z);
const tube = (g, pts, r, m) => add(g, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p))), 120, r, 20), m);
const extrude = (g, shape, depth, m, bevel = 0.04) => {
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 5, curveSegments: 40 });
  return add(g, geo, m);
};
/** Picture drawn with canvas. */
const paint = (w, h, draw, o = {}) => {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const k = c.getContext("2d");
  draw(k, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return mat(0xffffff, { map: t, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, ...o });
};
const decalTop = (g, w, d, m, x, y, z) => {
  const p = add(g, new THREE.PlaneGeometry(w, d), m, x, y, z);
  p.rotation.x = -Math.PI / 2;
  p.castShadow = false;
  return p;
};
const decalFront = (g, w, h, m, x, y, z) => {
  const p = add(g, new THREE.PlaneGeometry(w, h), m, x, y, z);
  p.castShadow = false;
  return p;
};
const roundRect = (w, h, r) => {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y).lineTo(x + w - r, y).quadraticCurveTo(x + w, y, x + w, y + r).lineTo(x + w, y + h - r).quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h).quadraticCurveTo(x, y + h, x, y + h - r).lineTo(x, y + r).quadraticCurveTo(x, y, x + r, y);
  return s;
};

// ------------------------------------------------------------------------------------------------ Boards
const pcb = (g, w, d, color, silk, holes = []) => {
  const s = roundRect(w, d, 0.28);
  for (const [x, z] of holes) {
    const h = new THREE.Path();
    h.absarc(x, -z, 0.15, 0, Math.PI * 2);
    s.holes.push(h);
    const ring = add(g, new THREE.TorusGeometry(0.19, 0.045, 12, 40), M.gold, x, 0.17, z);
    ring.rotation.x = Math.PI / 2;
  }
  const m = extrude(g, s, 0.12, mat(color, { roughness: 0.42, clearcoat: 0.55, clearcoatRoughness: 0.3 }), 0.02);
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.02;
  decalTop(g, w, d, paint(1024, Math.round((1024 * d) / w), silk, { roughness: 0.5 }), 0, 0.165, 0);
};
const traces = (k, w, h, color, n = 26, seed = 3) => {
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  k.strokeStyle = color;
  k.lineWidth = 5;
  k.lineJoin = "round";
  for (let i = 0; i < n; i++) {
    const x = rnd() * w, y = rnd() * h, l = 60 + rnd() * 160, q = (rnd() > 0.5 ? 1 : -1) * 34, dir = rnd() > 0.5 ? 1 : -1;
    k.beginPath();
    k.moveTo(x, y);
    k.lineTo(x + dir * l * 0.5, y);
    k.lineTo(x + dir * (l * 0.5 + 34), y + q);
    k.lineTo(x + dir * (l + 34), y + q);
    k.stroke();
    k.beginPath();
    k.arc(x, y, 8, 0, 7);
    k.stroke();
  }
};
const pins = (g, n, step, x0, z, base = M.rubber, h = 0.75) => {
  box(g, n * step, 0.26, 0.26, base, x0 + ((n - 1) * step) / 2, 0.16, z, 0.03);
  for (let i = 0; i < n; i++) box(g, 0.085, h, 0.085, M.gold, x0 + i * step, 0.16, z, 0.03);
};
const label = (text, w = 512, h = 256, size = 120, color = "#2a2f2d") => paint(w, h, (k) => {
  k.fillStyle = color;
  k.font = `800 ${size}px Schibsted`;
  k.textAlign = "center";
  k.textBaseline = "middle";
  k.fillText(text, w / 2, h / 2);
});
const smd = (g, list) => list.forEach(([x, z, w = 0.22, d = 0.12, c]) => box(g, w, 0.09, d, c ?? mat(0xb99a6b), x, 0.16, z, 0.02));
const button = (g, x, z) => {
  box(g, 0.42, 0.16, 0.42, M.steel, x, 0.16, z, 0.03);
  cyl(g, 0.11, 0.1, M.black, x, 0.32, z);
};

function esp32() {
  const g = new THREE.Group();
  pcb(g, 5.6, 2.9, 0x161c1c, (k, w, h) => traces(k, w, h, "rgba(90,160,125,.32)"), [[-2.55, -1.2], [2.55, -1.2], [-2.55, 1.2], [2.55, 1.2]]);
  pins(g, 15, 0.31, -2.17, -1.19);
  pins(g, 15, 0.31, -2.17, 1.19);
  box(g, 2.45, 0.09, 1.75, M.black, 1.35, 0.16, 0, 0.03);
  box(g, 1.75, 0.3, 1.55, M.shield, 1.05, 0.22, 0, 0.05);
  decalTop(g, 1.6, 0.8, label("ESP32", 512, 256, 150), 1.05, 0.53, 0);
  decalTop(g, 0.62, 1.5, paint(256, 620, (k, w, h) => {
    k.strokeStyle = "#e0b04a";
    k.lineWidth = 30;
    k.beginPath();
    k.moveTo(40, 40);
    for (let i = 0; i < 5; i++) k.lineTo(i % 2 ? 40 : 215, 40 + i * 110), k.lineTo(i % 2 ? 40 : 215, 150 + i * 110);
    k.stroke();
  }, { metalness: 0.6, roughness: 0.35 }), 2.27, 0.26, 0);
  box(g, 0.75, 0.33, 0.95, M.steel, -2.65, 0.16, 0, 0.15);
  box(g, 0.05, 0.17, 0.68, M.black, -3.02, 0.24, 0, 0.02);
  button(g, -2.05, -0.62);
  button(g, -2.05, 0.62);
  box(g, 0.62, 0.14, 0.62, M.black, -1.05, 0.16, 0.05, 0.03);
  smd(g, [[-0.45, -0.6], [-0.45, 0.6], [-1.3, -0.6], [-1.3, 0.65], [-0.35, 0, 0.14, 0.3]]);
  box(g, 0.16, 0.1, 0.12, M.glow, -0.75, 0.16, -0.6, 0.03);
  return g;
}
function esp8266() {
  const g = new THREE.Group();
  pcb(g, 3.9, 2.9, 0x15427d, (k, w, h) => traces(k, w, h, "rgba(160,200,255,.32)", 20, 8), [[-1.7, -1.2], [-1.7, 1.2]]);
  pins(g, 8, 0.36, -1.15, -1.17);
  pins(g, 8, 0.36, -1.15, 1.17);
  box(g, 1.9, 0.09, 1.55, M.black, 0.85, 0.16, 0, 0.03);
  box(g, 1.3, 0.3, 1.35, M.shield, 0.62, 0.22, 0, 0.05);
  decalTop(g, 1.24, 0.6, label("ESP8266", 512, 256, 116), 0.62, 0.53, 0);
  decalTop(g, 0.42, 1.3, paint(200, 620, (k) => {
    k.strokeStyle = "#e0b04a";
    k.lineWidth = 28;
    k.beginPath();
    k.moveTo(40, 40);
    for (let i = 0; i < 5; i++) k.lineTo(i % 2 ? 40 : 160, 40 + i * 110), k.lineTo(i % 2 ? 40 : 160, 150 + i * 110);
    k.stroke();
  }, { metalness: 0.6, roughness: 0.35 }), 1.57, 0.26, 0);
  box(g, 0.6, 0.27, 0.8, M.steel, -1.85, 0.16, 0, 0.08);
  box(g, 0.05, 0.12, 0.56, M.black, -2.14, 0.23, 0, 0.02);
  button(g, -1.1, 0.55);
  smd(g, [[-0.9, -0.5], [-0.5, -0.5], [-0.55, 0.2], [-0.55, 0.55]]);
  box(g, 0.16, 0.1, 0.12, M.glow, -0.95, 0.16, -0.1, 0.03);
  return g;
}
function arduino() {
  const g = new THREE.Group();
  pcb(g, 6.9, 5.3, 0x0a7480, (k, w, h) => {
    traces(k, w, h, "rgba(190,240,240,.25)", 40, 5);
    k.fillStyle = "#f4f4ee";
    k.font = "800 118px Schibsted";
    k.fillText("UNO", w * 0.6, h * 0.42);
  }, [[-2.1, -2.3], [3.1, -1.4], [3.1, 1.2], [-2.0, 2.3]]);
  box(g, 1.65, 1.08, 1.25, M.steel, -3.0, 0.16, -1.3, 0.06);
  box(g, 0.05, 0.72, 0.85, M.black, -3.82, 0.34, -1.3, 0.04);
  box(g, 1.4, 1.0, 0.95, M.black, -2.9, 0.16, 1.75, 0.08);
  const jack = cyl(g, 0.3, 0.1, M.steel, -3.6, 0.6, 1.75);
  jack.rotation.z = Math.PI / 2;
  const header = (n, x, z) => {
    const w = n * 0.255;
    box(g, w, 0.82, 0.26, M.rubber, x + w / 2, 0.16, z, 0.03);
    decalTop(g, w, 0.26, paint(n * 64, 64, (k) => {
      for (let i = 0; i < n; i++) k.fillStyle = "#050606", k.fillRect(i * 64 + 16, 16, 32, 32), k.fillStyle = "#c79a3f", k.fillRect(i * 64 + 24, 24, 16, 16);
    }), x + w / 2, 0.985, z);
  };
  header(10, -1.35, -2.4);
  header(8, 1.35, -2.4);
  header(8, -0.95, 2.4);
  header(6, 1.45, 2.4);
  box(g, 3.5, 0.36, 0.72, M.black, 1.2, 0.3, 1.35, 0.05);
  for (let i = 0; i < 14; i++) for (const s of [-1, 1]) box(g, 0.09, 0.3, 0.05, M.steel, -0.36 + i * 0.24, 0.16, 1.35 + s * 0.4, 0.01);
  box(g, 0.6, 0.14, 0.6, M.black, -1.3, 0.16, -0.9, 0.03);
  box(g, 0.95, 0.24, 0.35, M.steel, -1.25, 0.16, 0.2, 0.12);
  cyl(g, 0.3, 0.55, M.steel, -1.65, 0.16, 1.1);
  button(g, -1.75, -1.9);
  pins(g, 3, 0.25, 2.7, -0.2);
  pins(g, 3, 0.25, 2.7, 0.1);
  box(g, 0.2, 0.1, 0.14, M.glow, 2.4, 0.16, -1.0, 0.03);
  smd(g, [[0.2, -1.4], [0.6, -1.4], [-0.4, -0.2], [0, -0.2], [2.0, 0.4], [2.0, 0.1]]);
  return g;
}
function raspberry() {
  const g = new THREE.Group();
  pcb(g, 8.5, 5.6, 0x11733a, (k, w, h) => traces(k, w, h, "rgba(200,255,215,.22)", 48, 11), [[-3.9, -2.45], [1.9, -2.45], [-3.9, 2.45], [1.9, 2.45]]);
  box(g, 5.1, 0.28, 0.52, M.rubber, -1.0, 0.16, -2.4, 0.03);
  for (let i = 0; i < 20; i++) for (const s of [-1, 1]) box(g, 0.075, 0.78, 0.075, M.gold, -3.42 + i * 0.255, 0.16, -2.4 + s * 0.13, 0.02);
  for (const z of [-1.75, 0.05]) {
    box(g, 1.85, 1.5, 1.4, M.steel, 3.55, 0.16, z, 0.07);
    for (const y of [0.3, 0.98]) box(g, 0.06, 0.5, 1.08, mat(0x1b5fb0), 4.47, y, z, 0.03);
  }
  box(g, 2.1, 1.3, 1.55, M.steel, 3.45, 0.16, 1.85, 0.07);
  box(g, 0.06, 0.85, 1.1, M.black, 4.5, 0.35, 1.85, 0.04);
  box(g, 1.55, 0.24, 1.55, M.shield, -1.1, 0.16, -0.25, 0.05);
  box(g, 1.45, 0.16, 1.15, M.black, 0.95, 0.16, -0.25, 0.04);
  box(g, 0.95, 0.12, 0.95, M.black, 1.35, 0.16, 1.35, 0.03);
  box(g, 0.9, 0.33, 0.7, M.steel, -3.2, 0.16, 2.6, 0.14);
  for (const x of [-1.85, -0.5]) box(g, 0.72, 0.34, 0.72, M.steel, x, 0.16, 2.6, 0.06);
  box(g, 0.24, 0.5, 1.6, M.rubber, 0.45, 0.16, 1.9, 0.04);
  box(g, 0.24, 0.5, 1.6, M.rubber, -3.8, 0.16, 0.1, 0.04);
  smd(g, [[-2.6, 0.9], [-2.6, 1.3], [-2.2, 1.3], [-0.3, 1.2], [-0.7, 1.2], [-2.8, -0.9], [-2.4, -0.9]]);
  box(g, 0.2, 0.1, 0.14, M.glow, -3.9, 0.16, 1.5, 0.03);
  return g;
}

// ------------------------------------------------------------------------------------------------ Things that move
function coin() {
  const g = new THREE.Group();
  const c = new THREE.Group();
  const body = lathe(c, [[0, -0.2], [1.5, -0.2], [1.62, -0.26], [1.86, -0.26], [2, -0.14], [2, 0.14], [1.86, 0.26], [1.62, 0.26], [1.5, 0.2], [0, 0.2]], M.amber);
  body.rotation.x = Math.PI / 2;
  const face = add(c, new THREE.CircleGeometry(1.5, 96), M.amber, 0, 0, 0.205);
  face.castShadow = false;
  const poly = (pts) => {
    const s = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
    return s;
  };
  for (const pts of [[[0, 1.22], [0.72, 0.02], [0, -0.38]], [[0, 1.22], [-0.72, 0.02], [0, -0.38]], [[0.72, -0.22], [0, -0.62], [0, -1.22]], [[-0.72, -0.22], [0, -0.62], [0, -1.22]]]) {
    extrude(c, poly(pts), 0.08, M.resin, 0.025).position.z = 0.2;
  }
  g.userData.pose = (u) => c.rotation.set(-0.1, -0.5 + u * Math.PI * 2, 0.06);
  c.rotation.set(-0.1, -0.5, 0.06);
  c.position.y = 2;
  g.add(c);
  g.userData.view = [0.12, 0.28, 1];
  return g;
}
/** A coin slot that takes real money: the coin drops and the light answers. */
function coinbox() {
  const g = new THREE.Group();
  box(g, 3.6, 5.2, 2.2, M.dark, 0, 0, 0, 0.22);
  box(g, 3.62, 0.5, 2.22, M.green, 0, 4.2, 0, 0.12);
  box(g, 2.7, 1.5, 0.16, M.steel, 0, 2.35, 1.1, 0.12);
  box(g, 0.2, 1.12, 0.1, M.black, 0, 2.54, 1.18, 0.05);
  box(g, 2.0, 0.95, 0.12, M.black, 0, 0.62, 1.08, 0.1);
  decalFront(g, 2.7, 0.5, label("INSERT COIN", 1024, 190, 118, "#f3eedc"), 0, 4.45, 1.125);
  const lamp = add(g, new THREE.SphereGeometry(0.16, 24, 24), M.glow.clone(), 0.95, 3.55, 1.24);
  lamp.scale.z = 0.5;
  // real money: silver, not amber
  const coin = new THREE.Group();
  const disc = add(coin, new THREE.CylinderGeometry(0.62, 0.62, 0.12, 64), M.gold);
  disc.rotation.z = Math.PI / 2;
  for (const s of [1, -1]) {
    const face = add(coin, new THREE.TorusGeometry(0.5, 0.035, 12, 56), M.gold, s * 0.065, 0, 0);
    face.rotation.y = Math.PI / 2;
  }
  g.add(coin);
  g.userData.pose = (u) => {
    const s = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));
    const come = s(u / 0.3), go = s((u - 0.36) / 0.16);
    coin.position.set(0, 3.1 + (1 - come) * 1.6, 2.6 - go * 1.6 + (1 - come) * 0.6);
    coin.rotation.x = (1 - come) * -2.4;
    coin.scale.setScalar(Math.max(0.001, s(u / 0.12) * (1 - s((u - 0.5) / 0.03))));
    lamp.material.emissiveIntensity = 0.25 + 3.4 * s((u - 0.54) / 0.05) * (1 - s((u - 0.85) / 0.15));
  };
  g.userData.pose(0.34);
  g.userData.view = [0.62, 0.42, 1];
  return g;
}

/** What a robot eats. */
function battery(scale = 1) {
  const g = new THREE.Group();
  const wrap = paint(1024, 640, (k, w, h) => {
    k.fillStyle = "#14231b";
    k.fillRect(0, 0, w, h);
    const gr = k.createLinearGradient(0, 0, 0, h * 0.36);
    gr.addColorStop(0, "#ffb545");
    gr.addColorStop(1, "#e07d12");
    k.fillStyle = gr;
    k.fillRect(0, 0, w, h * 0.34);
    k.fillStyle = "#35c37a";
    k.fillRect(0, h * 0.34, w, 14);
    for (const x of [68, 580, 1092]) {
      k.fillStyle = "#4dffa0";
      k.beginPath();
      [[30, -150], [-84, 26], [-10, 26], [-32, 160], [86, -34], [12, -34]].forEach(([dx, dy]) => k.lineTo(x + dx, h * 0.68 + dy));
      k.fill();
    }
  }, { transparent: false, metalness: 0.35, roughness: 0.28, clearcoat: 0.8, polygonOffset: false });
  lathe(g, [[0, 0], [1.12, 0], [1.2, 0.08], [1.2, 0.2]], M.steel);
  add(g, new THREE.CylinderGeometry(1.2, 1.2, 3.7, 96, 1, true), wrap, 0, 2.05, 0);
  lathe(g, [[1.2, 3.9], [1.18, 3.99], [1.06, 4.04], [0.5, 4.04], [0.46, 4.08], [0.44, 4.36], [0.36, 4.42], [0, 4.42]], M.steel);
  g.scale.setScalar(scale);
  g.userData.view = [0.45, 0.42, 1];
  return g;
}
function ticket() {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  const w = 2.9, h = 1.6, r = 0.42;
  s.moveTo(-w, -h).lineTo(w, -h).lineTo(w, -r).absarc(w, 0, r, -Math.PI / 2, Math.PI / 2, true).lineTo(w, h).lineTo(-w, h).lineTo(-w, r).absarc(-w, 0, r, Math.PI / 2, -Math.PI / 2, true);
  const draw = (over) => paint(1160, 640, (k, W, H) => {
    k.strokeStyle = "rgba(74,34,3,.75)";
    k.lineWidth = 9;
    k.strokeRect(64, 64, W - 128, H - 128);
    k.setLineDash([16, 20]);
    k.beginPath();
    k.moveTo(W * 0.7, 64);
    k.lineTo(W * 0.7, H - 64);
    k.stroke();
    k.fillStyle = "#3a1a02";
    k.textAlign = "center";
    k.textBaseline = "middle";
    k.font = "400 250px Dela";
    k.fillText(over, W * 0.38, H * 0.52);
    k.save();
    k.translate(W * 0.82, H / 2);
    k.beginPath();
    for (let i = 0; i < 10; i++) k.lineTo(Math.sin((i * Math.PI) / 5) * (i % 2 ? 42 : 98), -Math.cos((i * Math.PI) / 5) * (i % 2 ? 42 : 98));
    k.fill();
    k.restore();
  });
  const one = (text, z, rot, x, y) => {
    const t = new THREE.Group();
    extrude(t, s, 0.14, resinous(mat(0xffc05c, { roughness: 0.3, clearcoat: 0.8, map: T.amberSmall })), 0.05);
    decalFront(t, w * 2, h * 2, draw(text), 0, 0, 0.2);
    t.rotation.z = rot;
    t.position.set(x, y, z);
    g.add(t);
  };
  one("41", -0.35, 0.3, 0.25, 2.55);
  one("42", 0.1, 0.1, 0, 2.2);
  g.userData.view = [-0.35, 0.18, 1];
  return g;
}
/** The wallet of a board: a real wallet, made of amber. */
function wallet() {
  const g = new THREE.Group();
  box(g, 5, 3.7, 1.15, M.amber, 0, 0, 0, 0.42);
  box(g, 4.6, 0.5, 0.75, M.resin, 0, 3.35, 0, 0.12);
  for (const [x, r] of [[-0.9, 0.05], [0.5, -0.04]]) {
    const note = box(g, 2.3, 1.5, 0.05, mat(0x8fc79f, { roughness: 0.85 }), x, 3.1, x * 0.08, 0.02);
    note.rotation.z = r;
  }
  const stitch = roundRect(4.45, 3.15, 0.36);
  const line = new THREE.LineDashedMaterial({ color: 0x5a2703, dashSize: 0.16, gapSize: 0.12 });
  const pts = stitch.getPoints(24).map((p) => new THREE.Vector3(p.x, p.y + 1.85, 0.6));
  for (const dy of [0, 0.012, 0.024]) {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map((p) => p.clone().add(new THREE.Vector3(dy, dy, 0)))), line);
    l.computeLineDistances();
    g.add(l);
  }
  box(g, 1.9, 1.15, 0.42, M.amber, 1.75, 1.28, 0.56, 0.2);
  const snap = cyl(g, 0.34, 0.16, M.steel, 0, 0, 0);
  snap.rotation.x = Math.PI / 2;
  snap.position.set(1.35, 1.86, 0.84);
  const gem = (p) => {
    const sh = new THREE.Shape();
    p.forEach(([x, y], k) => (k ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    extrude(g, sh, 0.05, M.resin, 0.02).position.set(-0.95, 1.85, 0.57);
  };
  gem([[0, 0.98], [0.58, 0.02], [0, -0.3], [-0.58, 0.02]]);
  gem([[0.58, -0.2], [0, -0.52], [-0.58, -0.2], [0, -0.98]]);
  g.userData.view = [0.42, 0.3, 1];
  return g;
}

function letter() {
  const g = new THREE.Group();
  const l = new THREE.Group();
  box(l, 4.6, 5.4, 0.22, new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: T.bone, roughness: 0.9, emissive: 0xfff4dc, emissiveIntensity: 0.16 }), 0, 0, 0, 0.1);
  decalFront(l, 4.6, 5.4, paint(920, 1080, (k, w, h) => {
    k.fillStyle = "#1b1e16";
    k.font = "800 104px Schibsted";
    k.textAlign = "center";
    k.fillText("door", w / 2, 220);
    k.fillText("opened", w / 2, 330);
    k.strokeStyle = "rgba(40,40,25,.35)";
    k.lineWidth = 16;
    k.lineCap = "round";
    for (const [y, x] of [[450, 780], [520, 780], [590, 560]]) k.beginPath(), k.moveTo(140, y), k.lineTo(x, y), k.stroke();
    k.strokeStyle = "#14613c";
    k.lineWidth = 18;
    k.beginPath();
    k.moveTo(130, 900);
    k.bezierCurveTo(200, 640, 300, 700, 230, 880);
    k.bezierCurveTo(210, 960, 330, 760, 350, 800);
    k.bezierCurveTo(370, 860, 320, 940, 420, 850);
    k.bezierCurveTo(450, 820, 470, 900, 530, 850);
    k.stroke();
  }), 0, 2.7, 0.125);
  const seal = new THREE.Group();
  const s = new THREE.Shape();
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * Math.PI * 2, r = 0.98 + 0.06 * Math.sin(a * 9) + 0.04 * Math.sin(a * 4 + 1);
    i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  extrude(seal, s, 0.16, M.amber, 0.1);
  const ck = new THREE.Shape();
  [[-0.52, 0.02], [-0.32, 0.22], [-0.1, 0], [0.38, 0.5], [0.58, 0.3], [-0.1, -0.42]].forEach(([x, y], i) => (i ? ck.lineTo(x, y) : ck.moveTo(x, y)));
  extrude(seal, ck, 0.1, M.resin, 0.03).position.z = 0.24;
  seal.position.set(1.35, 1.1, 0.12);
  l.add(seal);
  l.rotation.set(-0.06, 0, -0.05);
  g.add(l);
  g.userData.view = [-0.42, 0.22, 1];
  return g;
}

// ------------------------------------------------------------------------------------------------ Places
export function shop(sign = "BATTERIES", goods = () => battery(0.23)) {
  const g = new THREE.Group();
  box(g, 5, 8.6, 3.4, M.dark, 0, 0.25, 0, 0.32);
  for (const x of [-1.9, 1.9]) box(g, 0.7, 0.3, 2.6, M.black, x, 0, 0, 0.08);
  box(g, 5.04, 0.95, 3.44, M.green, 0, 7.55, 0, 0.3);
  decalFront(g, 3.6, 0.62, paint(900, 155, (k, w, h) => {
    k.fillStyle = "#fff6dc";
    k.font = '400 104px Dela, "Dela Gothic One"';
    k.textAlign = "center";
    k.textBaseline = "middle";
    k.fillText(sign, w / 2, h / 2, w * 0.96);
  }), 0, 8.02, 1.735);
  const win = box(g, 3.1, 4.9, 0.1, mat(0xfff2cf, { emissive: 0xffdf9e, emissiveIntensity: 0.55 }), -0.72, 2.35, 1.66, 0.05);
  win.receiveShadow = true;
  for (let r = 0; r < 3; r++) {
    box(g, 3.1, 0.1, 0.55, M.steel, -0.72, 2.42 + r * 1.62, 1.9, 0.03);
    for (let c = 0; c < 4; c++) {
      const x = -1.82 + c * 0.73;
      const b = goods();
      b.position.set(x, 2.52 + r * 1.62, 1.92);
      b.rotation.y = 0.25 - c * 0.1;
      g.add(b);
    }
  }
  for (const [w, h, x, y] of [[3.35, 0.14, -0.72, 7.2], [3.35, 0.14, -0.72, 2.25], [0.14, 5, -2.36, 2.3], [0.14, 5, 0.92, 2.3]]) box(g, w, h, 0.72, M.black, x, y, 1.95, 0.04);
  box(g, 0.95, 1.1, 0.12, M.black, 1.72, 5.6, 1.7, 0.08);
  const screen = box(g, 0.75, 0.55, 0.06, mat(0x35ff8f, { emissive: 0x2bff88, emissiveIntensity: 1.2 }), 1.72, 5.95, 1.77, 0.05);
  box(g, 0.95, 0.7, 0.16, M.amber, 1.72, 4.55, 1.72, 0.12);
  box(g, 0.1, 0.42, 0.08, M.resin, 1.72, 4.69, 1.79, 0.03);
  for (let i = 0; i < 6; i++) cyl(g, 0.11, 0.08, M.steel, 1.47 + (i % 2) * 0.5, 0, 0).position.set(1.47 + (i % 2) * 0.5, 4.1 - Math.floor(i / 2) * 0.36, 1.74), (g.children.at(-1).rotation.x = Math.PI / 2);
  box(g, 3.2, 1.1, 0.16, M.black, -0.72, 0.8, 1.68, 0.1);
  g.userData.pose = (u) => (screen.material.emissiveIntensity = 1.2 + 2.2 * Math.max(0, Math.sin(u * Math.PI * 2)));
  g.userData.view = [-0.5, 0.36, 1];
  return g;
}
function charger() {
  const g = new THREE.Group();
  box(g, 3.4, 0.35, 2.8, M.slate, 0, 0, 0, 0.12);
  box(g, 2.4, 7.4, 1.8, M.white, 0, 0.35, 0, 0.42);
  box(g, 2.02, 6.8, 0.14, M.dark, 0, 0.65, 0.88, 0.3);
  box(g, 1.5, 1.55, 0.08, mat(0x0c3b22, { emissive: 0x0f7a42, emissiveIntensity: 0.8 }), 0, 5.35, 0.94, 0.12);
  const b = new THREE.Shape();
  [[0.12, 0.62], [-0.38, -0.08], [-0.04, -0.08], [-0.12, -0.62], [0.38, 0.12], [0.04, 0.12]].forEach(([x, y], i) => (i ? b.lineTo(x, y) : b.moveTo(x, y)));
  const bolt = extrude(g, b, 0.05, M.glow.clone(), 0.02);
  bolt.position.set(0, 6.12, 1.0);
  box(g, 1.1, 0.7, 0.2, M.amber, 0, 4.05, 0.94, 0.14);
  tube(g, [[1.2, 3.4, 0.2], [2.1, 2.6, 0.5], [2.35, 1.2, 1], [1.7, 0.5, 1.7], [1.2, 1.3, 1.9], [1.35, 2.6, 1.5]], 0.17, M.rubber);
  const plug = box(g, 0.62, 1.25, 0.62, M.leaf, 1.38, 2.6, 1.45, 0.2);
  plug.rotation.z = -0.06;
  const way = new THREE.CatmullRomCurve3([[1.2, 3.4, 0.2], [2.1, 2.6, 0.5], [2.35, 1.2, 1], [1.7, 0.5, 1.7], [1.2, 1.3, 1.9], [1.35, 2.6, 1.5]].map((p) => new THREE.Vector3(...p)));
  const sparks = [0, 1, 2].map(() => add(g, new THREE.SphereGeometry(0.24, 24, 24), mat(0x35ff8f, { emissive: 0x2bff88, emissiveIntensity: 3 })));
  g.userData.pose = (u) => {
    bolt.material.emissiveIntensity = 1.4 + 1.6 * Math.sin(u * Math.PI * 2) ** 2;
    sparks.forEach((p, i) => {
      const k = (u + i / 3) % 1;
      p.position.copy(way.getPoint(k));
      p.scale.setScalar(0.35 + 0.65 * Math.sin(k * Math.PI));
    });
  };
  g.userData.rest = () => sparks.forEach((p) => p.scale.setScalar(0));
  cyl(g, 0.24, 0.3, M.steel, 1.42, 3.85, 1.45);
  g.userData.view = [-0.45, 0.36, 1];
  return g;
}
function barrier() {
  const g = new THREE.Group();
  box(g, 2.7, 0.3, 2.5, M.slate, 0, 0, 0, 0.1);
  box(g, 1.9, 4.6, 1.7, M.dark, 0, 0.3, 0, 0.3);
  box(g, 1.94, 0.6, 1.74, M.green, 0, 4.35, 0, 0.25);
  box(g, 1.1, 0.75, 0.12, M.amber, 0, 2.5, 0.85, 0.12);
  box(g, 1.1, 0.16, 0.08, M.glow, 0, 3.55, 0.86, 0.04);
  const arm = new THREE.Group();
  for (let i = 0; i < 8; i++) box(arm, 0.95, 0.52, 0.2, i % 2 ? M.white : M.rust, 0.3 + i * 0.94, -0.26, 0, 0.03);
  cyl(arm, 0.42, 0.5, M.steel, 0, 0, 0).rotation.x = Math.PI / 2;
  arm.position.set(0.2, 3.95, 1.05);
  arm.rotation.z = 0.62;
  g.add(arm);
  g.userData.pose = (u) => {
    const s = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));
    arm.rotation.z = 0.03 + 1.1 * (s((u - 0.05) / 0.35) - s((u - 0.6) / 0.35));
  };
  g.userData.view = [-0.12, 0.3, 1];
  return g;
}
function meter() {
  const g = new THREE.Group();
  box(g, 5.4, 4.2, 0.9, M.slate, 0, 0, 0, 0.45);
  const f = paint(1000, 760, (k) => {
    k.fillStyle = "#f7f1dd";
    k.beginPath();
    k.roundRect(20, 20, 960, 720, 60);
    k.fill();
    const arc = (a, b, c) => {
      k.strokeStyle = c;
      k.lineWidth = 92;
      k.beginPath();
      k.arc(500, 560, 330, Math.PI * a, Math.PI * b);
      k.stroke();
    };
    arc(1.04, 1.48, "#2ca866");
    arc(1.5, 1.72, "#ee9422");
    arc(1.74, 1.96, "#a3301a");
  }, { roughness: 0.6 });
  decalFront(g, 4.6, 3.5, f, 0, 2.1, 0.46);
  const n = box(g, 0.2, 1.75, 0.1, M.black, 0, 0, 0.55, 0.05);
  n.geometry.translate(0, 0.8, 0);
  n.position.set(0, 1.27, 0.55);
  g.userData.pose = (u) => {
    // It climbs to the limit, trembles against it, and starts again.
    const up = Math.min(1, u / 0.55), back = Math.max(0, (u - 0.8) / 0.2), k = (1 - (1 - up) ** 3) * (1 - back * back * (3 - 2 * back));
    n.rotation.z = 1.05 - k * 1.38 + (u > 0.5 && u < 0.8 ? Math.sin(u * 160) * 0.02 : 0);
  };
  n.rotation.z = 0.42;
  const hub = cyl(g, 0.34, 0.24, M.amber, 0, 0, 0);
  hub.rotation.x = Math.PI / 2;
  hub.position.set(0, 1.27, 0.6);
  g.userData.view = [0.4, 0.28, 1];
  return g;
}
function sensor() {
  const g = new THREE.Group();
  cyl(g, 1.3, 0.3, M.slate, 0, 0, 0, 1.15);
  cyl(g, 0.17, 6.6, M.steel, 0, 0.2, 0);
  for (let i = 0; i < 6; i++) lathe(g, [[0.35, 0], [1.05, -0.12], [1.12, -0.05], [0.95, 0.16], [0.3, 0.2]], M.white, 0, 3.3 + i * 0.33, 0);
  cyl(g, 0.9, 0.2, M.white, 0, 5.2, 0, 0.5);
  const rotor = new THREE.Group();
  g.userData.pose = (u) => (rotor.rotation.y = (-u * Math.PI * 2) / 3);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + 0.5;
    const arm = cyl(rotor, 0.06, 1.5, M.steel, Math.cos(a) * 0.75, 0, Math.sin(a) * 0.75);
    arm.position.y = 6.85;
    arm.rotation.set(0, -a, Math.PI / 2);
    const cup = add(rotor, new THREE.SphereGeometry(0.42, 40, 24, 0, Math.PI), M.leaf, Math.cos(a) * 1.6, 6.85, Math.sin(a) * 1.6);
    cup.material = mat(0x2ca866, { side: THREE.DoubleSide, roughness: 0.4, clearcoat: 0.5 });
    cup.rotation.y = -a;
  }
  cyl(g, 0.24, 0.45, M.steel, 0, 6.65, 0);
  g.add(rotor);
  box(g, 1.5, 1.7, 0.85, M.dark, 0, 1.15, 0.45, 0.15);
  box(g, 0.6, 0.12, 0.05, M.glow, 0, 2.4, 0.88, 0.02);
  box(g, 0.8, 0.5, 0.06, M.amber, 0, 1.45, 0.88, 0.08);
  g.userData.view = [0.4, 0.34, 1];
  return g;
}
function blocks() {
  const g = new THREE.Group();
  const glass = mat(0x0a7a45, { roughness: 0.12, transparent: true, opacity: 0.55, depthWrite: false, envMapIntensity: 0.6 });
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 3.3;
    box(g, 1.25, 1.25, 1.25, i === 1 ? M.amber : M.dark, x, 0.62, 0, 0.12);
    const c = box(g, 2.5, 2.5, 2.5, glass, x, 0, 0, 0.14);
    c.castShadow = i !== 9;
    if (i < 2) for (const z of [-0.35, 0.35]) {
      const l = cyl(g, 0.12, 1.1, M.steel, 0, 0, 0);
      l.rotation.z = Math.PI / 2;
      l.position.set(x + 1.65, 1.25, z);
    }
  }
  g.userData.view = [0.55, 0.5, 1];
  return g;
}

// ------------------------------------------------------------------------------------------------ Tools of the owner
function key(bow = M.amber) {
  const g = new THREE.Group();
  const k = new THREE.Group();
  const ring = new THREE.Shape();
  ring.absarc(0, 0, 1.35, 0, Math.PI * 2);
  const hole = new THREE.Path();
  hole.absarc(-0.42, 0, 0.56, 0, Math.PI * 2);
  ring.holes.push(hole);
  extrude(k, ring, 0.4, bow, 0.12).position.z = -0.2;
  const shaft = cyl(k, 0.27, 4, M.steel, 0, 0, 0);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(3.1, 0, 0);
  for (const [x, h] of [[3.7, 0.75], [4.35, 1.05], [4.95, 0.8]]) box(k, 0.36, h, 0.3, M.steel, x, -h - 0.1, 0, 0.05);
  const col = cyl(k, 0.42, 0.32, M.steel, 0, 0, 0);
  col.rotation.z = Math.PI / 2;
  col.position.set(1.55, 0, 0);
  const turn = new THREE.Group();
  turn.add(k);
  turn.rotation.set(0, -0.35, 0.62);
  turn.position.y = 1.7;
  g.add(turn);
  g.userData.pose = (u) => {
    const s = u * u * (3 - 2 * u);
    k.rotation.x = s * Math.PI * 2;
  };
  // All of metal, to go inside the amber: amber.py
  if (bow !== M.amber) k.traverse((o) => o.isMesh && (o.material = bow));
  g.userData.view = [-0.1, 0.25, 1];
  return g;
}
function padlock() {
  const g = new THREE.Group();
  box(g, 3.9, 3.2, 1.5, M.amber, 0, 0, 0, 0.45);
  const pts = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI - (i / 24) * Math.PI;
    pts.push([Math.cos(a) * 1.2, 4 + Math.sin(a) * 1.25, 0]);
  }
  const shackle = tube(g, [[-1.2, 2.2, 0], [-1.2, 3.5, 0], ...pts, [1.2, 3.5, 0], [1.2, 3.0, 0]], 0.3, M.steel);
  g.userData.pose = (u) => {
    const s = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));
    const open = s((u - 0.08) / 0.2) - s((u - 0.55) / 0.1);
    shackle.position.y = open * 0.75;
    shackle.position.x = -1.2 + 1.2 * Math.cos(open * 0.5);
    shackle.rotation.y = -open * 0.5;
  };
  const h = new THREE.Shape();
  h.absarc(0, 0.25, 0.38, -0.6, Math.PI + 0.6);
  h.lineTo(-0.3, -0.75).lineTo(0.3, -0.75);
  extrude(g, h, 0.03, M.resin, 0.01).position.set(0, 1.75, 0.74);
  g.userData.view = [0.42, 0.3, 1];
  return g;
}
function usb() {
  const g = new THREE.Group();
  tube(g, [[-3.6, 0.3, -1.6], [-2.6, 0.28, 0.9], [-0.6, 0.28, 1.5], [0.6, 0.28, -0.5], [-0.9, 0.28, -1.6], [-1.6, 0.6, -0.3], [-0.1, 0.42, 0.45], [1.5, 0.42, 0.45]], 0.24, M.rubber);
  box(g, 1.75, 0.68, 1.15, M.dark, 2.35, 0.1, 0.45, 0.24);
  const c = box(g, 0.95, 0.38, 0.86, M.steel, 3.6, 0.25, 0.45, 0.19);
  c.castShadow = true;
  box(g, 0.04, 0.15, 0.58, M.black, 4.07, 0.365, 0.45, 0.02);
  box(g, 0.55, 0.05, 0.5, M.amber, 2.35, 0.77, 0.45, 0.02);
  g.userData.view = [0.55, 0.85, 1];
  return g;
}
function bell() {
  const g = new THREE.Group();
  const b = new THREE.Group();
  add(b, new THREE.SphereGeometry(0.42, 40, 40), M.steel, 0, 0.12, 0);
  lathe(b, [[0, 0.5], [1.7, 0.45], ...new THREE.CatmullRomCurve3([[1.95, 0.32], [2.1, 0.45], [2, 0.75], [1.68, 1.15], [1.5, 1.8], [1.4, 2.6], [1.12, 3.25], [0.6, 3.66], [0.02, 3.78]].map(([x, y]) => new THREE.Vector3(x, y, 0))).getPoints(70).map((v) => [Math.max(0, v.x), v.y])], M.amber);
  const r = add(b, new THREE.TorusGeometry(0.36, 0.12, 20, 60), M.steel, 0, 4.05, 0);
  r.rotation.y = 0.5;
  b.rotation.z = 0.2;
  b.position.y = 0.4;
  g.userData.pose = (u) => (b.rotation.z = Math.sin(u * Math.PI * 4) * 0.26 * (1 - u));
  g.add(b);
  g.userData.view = [0.3, 0.28, 1];
  return g;
}
function power() {
  const g = new THREE.Group();
  box(g, 3.6, 5.2, 0.7, M.slate, 0, 0, 0, 0.3);
  box(g, 1.9, 3.4, 0.35, M.black, 0, 0.9, 0.42, 0.2);
  const r = box(g, 1.6, 3.05, 0.55, M.leaf, 0, 1.08, 0.55, 0.2);
  const lamp = (r.material = M.leaf.clone());
  r.rotation.x = 0.16;
  const i = box(g, 0.16, 0.7, 0.05, M.white, 0, 2.75, 0.95, 0.03);
  i.rotation.x = 0.16;
  const o = add(g, new THREE.TorusGeometry(0.26, 0.06, 12, 48), M.white, 0, 1.75, 0.76);
  o.rotation.x = 0.16;
  const rocker = new THREE.Group();
  rocker.position.set(0, 2.6, 0.5);
  g.add(rocker);
  for (const m of [r, i, o]) rocker.attach(m);
  g.userData.pose = (u) => {
    const s = (x) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));
    const off = s((u - 0.3) / 0.07) - s((u - 0.75) / 0.07);
    rocker.rotation.x = -off * 0.32;
    lamp.color.set(0x2ca866).lerp(new THREE.Color(0x4a1a10), off);
    lamp.emissive.set(0x18a058);
    lamp.emissiveIntensity = (1 - off) * 0.35;
  };
  for (const y of [0.42, 4.78]) for (const x of [-1.4, 1.4]) {
    const s = cyl(g, 0.16, 0.1, M.steel, x, 0, 0);
    s.rotation.x = Math.PI / 2;
    s.position.set(x, y, 0.36);
  }
  g.userData.view = [0.55, 0.28, 1];
  return g;
}
function cash() {
  const g = new THREE.Group();
  const m = paint(840, 400, (k, w, h) => {
    k.strokeStyle = "rgba(20,70,45,.8)";
    k.lineWidth = 12;
    k.strokeRect(34, 34, w - 68, h - 68);
    k.beginPath();
    k.arc(w / 2, h / 2, 104, 0, 7);
    k.stroke();
  });
  for (let i = 0; i < 7; i++) box(g, 5.4, 0.13, 2.6, mat(i % 2 ? 0x9ccaa6 : 0x86b893, { roughness: 0.85 }), (i % 3) * 0.05, i * 0.14, (i % 2) * 0.06, 0.03);
  decalTop(g, 5.4, 2.6, m, 0, 0.985, 0);
  box(g, 0.95, 1.08, 2.7, M.amber, 0, -0.02, 0.03, 0.05);
  g.userData.view = [0.55, 0.75, 1];
  return g;
}
function tray() {
  const g = new THREE.Group();
  box(g, 9.4, 0.4, 7, M.stone, 0, 0, 0, 0.12);
  for (const [w, d, x, z] of [[9.4, 0.42, 0, -3.3], [9.4, 0.42, 0, 3.3], [0.42, 7, -4.5, 0], [0.42, 7, 4.5, 0]]) box(g, w, 1.15, d, M.stone, x, 0, z, 0.12);
  const put = (o, x, z, r, s) => {
    o.scale.setScalar(s);
    o.position.set(x, 0.4, z);
    o.rotation.y = r;
    g.add(o);
  };
  put(esp32(), -1.75, -1.55, 0.08, 0.82);
  put(esp32(), -1.65, 1.5, -0.06, 0.82);
  put(esp8266(), 2.65, -1.5, 1.5, 0.78);
  const c = coin();
  c.children[0].rotation.set(-Math.PI / 2, 0, 0.5);
  c.children[0].position.y = 0.3;
  put(c, 2.7, 1.75, 0, 0.55);
  g.userData.view = [0.45, 0.95, 1];
  return g;
}

T.amberSmall = T.amber.clone();
T.amberSmall.repeat.set(0.16, 0.3);
T.amberSmall.offset.set(0.5, 0.5);
T.amberSmall.needsUpdate = true;

/** Any machine that reaches the internet: a small cabinet with its antennas and its cable. */
function server() {
  const g = new THREE.Group();
  box(g, 5, 0.3, 3.4, M.slate, 0, 0, 0, 0.1);
  box(g, 4.7, 5.6, 3.1, M.dark, 0, 0.3, 0, 0.26);
  for (let i = 0; i < 3; i++) {
    const y = 0.72 + i * 1.68;
    box(g, 4.16, 1.4, 0.16, M.black, 0, y, 1.5, 0.1);
    for (let k = 0; k < 7; k++) box(g, 0.13, 0.86, 0.06, M.shield, -1.7 + k * 0.28, y + 0.27, 1.57, 0.03);
    box(g, 0.95, 0.42, 0.08, i === 1 ? M.amber : M.steel, 0.86, y + 0.49, 1.56, 0.08);
    const lamp = cyl(g, 0.17, 0.1, M.glow, 1.72, y + 0.7, 1.62);
    lamp.rotation.x = Math.PI / 2;
  }
  for (const x of [-1.7, 1.7]) {
    cyl(g, 0.22, 0.3, M.steel, x, 5.86, -0.9);
    const rod = cyl(g, 0.12, 2.3, M.rubber, x * 1.06, 6.1, -0.9, 0.09);
    rod.rotation.z = x > 0 ? -0.12 : 0.12;
  }
  tube(g, [[2.3, 0.75, -0.4], [3, 0.7, -0.2], [3.4, 0.22, 0.7], [3, 0.2, 1.9], [1.8, 0.2, 2.5], [0.4, 0.2, 2.55]], 0.17, M.leaf);
  box(g, 0.75, 0.42, 0.5, M.amber, 0.1, 0.02, 2.55, 0.08);
  box(g, 0.3, 0.3, 0.38, M.gold, -0.38, 0.08, 2.55, 0.04);
  g.userData.view = [-0.5, 0.42, 1];
  return g;
}
/** The rules two sides agree on: a page with its points ticked, and the pen that signs it. */
function contract() {
  const g = new THREE.Group();
  const l = new THREE.Group();
  box(l, 5, 6.2, 0.34, M.dark, 0, -0.3, -0.24, 0.2);
  box(l, 4.4, 5.3, 0.14, new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: T.bone, roughness: 0.9, emissive: 0xfff4dc, emissiveIntensity: 0.16 }), 0, 0, 0, 0.05);
  decalFront(l, 4.4, 5.3, paint(880, 1060, (k, w) => {
    k.fillStyle = "#1b1e16";
    k.font = "800 118px Schibsted";
    k.textAlign = "center";
    k.fillText("Contract", w / 2, 230);
    k.lineWidth = 20;
    k.lineCap = k.lineJoin = "round";
    for (const [y, x] of [[380, 740], [530, 660], [680, 720]]) {
      k.strokeStyle = "#17804c";
      k.beginPath(), k.moveTo(120, y - 4), k.lineTo(152, y + 28), k.lineTo(212, y - 42), k.stroke();
      k.strokeStyle = "rgba(40,40,25,.38)";
      k.beginPath(), k.moveTo(290, y), k.lineTo(x, y), k.stroke();
    }
    k.strokeStyle = "#1b1e16";
    k.lineWidth = 10;
    k.beginPath(), k.moveTo(120, 930), k.lineTo(560, 930), k.stroke();
    k.strokeStyle = "#17804c";
    k.lineWidth = 16;
    k.beginPath();
    k.moveTo(150, 910);
    k.bezierCurveTo(200, 760, 270, 800, 230, 890);
    k.bezierCurveTo(230, 940, 330, 800, 360, 850);
    k.bezierCurveTo(380, 910, 440, 830, 520, 870);
    k.stroke();
  }), 0, 2.65, 0.08);
  box(l, 1.9, 0.62, 0.3, M.steel, 0, 5.2, 0.02, 0.12);
  box(l, 0.9, 0.44, 0.36, M.amber, 0, 5.5, 0.02, 0.14);
  l.rotation.x = -0.1;
  g.add(l);
  const pen = new THREE.Group();
  cyl(pen, 0.27, 2.9, M.amber, 0, 1.15);
  cyl(pen, 0.285, 0.24, M.gold, 0, 1.02);
  cyl(pen, 0.17, 0.62, M.resin, 0, 0.42, 0, 0.25);
  cyl(pen, 0.02, 0.46, M.gold, 0, -0.02, 0, 0.15);
  cyl(pen, 0.27, 0.2, M.gold, 0, 4.03, 0, 0.16);
  pen.position.set(1.02, 0.86, 0.3);
  pen.rotation.set(0.42, 0, -0.62);
  g.add(pen);
  g.userData.view = [-0.36, 0.24, 1];
  return g;
}

export const metalKey = () => key(M.gold);
export const OBJECTS = { wallet, esp32, esp8266, arduino, raspberry, coin, battery, coinbox, ticket, letter, shop, charger, barrier, meter, sensor, blocks, key, padlock, usb, bell, power, cash, tray, server, contract };

export { M, T, add, box, cyl, decalFront, decalTop, lathe, mat, paint, pcb, tube };
