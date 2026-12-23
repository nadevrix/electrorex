// The mosquito of the hero: it takes the place of the pointer, and the T-Rex follows it. Its belly is amber.
import * as THREE from "three";
import { M, OBJECTS, add, mat, paint, tube } from "./objects.js";

const hull = mat(0x3a4540, { metalness: 0.55, roughness: 0.36, clearcoat: 0.5 });
const leaf = mat(0x33b574, { metalness: 0.6, roughness: 0.28, clearcoat: 0.6 });
const limb = mat(0x9db8aa, { metalness: 0.75, roughness: 0.35 });
const eye = mat(0x18c46a, { emissive: 0x16d86c, emissiveIntensity: 0.75, roughness: 0.2, clearcoat: 1 });
const ball = (g, r, m, x, y, z, [sx, sy, sz] = [1, 1, 1], tilt = 0) => {
  const o = add(g, new THREE.SphereGeometry(r, 48, 32), m, x, y, z);
  o.scale.set(sx, sy, sz);
  o.rotation.z = tilt;
  return o;
};
/** A thin wing whose veins are circuits. It grows upwards from its root. */
const wingSkin = () =>
  paint(256, 1024, (k, w, h) => {
    const edge = new Path2D("M118 1010 C40 820 10 420 70 150 C95 40 170 10 205 90 C260 330 220 760 140 1010 Z");
    k.fillStyle = "rgba(200,255,228,.42)";
    k.fill(edge);
    k.strokeStyle = "rgba(230,255,241,1)";
    k.lineWidth = 9;
    k.stroke(edge);
    k.lineWidth = 6;
    for (const d of ["M128 990 V640 L92 560 V250", "M128 760 L168 680 V300 L150 230 V130", "M128 640 L128 420 L110 380"]) k.stroke(new Path2D(d));
    k.fillStyle = "#d6ffe9";
    for (const [x, y] of [[92, 240], [150, 120], [110, 372]]) k.fill(new Path2D(`M${x - 13} ${y} a13 13 0 1 0 26 0 a13 13 0 1 0 -26 0`));
  }, { side: THREE.DoubleSide, depthWrite: false, polygonOffset: false, roughness: 0.25, emissive: 0x2f6b4b, emissiveIntensity: 0.9 });

function mosquito() {
  const g = new THREE.Group();
  // thorax, with its armour
  ball(g, 0.8, hull, 0, 0, 0, [1.12, 0.98, 0.86]);
  ball(g, 0.8, leaf, 0.04, 0.3, 0, [1.02, 0.78, 0.74]);
  // belly: rings of amber
  const N = 7;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1), x = 0.95 + u * 2.5, y = -0.1 - 0.55 * u - 0.25 * u * u, r = 0.55 * (1 - 0.62 * u ** 1.6);
    ball(g, r, M.amber, x, y, 0, [0.78, 1, 0.95], -0.3);
    if (i < N - 1) {
      const ring = add(g, new THREE.TorusGeometry(r * 0.86, 0.055, 14, 48), hull, x + 0.21, y - 0.06, 0);
      ring.rotation.set(0, Math.PI / 2, 0);
      ring.rotation.order = "ZYX";
      ring.rotation.z = -0.3;
    }
  }
  // head, eyes, needle and antennae
  ball(g, 0.42, hull, -1.08, -0.2, 0);
  for (const s of [1, -1]) ball(g, 0.36, eye, -1.2, -0.1, 0.25 * s, [0.95, 1.1, 0.8]);
  tube(g, [[-1.35, -0.36, 0], [-2.2, -0.72, 0], [-3.5, -1.2, 0]], 0.075, M.steel);
  tube(g, [[-1.35, -0.36, 0], [-1.9, -0.6, 0], [-2.4, -0.8, 0]], 0.11, hull);
  for (const s of [1, -1]) {
    tube(g, [[-1.3, 0.12, 0.12 * s], [-1.85, 0.42, 0.3 * s], [-2.5, 0.35, 0.46 * s]], 0.05, leaf);
    // legs: high knees and long shins
    for (const [x, kx, fx, ky, fy] of [[-0.45, -1.15, -1.45, 0.05, -2.2], [0.05, 0.35, 0.2, 0.0, -2.5], [0.45, 1.55, 2.5, 0.25, -1.9]]) {
      tube(g, [[x, -0.5, 0.3 * s], [(x + kx) / 2, -0.3, 0.85 * s], [kx, ky - 0.35, 1.2 * s]], 0.09, limb);
      tube(g, [[kx, ky - 0.35, 1.2 * s], [(kx + fx) / 2 - 0.05, (ky + fy) / 2 - 0.2, 1.35 * s], [fx, fy, 1.25 * s]], 0.07, limb);
      ball(g, 0.14, leaf, kx, ky - 0.35, 1.2 * s);
    }
  }
  const skin = wingSkin(), wings = [1, -1].map((s) => {
    const root = new THREE.Group(), geo = new THREE.PlaneGeometry(1.35, 4.1);
    geo.translate(0, 2.05, 0);
    const w = add(root, geo, skin);
    w.castShadow = false;
    w.rotation.z = -0.62;
    root.position.set(0.1, 0.62, 0.28 * s);
    g.add(root);
    return [root, s];
  });
  g.userData.pose = (u) => wings.forEach(([w, s]) => (w.rotation.x = s * (0.62 + 0.5 * Math.cos(u * Math.PI * 2))));
  g.userData.pose(0.25);
  g.userData.blurred = true;
  g.userData.view = [-0.42, 0.3, 1];
  return g;
}
OBJECTS.mosquito = mosquito;
