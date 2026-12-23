import * as THREE from "three";
import { OBJECTS, M, add, box, cyl, lathe, mat, paint, pcb, shop, tube } from "./objects.js";
import { dino } from "./dino.js";

/** A model of the simulator. */
export interface Prop {
  group: THREE.Group;
  /** Room it takes on the floor. */
  width: number;
  /** Where the cable goes in, from its own centre. */
  plug?: [number, number, number];
  /** Every frame. on: 0 to 1, eased. since: seconds since it was turned on. level: 0 to 1, what a sensor reads. */
  move?: (now: { on: number; since: number; t: number; level: number; hit: number }) => void;
}

const smooth = (x: number) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));

let glowMap: THREE.Texture | null = null;
/** Light around a lamp. */
export function halo(color: number, size: number): THREE.Sprite {
  if (!glowMap) {
    const c = document.createElement("canvas");
    c.width = c.height = 128;
    const k = c.getContext("2d")!;
    const fade = k.createRadialGradient(64, 64, 0, 64, 64, 64);
    fade.addColorStop(0, "rgba(255,255,255,.9)");
    fade.addColorStop(0.25, "rgba(255,255,255,.35)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    k.fillStyle = fade;
    k.fillRect(0, 0, 128, 128);
    glowMap = new THREE.CanvasTexture(c);
  }
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowMap, color, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true, opacity: 0 }));
  s.scale.setScalar(size);
  return s;
}

/** Rings that open around something that sounds or sees. */
function waves(g: THREE.Group, color: number, y: number, flat: boolean) {
  const rings = [0, 1, 2].map(() => {
    const r = new THREE.Mesh(new THREE.TorusGeometry(1, 0.035, 8, 48), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false }));
    r.position.y = y;
    if (flat) r.rotation.x = Math.PI / 2;
    g.add(r);
    return r;
  });
  return (strength: number, t: number) =>
    rings.forEach((r, i) => {
      const k = (t * 0.9 + i / 3) % 1;
      r.scale.setScalar(0.4 + k * 1.7);
      (r.material as THREE.MeshBasicMaterial).opacity = strength * (1 - k) * 0.85;
    });
}

const plain = () => undefined;
const soil = () => mat(0x4a3322, { roughness: 1 });

function plant(size = 1) {
  const g = new THREE.Group();
  lathe(g, [[0, 0], [0.95, 0], [1.25, 1.5], [1.4, 1.5], [1.4, 1.75], [1.15, 1.75]], M.rust);
  const earth = soil();
  cyl(g, 1.18, 0.1, earth, 0, 1.5, 0);
  const leaves = new THREE.Group();
  leaves.position.y = 1.6;
  for (let i = 0; i < 9; i++) {
    const a = (i * 2.4) % (Math.PI * 2), lean = 0.35 + (i % 3) * 0.28;
    const leaf = add(leaves, new THREE.SphereGeometry(0.5, 20, 12), M.leaf);
    leaf.scale.set(0.42, 1.9, 0.12);
    const arm = new THREE.Group();
    leaf.position.y = 1;
    arm.add(leaf);
    arm.rotation.set(Math.cos(a) * lean, a, Math.sin(a) * lean);
    leaves.add(arm);
  }
  g.add(leaves);
  g.scale.setScalar(size);
  return { g, leaves, earth };
}

