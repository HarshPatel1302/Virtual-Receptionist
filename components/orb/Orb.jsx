'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * Orb
 * --------------------------------------------------------------------------
 * Audio-reactive WebGL orb rendered as a single full-stage fragment shader.
 * Drop-in alternative to the TalkingHead avatar — same parent slot, same
 * voice pipeline, only the visual changes.
 *
 * Props
 *   volume      0..1 short-term audio level (drives pulse + emission)
 *   hue         0..360 base hue in degrees (default warm orange)
 *   size        css size of the canvas square (default '88vmin')
 *   intensity   0..1 baseline glow when idle (default 0.55)
 *
 * Implementation notes
 *   • Single mesh: a NDC-quad rendered with custom GLSL, so the orb is the
 *     fragment-shader of the canvas. No geometry, no models, no GLTF.
 *   • Cheap raymarching against a noise-displaced sphere SDF. Two lights:
 *     a soft rim and a forward bloom. Volume modulates radius pulse,
 *     surface boil, and rim brightness so it feels alive when she speaks.
 *   • Pixel ratio capped at 2 (kiosk panels rarely benefit beyond that).
 */
export default function Orb({
  volume = 0,
  hue = 28,
  size = '100%',
  intensity = 0.55,
}) {
  const wrapRef = useRef(null);
  const rendererRef = useRef(null);
  const uniformsRef = useRef(null);
  const volumeSmoothedRef = useRef(0);

  // Keep the latest volume in a ref so the rAF loop can read it without
  // forcing a React re-render every frame.
  const volumeTargetRef = useRef(volume);
  useEffect(() => { volumeTargetRef.current = volume; }, [volume]);

  // Hue / intensity propagate via uniforms whenever they change.
  useEffect(() => {
    const u = uniformsRef.current;
    if (!u) return;
    u.uHue.value = hue;
    u.uIntensity.value = intensity;
  }, [hue, intensity]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const wrap = wrapRef.current;
    if (!wrap) return;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const uniforms = {
      uTime:      { value: 0 },
      uVolume:    { value: 0 },
      uHue:       { value: hue },
      uIntensity: { value: intensity },
      uRes:       { value: new THREE.Vector2(1, 1) },
    };
    uniformsRef.current = uniforms;

    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
    });

    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      material
    );
    scene.add(mesh);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      premultipliedAlpha: false,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);
    rendererRef.current = renderer;

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    wrap.appendChild(canvas);

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      const w = Math.max(1, Math.floor(r.width));
      const h = Math.max(1, Math.floor(r.height));
      renderer.setSize(w, h, false);
      uniforms.uRes.value.set(w, h);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let raf = 0;
    const start = performance.now();
    const tick = (now) => {
      raf = requestAnimationFrame(tick);
      uniforms.uTime.value = (now - start) / 1000;

      // Smooth the volume so the orb doesn't jitter on every audio frame.
      // Faster attack than release so the pulse feels responsive but the
      // settle is calm.
      const target = Math.min(1, Math.max(0, volumeTargetRef.current));
      const cur = volumeSmoothedRef.current;
      const k = target > cur ? 0.30 : 0.06;
      const next = cur + (target - cur) * k;
      volumeSmoothedRef.current = next;
      uniforms.uVolume.value = next;

      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      try { wrap.removeChild(canvas); } catch {}
      mesh.geometry.dispose();
      material.dispose();
      renderer.dispose();
      rendererRef.current = null;
      uniformsRef.current = null;
    };
  // mount-once; uniforms are mutated directly above
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={wrapRef}
      style={{
        width: size,
        height: size,
        margin: '0 auto',
        pointerEvents: 'none',
      }}
      aria-hidden="true"
    />
  );
}

/* ---------- shaders (original, written for this project) ----------------- */

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position, 1.0);
  }
