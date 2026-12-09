// Boat-only sky and sea. Surface and deep keep the shared ocean shaders.
// Sky direction is the sphere's local position. The sphere is moved onto the
// camera, so this is the view ray. Never divide by dir.y.
//
// The sea mesh is a PlaneGeometry (faces +Z). Mapping z = -position.y turns
// that winding upward, so FrontSide is the side the camera sees. High-frequency
// chop lives in the fragment normal: the vertex grid is too coarse for it.

export const BOAT_WAVES = [
  { lambda: 16, amp: 0.065, ax: 0.15, az: 0.99, phase: 0.4 },
  { lambda: 8.5, amp: 0.04, ax: -0.55, az: 0.84, phase: 1.3 },
  { lambda: 4.2, amp: 0.022, ax: 0.72, az: 0.7, phase: 2.1 },
] as const

export function evalBoatHeight(x: number, z: number, t: number): number {
  let y = 0
  for (let i = 0; i < BOAT_WAVES.length; i++) {
    const w = BOAT_WAVES[i]
    const k = (Math.PI * 2) / w.lambda
    const len = Math.hypot(w.ax, w.az) || 1
    const dx = w.ax / len
    const dz = w.az / len
    const speed = Math.sqrt(9.81 / k)
    const phase = k * (dx * x + dz * z) - speed * t + w.phase
    y += Math.sin(phase) * w.amp
  }
  return y
}

export const BOAT_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const BOAT_SKY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
uniform float uTime;

float hash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z
  );
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec3(1.7, 0.4, 2.2);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  // Slate storm, not black. Values are linear; ACES keeps this in the #2a–#4a range.
  vec3 zenith = vec3(0.026, 0.034, 0.046);
  vec3 storm = vec3(0.042, 0.05, 0.06);
  float up = clamp(h, 0.0, 1.0);
  vec3 sky = mix(storm, zenith, smoothstep(0.04, 0.7, up));
  // Cream band ~18% of a 34° frame. Stay under the bloom threshold.
  float band = smoothstep(0.11, 0.0, h);
  sky = mix(sky, vec3(0.58, 0.46, 0.30), band * smoothstep(-0.025, 0.018, h));
  sky += vec3(0.10, 0.06, 0.02) * smoothstep(0.04, 0.0, h);

  vec3 domain = vec3(dir.x * 2.2 + dir.z * 0.4, h * 1.35, dir.z * 1.8 - dir.x * 0.35);
  domain.x += uTime * 0.006;
  float low = fbm(domain);
  float high = fbm(domain * 2.15 + vec3(4.0, 1.2, 0.4));
  float cover = smoothstep(0.38, 0.82, low);
  float shred = smoothstep(0.42, 0.8, high);
  float clouds = clamp(cover * 0.7 + shred * 0.55, 0.0, 1.0);
  clouds *= smoothstep(0.025, 0.11, h);
  vec3 sun = normalize(uSunDir);
  float lit = smoothstep(-0.2, 0.65, dot(dir, sun));
  vec3 cloudDark = vec3(0.014, 0.018, 0.026);
  vec3 cloudMid = vec3(0.055, 0.062, 0.072);
  vec3 cloudLit = vec3(0.17, 0.155, 0.125);
  vec3 cloudCol = mix(cloudDark, cloudMid, shred);
  cloudCol = mix(cloudCol, cloudLit, lit * (0.35 + 0.65 * shred));
  sky = mix(sky, cloudCol, clouds * 0.9);

  float align = dot(dir, sun);
  float halo = pow(max(align, 0.0), 1400.0) * 0.42;
  float glow = pow(max(align, 0.0), 6000.0) * 0.55;
  float disc = smoothstep(0.99955, 0.99982, align);
  sky += vec3(0.85, 0.58, 0.22) * halo * (1.0 - disc);
  sky += vec3(1.15, 0.78, 0.32) * glow * (1.0 - disc);
  sky = mix(sky, vec3(3.4, 2.5, 1.35), disc);

  float dither = hash(vec3(gl_FragCoord.xy, 0.17)) - 0.5;
  sky += dither * 0.004;
  gl_FragColor = vec4(max(sky, 0.0), 1.0);
}
`

export const BOAT_SEA_VERTEX = /* glsl */ `
precision highp float;
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;

void wave(inout float h, inout vec2 grad, vec2 xz, float t, float lambda, float amp, vec2 dir, float phase) {
  float k = 6.2831853 / lambda;
  vec2 d = normalize(dir);
  float speed = sqrt(9.81 / k);
  float ph = k * dot(d, xz) - speed * t + phase;
  float s = sin(ph);
  float c = cos(ph);
  h += s * amp;
  grad += d * (k * amp * c);
}