/** What people press, touch or measure with, and small lights and sounds. */
export function smallPart(kind: string): Prop {
  const group = new THREE.Group();
  switch (kind) {
    case "light": {
      cyl(group, 0.75, 0.3, M.black);
      const glass = mat(0xffb84d, { roughness: 0.15, transparent: true, opacity: 0.92, emissive: 0xff9d1f, emissiveIntensity: 0.05 });
      lathe(group, [[0.55, 0], [0.55, 0.7], [0.48, 1], [0.28, 1.2], [0, 1.28]], glass, 0, 0.3, 0);
      const h = halo(0xffb347, 5.5);
      h.position.y = 1;
      group.add(h);
      return { group, width: 2.2, move: ({ on }) => ((glass.emissiveIntensity = 0.05 + on * 3.2), (h.material.opacity = on * 0.9)) };
    }
    case "buzzer": {
      cyl(group, 0.85, 0.85, M.black);
      cyl(group, 0.2, 0.03, M.steel, 0, 0.85, 0);
      const ring = waves(group, 0xffc35c, 1.1, true);
      return { group, width: 2.2, move: ({ on, t }) => ((group.rotation.z = on * Math.sin(t * 70) * 0.02), ring(on, t * 2)) };
    }
    case "button": {
      box(group, 2, 0.8, 2, M.dark, 0, 0, 0, 0.18);
      cyl(group, 0.78, 0.12, M.steel, 0, 0.8, 0);
      const cap = cyl(group, 0.62, 0.42, M.amber, 0, 0.86, 0);
      const up = cap.position.y;
      return { group, width: 2.6, move: ({ hit }) => (cap.position.y = up - hit * 0.26) };
    }
    case "coin_slot": {
      const o = OBJECTS.coinbox();
      o.scale.setScalar(0.62);
      group.add(o);
      return { group, width: 2.8, move: ({ hit }) => o.userData.pose(hit > 0.001 ? 1 - hit : 0) };
    }
    case "motion": {
      pcb(group, 2.2, 1.6, 0x11733a, plain);
      lathe(group, [[0.7, 0], [0.7, 0.35], [0.6, 0.8], [0.35, 1.05], [0, 1.12]], M.white, 0, 0.16, 0);
      const ring = waves(group, 0x63d596, 0.9, true);
      return { group, width: 2.6, move: ({ hit, t }) => ring(hit, t) };
    }
    case "door_sensor": {
      box(group, 0.7, 1.7, 0.6, M.white, -0.42, 0, 0, 0.12);
      const other = box(group, 0.7, 1.7, 0.6, M.white, 0.42, 0, 0, 0.12);
      box(group, 0.12, 0.12, 0.05, M.glow, -0.42, 1.2, 0.3, 0.02);
      return { group, width: 2.6, move: ({ hit }) => (other.position.x = 0.42 + smooth(hit) * 1.1) };
    }
    case "temperature": {
      box(group, 1.5, 0.3, 1, M.slate, 0, 0, 0, 0.1);
      box(group, 1.1, 3.1, 0.22, M.white, 0, 0.3, 0, 0.3);
      const red = mat(0xc93a1e, { emissive: 0xc93a1e, emissiveIntensity: 0.35, roughness: 0.3 });
      add(group, new THREE.SphereGeometry(0.27, 24, 24), red, 0, 0.78, 0.16);
      const column = cyl(group, 0.1, 1, red);
      column.geometry.translate(0, 0.5, 0);
      column.position.set(0, 0.85, 0.16);
      return { group, width: 2.2, move: ({ level }) => void (column.scale.y = 0.15 + level * 1.85) };
    }
    case "moisture": {
      const { g, leaves, earth } = plant(0.85);
      box(g, 0.34, 1.3, 0.08, M.black, 0.62, 1.2, 0.5, 0.03);
      group.add(g);
      const dry = new THREE.Color(0xa07a4e), wet = new THREE.Color(0x35241a);
      return {
        group,
        width: 2.8,
        move: ({ level }) => {
          earth.color.lerpColors(dry, wet, level);
          leaves.scale.set(1.1 - level * 0.1, 0.62 + level * 0.38, 1.1 - level * 0.1);
        },
      };
    }
    case "brightness": {
      pcb(group, 1.6, 1.4, 0x15427d, plain);
      cyl(group, 0.42, 0.2, M.white, 0, 0.16, 0);
      const sun = mat(0xffc35c, { emissive: 0xffa928, emissiveIntensity: 0.2 });
      add(group, new THREE.SphereGeometry(0.5, 28, 28), sun, 0, 2.5, -0.5);
      const h = halo(0xffb347, 5);
      h.position.set(0, 2.5, -0.5);
      group.add(h);
      return { group, width: 2.4, move: ({ level }) => ((sun.emissiveIntensity = 0.1 + level * 2.6), (h.material.opacity = level * 0.85)) };
    }
    case "distance": {
      pcb(group, 2.3, 0.5, 0x15427d, plain);
      box(group, 2.3, 1.05, 0.16, mat(0x15427d), 0, 0.16, 0, 0.04);
      for (const x of [-0.62, 0.62]) cyl(group, 0.42, 0.5, M.steel).position.set(x, 0.72, 0.3), (group.children.at(-1)!.rotation.x = Math.PI / 2);
      const thing = box(group, 0.9, 0.9, 0.9, M.amber, 0, 0, 0, 0.14);
      return { group, width: 2.8, move: ({ level }) => void (thing.position.z = 1.2 + level * 2.2) };
    }
    default:
      box(group, 1.6, 1, 1.6, M.dark);
      return { group, width: 2.4 };
  }
}

