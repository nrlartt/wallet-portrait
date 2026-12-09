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
  // Cool blue-grey storm. Clouds are sampled in angular space so the horizon
  // does not stretch into a torn horizontal band. Values are LINEAR.
  vec3 dir = normalize(vWorldDir);
  vec3 sDir = normalize(uSunDir);
  float h = dir.y;
  float sunAlign = max(dot(dir, sDir), 0.0);

  vec3 belowCol = vec3(0.006, 0.032, 0.034);
  vec3 cHorizon = vec3(0.20, 0.22, 0.24);
  vec3 cLow     = vec3(0.045, 0.058, 0.078);
  vec3 cZenith  = vec3(0.012, 0.018, 0.034);
  float elev = max(h, 0.0);
  vec3 sky = mix(cHorizon, cLow, smoothstep(0.0, 0.11, elev));
  sky = mix(sky, cZenith, smoothstep(0.05, 0.48, elev));

  // Warmth stays in a small disc around the low sun.
  float sunBand = pow(sunAlign, 14.0) * smoothstep(0.12, 0.0, elev);
  sky = mix(sky, vec3(0.55, 0.46, 0.32), sunBand * 0.38);

  vec2 cuv = dir.xz * vec2(3.4, 4.0);
  vec2 drift = vec2(uTime * 0.012, uTime * 0.004);
  float c1 = fbm(cuv + drift);
  float c2 = fbm(cuv * 2.2 - drift * 1.7 + 5.1);
  float dens = smoothstep(0.50, 0.84, c1 * 0.62 + c2 * 0.48);
  dens *= smoothstep(0.0, 0.09, h);
  dens *= smoothstep(0.78, 0.30, h);
  float rim = pow(sunAlign, 8.0);
  vec3 cloudDark = vec3(0.03, 0.036, 0.048);
  vec3 cloudLit = vec3(0.55, 0.58, 0.62);
  vec3 cloudCol = mix(cloudDark, cloudLit, clamp(rim * 1.1, 0.0, 1.0));
  sky = mix(sky, cloudCol, dens * 0.92);

  sky += vec3(1.15, 0.95, 0.62) * pow(sunAlign, 90.0) * 1.15;
  float disc = smoothstep(0.9986, 0.9995, sunAlign);
  sky = mix(sky, vec3(16.0, 14.5, 11.0), disc);

  float above = smoothstep(-0.02, 0.055, h);
  sky = mix(belowCol, sky, above);
  gl_FragColor = vec4(sky, 1.0);
}
`
