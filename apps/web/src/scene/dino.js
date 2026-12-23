// The robot T-Rex: an Electrorex with an ESP32 on its side. pose() moves every joint.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { M, OBJECTS, add, box, cyl, mat, tube } from "./objects.js";

const G = {
  hull: mat(0x3a4540, { metalness: 0.5, roughness: 0.4, clearcoat: 0.45, clearcoatRoughness: 0.35 }),
  core: mat(0x0f1312, { metalness: 0.4, roughness: 0.6 }),
  leaf: mat(0x33b574, { metalness: 0.6, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.2 }),
  tooth: mat(0xf2ecd8, { roughness: 0.35, clearcoat: 0.6 }),
};
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** Skin over a row of rounded rings: [x, y, half height, half width, tilt]. */
function loft(g, rings, m, n = 2.7, seg = 44) {
  const pos = [], idx = [];
  const put = ([x, y, hy, hz, a = 0], k = 1) => {
    for (let i = 0; i < seg; i++) {
      const t = (i / seg) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
      const pz = hz * k * Math.sign(c) * Math.abs(c) ** (2 / n), py = hy * k * Math.sign(s) * Math.abs(s) ** (2 / n);
      pos.push(x - Math.sin(a) * py, y + Math.cos(a) * py, pz);
    }
  };
  const f = rings[0], l = rings.at(-1);
  // closed and slightly rounded at both ends
  const d = (r, q) => [r[0] + Math.cos(r[4] ?? 0) * q, r[1] + Math.sin(r[4] ?? 0) * q, r[2], r[3], r[4] ?? 0];
  const all = [[d(f, -0.05), 0.001], [d(f, -0.05), 0.86], ...rings.map((r) => [r, 1]), [d(l, 0.05), 0.86], [d(l, 0.05), 0.001]];
  all.forEach(([r, k]) => put(r, k));
  for (let r = 0; r < all.length - 1; r++) for (let i = 0; i < seg; i++) {
    const a = r * seg + i, b = r * seg + ((i + 1) % seg), c = a + seg, e = b + seg;
    idx.push(a, c, b, b, c, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = add(g, geo, m);
  mesh.material.side = THREE.DoubleSide;
  return mesh;
}
/** A bevelled plate cut from a sheet, on both sides of the body. */
function plates(g, pts, z, m, depth = 0.14, tilt = 0) {
  for (const s of [1, -1]) {
    const sh = new THREE.Shape();
    pts.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
    const geo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4 });
    const p = add(g, geo, m);
    p.position.z = s > 0 ? z : -z - depth;
    p.rotation.x = -s * tilt;
  }
}
const joint = (g, r, w, x, y, z = 0, m = M.steel) => {
  const c = add(g, new THREE.CylinderGeometry(r, r, w, 48), m, x, y, z);
  c.rotation.x = Math.PI / 2;
  return c;
};
const bone = (g, x1, y1, x2, y2, r1, r2, z, m) => {
  const a = Math.atan2(y2 - y1, x2 - x1), L = Math.hypot(x2 - x1, y2 - y1);
  const o = new THREE.Group();
  loft(o, [[0, 0, r1, r1 * 0.78], [L * 0.35, 0, r1 * 0.92, r1 * 0.74], [L, 0, r2, r2 * 0.8]], m, 3);
  o.position.set(x1, y1, z);
  o.rotation.z = a;
  g.add(o);
  return o;
};

