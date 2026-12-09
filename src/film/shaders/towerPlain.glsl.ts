// Tower sky and salt flat. Colors are linear. The film grade (ACES) is the only
// tonemap, so nothing here is written above 1.

export const TOWER_SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`

export const TOWER_SKY_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform float uTime;
uniform vec3 uSunDir;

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
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec3(1.7, 0.4, 2.1);
    a *= 0.5;
  }
  return v;
}

void main() {
  vec3 dir = normalize(vDir);
  float h = dir.y;
  vec3 zenith = vec3(0.07, 0.16, 0.34);
  vec3 upper = vec3(0.20, 0.36, 0.58);
  vec3 peach = vec3(0.95, 0.74, 0.58);
  float up = clamp(h, 0.0, 1.0);
  vec3 sky = mix(peach, upper, smoothstep(0.0, 0.07, up));
  sky = mix(sky, zenith, smoothstep(0.05, 0.22, up));
  sky = mix(vec3(0.78, 0.62, 0.50), sky, smoothstep(-0.12, 0.02, h));

  vec3 sun = normalize(uSunDir);
  vec3 domain = vec3(dir.x * 1.6 + dir.z * 0.35, h * 1.35, dir.z * 1.5 - dir.x * 0.25);
  domain.x += uTime * 0.012;
  float base = fbm(domain);
  float wisp = fbm(domain * 1.7 + vec3(2.0, 0.0, 1.0));
  float clouds = smoothstep(0.48, 0.72, base) * 0.8 + smoothstep(0.58, 0.8, wisp) * 0.5;
  clouds *= smoothstep(0.012, 0.06, h);
  float lit = smoothstep(-0.15, 0.75, dot(dir, sun));
  vec3 cloudCol = mix(vec3(0.62, 0.66, 0.74), vec3(0.98, 0.90, 0.82), lit);
  sky = mix(sky, cloudCol, clamp(clouds, 0.0, 0.72));

  float dither = hash(vec3(gl_FragCoord.xy, 0.5)) - 0.5;
  sky += dither * 0.008;
  gl_FragColor = vec4(clamp(sky, 0.0, 1.0), 1.0);
}
`

export const SALT_FLAT_VERTEX = /* glsl */ `
varying vec3 vWorld;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`

export const SALT_FLAT_FRAGMENT = /* glsl */ `
precision highp float;
varying vec3 vWorld;
uniform sampler2D uRefl;
uniform mat4 uReflProj;
uniform vec3 uCam;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec3 view = normalize(uCam - vWorld);
  float fres = pow(1.0 - clamp(dot(view, vec3(0.0, 1.0, 0.0)), 0.0, 1.0), 2.0);
  float n = noise(vWorld.xz * 0.22);
  float crack = smoothstep(0.16, 0.0, abs(fract(noise(vWorld.xz * 0.055) * 4.0) - 0.5) - 0.42);
  vec3 salt = vec3(0.70, 0.64, 0.58);
  salt *= 0.86 + n * 0.18;
  salt *= 1.0 - crack * 0.28;

  vec2 wobble = (vec2(noise(vWorld.xz * 1.7), noise(vWorld.xz * 1.7 + 9.0)) - 0.5) * 0.012;
  vec4 clip = uReflProj * vec4(vWorld, 1.0);
  vec2 uv = clip.xy / max(clip.w, 1e-4) * 0.5 + 0.5;
  uv += wobble;
  vec3 mirror = vec3(0.75, 0.68, 0.62);
  if (clip.w > 0.0 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
    vec3 tap = texture2D(uRefl, uv).rgb;
    tap += texture2D(uRefl, uv + vec2(0.004, 0.0)).rgb;
    tap += texture2D(uRefl, uv + vec2(-0.004, 0.002)).rgb;
    tap += texture2D(uRefl, uv + vec2(0.0, -0.004)).rgb;
    mirror = tap * 0.25;
  }
  vec3 col = mix(salt, mirror, mix(0.45, 0.94, fres));
  float far = smoothstep(12.0, 55.0, length(vWorld.xz));
  col = mix(col, vec3(0.90, 0.78, 0.68), far * 0.22);
  float dither = hash(gl_FragCoord.xy) - 0.5;
  col += dither * 0.006;
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`
