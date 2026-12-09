// Boat-only sky and sea. Surface and deep keep the shared ocean shaders.
// Sky direction is the sphere's local position. The sphere is moved onto the
// camera, so this is the view ray. Never divide by dir.y.
//
// The sea mesh is a PlaneGeometry (faces +Z). Mapping z = -position.y turns
// that winding upward, so FrontSide is the side the camera sees. High-frequency
// chop lives in the fragment normal: the vertex grid is too coarse for it.

export const BOAT_WAVES = [
  { lambda: 16, amp: 0.16, ax: 0.15, az: 0.99, phase: 0.4 },
  { lambda: 8.5, amp: 0.09, ax: -0.55, az: 0.84, phase: 1.3 },
  { lambda: 4.2, amp: 0.04, ax: 0.72, az: 0.7, phase: 2.1 },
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
  vec3 zenith = vec3(0.004, 0.005, 0.008);
  vec3 storm = vec3(0.018, 0.019, 0.022);
  float up = clamp(h, 0.0, 1.0);
  vec3 sky = mix(storm, zenith, smoothstep(0.02, 0.55, up));
  float band = smoothstep(0.042, 0.0, h);
  float hot = smoothstep(0.014, 0.0, h);
  sky = mix(sky, vec3(0.82, 0.64, 0.38), band * smoothstep(-0.015, 0.01, h));
  sky += vec3(1.35, 1.02, 0.55) * hot;

  vec3 domain = vec3(dir.x * 2.8 + dir.z * 0.35, h * 1.6, dir.z * 2.4 - dir.x * 0.4);
  domain.x += uTime * 0.006;
  float low = fbm(domain);
  float high = fbm(domain * 2.15 + vec3(4.0, 1.2, 0.4));
  float cover = smoothstep(0.22, 0.58, low);
  float shred = smoothstep(0.48, 0.78, high);
  float clouds = clamp(cover * 0.92 + shred * 0.35, 0.0, 1.0);
  clouds *= smoothstep(0.0, 0.055, h);
  vec3 sun = normalize(uSunDir);
  float lit = smoothstep(0.15, 0.9, dot(dir, sun));
  vec3 cloudCol = mix(vec3(0.012, 0.013, 0.016), vec3(0.22, 0.18, 0.13), lit * shred);
  sky = mix(sky, cloudCol, clouds);

  float align = dot(dir, sun);
  float glow = pow(max(align, 0.0), 6000.0) * 0.45;
  float disc = smoothstep(0.99982, 0.99994, align);
  sky += vec3(1.3, 0.9, 0.45) * glow * (1.0 - disc);
  sky = mix(sky, vec3(3.2, 2.4, 1.5), disc);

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
  wave(h, g, p.xz, t, 16.0, 0.16, vec2(0.15, 0.99), 0.4);
  wave(h, g, p.xz, t, 8.5, 0.09, vec2(-0.55, 0.84), 1.3);
  wave(h, g, p.xz, t, 4.2, 0.04, vec2(0.72, 0.70), 2.1);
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
  vec2 chop = ngrad(vWorld.xz * 1.8 + vec2(uTime * 0.16, uTime * 0.05)) * 0.85;
  chop += ngrad(vWorld.xz * 4.8 + vec2(-uTime * 0.21, uTime * 0.09)) * 1.2;
  chop += ngrad(vWorld.xz * 12.0 + vec2(uTime * 0.07, -uTime * 0.18)) * 1.55;
  vec3 Nd = normalize(vec3(Ng.x + chop.x, Ng.y, Ng.z + chop.y));

  vec3 V = normalize(uCam - vWorld);
  // Sky reflection uses the swell normal so chop does not paint cream across the near sea.
  float ndv = clamp(dot(Ng, V), 0.0, 1.0);
  float dist = length(vWorld.xz - uCam.xz);
  float far = smoothstep(8.0, 60.0, dist);

  vec3 nearC = vec3(0.01, 0.042, 0.04);
  vec3 midC = vec3(0.028, 0.085, 0.075);
  vec3 farC = vec3(0.11, 0.16, 0.13);
  vec3 col = mix(nearC, midC, smoothstep(3.0, 24.0, dist));
  col = mix(col, farC, far);
  float rip = vnoise(vWorld.xz * 2.6 + vec2(uTime * 0.12, uTime * 0.04));
  float rip2 = vnoise(vWorld.xz * 7.2 + vec2(-uTime * 0.09, uTime * 0.16));
  col *= 0.72 + 0.4 * rip + 0.22 * rip2;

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
  float halfW = 0.16 + max(along, 0.0) * 0.02;
  float column = smoothstep(halfW, halfW * 0.18, lateral) * smoothstep(-0.15, 0.45, along);

  vec3 Rd = reflect(-V, Nd);
  float nds = clamp(dot(normalize(Rd), sun), 0.0, 1.0);
  float sharp = pow(nds, 3200.0);
  float path = pow(nds, 420.0);
  float twinkle = smoothstep(0.4, 0.82, hash2(floor(vWorld.xz * 9.0)));
  float fine = smoothstep(0.7, 0.95, hash2(floor(vWorld.xz * 21.0 + 2.2)));
  float glitter = column * (path * 2.2 * twinkle + sharp * (1.4 + fine * 7.0));
  col += vec3(1.55, 1.22, 0.68) * glitter;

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