export function dino() {
  const root = new THREE.Group();
  const trunk = new THREE.Group();
  trunk.position.y = 4.7;
  root.add(trunk);

  // ---- body
  loft(trunk, [[-1.7, 0.15, 0.7, 0.55], [0, 0, 1.15, 0.95], [1.6, 0.35, 1.2, 0.95], [2.9, 0.85, 0.85, 0.7]], G.core);
  loft(trunk, [[-1.75, 0.2, 0.78, 0.68, 0.05], [-1.0, 0.1, 1.12, 0.98, 0], [-0.35, 0.05, 1.3, 1.12, 0]], G.hull);
  loft(trunk, [[-0.22, 0.05, 1.32, 1.14, 0], [0.7, 0.1, 1.4, 1.16, 0.08], [1.25, 0.22, 1.38, 1.14, 0.15]], G.hull);
  loft(trunk, [[1.4, 0.27, 1.37, 1.13, 0.18], [2.2, 0.55, 1.22, 1.0, 0.3], [2.95, 0.95, 0.92, 0.78, 0.45]], G.hull);
  // back plates
  for (const [x, y, s, r] of [[-1.35, 1.22, 0.5, 0.2], [-0.6, 1.5, 0.62, 0.05], [0.25, 1.6, 0.7, -0.02], [1.1, 1.72, 0.66, -0.12], [1.95, 1.85, 0.56, -0.3], [2.65, 1.95, 0.42, -0.5]]) {
    const sh = new THREE.Shape();
    sh.moveTo(-s * 0.62, -0.12).lineTo(s * 0.62, -0.12).lineTo(s * 0.2, s * 0.95).lineTo(-s * 0.32, s * 0.8);
    const p = add(trunk, new THREE.ExtrudeGeometry(sh, { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 4 }), G.leaf, x, y, -0.08);
    p.rotation.z = -r;
  }
  plates(trunk, [[1.55, -0.5], [2.35, -0.1], [2.85, 0.75], [2.45, 1.25], [1.75, 0.95], [1.5, 0.25]], 0.98, G.leaf, 0.12, 0.05);

  // ---- the board, on its side, and what is left of its battery
  const tray = add(trunk, new RoundedBoxGeometry(2.55, 1.5, 0.2, 4, 0.1), M.amber, 0.25, 0.42, 1.2);
  tray.rotation.x = -0.05;
  const esp = OBJECTS.esp32();
  esp.scale.setScalar(0.4);
  esp.rotation.x = Math.PI / 2 - 0.05;
  esp.position.set(0.25, 0.42, 1.3);
  trunk.add(esp);
  // ---- tail
  const tail = [];
  let at = trunk, x = -1.75, y = 0.25;
  for (let i = 0; i < 7; i++) {
    const s = 1 - i * 0.125, L = 1.02 * (1 - i * 0.05);
    const t = new THREE.Group();
    t.position.set(x, y, 0);
    at.add(t);
    joint(t, 0.44 * s, 0.9 * s, 0, 0, 0, G.core);
    loft(t, [[-0.12, 0, 0.7 * s, 0.6 * s], [-L * 0.55, 0.02, 0.64 * s, 0.54 * s], [-L + 0.05, 0.04, 0.55 * s, 0.46 * s]].reverse(), i % 2 ? G.leaf : G.hull);
    tail.push(t);
    at = t;
    x = -L;
    y = 0.04;
  }
  const tip = add(at, new THREE.ConeGeometry(0.17, 0.9, 24), G.hull, x - 0.35, y, 0);
  tip.rotation.z = Math.PI / 2;

  // ---- neck and head
  const neck = [];
  at = trunk;
  x = 2.75;
  y = 1.05;
  for (let i = 0; i < 3; i++) {
    const s = 1.16 - i * 0.06;
    const k = new THREE.Group();
    k.position.set(x, y, 0);
    at.add(k);
    joint(k, 0.5 * s, 1.15 * s, 0, 0, 0, G.core);
    loft(k, [[0.02, 0, 0.78 * s, 0.66 * s], [0.45, 0, 0.75 * s, 0.63 * s], [0.78, 0, 0.7 * s, 0.6 * s]], i === 1 ? G.leaf : G.hull);
    neck.push(k);
    at = k;
    x = 0.85;
    y = 0;
  }
  const head = new THREE.Group();
  head.position.set(0.78, 0.12, 0);
  head.scale.setScalar(1.42);
  at.add(head);
  joint(head, 0.55, 1.2, 0.1, -0.2, 0, G.core);
  loft(head, [[-0.35, 0.05, 0.55, 0.5], [0.05, 0.12, 0.86, 0.72], [0.75, 0.22, 0.98, 0.78], [1.35, 0.14, 0.82, 0.66], [2.2, 0.0, 0.62, 0.56], [2.95, -0.08, 0.52, 0.48], [3.35, -0.16, 0.36, 0.36]], G.hull, 3.1);
  plates(head, [[0.35, 0.92], [1.15, 0.86], [1.95, 0.52], [1.3, 0.55], [0.7, 0.66], [0.2, 0.62]], 0.66, G.leaf, 0.14, 0.12);
  plates(head, [[-0.1, -0.45], [0.55, -0.5], [0.95, -0.15], [0.5, 0.05], [-0.1, 0.1]], 0.72, G.leaf, 0.1, 0);
  plates(head, [[1.45, -0.42], [2.5, -0.42], [2.35, -0.12], [1.75, -0.05]], 0.55, G.leaf, 0.08, 0);
  const eye = mat(0x103020, { emissive: 0x3dff9a, emissiveIntensity: 0.2, roughness: 0.15, clearcoat: 1 });
  for (const s of [1, -1]) {
    const ring = add(head, new THREE.TorusGeometry(0.25, 0.075, 20, 48), M.steel, 0.98, 0.3, s * 0.75);
    ring.rotation.y = 0.1 * s;
    add(head, new THREE.SphereGeometry(0.21, 32, 32), eye, 0.98, 0.3, s * 0.72).castShadow = false;
    const nose = add(head, new THREE.SphereGeometry(0.09, 20, 20), G.core, 3.1, 0.1, s * 0.36);
    nose.scale.set(1.5, 0.8, 0.6);
    for (let i = 0; i < 9; i++) {
      const c = add(head, new THREE.ConeGeometry(0.085 + (i % 3 === 1 ? 0.025 : 0), 0.3 + (i % 3 === 1 ? 0.14 : 0), 16), G.tooth, 1.25 + i * 0.24, -0.66 + i * 0.014, s * (0.5 - i * 0.016));
      c.rotation.z = Math.PI;
    }
  }
  const jaw = new THREE.Group();
  jaw.position.set(0.15, -0.5, 0);
  head.add(jaw);
  joint(jaw, 0.26, 1.5, 0, 0, 0, M.steel);
  loft(jaw, [[-0.1, -0.1, 0.3, 0.56], [0.8, -0.3, 0.27, 0.54], [1.9, -0.36, 0.23, 0.46], [2.8, -0.33, 0.2, 0.38], [3.02, -0.3, 0.13, 0.3]], G.hull, 3.2);
  plates(jaw, [[0.1, -0.35], [1.1, -0.55], [1.9, -0.5], [1.75, -0.28], [0.9, -0.22]], 0.49, G.leaf, 0.09, 0);
  for (const s of [1, -1]) for (let i = 0; i < 8; i++) add(jaw, new THREE.ConeGeometry(0.07, 0.26, 16), G.tooth, 1.15 + i * 0.23, -0.02 + i * 0.006, s * (0.42 - i * 0.014));
  const throat = add(head, new THREE.SphereGeometry(0.3, 24, 24), mat(0x2a0c04, { emissive: 0x3dff9a, emissiveIntensity: 0 }), 0.75, -0.62, 0);
  throat.scale.set(2.2, 0.5, 1);
  throat.castShadow = false;

  // ---- arms
  const arms = [1, -1].map((s) => {
    const a = new THREE.Group();
    a.position.set(2.35, -0.05, s * 1.02);
    trunk.add(a);
    joint(a, 0.26, 0.34, 0, 0, 0);
    bone(a, 0, 0, 0.42, -0.72, 0.22, 0.16, 0, G.hull);
    joint(a, 0.17, 0.32, 0.42, -0.72, 0);
    bone(a, 0.42, -0.72, 0.98, -0.6, 0.15, 0.11, 0, G.leaf);
    for (const d of [-0.09, 0.09]) {
      const c = add(a, new THREE.ConeGeometry(0.055, 0.34, 14), G.tooth, 1.18, -0.66, d);
      c.rotation.z = -Math.PI / 2 - 0.35;
    }
    return a;
  });

  // ---- legs, each found from where its foot is
  const L1 = 2.05, L2 = 1.95;
  const legs = [1, -1].map((s) => {
    const z = s * 1.12, l = { z };
    l.thigh = new THREE.Group();
    loft(l.thigh, [[-0.3, 0, 0.86, 0.5], [0.5, 0.05, 0.96, 0.54], [1.45, 0, 0.62, 0.42], [L1, 0, 0.42, 0.34]], G.hull, 2.8);
    plates(l.thigh, [[0.0, -0.5], [0.95, -0.52], [1.45, 0], [0.9, 0.52], [0.1, 0.5]], 0.47, G.leaf, 0.09, 0);
    joint(l.thigh, 0.34, 1.12, 0, 0);
    l.shin = new THREE.Group();
    joint(l.shin, 0.32, 0.72, 0, 0);
    loft(l.shin, [[0.05, 0, 0.36, 0.28], [0.6, 0.06, 0.42, 0.29], [L2, 0, 0.21, 0.19]], G.core, 3);
    loft(l.shin, [[0.3, 0.12, 0.42, 0.36], [0.8, 0.14, 0.43, 0.36], [1.5, 0.08, 0.28, 0.28]], G.hull, 3);
    l.foot = new THREE.Group();
    joint(l.foot, 0.24, 0.56, -0.55, 1.15);
    bone(l.foot, -0.55, 1.15, 0, 0.3, 0.23, 0.2, 0, G.hull);
    joint(l.foot, 0.21, 0.5, 0, 0.27);
    for (const [d, a] of [[0, 0], [-0.24, 0.3], [0.24, -0.3]]) {
      const toe = new THREE.Group();
      loft(toe, [[0, 0.2, 0.2, 0.15], [0.55, 0.16, 0.16, 0.14], [0.85, 0.12, 0.11, 0.11]], G.hull, 2.6);
      const claw = add(toe, new THREE.ConeGeometry(0.1, 0.42, 16), G.tooth, 1.05, 0.1, 0);
      claw.rotation.z = -Math.PI / 2 - 0.12;
      toe.position.z = d;
      toe.rotation.y = a;
      l.foot.add(toe);
    }
    for (const o of [l.thigh, l.shin, l.foot]) {
      o.position.z = z;
      root.add(o);
    }
    return l;
  });

  /**
   * step: where in the walk (1 = two steps), walk: 0 standing to 1 walking, bow: 0 up to 1 eating from the floor,
   * jaw: 0 shut to 1 roaring, look: head up or down, sway: tail, light: 0 to 1 in the eyes.
   */
  root.userData.pose = ({ step = 0, walk = 0, bow = 0, jaw: open = 0, look = 0, sway = 0, light = 1, breathe = 0 } = {}) => {
    const w = step * Math.PI * 2;
    const hip = 4.7 - bow * 1.35 + walk * Math.abs(Math.sin(w)) * 0.14 - walk * 0.06 + breathe * 0.05;
    trunk.position.set(bow * 0.25, hip, 0);
    trunk.rotation.z = -bow * 0.6 + walk * Math.sin(w * 2) * 0.02 + breathe * 0.012 - look * 0.05;
    legs.forEach((l, i) => {
      const p = (((step + i * 0.5) % 1) + 1) % 1;
      const swing = p < 0.5 ? 0 : (p - 0.5) * 2;
      const e = swing * swing * (3 - 2 * swing);
      const fx = (p < 0.5 ? 0.9 - p * 3.6 : -0.9 + e * 1.8) * walk + (1 - walk) * (i ? 0.35 : -0.25);
      const fy = Math.sin(swing * Math.PI) * 0.75 * walk;
      const pitch = Math.sin(swing * Math.PI) * -0.45 * walk;
      l.foot.position.set(fx, fy, l.z);
      l.foot.rotation.z = pitch;
      const ax = fx + (-0.55 * Math.cos(pitch) - 1.15 * Math.sin(pitch)), ay = fy + (1.15 * Math.cos(pitch) - 0.55 * Math.sin(pitch));
      const hx = trunk.position.x, dx = ax - hx, dy = ay - hip, D = clamp(Math.hypot(dx, dy), 0.6, L1 + L2 - 0.02);
      const a = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1)), base = Math.atan2(dy, dx) + a;
      const kx = hx + Math.cos(base) * L1, ky = hip + Math.sin(base) * L1;
      l.thigh.position.set(hx, hip, l.z);
      l.thigh.rotation.z = base;
      l.shin.position.set(kx, ky, l.z);
      l.shin.rotation.z = Math.atan2(ay - ky, ax - kx);
    });
    neck[0].rotation.z = 0.72 - bow * 0.82 + look * 0.1 + breathe * 0.02;
    neck[1].rotation.z = -0.05 - bow * 0.12 + look * 0.12;
    neck[2].rotation.z = -0.32 + bow * 0.3 + look * 0.12;
    head.rotation.z = -0.42 + bow * 0.42 + look * 0.42 - walk * Math.sin(w * 2 + 0.6) * 0.03 + open * 0.16;
    jaw.rotation.z = -open * 0.62;
    tail.forEach((t, i) => {
      t.rotation.z = -0.055 + bow * 0.045 + Math.sin(w * 2 - i * 0.5) * 0.018 * walk - (i > 2 ? 0.05 : 0);
      t.rotation.y = Math.sin(sway * Math.PI * 2 + (walk ? w : 0) - i * 0.55) * (0.035 + i * 0.012) * 1.6;
    });
    arms.forEach((a, i) => (a.rotation.z = 0.1 + Math.sin(w + i * Math.PI) * 0.14 * walk + open * 0.3));
    eye.emissiveIntensity = 0.12 + light * 4.2;
    throat.material.emissiveIntensity = open * light * 0.9;
  };
  root.userData.pose();
  root.userData.parts = { trunk, head, jaw, esp, eye };
  root.userData.view = [0.12, 0.16, 1];
  return root;
}
OBJECTS.dino = dino;
