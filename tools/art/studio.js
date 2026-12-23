// A small film studio on top of three.js. Every picture is the average of many: the light, the sky, the lens and
// the clock move a little in each, which gives soft shadows, contact shade, depth of field and motion blur.
import * as THREE from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";

const halton = (i, b) => {
  let f = 1, r = 0;
  while (i > 0) {
    f /= b;
    r += f * (i % b);
    i = Math.floor(i / b);
  }
  return r;
};

export async function studio(W, H, { alpha = false, exposure = 1, bloom = 0.35, corners = 0, grain = 0 } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(1);
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(0, 0);
  renderer.autoClear = false;
  document.body.append(renderer.domElement);
  const env = new THREE.PMREMGenerator(renderer).fromEquirectangular(await new HDRLoader().loadAsync("./art/studio.hdr")).texture;

  const one = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, colorSpace: THREE.LinearSRGBColorSpace });
  const sum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType, depthBuffer: false });
  const small = [0, 1].map(() => new THREE.WebGLRenderTarget(W >> 2, H >> 2, { type: THREE.HalfFloatType, depthBuffer: false }));
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), stage = new THREE.Scene();
  stage.add(quad);
  const vertexShader = "varying vec2 v; void main() { v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }";
  const shader = (uniforms, fragmentShader, o = {}) => new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const addUp = shader({ t: { value: one.texture }, k: { value: 1 } }, "uniform sampler2D t; uniform float k; varying vec2 v; void main() { gl_FragColor = min(texture2D(t, v), vec4(24.0)) * k; }", {
    transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
  });
  const bright = shader({ t: { value: sum.texture } }, "uniform sampler2D t; varying vec2 v; void main() { vec3 c = texture2D(t, v).rgb; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(1.1, 2.6, l), 1.0); }");
  const blur = shader({ t: { value: null }, d: { value: new THREE.Vector2() } }, "uniform sampler2D t; uniform vec2 d; varying vec2 v; void main() { vec3 c = vec3(0.0); float s = 0.0; for (int i = -14; i <= 14; i++) { float w = exp(-float(i * i) / 70.0); c += texture2D(t, v + d * float(i)).rgb * w; s += w; } gl_FragColor = vec4(c / s, 1.0); }");
  const out = new THREE.ShaderMaterial({
    uniforms: { t: { value: sum.texture }, b: { value: small[0].texture }, bloom: { value: bloom }, corners: { value: corners }, grain: { value: grain }, time: { value: 0 }, fade: { value: 1 }, solid: { value: alpha ? 0 : 1 } },
    vertexShader,
    fragmentShader: `uniform sampler2D t, b; uniform float bloom, corners, grain, time, fade, solid; varying vec2 v;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void main() {
        vec4 s = texture2D(t, v);
        float a = mix(clamp(s.a, 0.0, 1.0), 1.0, solid);
        vec3 c = a > 0.0005 ? s.rgb / a : vec3(0.0);
        c += texture2D(b, v).rgb * bloom;
        c *= 1.0 - corners * smoothstep(0.3, 0.95, length((v - 0.5) * vec2(1.15, 1.0)) * 1.25);
        gl_FragColor = vec4(c * fade, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(gl_FragCoord.xy + fract(time) * 917.0) - 0.5) * grain;
        gl_FragColor = vec4(gl_FragColor.rgb * a, a);
      }`,
    depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const pass = (m, target) => {
    quad.material = m;
    renderer.setRenderTarget(target);
    renderer.render(stage, flat);
  };

  /** The lights that every scene shares. R is the size of what is lit. */
  function lights(scene, center, R, { key = 3.0, sky = 2.35, rim = 2.2, ambient = 0.6, from = [-0.95, 3.1, 1.5], softness = 0.32, map = 2048, near = 0.1 } = {}) {
    scene.environment = env;
    scene.environmentIntensity = ambient;
    scene.environmentRotation.set(0, 0.5, 0);
    const make = (color, power, size) => {
      const l = new THREE.DirectionalLight(color, power);
      l.target.position.copy(center);
      l.castShadow = size > 0;
      if (size) {
        l.shadow.mapSize.set(size, size);
        Object.assign(l.shadow.camera, { left: -R * 1.25, right: R * 1.25, top: R * 1.25, bottom: -R * 1.25, near, far: R * 9 });
        l.shadow.bias = -0.0008;
        l.shadow.normalBias = 0.025;
      }
      scene.add(l, l.target);
      return l;
    };
    const k = make(0xfff0d4, key, map), s = make(0xdfeee2, sky, 1024), r = make(0x9ff0c4, rim, 0);
    r.position.copy(center).add(new THREE.Vector3(2, 0.9, -1.8).multiplyScalar(R));
    const dir = new THREE.Vector3(...from), len = dir.length();
    return (i, n) => {
      const u = halton(i + 1, 2), v = halton(i + 1, 3), a = u * Math.PI * 2, q = Math.sqrt(v);
      k.position.copy(center).addScaledVector(dir, R).add(new THREE.Vector3(Math.cos(a), 0.25 * Math.sin(a * 2), Math.sin(a)).multiplyScalar(q * softness * len * R));
      // the sky, one direction at a time
      const a2 = halton(i + 1, 5) * Math.PI * 2, h = Math.sqrt(halton(i + 1, 7) * 0.92);
      s.position.copy(center).add(new THREE.Vector3(Math.cos(a2) * h, Math.sqrt(1 - h * h), Math.sin(a2) * h).multiplyScalar(R * 4));
    };
  }

  /** Draws scene n times. each(i, n) may move anything; lens is the size of the opening and focus its distance. */
  function shoot(scene, cam, n, each = () => {}, { lens = 0, focus = 40, time = 0, fade = 1 } = {}) {
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(sum);
    renderer.clear();
    for (let i = 0; i < n; i++) {
      each(i, n);
      const jx = halton(i + 1, 2) - 0.5, jy = halton(i + 1, 3) - 0.5;
      cam.setViewOffset(W, H, jx, jy, W, H);
      cam.updateMatrixWorld();
      const p = cam.position.clone(), q = cam.quaternion.clone();
      if (lens) {
        const a = halton(i + 1, 3) * Math.PI * 2, r = Math.sqrt(halton(i + 1, 2)) * lens;
        const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), fwd = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 2);
        const target = p.clone().addScaledVector(fwd, -focus);
        cam.position.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r);
        cam.lookAt(target);
      }
      renderer.setRenderTarget(one);
      renderer.clear();
      renderer.render(scene, cam);
      cam.position.copy(p);
      cam.quaternion.copy(q);
      addUp.uniforms.k.value = 1 / n;
      pass(addUp, sum);
    }
    cam.clearViewOffset();
    if (bloom) {
      pass(bright, small[0]);
      for (const s of [1, 2.2]) {
        blur.uniforms.t.value = small[0].texture;
        blur.uniforms.d.value.set(s / (W >> 2), 0);
        pass(blur, small[1]);
        blur.uniforms.t.value = small[1].texture;
        blur.uniforms.d.value.set(0, s / (H >> 2));
        pass(blur, small[0]);
      }
    }
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = exposure;
    out.uniforms.time.value = time;
    out.uniforms.fade.value = fade;
    renderer.setRenderTarget(null);
    renderer.clear();
    quad.material = out;
    renderer.render(stage, flat);
  }
  const save = async (path, type = "image/png", q = 0.95) => {
    const b = await new Promise((r) => renderer.domElement.toBlob(r, type, q));
    const res = await fetch("/save/" + path, { method: "POST", body: b });
    if (!res.ok) throw new Error("not saved: " + path);
  };
  return { renderer, lights, shoot, save, W, H };
}
