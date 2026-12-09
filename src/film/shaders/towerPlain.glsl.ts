// Wet salt flat and the pastel sky above it. Colors are linear; FilmGrade maps them.

export const TOWER_SKY_VERTEX = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const TOWER_SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vWorldDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 5; i++) {
    v += a * noise2(p);
    p *= 2.05;
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float h = clamp(dir.y, 0.0, 1.0);
  vec3 zenith = vec3(0.13, 0.32, 0.68);
  vec3 high = vec3(0.34, 0.55, 0.84);
  vec3 midc = vec3(0.72, 0.74, 0.78);
  vec3 warm = vec3(1.12, 0.74, 0.46);
  vec3 sky = mix(warm, midc, smoothstep(0.0, 0.14, h));
  sky = mix(sky, high, smoothstep(0.06, 0.38, h));
  sky = mix(sky, zenith, smoothstep(0.25, 0.82, h));
  sky = mix(sky, vec3(1.85, 1.62, 1.32), smoothstep(0.055, 0.0, h));

  vec2 cuv = vec2(dir.x * 1.6 + dir.z * 0.55, h * 2.6 + dir.z * 0.25);
  cuv += vec2(uTime * 0.008, 0.0);
  float base = fbm(cuv);
  float detail = fbm(cuv * 2.3 + 4.2);
  float dens = smoothstep(0.36, 0.66, base * 0.7 + detail * 0.38);
  dens *= smoothstep(0.015, 0.11, h) * smoothstep(0.78, 0.22, h);
  float sunSide = smoothstep(-0.4, 0.85, dir.x);
  vec3 shade = vec3(0.62, 0.68, 0.78);
  vec3 lit = vec3(1.12, 1.02, 0.92);
  vec3 cloud = mix(shade, lit, sunSide);
  sky = mix(sky, cloud, dens * 0.82);
  gl_FragColor = vec4(sky, 1.0);
}
`

export const SALT_FLAT_VERTEX = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

export const SALT_FLAT_FRAGMENT = /* glsl */ `
uniform vec3 uCam;
uniform vec3 uCardCenter;
uniform vec2 uCardSize;
uniform sampler2D uCardMap;
uniform float uTime;
varying vec3 vW;

float hash21(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 19.19);
  return fract(p.x * p.y);
}
float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec3 V = normalize(uCam - vW);
  float ripA = noise2(vW.xz * 1.7 + uTime * 0.04);
  float ripB = noise2(vW.xz * 3.4 - uTime * 0.03);
  vec3 N = normalize(vec3((ripA - 0.5) * 0.022, 1.0, (ripB - 0.5) * 0.022));
  vec3 R = reflect(-V, N);

  float elev = clamp(R.y, -0.05, 1.0);
  vec3 zenith = vec3(0.16, 0.34, 0.66);
  vec3 midc = vec3(0.70, 0.74, 0.80);
  vec3 warm = vec3(1.2, 0.82, 0.52);
  vec3 sky = mix(warm, midc, smoothstep(0.0, 0.16, elev));
  sky = mix(sky, zenith, smoothstep(0.08, 0.5, elev));
  sky = mix(sky, vec3(2.3, 2.05, 1.75), smoothstep(0.08, 0.0, elev));

  float tHit = (uCardCenter.z - vW.z) / (R.z + 1e-4);
  vec3 hit = vW + R * tHit;
  vec2 uv = (hit.xy - uCardCenter.xy) / uCardSize + 0.5;
  float onCard = step(0.0, tHit) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec3 card = texture2D(uCardMap, uv).rgb;
  card += texture2D(uCardMap, uv + vec2(0.012, 0.0)).rgb;
  card += texture2D(uCardMap, uv + vec2(-0.012, 0.008)).rgb;
  card *= 0.333;
  vec3 mirror = mix(sky, card, onCard * 0.82);

  float crack = smoothstep(0.78, 0.9, noise2(vW.xz * 0.42));
  vec3 salt = mix(vec3(0.46, 0.44, 0.40), vec3(0.22, 0.21, 0.20), crack);
  float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 1.55);
  float wet = mix(0.42, 0.94, fres);
  vec3 col = mix(salt, mirror, wet);

  float farH = smoothstep(10.0, 48.0, length(vW.xz - uCam.xz)) * smoothstep(0.42, 0.06, V.y);
  col = mix(col, vec3(2.15, 1.95, 1.7), farH * 0.75);
  gl_FragColor = vec4(col, 1.0);
}
`
