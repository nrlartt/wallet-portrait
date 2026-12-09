// 8-component Gerstner ocean surface shared by High-tier WebGL shader and CPU buoyancy solver

export const GERSTNER_WAVES: Array<{ lambda: number; angleDeg: number }> = [
  { lambda: 9.0, angleDeg: -8 },
  { lambda: 6.1, angleDeg: 14 },
  { lambda: 4.3, angleDeg: -22 },
  { lambda: 3.1, angleDeg: 6 },
  { lambda: 2.2, angleDeg: 28 },
  { lambda: 1.6, angleDeg: -34 },
  { lambda: 1.1, angleDeg: 19 },
  { lambda: 0.8, angleDeg: -15 },
]

/**
 * Evaluates ocean wave height (in meters) at world (x, z) for deterministic boat pitch/roll/heave.
 */
export function evalGerstnerHeight(
  x: number,
  z: number,
  t: number,
  waveSeverity: number,
): number {
  let y = 0
  const baseDirX = -0.3
  const baseDirZ = -1.0
  const baseAngle = Math.atan2(baseDirX, baseDirZ)
  const scale = 0.4 + 1.6 * Math.max(0, Math.min(1, waveSeverity))

  for (let i = 0; i < GERSTNER_WAVES.length; i++) {
    const w = GERSTNER_WAVES[i]
    const k = (Math.PI * 2) / w.lambda
    const amp = w.lambda * 0.012 * scale
    const speed = Math.sqrt(9.81 * k)
    const ang = baseAngle + (w.angleDeg * Math.PI) / 180
    const dx = Math.sin(ang)
    const dz = Math.cos(ang)
    const phase = k * (dx * x + dz * z) - speed * t + i * 1.17
    y += Math.sin(phase) * amp
  }
  return y
}

export const GERSTNER_OCEAN_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uSeverity;
uniform vec2 uCamXZ;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vJacobian;
varying float vHeight;

