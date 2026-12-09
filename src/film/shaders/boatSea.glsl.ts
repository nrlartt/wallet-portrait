// Boat-only sky and sea. Surface and deep keep the shared ocean shaders.
// Sky direction is the sphere's local position. The sphere is moved onto the
// camera, so this is the view ray. Never divide by dir.y.

export const BOAT_WAVES = [
  { lambda: 16, amp: 0.18, ax: 0.15, az: 0.99, phase: 0.4 },
  { lambda: 8.5, amp: 0.11, ax: -0.55, az: 0.84, phase: 1.3 },
  { lambda: 4.2, amp: 0.05, ax: 0.72, az: 0.7, phase: 2.1 },
  { lambda: 2.1, amp: 0.03, ax: -0.2, az: 0.98, phase: 0.7 },
  { lambda: 1.05, amp: 0.016, ax: 0.9, az: 0.44, phase: 2.6 },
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
  float a = 0.52;
  for (int i = 0; i < 5; i++) {
    v += a * noise(p);
    p = p * 2.02 + vec3(1.2, 0.7, 2.4);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec3 zenith = vec3(0.008, 0.010, 0.014);
  vec3 storm = vec3(0.03, 0.032, 0.038);
  vec3 cream = vec3(0.98, 0.80, 0.52);
  float up = clamp(h, 0.0, 1.0);
  vec3 sky = mix(cream, storm, smoothstep(0.0, 0.055, up));
  sky = mix(sky, zenith, smoothstep(0.04, 0.22, up));
  sky = mix(vec3(0.62, 0.52, 0.40), sky, smoothstep(-0.15, 0.015, h));

  vec3 domain = vec3(dir.x * 2.4 + dir.z * 0.45, h * 2.8, dir.z * 2.1 - dir.x * 0.3);
  domain.x += uTime * 0.008;
  float low = fbm(domain);
  float high = fbm(domain * 2.1 + vec3(3.0, 1.0, 0.0));
  float layer = smoothstep(0.52, 0.74, low);
  float shred = smoothstep(0.6, 0.82, high);
  float clouds = clamp(layer * 0.85 + shred * 0.4, 0.0, 1.0);
  clouds *= smoothstep(0.0, 0.06, h);
  vec3 sun = normalize(uSunDir);
  float lit = smoothstep(-0.2, 0.65, dot(dir, sun));
  vec3 cloudCol = mix(vec3(0.07, 0.075, 0.085), vec3(0.55, 0.50, 0.42), lit);
  sky = mix(sky, cloudCol, clouds * 0.92);

  float align = dot(dir, sun);
  float glow = pow(max(align, 0.0), 900.0) * 0.22;
  float disc = smoothstep(0.99986, 0.99997, align);
  sky += vec3(1.0, 0.72, 0.38) * glow * (1.0 - disc);
  sky = mix(sky, vec3(5.5, 4.2, 2.6), disc);

  float dither = hash(vec3(gl_FragCoord.xy, 0.17)) - 0.5;
  sky += dither * 0.01;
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
  vec3 p = vec3(position.x, 0.0, position.y);
  float h = 0.0;
  vec2 g = vec2(0.0);
  float t = uTime;
  wave(h, g, p.xz, t, 16.0, 0.18, vec2(0.15, 0.99), 0.4);
  wave(h, g, p.xz, t, 8.5, 0.11, vec2(-0.55, 0.84), 1.3);
  wave(h, g, p.xz, t, 4.2, 0.05, vec2(0.72, 0.70), 2.1);
  wave(h, g, p.xz, t, 2.1, 0.030, vec2(-0.20, 0.98), 0.7);
  wave(h, g, p.xz, t, 1.05, 0.016, vec2(0.90, 0.44), 2.6);
  p.y += h;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vWorld = w.xyz;
  vNormal = normalize(vec3(-g.x * 2.4, 1.0, -g.y * 2.4));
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

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCam - vWorld);
  if (dot(N, V) < 0.0) N = -N;
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  vec3 deep = vec3(0.004, 0.028, 0.032);
  vec3 chop = vec3(0.012, 0.07, 0.068);
  vec3 col = mix(deep, chop, clamp(N.y, 0.0, 1.0));
  vec3 cream = vec3(0.90, 0.76, 0.52);
  vec3 storm = vec3(0.05, 0.055, 0.06);
  vec3 R = reflect(-V, N);
  float skyH = R.y;
  vec3 skyRefl = mix(cream, storm, smoothstep(0.0, 0.35, skyH));
  float grazing = 1.0 - ndv;
  float horizon = smoothstep(0.94, 0.995, grazing);
  col = mix(col, cream, horizon * 0.7);
  col = mix(col, storm * 0.6, pow(grazing, 3.0) * 0.18);

  vec3 sun = normalize(uSunDir);
  float spec = pow(clamp(dot(normalize(R), sun), 0.0, 1.0), 1800.0);
  col += vec3(2.4, 1.9, 1.15) * spec;

  float bd = length(vWorld.xz - uBoatXZ);
  float band = smoothstep(uHullR - 0.04, uHullR + 0.05, bd) * smoothstep(uHullR + 0.7, uHullR + 0.04, bd);
  float n = hash(floor(vWorld.xz * 7.0) + floor(uTime * 2.0));
  float foam = band * smoothstep(0.42, 0.78, n);
  col = mix(col, vec3(0.72, 0.76, 0.74), foam * 0.7);

  float dither = hash(gl_FragCoord.xy) - 0.5;
  col += dither * 0.008;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`
