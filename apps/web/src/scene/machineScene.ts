/**
 * The machine, alive: its board, its wires and its parts, drawn from its description. It knows how to move things;
 * what happens and when is decided in lib/simulate.ts.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { MachineView } from "@/lib/machine";
import { OBJECTS, M } from "./objects.js";
import { chain, halo, machine, payee, phone, relay, smallPart, type Prop } from "./parts";

export type Place = "board" | "wallet" | "customer" | "chain" | `part:${string}` | `payee:${string}`;
export type Cargo = "coin" | "ticket" | "letter";

export interface MachineScene {
  /** Turns on or off what a part moves. */
  set(part: string, on: boolean): void;
  /** A moment of attention: a button that is pressed, a shop that is paid. */
  hit(place: Place, seconds?: number): void;
  /** What a sensor reads, from 0 to 1. */
  level(part: string, value: number): void;
  /** A light that runs along the wire of a part. */
  signal(part: string, toBoard: boolean): void;
  /** Something that flies from one place to another. */
  fly(cargo: Cargo, from: Place, to: Place): Promise<void>;
  dispose(): void;
}

const COLORS: Record<string, number> = { red: 0xd23b22, black: 0x1d2221, yellow: 0xf2c230, green: 0x2ca866, blue: 0x2f7fd6, orange: 0xf08a24, white: 0xeeeae0, violet: 0x8a55c8, brown: 0x7a4a26 };
const BOARDS = { ESP32: ["esp32", 5.6, 2.9], ESP8266: ["esp8266", 3.9, 2.9], ARDUINO: ["arduino", 6.9, 5.3], RASPBERRY_PI: ["raspberry", 8.5, 5.6] } as const;
const ease = (x: number) => ((x = Math.min(1, Math.max(0, x))), x * x * (3 - 2 * x));

/** Joins what never moves by itself into one mesh per material: a board has a hundred pieces. */
function bake(group: THREE.Group): THREE.Group {
  group.updateMatrixWorld(true);
  const inverse = group.matrixWorld.clone().invert();
  const by = new Map<THREE.Material, THREE.BufferGeometry[]>();
  group.traverse((o) => {
    if (!(o instanceof THREE.Mesh) || Array.isArray(o.material)) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
    by.set(o.material, [...(by.get(o.material) ?? []), g]);
  });
  const out = new THREE.Group();
  for (const [material, list] of by) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = !material.transparent;
    mesh.receiveShadow = true;
    out.add(mesh);
  }
  return out;
}

/** Room that something takes, without the light around it. */
function room(o: THREE.Object3D): THREE.Box3 {
  const all = new THREE.Box3(), one = new THREE.Box3();
  o.updateWorldMatrix(true, true);
  o.traverse((m) => {
    if (!(m instanceof THREE.Mesh) || m.material instanceof THREE.MeshBasicMaterial) return;
    m.geometry.computeBoundingBox();
    all.union(one.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld));
  });
  return all;
}

interface Placed extends Prop {
  on: number;
  target: number;
  turnedOn: number;
  hitAt: number;
  hitFor: number;
  level: number;
  top: number;
}