void addWave(
  vec2 xz,
  float lambda,
  float angleDeg,
  float phaseOff,
  inout vec3 disp,
  inout vec3 tangentX,
  inout vec3 tangentZ,
  inout float jac
) {
  float k = 6.2831853 / lambda;
  float amp = lambda * 0.012 * (0.4 + 1.6 * uSeverity);
  float steep = 0.55;
  float speed = sqrt(9.81 * k);
  float baseAng = atan(-0.3, -1.0);
  float ang = baseAng + angleDeg * 0.01745329;
  vec2 d = vec2(sin(ang), cos(ang));

  float ph = k * dot(d, xz) - speed * uTime + phaseOff;
  float c = cos(ph);
  float s = sin(ph);
  float q = steep / (k * amp * 8.0 + 1e-4);
  float ka = k * amp;

  disp.x += q * amp * d.x * c;
  disp.y += amp * s;
  disp.z += q * amp * d.y * c;

  tangentX += vec3(-q * d.x * d.x * ka * s, d.x * ka * c, -q * d.x * d.y * ka * s);
  tangentZ += vec3(-q * d.x * d.y * ka * s, d.y * ka * c, -q * d.y * d.y * ka * s);
  jac -= q * ka * s * 0.5;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 xz = wp.xz;

  vec3 disp = vec3(0.0);
  vec3 tx = vec3(1.0, 0.0, 0.0);
  vec3 tz = vec3(0.0, 0.0, 1.0);
  float jac = 1.0;

  addWave(xz, 9.0,  -8.0, 0.00, disp, tx, tz, jac);
  addWave(xz, 6.1,  14.0, 1.17, disp, tx, tz, jac);
  addWave(xz, 4.3, -22.0, 2.34, disp, tx, tz, jac);
  addWave(xz, 3.1,   6.0, 3.51, disp, tx, tz, jac);
  addWave(xz, 2.2,  28.0, 4.68, disp, tx, tz, jac);
  addWave(xz, 1.6, -34.0, 5.85, disp, tx, tz, jac);
  addWave(xz, 1.1,  19.0, 7.02, disp, tx, tz, jac);
  addWave(xz, 0.8, -15.0, 8.19, disp, tx, tz, jac);

  vec3 displaced = wp.xyz + disp;
  vWorldPos = displaced;
  vNormal = normalize(cross(tz, tx));
  vJacobian = jac;
  vHeight = disp.y;

  gl_Position = projectionMatrix * viewMatrix * vec4(displaced, 1.0);
}
`

export const GERSTNER_OCEAN_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uCamPos;
uniform vec2 uBoatXZ;
uniform vec2 uWakeDir;
uniform float uHullR;
uniform sampler2D uNormalMap;

varying vec3 vWorldPos;
varying vec3 vNormal;
varying float vJacobian;
varying float vHeight;

float hashO(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noiseO(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hashO(i), hashO(i + vec2(1.0, 0.0)), f.x),
    mix(hashO(i + vec2(0.0, 1.0)), hashO(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

float fbmO(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noiseO(p);
    p *= 2.07;
    a *= 0.5;
  }
  return v;
}

vec3 evalSkyRefl(vec3 dir, vec3 sDir) {
  float h = max(dir.y, 0.0);
  float sunAlign = max(dot(dir, sDir), 0.0);
  vec3 sky = mix(vec3(0.16, 0.18, 0.20), vec3(0.040, 0.052, 0.070), smoothstep(0.0, 0.12, h));
  sky = mix(sky, vec3(0.012, 0.018, 0.032), smoothstep(0.06, 0.46, h));
  vec2 cuv = vec2(dir.x * 2.4 + dir.z * 0.4, dir.z * 1.5 + dir.y * 3.1);
  float c1 = fbmO(cuv + vec2(uTime * 0.01, 0.2));
  float dens = smoothstep(0.52, 0.84, c1) * smoothstep(0.02, 0.12, dir.y);
  sky = mix(sky, vec3(0.05, 0.06, 0.075), dens * 0.65);
  sky += vec3(1.05, 0.9, 0.6) * pow(sunAlign, 80.0) * 0.9;
  return sky;
}

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 sDir = normalize(uSunDir);

  // Two-layer scrolling normal map detail for crisp crisp water micro-facets
  vec2 uv1 = vWorldPos.xz * 0.55 + vec2(uTime * 0.09, uTime * 0.05);
  vec2 uv2 = vWorldPos.xz * 1.35 - vec2(uTime * 0.16, -uTime * 0.11);
  vec3 n1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
  vec3 N = normalize(vNormal + vec3(n1.x + n2.x, 0.0, n1.y + n2.y) * 0.55);
  if (N.y < 0.02) N.y = 0.02;
  N = normalize(N);

  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = clamp(0.02 + 0.98 * pow(1.0 - ndotv, 5.0), 0.0, 0.48);

  // Deep teal-green body. The distance stays dark so the glitter path can read.
  vec3 subDeep = vec3(0.001, 0.020, 0.018);
  vec3 subTeal = vec3(0.004, 0.085, 0.062);
  vec3 crestScatter = vec3(0.012, 0.16, 0.12);
  float depthFactor = clamp(ndotv, 0.0, 1.0);
  vec3 subsurface = mix(subDeep, subTeal, pow(1.0 - depthFactor, 2.0));
  float sunBack = max(dot(N, -sDir), 0.0) * smoothstep(0.0, 0.22, vHeight);
  subsurface += crestScatter * sunBack * 0.35;

  vec3 R = reflect(-V, N);
  R.y = max(0.02, R.y);
  vec3 skyCol = evalSkyRefl(normalize(R), sDir);

  vec3 col = mix(subsurface, skyCol, fresnel);

  // Narrow glitter under the sun. A wide sheen was reading as a milky sheet.
  float sunRefl = max(dot(R, sDir), 0.0);
  float specTight = pow(sunRefl, 2400.0) * 36.0;
  float specGlint = pow(sunRefl, 280.0) * 1.15;
  col += vec3(1.45, 1.32, 1.05) * (specTight + specGlint);

  if (vJacobian < 0.32) {
    float fNoise = fbmO(vWorldPos.xz * 2.2 + uTime * 0.25);
    float foam = smoothstep(0.32, 0.04, vJacobian) * smoothstep(0.4, 0.75, fNoise);
    col = mix(col, vec3(0.78, 0.86, 0.84), foam * 0.72);
  }

  // Broken foam only on the waterline, plus a short wake behind the hull.
  if (uHullR > 0.05) {
    vec2 rel = vWorldPos.xz - uBoatXZ;
    float bd = length(rel);
    float band = smoothstep(uHullR - 0.02, uHullR + 0.04, bd) * smoothstep(uHullR + 0.7, uHullR + 0.02, bd);
    float bits = fbmO(rel * 7.5 + vec2(uTime * 0.22, -uTime * 0.08));
    float broken = smoothstep(0.42, 0.78, bits);
    float falloff = exp(-max(bd - uHullR, 0.0) * 4.4);
    float foamA = band * broken * falloff;
    vec2 side = vec2(-uWakeDir.y, uWakeDir.x);
    float along = dot(rel, uWakeDir);
    float across = abs(dot(rel, side));
    float wake = smoothstep(0.02, 0.28, along) * smoothstep(2.6, 0.35, along) * smoothstep(0.62, 0.04, across);
    float wakeN = 0.45 + 0.55 * fbmO(rel * 2.1 - uWakeDir * uTime * 0.18);
    foamA = max(foamA, wake * wakeN * 0.22);
    col = mix(col, vec3(0.84, 0.90, 0.88), clamp(foamA, 0.0, 1.0));
  }

  float dist = length(uCamPos - vWorldPos);
  float graz = pow(1.0 - ndotv, 1.8);
  col = mix(col, vec3(0.24, 0.25, 0.26), smoothstep(0.35, 0.92, graz) * smoothstep(3.0, 36.0, dist));

  gl_FragColor = vec4(col, 1.0);
}
`