/** The relay between the board and a machine: a click, a light, and the machine gets its power. */
export function relay(): Prop {
  const group = new THREE.Group();
  pcb(group, 2, 1.15, 0x15427d, plain);
  box(group, 0.95, 0.72, 0.82, mat(0x1f5fb8, { roughness: 0.4 }), 0.2, 0.16, 0, 0.05);
  const led = mat(0x35ff8f, { emissive: 0x2bff88, emissiveIntensity: 0.1 });
  add(group, new THREE.SphereGeometry(0.12, 16, 16), led, -0.7, 0.28, 0.3);
  const h = halo(0x35ff8f, 1.8);
  h.position.set(-0.7, 0.35, 0.3);
  group.add(h);
  return { group, width: 2.2, move: ({ on }) => ((led.emissiveIntensity = 0.1 + on * 3), (h.material.opacity = on)) };
}

const short = (text: string) => (text.length > 14 ? `${text.slice(0, 13)}…` : text).toUpperCase();

function can() {
  const g = new THREE.Group();
  cyl(g, 0.27, 0.92, mat(0xb03a20, { metalness: 0.5, roughness: 0.3, clearcoat: 0.6 }));
  cyl(g, 0.24, 0.05, M.steel, 0, 0.92, 0);
  return g;
}

/** What a relay or a servo moves. */
export function machine(drives: string | null, label: string): Prop {
  const group = new THREE.Group();
  switch (drives) {
    case "dispenser": {
      const o = shop(short(label), can);
      o.scale.setScalar(0.66);
      group.add(o);
      const sold = can();
      group.add(sold);
      return {
        group,
        width: 4,
        plug: [1.2, 0.3, 1.2],
        move: ({ on, since, t }) => {
          o.userData.pose(on ? t : 0);
          const fall = smooth(since / 0.55), roll = smooth((since - 0.55) / 0.7);
          sold.visible = since < 6;
          sold.position.set(-0.45 + roll * 0.4, 0.95 - fall * 0.2 - roll * 0.5, 1.35 + roll * 1.7);
          sold.rotation.set(Math.PI / 2, roll * 7, Math.PI / 2);
          sold.scale.setScalar(Math.min(1, since * 6) * (1 - smooth((since - 5) / 1)));
        },
      };
    }
    case "lock": {
      for (const x of [-1.75, 1.75]) box(group, 0.4, 5.6, 0.6, M.slate, x, 0, 0, 0.08);
      box(group, 3.9, 0.45, 0.6, M.slate, 0, 5.6, 0, 0.08);
      const leaf = new THREE.Group();
      leaf.position.set(-1.52, 0, 0);
      box(leaf, 3.04, 5.55, 0.26, M.green, 1.52, 0.02, 0, 0.06);
      box(leaf, 2.2, 1.9, 0.06, M.dark, 1.52, 3.1, 0.14, 0.06);
      box(leaf, 2.2, 1.9, 0.06, M.dark, 1.52, 0.6, 0.14, 0.06);
      add(leaf, new THREE.SphereGeometry(0.2, 24, 24), M.gold, 2.7, 2.7, 0.3);
      group.add(leaf);
      box(group, 0.55, 0.9, 0.3, M.amber, 1.75, 2.4, 0.35, 0.1);
      return { group, width: 4.4, plug: [1.75, 0.3, 0.6], move: ({ on }) => void (leaf.rotation.y = -smooth(on) * 1.25) };
    }
    case "barrier": {
      const o = OBJECTS.barrier();
      o.scale.setScalar(0.72);
      o.position.x = -2;
      group.add(o);
      return { group, width: 7, plug: [-2, 0.3, 1.1], move: ({ on }) => o.userData.pose(0.05 + 0.35 * on) };
    }
    case "lamp": {
      cyl(group, 0.7, 0.3, M.slate);
      cyl(group, 0.13, 5.2, M.dark, 0, 0.3, 0);
      lathe(group, [[1.1, 0], [1, 0.25], [0.35, 0.75], [0.16, 0.95], [0, 0.95]], M.green, 0, 5.1, 0);
      const bulb = mat(0xfff0c8, { emissive: 0xffc35c, emissiveIntensity: 0.05 });
      add(group, new THREE.SphereGeometry(0.5, 28, 28), bulb, 0, 5.05, 0);
      const h = halo(0xffb347, 9);
      h.position.set(0, 4.9, 0.3);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: h.material.map, color: 0xffb347, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2;
      pool.position.y = 0.05;
      group.add(h, pool);
      return { group, width: 3, plug: [0, 0.3, 0.7], move: ({ on }) => ((bulb.emissiveIntensity = 0.05 + on * 3.5), (h.material.opacity = on * 0.9), (pool.material.opacity = on * 0.5)) };
    }
    case "pump": {
      const { g, leaves } = plant(1.25);
      g.position.x = 1;
      group.add(g);
      box(group, 1.7, 1.5, 1.5, M.dark, -1.9, 0, 0, 0.25);
      cyl(group, 0.45, 0.5, M.amber, -1.9, 1.5, 0);
      tube(group, [[-1.9, 1.9, 0], [-1.9, 4.2, 0], [-1.1, 5.2, 0], [0.4, 5.2, 0], [0.8, 4.9, 0]], 0.13, M.steel);
      const water = mat(0x4db7e8, { roughness: 0.05, transparent: true, opacity: 0.85 });
      const drops = Array.from({ length: 9 }, (_, i) => {
        const d = add(group, new THREE.SphereGeometry(0.13, 14, 14), water, 0.8 + ((i % 3) - 1) * 0.28, 4.8, ((i * 7) % 3) * 0.2 - 0.2);
        d.castShadow = false;
        return d;
      });
      return {
        group,
        width: 5,
        plug: [-1.9, 0.3, 0.9],
        move: ({ on, t }) => {
          drops.forEach((d, i) => {
            const k = (t * 1.7 + i / drops.length) % 1;
            d.position.y = 4.75 - k * k * 2.4;
            d.scale.setScalar(on * (1 - smooth((k - 0.85) / 0.15)));
          });
          leaves.scale.setScalar(0.9 + smooth(on) * 0.14);
        },
      };
    }
    case "charger": {
      const o = OBJECTS.charger();
      o.scale.setScalar(0.66);
      group.add(o);
      return { group, width: 3.6, plug: [0, 0.3, 1], move: ({ on, t }) => (on > 0.02 ? o.userData.pose(t % 1) : o.userData.rest()) };
    }
    case "feeder": {
      const rex = dino();
      rex.scale.setScalar(0.62);
      rex.position.x = -1.9;
      group.add(rex);
      lathe(group, [[0, 0], [0.8, 0], [1.05, 0.55], [0.95, 0.6], [0.75, 0.2], [0, 0.2]], M.amber, 2.55, 0, 0);
      const food = Array.from({ length: 12 }, (_, i) => add(group, new THREE.SphereGeometry(0.17, 14, 14), M.rust, 2.55 + Math.cos(i * 2.4) * 0.16 * (i % 4), 0.35 + Math.floor(i / 6) * 0.2, Math.sin(i * 2.4) * 0.16 * (i % 4)));
      const rest = food.map((f) => f.position.y);
      return {
        group,
        width: 8.4,
        plug: [2.55, 0.2, 1.1],
        move: ({ since, t }) => {
          // The food falls, it bows, eats, and thanks with a roar.
          const down = 0.8 * smooth((since - 0.5) / 0.8) * (1 - smooth((since - 3.2) / 0.7)), roar = smooth((since - 3.7) / 0.3) * (1 - smooth((since - 4.8) / 0.5));
          const chew = down * Math.max(0, Math.sin(since * 9)) * 0.45;
          rex.userData.pose({ bow: down, jaw: Math.max(chew, roar), look: roar * 0.8 + Math.sin(t * 0.7) * 0.05 * (1 - down), sway: t * 0.28, breathe: Math.sin(t * 1.9), light: 0.75 + roar * 0.25 });
          food.forEach((f, i) => {
            const fall = smooth((since - i * 0.03) / 0.45), left = 1 - smooth((since - 1.4 - i * 0.14) / 0.2);
            f.position.y = rest[i]! + (1 - fall) * 4;
            f.visible = since < 3.4 && left > 0.02;
            f.scale.setScalar(Math.max(0.001, left));
          });
        },
      };
    }
    default: {
      cyl(group, 1, 0.3, M.slate);
      cyl(group, 0.15, 2.9, M.steel, 0, 0.3, 0);
      box(group, 0.8, 0.8, 1.1, M.dark, 0, 2.95, -0.35, 0.2);
      const blades = new THREE.Group();
      blades.position.set(0, 3.35, 0.35);
      for (let i = 0; i < 4; i++) {
        const b = new THREE.Group();
        const blade = box(b, 0.62, 1.45, 0.06, M.amber, 0, 0.2, 0, 0.03);
        blade.rotation.y = 0.45;
        b.rotation.z = (i * Math.PI) / 2;
        blades.add(b);
      }
      cyl(blades, 0.25, 0.3, M.gold, 0, -0.15, 0).rotation.x = Math.PI / 2;
      group.add(blades);
      for (const r of [1.85, 1.2]) add(group, new THREE.TorusGeometry(r, 0.045, 10, 64), M.steel, 0, 3.35, 0.65);
      let last = 0;
      return {
        group,
        width: 4.2,
        plug: [0, 0.3, 0.9],
        move: ({ on, t }) => {
          blades.rotation.z -= Math.min(0.1, Math.max(0, t - last)) * on * 17;
          last = t;
        },
      };
    }
  }
}

