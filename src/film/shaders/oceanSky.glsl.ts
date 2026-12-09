export const OCEAN_SKY_VERTEX = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vWorldDir = normalize(position);
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
}
`

export const OCEAN_SKY_FRAGMENT = /* glsl */ `
uniform vec3 uSunDir;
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
  float amp = 0.5;
  for (int i = 0; i < 4; i++) {
    v += amp * noise2(p);
    p *= 2.07;
    amp *= 0.5;
  }
  return v;
}

void main() {
  // Storm ceiling compressed into the low elevations the boat camera actually sees.
  // Values are LINEAR. Only the sun disc is HDR enough to bloom.
  vec3 dir = normalize(vWorldDir);
  vec3 sDir = normalize(uSunDir);
  float h = max(dir.y, 0.0);
  float sunAlign = max(dot(dir, sDir), 0.0);

  vec3 cHorizon = vec3(0.14, 0.11, 0.07);
  vec3 cLow     = vec3(0.022, 0.026, 0.038);
  vec3 cZenith  = vec3(0.004, 0.006, 0.012);
  vec3 sky = mix(cHorizon, cLow, smoothstep(0.0, 0.012, h));
  sky = mix(sky, cZenith, smoothstep(0.006, 0.16, h));

  float planeY = max(0.018, dir.y);
  vec2 uv = dir.xz / planeY;
  vec2 drift = vec2(uTime * 0.008, uTime * 0.003);
  float c1 = fbm(uv * vec2(0.42, 1.35) + drift);
  float c2 = fbm(uv * vec2(1.05, 2.4) - drift * 1.6 + 7.3);
  float dens = smoothstep(0.18, 0.62, c1 * 0.72 + c2 * 0.42);
  dens *= smoothstep(-0.02, 0.012, dir.y);
  float rim = pow(sunAlign, 4.0) * smoothstep(0.2, 0.62, c2);
  vec3 cloudDark = vec3(0.012, 0.015, 0.024);
  vec3 cloudLit  = vec3(0.26, 0.24, 0.22);
  vec3 cloudCol = mix(cloudDark, cloudLit, clamp(rim * 1.35 + pow(sunAlign, 22.0) * 0.85, 0.0, 1.0));
  sky = mix(sky, cloudCol, dens * 0.97);

  // Tight warm corona. A wide pow-8 glow was washing the whole sky beige through bloom.
  sky += vec3(0.85, 0.48, 0.18) * pow(sunAlign, 14.0) * 0.16;
  sky += vec3(1.25, 0.95, 0.55) * pow(sunAlign, 220.0) * 1.6;
  float disc = smoothstep(0.9988, 0.99945, sunAlign);
  sky = mix(sky, vec3(14.0, 12.2, 8.4), disc);

  if (dir.y < 0.0) {
    sky = mix(vec3(0.010, 0.040, 0.046), vec3(0.003, 0.016, 0.022), clamp(-dir.y * 8.0, 0.0, 1.0));
  }
  gl_FragColor = vec4(sky, 1.0);
}
`