void main() {
  // PlaneGeometry faces +Z. Negating Y puts the geometric normal on +Y.
  vec3 p = vec3(position.x, 0.0, -position.y);
  float h = 0.0;
  vec2 g = vec2(0.0);
  float t = uTime;
  wave(h, g, p.xz, t, 16.0, 0.065, vec2(0.15, 0.99), 0.4);
  wave(h, g, p.xz, t, 8.5, 0.04, vec2(-0.55, 0.84), 1.3);
  wave(h, g, p.xz, t, 4.2, 0.022, vec2(0.72, 0.70), 2.1);
  p.y += h;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(vec3(-g.x, 1.0, -g.y));
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

export const BOAT_SEA_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
varying vec3 vNormal;
uniform vec3 uSunDir;
uniform vec3 uCam;
uniform vec2 uBoatXZ;
uniform float uHullR;
uniform float uTime;

float hash2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash2(i);
  float b = hash2(i + vec2(1.0, 0.0));
  float c = hash2(i + vec2(0.0, 1.0));
  float d = hash2(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec2 ngrad(vec2 p) {
  float e = 0.22;
  float dx = vnoise(p + vec2(e, 0.0)) - vnoise(p - vec2(e, 0.0));
  float dz = vnoise(p + vec2(0.0, e)) - vnoise(p - vec2(0.0, e));
  return vec2(dx, dz);
}

void main() {
  vec3 Ng = normalize(vNormal);
  float dist = length(vWorld.xz - uCam.xz);
  float near = 1.0 - smoothstep(1.5, 16.0, dist);
  vec2 chop = ngrad(vWorld.xz * 2.4 + vec2(uTime * 0.16, uTime * 0.05)) * 0.7;
  chop += ngrad(vWorld.xz * 6.5 + vec2(-uTime * 0.2, uTime * 0.08)) * 1.05;
  chop += ngrad(vWorld.xz * 16.0 + vec2(uTime * 0.07, -uTime * 0.16)) * (1.15 + near * 0.9);
  chop += ngrad(vWorld.xz * 34.0 + vec2(-uTime * 0.11, uTime * 0.14)) * near * 1.7;
  vec3 Nd = normalize(vec3(Ng.x + chop.x, Ng.y, Ng.z + chop.y));

  vec3 V = normalize(uCam - vWorld);
  // Sky reflection uses the swell normal so chop does not paint cream across the near sea.
  float ndv = clamp(dot(Ng, V), 0.0, 1.0);
  float far = smoothstep(8.0, 60.0, dist);

  vec3 nearC = vec3(0.01, 0.042, 0.04);
  vec3 midC = vec3(0.028, 0.085, 0.075);
  vec3 farC = vec3(0.11, 0.16, 0.13);
  vec3 col = mix(nearC, midC, smoothstep(3.0, 24.0, dist));
  col = mix(col, farC, far);
  float rip = vnoise(vWorld.xz * 3.2 + vec2(uTime * 0.12, uTime * 0.04));
  float rip2 = vnoise(vWorld.xz * 9.0 + vec2(-uTime * 0.09, uTime * 0.16));
  float rip3 = vnoise(vWorld.xz * 24.0 + vec2(uTime * 0.05, -uTime * 0.12));
  col *= 0.78 + 0.28 * rip + 0.16 * rip2 + near * 0.22 * rip3;

  vec3 cream = vec3(1.05, 0.84, 0.5);
  vec3 storm = vec3(0.03, 0.032, 0.036);
  vec3 Rg = reflect(-V, Ng);
  float fres = pow(1.0 - ndv, 5.0);
  vec3 skyRefl = mix(cream, storm, smoothstep(0.0, 0.18, Rg.y));
  col = mix(col, skyRefl, fres * mix(0.15, 0.95, far));
  col = mix(col, cream * 0.9, smoothstep(55.0, 130.0, dist) * 0.55);

  vec3 sun = normalize(uSunDir);
  vec2 sunH = normalize(sun.xz);
  vec2 rel = vWorld.xz - uCam.xz;
  float along = dot(rel, sunH);
  float lateral = length(rel - sunH * along);
  float halfW = 0.2 + max(along, 0.0) * 0.028;
  float column = smoothstep(halfW, halfW * 0.2, lateral) * smoothstep(-0.15, 0.4, along);

  vec3 Rd = reflect(-V, Nd);
  float nds = clamp(dot(normalize(Rd), sun), 0.0, 1.0);
  float sharp = pow(nds, 6500.0);
  float mid = pow(nds, 1600.0);
  float twinkle = smoothstep(0.08, 0.45, hash2(floor(vWorld.xz * 32.0)));
  float fine = smoothstep(0.2, 0.55, hash2(floor(vWorld.xz * 64.0 + 2.1)));
  float glitter = column * (mid * 1.8 * twinkle + sharp * (2.2 + fine * 6.0));
  col += vec3(1.7, 1.32, 0.72) * glitter;

  float bd = length(vWorld.xz - uBoatXZ);
  float band = smoothstep(uHullR - 0.02, uHullR + 0.02, bd) * smoothstep(uHullR + 0.18, uHullR + 0.03, bd);
  float n = vnoise(vWorld.xz * 5.5 + vec2(uTime * 0.35, -uTime * 0.1));
  float foam = band * smoothstep(0.42, 0.72, n);
  col = mix(col, vec3(0.7, 0.76, 0.74), foam * 0.5);

  float dither = hash2(gl_FragCoord.xy) - 0.5;
  col += dither * 0.006;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`