/** The phone of whoever pays, or receives something. */
export function phone(): Prop {
  const group = new THREE.Group();
  const p = new THREE.Group();
  box(p, 2.3, 4.5, 0.26, M.black, 0, 0, 0, 0.13);
  const screen = box(p, 2.06, 4.2, 0.04, mat(0xfff0cf, { emissive: 0xffdf9e, emissiveIntensity: 0.35 }), 0, 0.15, 0.12, 0.02);
  screen.castShadow = false;
  const code = paint(256, 256, (k) => {
    k.fillStyle = "#1b1e16";
    const n = 17, s = 256 / n, corner = (x: number, y: number) => {
      k.fillRect(x * s, y * s, 5 * s, 5 * s);
      k.clearRect((x + 1) * s, (y + 1) * s, 3 * s, 3 * s);
      k.fillRect((x + 1.7) * s, (y + 1.7) * s, 1.6 * s, 1.6 * s);
    };
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if ((x * 7 + y * 13 + x * y * 3) % 5 < 2 && !((x < 6 || x > 10) && y < 6) && !(x < 6 && y > 10)) k.fillRect(x * s, y * s, s, s);
    corner(0, 0), corner(12, 0), corner(0, 12);
  });
  const qr = add(p, new THREE.PlaneGeometry(1.5, 1.5), code, 0, 2.75, 0.17);
  qr.castShadow = false;
  box(p, 1.5, 0.5, 0.05, M.amber, 0, 0.85, 0.14, 0.02);
  p.rotation.x = -0.22;
  p.position.set(0, 0.25, 0.4);
  group.add(p);
  box(group, 2.7, 0.3, 1.8, M.slate, 0, 0, 0, 0.1);
  return { group, width: 3.2, move: ({ hit }) => void (p.position.y = 0.25 + hit * 0.25) };
}

/** Whoever is paid: a shop, a person, or a contract with its paper. */
export function payee(kind: "pay" | "contract", name: string): Prop {
  const group = new THREE.Group();
  const o = kind === "contract" ? OBJECTS.contract() : shop(short(name));
  o.scale.setScalar(kind === "contract" ? 0.72 : 0.58);
  group.add(o);
  return { group, width: kind === "contract" ? 4 : 3.6, move: ({ hit, t }) => (kind === "contract" ? void (group.position.y = hit * 0.35) : void o.userData.pose(hit > 0.01 ? t * 2 : 0)) };
}

/** The chain of blocks, where what is recorded stays. */
export function chain(): Prop {
  const group = new THREE.Group();
  const o = OBJECTS.blocks();
  o.scale.setScalar(0.62);
  group.add(o);
  const h = halo(0x35ff8f, 9);
  h.position.y = 1;
  group.add(h);
  return { group, width: 6.4, move: ({ hit }) => ((h.material.opacity = hit * 0.7), o.scale.setScalar(0.62 * (1 + hit * 0.06))) };
}

