"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { useT } from "@/lib/i18n";
import { useInView, useLoop, useMotion } from "@/lib/motion";

/*
 * The hero T-Rex, alive. One picture in three parts (head, jaw and the dark of its mouth) and a map with its
 * depth, its circuits and its eye. tools/art/rex_layers.py makes them. The shader turns it a little towards the pointer, wakes it up, and lets it roar.
 * If WebGL is missing, the still picture stays.
 */
const VERTEX = `attribute vec2 p; varying vec2 v; void main() { v = p * vec2(0.5, -0.5) + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const FRAGMENT = `
precision highp float;
uniform sampler2D head, jaw, map, mouth;
uniform vec2 look;
uniform float t, open, power, eye, roar, force;
varying vec2 v;
const float R = ${(1099 / 862).toFixed(5)};
const vec2 HINGE = vec2(${(730 / 1099).toFixed(5)}, ${(325 / 862).toFixed(5)});
const vec2 EYE = vec2(${(476 / 1099).toFixed(5)}, ${(170 / 862).toFixed(5)});

vec2 turn(vec2 p, vec2 c, float a) {
  vec2 d = (p - c) * vec2(R, 1.0);
  d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d;
  return c + d / vec2(R, 1.0);
}
vec4 pick(sampler2D s, vec2 p) {
  vec2 i = step(vec2(0.0), p) * step(p, vec2(1.0));
  return texture2D(s, p) * i.x * i.y;
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

void main() {
  // The canvas is larger than the picture: its breath needs room on the left, and its head to rise.
  vec2 p = vec2(v.x * 1.6 - 0.6, v.y * 1.08 - 0.08);
  float loose = 1.0 - smoothstep(0.7, 1.0, p.y);
  vec2 q = turn(p, vec2(0.82, 1.0), 0.006 * sin(t * 0.7) + open * 0.04 - look.y * 0.012);
  q.y += sin(t * 1.25) * 0.0035 * loose;
  vec2 s = q;
  for (int i = 0; i < 4; i++) s = q - look * vec2(0.034, 0.024) * loose * (texture2D(map, clamp(s, 0.0, 1.0)).r - 0.42);

  vec2 js = turn(s, HINGE, open * -0.175);
  vec4 j = pick(jaw, js), h = pick(head, s);
  // The upper teeth cross in front of the jaw; behind them, the jaw is in front of the neck.
  float front = 1.0 - smoothstep(${(383 / 1099).toFixed(5)}, ${(395 / 1099).toFixed(5)}, s.x);
  vec4 c = mix(j + h * (1.0 - j.a), h + j * (1.0 - h.a), front);
  // Shut, the mouth is dark. Open, only its throat is, and the forest shows between the teeth.
  float deep = smoothstep(${(110 / 1099).toFixed(5)}, ${(360 / 1099).toFixed(5)}, s.x);
  vec4 inside = pick(mouth, s) * mix(1.0, deep, min(1.0, open / 0.35)) * (1.0 - c.a);
  c += inside;

  float gj = texture2D(map, clamp(js, 0.0, 1.0)).g * j.a * (1.0 - front * h.a);
  float gn = texture2D(map, clamp(s, 0.0, 1.0)).g * smoothstep(0.655, 0.665, s.y) * h.a * (1.0 - j.a);
  float wave = pow(0.5 + 0.5 * sin(js.x * 21.0 + t * 3.0), 5.0) * gj + pow(0.5 + 0.5 * sin(s.y * 26.0 - t * 3.0), 5.0) * gn;
  float g = gj + gn;
  c.rgb *= 1.0 - g * 0.72 * (1.0 - power);
  c.rgb += vec3(0.22, 1.0, 0.52) * (wave * 1.25 * power + g * open * 0.7);

  float lens = pick(map, s).b * h.a * (1.0 - j.a);
  float d = length((s - EYE) * vec2(R, 1.0));
  float halo = exp(-d * d * 420.0) * 0.55 + exp(-d * 15.0) * 0.3;
  c.rgb += vec3(0.4, 1.0, 0.62) * lens * eye * 1.7;
  c.rgb += vec3(0.12, 0.85, 0.42) * halo * eye * (c.rgb * 1.8 + 0.1 * c.a);
  c.rgb += vec3(0.1, 0.7, 0.34) * exp(-d * d * 60.0) * eye * 0.1;

  // Light in its throat while it roars.
  float th = length((s - vec2(0.54, 0.49)) * vec2(R * 0.6, 1.0));
  c.rgb += vec3(0.08, 0.95, 0.42) * exp(-th * th * 260.0) * open * 0.34 * inside.a;

  // Its breath: a soft mist that starts deep in the throat, comes out between the teeth and fades outside.
  vec2 m = (s - vec2(0.5, 0.462)) * vec2(-R, 1.0);
  if (roar < 4.0 && m.x > -0.1) {
    float mist = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = roar - 0.06 - float(i) * 0.15;
      if (a < 0.0) break;
      float x = 1.2 * (1.0 - exp(-a * 1.55));
      vec2 d2 = m - vec2(x, 0.27 * x - 0.24 * x * x);
      d2 /= vec2(0.07 + 0.19 * x, 0.025 + 0.1 * x);
      mist += exp(-dot(d2, d2)) * smoothstep(0.0, 0.2, a) * exp(-a * a * 0.42);
    }
    mist = (1.0 - exp(-mist * 0.8)) * (0.78 + 0.22 * noise(vec2(m.x * 5.0 + m.y * 6.0 - t * 2.4, m.y * 9.0 - m.x * 3.0)));
    mist *= 0.62 * force * (1.0 - max(h.a, j.a));
    vec3 light = mix(vec3(0.38, 0.95, 0.6), vec3(0.84, 0.95, 0.86), smoothstep(0.15, 0.7, m.x));
    c = c * (1.0 - mist) + vec4(light * mist, mist);
  }
  gl_FragColor = vec4(c.rgb, clamp(c.a, 0.0, 1.0));
}`;

const PARTS = ["head", "jaw", "map", "mouth"];
const ease = (x: number) => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const load = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};

type Draw = (u: { t: number; look: [number, number]; open: number; power: number; eye: number; roar: number; force: number }) => void;

async function setUp(canvas: HTMLCanvasElement): Promise<Draw> {
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: "low-power" });
  if (!gl) throw new Error("no WebGL");
  const pictures = await Promise.all(PARTS.map((n) => load(`/art/rex-${n}.webp`)));
  const program = gl.createProgram()!;
  for (const [type, code] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, code);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
    gl.attachShader(program, sh);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? "program");
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p");
  gl.enableVertexAttribArray(p);
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0);
  const at = (name: string) => gl.getUniformLocation(program, name);
  pictures.forEach((img, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, PARTS[i] !== "map");
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    for (const [k, value] of [
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
      [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    ] as const)
      gl.texParameteri(gl.TEXTURE_2D, k, value);
    gl.uniform1i(at(PARTS[i]!), i);
  });
  const u = { t: at("t"), look: at("look"), open: at("open"), power: at("power"), eye: at("eye"), roar: at("roar"), force: at("force") };
  return (v) => {
    const k = Math.min(devicePixelRatio, 1.5);
    const w = Math.round(canvas.clientWidth * k);
    const h = Math.round(canvas.clientHeight * k);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform1f(u.t, v.t);
    gl.uniform2f(u.look, v.look[0], v.look[1]);
    gl.uniform1f(u.open, v.open);
    gl.uniform1f(u.power, v.power);
    gl.uniform1f(u.eye, v.eye);
    gl.uniform1f(u.roar, v.roar);
    gl.uniform1f(u.force, v.force);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };
}

/** Other things on the page may answer to the roar. */
export const ROAR = "electrorex:roar";

export function RexLive({ look, className = "" }: { look: MutableRefObject<[number, number]>; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const draw = useRef<Draw | null>(null);
  const [ready, setReady] = useState(false);
  const motion = useMotion();
  const t = useT();
  const seen = useInView(box, 0.05);
  // When it last began to roar, and how much.
  const roar = useRef({ at: 1.5, size: 1, told: false });
  const clock = useRef(0);

  useEffect(() => {
    if (!motion || draw.current || !canvas.current) return;
    let alive = true;
    setUp(canvas.current).then(
      (fn) => {
        if (!alive) return;
        draw.current = fn;
        setReady(true);
      },
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [motion]);

  useLoop(ready && seen && motion, (t) => {
    clock.current = t;
    const r = roar.current;
    if (t > r.at + 13) Object.assign(r, { at: t, size: 0.55, told: false });
    const k = t - r.at;
    if (k > 0.12 && !r.told) {
      r.told = true;
      dispatchEvent(new CustomEvent(ROAR, { detail: r.size }));
    }
    const shape = ease(k / 0.26) * (1 - ease((k - 1.0) / 0.55));
    const open = shape * r.size + (shape > 0.5 ? Math.sin(t * 58) * 0.022 * r.size : 0);
    // It wakes up: a doubt in the eye, then the light.
    const waking = t < 0.35 ? 0 : t < 0.95 ? (Math.sin(t * 47) > 0.1 ? 0.55 : 0.08) : 0.75 + 0.25 * ease((t - 0.95) / 0.4);
    const blink = 1 - 0.9 * Math.exp(-(((t % 6.7) - 5.9) ** 2) / 0.0022);
    draw.current?.({
      t,
      look: [look.current[0] + Math.sin(t * 0.43) * 0.28, look.current[1] + Math.sin(t * 0.31 + 1) * 0.22],
      open,
      power: ease((t - 0.7) / 0.9),
      eye: waking * blink * (1 + shape * 0.6),
      roar: Math.max(0, k),
      force: 0.55 + 0.45 * r.size,
    });
  });
  // Stopped, it rests with its mouth closed.
  useEffect(() => {
    if (ready && !motion) draw.current?.({ t: 0, look: [0, 0], open: 0, power: 1, eye: 1, roar: 99, force: 0 });
  }, [ready, motion]);

  return (
    <div
      ref={box}
      className={`aspect-[1099/862] ${className}`}
      onClick={() => {
        if (clock.current > roar.current.at + 1.8) roar.current = { at: clock.current, size: 1, told: false };
      }}
    >
      <img
        src="/art/rex.webp"
        alt={t("Robotic Tyrannosaurus rex, the Electrorex mascot, looking out of the fog")}
        width={1099}
        height={862}
        className={`absolute inset-0 h-full w-full ${ready ? "opacity-0" : ""}`}
      />
      <canvas ref={canvas} aria-hidden="true" className={`absolute bottom-0 right-0 h-[108%] w-[160%] ${ready ? "" : "opacity-0"}`} />
    </div>
  );
}