export async function createMachineScene(host: HTMLElement, view: MachineView): Promise<MachineScene> {
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The signs of the shops are painted with the letters of the site.
  await document.fonts.load('400 40px "Dela Gothic One"').catch(() => undefined);
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  const canvas = renderer.domElement;
  canvas.setAttribute("aria-hidden", "true");
  canvas.className = "absolute inset-0 h-full w-full";
  host.prepend(canvas);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  // ---- things, each in its place: big ones behind, the board in the middle, small ones in front
  const things = new Map<Place, Placed>();
  const put = (place: Place, prop: Prop, x: number, z: number) => {
    prop.group.position.set(x, 0, z);
    const top = room(prop.group).max.y;
    // What moves up and down starts from the floor.
    const stand = new THREE.Group();
    stand.position.copy(prop.group.position);
    prop.group.position.set(0, 0, 0);
    stand.add(prop.group);
    scene.add(stand);
    things.set(place, { ...prop, on: 0, target: 0, turnedOn: -99, hitAt: -99, hitFor: 1, level: 0.5, top });
  };
  const steps = view.machine.rules.flatMap((r) => r.then);
  const isMachine = (p: MachineView["parts"][number]) => p.kind === "relay" || p.kind === "servo";
  const back: Array<[Place, Prop]> = view.parts.filter(isMachine).map((p) => [`part:${p.id}`, machine(p.drives, p.label)]);
  for (const s of steps) {
    if (s.do === "pay" && !back.some(([k]) => k === `payee:${s.who}`)) back.push([`payee:${s.who}`, payee("pay", s.who)]);
    if (s.do === "call_contract" && !back.some(([k]) => k === `payee:${s.who}`)) back.push([`payee:${s.who}`, payee("contract", s.who)]);
  }
  if (steps.some((s) => s.do === "record")) back.push(["chain", chain()]);
  const front: Array<[Place, Prop]> = view.parts.filter((p) => !isMachine(p)).map((p) => [`part:${p.id}`, smallPart(p.kind)]);

  const [model, boardW, boardD] = BOARDS[view.machine.board];
  const K = view.machine.board === "ARDUINO" || view.machine.board === "RASPBERRY_PI" ? 0.68 : 0.92;
  const row = (list: Array<[Place, Prop]>, z: number, gap: number) => {
    const total = list.reduce((n, [, p]) => n + p.width, 0) + gap * Math.max(0, list.length - 1);
    let x = -total / 2;
    for (const [place, prop] of list) {
      put(place, prop, x + prop.width / 2, z);
      x += prop.width + gap;
    }
  };
  const wide = host.clientWidth / Math.max(1, host.clientHeight) > 1.5;
  row(back, -5.6, wide ? 3 : 1.4);
  row(front, 4.3, wide ? 2.4 : 1.1);
  put("board", { group: bake(OBJECTS[model]()), width: boardW * K }, 0, 0);
  things.get("board")!.group.scale.setScalar(K);
  const wallet = OBJECTS.wallet();
  wallet.scale.setScalar(0.52);
  const walletProp = new THREE.Group();
  walletProp.add(bake(wallet));
  const side = (boardW * K) / 2 + (wide ? 5 : 2.8);
  put("wallet", { group: walletProp, width: 3.4, move: ({ hit }) => walletProp.scale.setScalar(1 + hit * 0.14) }, -side, 1.6);
  if (view.machine.rules.some((r) => r.when.event === "paid") || steps.some((s) => s.do === "give_nft")) put("customer", phone(), side, 1.6);

  // ---- wires, with the colours of the list next to the scene
  const paths = new Map<string, THREE.CatmullRomCurve3>();
  const wires = new THREE.Group();
  scene.add(wires);
  const all = view.parts.flatMap((p) => p.wires.map((w) => ({ p, w })));
  const relays: Array<[string, Placed]> = [];
  for (const behind of [true, false]) {
    const mine = all.filter(({ p }) => isMachine(p) === behind);
    const pitch = Math.min(0.31 * K, (boardW * K * 0.86) / Math.max(1, mine.length));
    const byX = [...new Set(mine.map(({ p }) => p))].sort((a, b) => things.get(`part:${a.id}`)!.group.parent!.position.x - things.get(`part:${b.id}`)!.group.parent!.position.x);
    let n = 0;
    for (const p of byX) {
      const thing = things.get(`part:${p.id}`)!, at = thing.group.parent!.position;
      let end = new THREE.Vector3(at.x, 0.3, at.z - 0.9);
      if (behind) {
        const [px, py, pz] = thing.plug ?? [0, 0.3, 1];
        end = new THREE.Vector3(at.x + px, py, at.z + pz);
        if (p.kind === "relay") {
          const r = relay(), x = at.x + px, z = Math.min(-3, at.z + pz + 1.9);
          r.group.position.set(x, 0, z);
          scene.add(r.group);
          relays.push([p.id, { ...r, on: 0, target: 0, turnedOn: -99, hitAt: -99, hitFor: 1, level: 0, top: 1 }]);
          const power = new THREE.CatmullRomCurve3([new THREE.Vector3(x + 0.6, 0.4, z - 0.4), new THREE.Vector3(x + 0.7, 0.16, z - 0.9), new THREE.Vector3(x + 0.2, 0.16, z - 1.4), end]);
          const cable = new THREE.Mesh(new THREE.TubeGeometry(power, 40, 0.13, 10), M.rubber);
          cable.castShadow = true;
          wires.add(cable);
          end = new THREE.Vector3(x - 0.5, 0.35, z + 0.5);
        }
      }
      p.wires.forEach((w, i) => {
        const dir = behind ? -1 : 1, x0 = (n++ - (mine.length - 1) / 2) * pitch, z0 = dir * boardD * K * 0.41;
        const x1 = end.x + (i - (p.wires.length - 1) / 2) * 0.24, lane = 0.55 + (n % 5) * 0.22;
        const path = new THREE.CatmullRomCurve3(
          [
            new THREE.Vector3(x0, 0.75 * K, z0),
            new THREE.Vector3(x0, 1.05 * K, z0 + dir * 0.35),
            new THREE.Vector3(x0 + (x1 - x0) * 0.12, 0.12, z0 + dir * (0.5 + lane)),
            new THREE.Vector3(x0 + (x1 - x0) * 0.85, 0.12, end.z - dir * (0.35 + lane * 0.8)),
            new THREE.Vector3(x1, end.y, end.z),
          ],
          false,
          "catmullrom",
          0.35
        );
        const wireMesh = new THREE.Mesh(new THREE.TubeGeometry(path, 60, 0.06, 8), new THREE.MeshStandardMaterial({ color: COLORS[w.color] ?? 0x888888, roughness: 0.5 }));
        wireMesh.castShadow = true;
        wires.add(wireMesh);
        if (w.color !== "red" && w.color !== "black") paths.set(p.id, path);
      });
    }
  }

  // ---- floor, light and camera
  const bounds = room(scene);
  const size = bounds.getSize(new THREE.Vector3()), centre = bounds.getCenter(new THREE.Vector3());
  const stone = M.slate.clone();
  stone.color.set(0x8c9888);
  const floor = new THREE.Mesh(new RoundedBoxGeometry(size.x + 2.6, 0.7, size.z + 2.2, 4, 0.22), stone);
  floor.position.set(centre.x, -0.35, centre.z);
  floor.receiveShadow = true;
  scene.add(floor);
  const key = new THREE.DirectionalLight(0xffe3b8, 2.6), rim = new THREE.DirectionalLight(0x8fe0b4, 0.9), R = Math.max(size.x, size.z) * 0.62;
  key.position.set(centre.x - R * 0.7, R * 1.5, centre.z + R * 0.9);
  key.target.position.copy(centre).setY(0);
  key.castShadow = true;
  key.shadow.mapSize.set(1536, 1536);
  Object.assign(key.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 0.5, far: R * 5 });
  key.shadow.bias = -0.0006;
  key.shadow.normalBias = 0.04;
  rim.position.set(centre.x + R, R * 0.8, centre.z - R);
  scene.add(key, key.target, rim, rim.target);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.5, 400);
  const controls = new OrbitControls(camera, canvas);
  Object.assign(controls, { enableZoom: false, enablePan: false, enableDamping: true, minPolarAngle: 0.5, maxPolarAngle: 1.36, minAzimuthAngle: -0.9, maxAzimuthAngle: 0.9 });
  canvas.style.touchAction = "pan-y";
  const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new THREE.Vector3(i & 1 ? bounds.max.x : bounds.min.x, i & 2 ? Math.min(bounds.max.y, 6.5) : 0, i & 4 ? bounds.max.z : bounds.min.z));
  const frame = () => {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    controls.target.copy(centre).setY(1.2);
    const from = new THREE.Vector3(0.14, w / h < 1.5 ? 0.72 : 0.52, 1).normalize(), v = new THREE.Vector3();
    // The nearest place from where everything is inside the picture, and the middle of it in the middle.
    let near = 5, far = 200;
    for (let i = 0; i < 26; i++) {
      const d = (near + far) / 2;
      camera.position.copy(controls.target).addScaledVector(from, d);
      camera.lookAt(controls.target);
      camera.updateMatrixWorld();
      const seen = new THREE.Box2();
      for (const c of corners) seen.expandByPoint(new THREE.Vector2(v.copy(c).project(camera).x, v.y));
      // Room above for the names.
      const up = (seen.max.y + 0.14 + seen.min.y) / 2;
      controls.target.y += up * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 0.9;
      if (seen.max.y - seen.min.y < 1.74 && Math.max(-seen.min.x, seen.max.x) < 0.95) far = d;
      else near = d;
    }
    controls.update();
  };

  // ---- what flies: money, tickets and data
  const cargo: Record<Cargo, () => THREE.Group> = {
    coin: () => bake(OBJECTS.coin()),
    ticket: () => bake(OBJECTS.ticket()),
    letter: () => {
      const g = new THREE.Group();
      const light = halo(0x35ff8f, 9);
      light.material.opacity = 0.8;
      g.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.4), M.glow), light);
      return g;
    },
  };
  const flights = new Set<{ body: THREE.Group; path: THREE.QuadraticBezierCurve3; start: number; done: () => void }>();
  const sparks = new Set<{ body: THREE.Group; path: THREE.CatmullRomCurve3; back: boolean; start: number }>();
  const above = (place: Place) => {
    const t = things.get(place) ?? things.get("board")!;
    return t.group.parent!.position.clone().setY(Math.min(t.top, 4) * 0.75 + 0.4);
  };

  // ---- every frame
  const clock = new THREE.Clock();
  let time = 0, frameId = 0, visible = true, alive = true;
  const labels = () => {
    const w = host.clientWidth, h = host.clientHeight, v = new THREE.Vector3();
    const all = [...host.querySelectorAll<HTMLElement>("[data-place]")].flatMap((el) => {
      const thing = things.get(el.dataset.place as Place);
      if (!thing) return (el.style.display = "none"), [];
      v.copy(thing.group.parent!.position).setY(thing.top + 0.55).project(camera);
      const half = el.offsetWidth / 2 + 4, tall = el.offsetHeight + 4;
      return [{ el, half, tall, x: Math.min(w - half, Math.max(half, ((v.x + 1) / 2) * w)), y: Math.max(tall, ((1 - v.y) / 2) * h) }];
    });
    // Two names never share a place: the one behind goes up, or under the other when there is no room above.
    all.sort((a, b) => b.y - a.y);
    all.forEach((l, i) => {
      const placed = all.slice(0, i);
      const under = () => placed.find((o) => Math.abs(o.x - l.x) < o.half + l.half && l.y > o.y - o.tall && l.y - l.tall < o.y);
      let up = true;
      for (let tries = 0, o = under(); o && tries < all.length * 2; tries++, o = under()) {
        if (up && o.y - o.tall < l.tall) up = false;
        l.y = up ? o.y - o.tall : o.y + l.tall;
      }
      l.el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, -100%)`;
      l.el.style.opacity = "1";
    });
  };
  const advance = (thing: Placed, dt: number) => {
    thing.on += Math.max(-dt * 2.6, Math.min(dt * 2.6, thing.target - thing.on));
    const k = (time - thing.hitAt) / thing.hitFor;
    const hit = k < 0 || k > 1 ? 0 : 1 - k;
    thing.move?.({ on: thing.on, since: time - thing.turnedOn, t: calm ? 0 : time, level: thing.level, hit });
  };
  const draw = () => {
    if (!alive) return;
    frameId = visible && document.visibilityState === "visible" ? requestAnimationFrame(draw) : 0;
    const dt = Math.min(0.05, clock.getDelta());
    time += dt;
    for (const thing of things.values()) advance(thing, dt);
    for (const [id, r] of relays) {
      r.target = things.get(`part:${id}`)!.target;
      advance(r, dt);
    }
    for (const f of flights) {
      const k = (time - f.start) / 1.05;
      f.path.getPoint(ease(k), f.body.position);
      f.body.rotation.y = k * 7;
      f.body.scale.setScalar(0.42 * Math.min(1, k * 7, (1 - k) * 9 + 0.15));
      if (k >= 1) {
        scene.remove(f.body);
        flights.delete(f);
        f.done();
      }
    }
    for (const s of sparks) {
      const k = (time - s.start) / 0.55;
      s.path.getPointAt(Math.min(1, Math.max(0, s.back ? 1 - k : k)), s.body.position);
      if (k >= 1) scene.remove(s.body), sparks.delete(s);
    }
    controls.update();
    renderer.render(scene, camera);
    labels();
  };
  const wake = () => {
    if (!frameId && alive) {
      clock.getDelta();
      frameId = requestAnimationFrame(draw);
    }
  };
  const seen = new IntersectionObserver(([e]) => {
    visible = e!.isIntersecting;
    if (visible) wake();
  });
  const sized = new ResizeObserver(frame);
  seen.observe(host);
  sized.observe(host);
  document.addEventListener("visibilitychange", wake);
  frame();
  wake();

  return {
    set(part, on) {
      const t = things.get(`part:${part}`);
      if (!t) return;
      if (on) t.turnedOn = time;
      t.target = on ? 1 : 0;
    },
    hit(place, seconds = 1) {
      const t = things.get(place);
      if (t) [t.hitAt, t.hitFor] = [time, seconds];
    },
    level(part, value) {
      const t = things.get(`part:${part}`);
      if (t) t.level = value;
    },
    signal(part, toBoard) {
      const path = paths.get(part);
      if (!path) return;
      const body = new THREE.Group();
      const glow = halo(0xffe08a, 1.7);
      glow.material.opacity = 1;
      body.add(new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 14), new THREE.MeshBasicMaterial({ color: 0xfff3c4 })), glow);
      scene.add(body);
      sparks.add({ body, path, back: toBoard, start: time });
    },
    fly(kind, from, to) {
      const body = cargo[kind](), a = above(from), b = above(to);
      const path = new THREE.QuadraticBezierCurve3(a, a.clone().lerp(b, 0.5).setY(Math.max(a.y, b.y) + 3), b);
      body.position.copy(a);
      body.scale.setScalar(0.01);
      scene.add(body);
      return new Promise((done) => {
        flights.add({ body, path, start: time, done });
        wake();
        // Nobody is looking: nothing is drawn, but what comes next must not wait forever.
        setTimeout(done, 2500);
      });
    },
    dispose() {
      alive = false;
      cancelAnimationFrame(frameId);
      seen.disconnect();
      sized.disconnect();
      document.removeEventListener("visibilitychange", wake);
      controls.dispose();
      scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
      scene.environment?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };
}