`;

// Fragment shader: a soft, audio-reactive orb. The core is a noise-displaced
// sphere SDF; we shade it with a hue-rotated palette and an additive rim glow
// that brightens with the smoothed volume.
const FRAG = /* glsl */ `
  precision highp float;

  varying vec2 vUv;

  uniform float uTime;
  uniform float uVolume;     // 0..1 smoothed
  uniform float uHue;        // degrees
  uniform float uIntensity;  // 0..1 baseline
  uniform vec2  uRes;

  // ---- hash / noise (simplex-style, cheap) ----
  vec3 hash33(vec3 p) {
    p = vec3(
      dot(p, vec3(127.1, 311.7,  74.7)),
      dot(p, vec3(269.5, 183.3, 246.1)),
      dot(p, vec3(113.5, 271.9, 124.6))
    );
    return -1.0 + 2.0 * fract(sin(p) * 43758.5453123);
  }

  float snoise(vec3 p) {
    const float K1 = 0.333333333;
    const float K2 = 0.166666667;
    vec3 i = floor(p + (p.x + p.y + p.z) * K1);
    vec3 d0 = p - (i - (i.x + i.y + i.z) * K2);
    vec3 e = step(vec3(0.0), d0 - d0.yzx);
    vec3 i1 = e * (1.0 - e.zxy);
    vec3 i2 = 1.0 - e.zxy * (1.0 - e);
    vec3 d1 = d0 - (i1 - K2);
    vec3 d2 = d0 - (i2 - K1);
    vec3 d3 = d0 - 0.5;
    vec4 h = max(0.6 - vec4(dot(d0,d0), dot(d1,d1), dot(d2,d2), dot(d3,d3)), 0.0);
    vec4 n = h * h * h * h * vec4(
      dot(d0, hash33(i)),
      dot(d1, hash33(i + i1)),
      dot(d2, hash33(i + i2)),
      dot(d3, hash33(i + 1.0))
    );
    return dot(vec4(31.316), n);
  }

  float fbm(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * snoise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  // ---- palette: hue rotated in HSL, returns a punchy warm tone -----------
  vec3 hsl2rgb(vec3 c) {
    vec3 rgb = clamp(
      abs(mod(c.x * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0,
      0.0, 1.0
    );
    rgb = rgb * rgb * (3.0 - 2.0 * rgb);
    return c.z + c.y * (rgb - 0.5) * (1.0 - abs(2.0 * c.z - 1.0));
  }

  vec3 paletteFromHue(float hueDeg, float t) {
    float h = mod(hueDeg / 360.0 + t * 0.04, 1.0);
    return hsl2rgb(vec3(h, 0.85, 0.55));
  }

  void main() {
    // square aspect-corrected UV centred at origin
    vec2 uv = vUv * 2.0 - 1.0;
    float aspect = uRes.x / max(uRes.y, 1.0);
    if (aspect > 1.0) uv.x *= aspect; else uv.y /= aspect;

    float t = uTime;
    float vol = uVolume;

    // Single sphere, single colour, soft halo. No hot-spot, no bands,
    // no palette mixing — keep it a clean energy ball.
    float baseR = 0.42 + vol * 0.025;

    // One noise field gently boils the surface; audio nudges its time
    // axis so the orb breathes when she speaks.
    vec3 np = vec3(uv * 1.35, t * 0.30 + vol * 0.5);
    float surf = fbm(np);
    float r = length(uv);
    float edge = baseR + 0.04 * surf;

    // smooth body falloff from centre to edge
    float body  = smoothstep(edge, edge - 0.18, r);
    float depth = pow(clamp((edge - r) / edge, 0.0, 1.0), 1.3);

    // a single soft halo bleeds outward into the stage background
    float halo = smoothstep(edge + 0.55, edge, r);
    halo = pow(halo, 2.6) * (0.22 + vol * 0.30) * uIntensity;

    vec3 colA = paletteFromHue(uHue, t);

    // body shades from a deep tone at the rim to a brighter one at the
    // centre — same hue throughout, just luminance variation
    vec3 fill = colA * mix(0.45, 1.10, depth);

    vec3 col = fill * body + colA * halo;

    // perceptual lift on volume so loud peaks read warmer
    col += vol * 0.15 * colA;

    float alpha = clamp(body + halo * 0.85, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;
