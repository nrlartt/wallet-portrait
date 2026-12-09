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
  vec3 sky = mix(vec3(0.14, 0.11, 0.07), vec3(0.022, 0.026, 0.038), smoothstep(0.0, 0.012, h));
  sky = mix(sky, vec3(0.004, 0.006, 0.012), smoothstep(0.006, 0.16, h));
  float planeY = max(0.018, dir.y);
  vec2 uv = dir.xz / planeY;
  vec2 drift = vec2(uTime * 0.008, uTime * 0.003);
  float c1 = fbmO(uv * vec2(0.42, 1.35) + drift);
  float c2 = fbmO(uv * vec2(1.05, 2.4) - drift * 1.6 + 7.3);
  float dens = smoothstep(0.18, 0.62, c1 * 0.72 + c2 * 0.42) * smoothstep(-0.02, 0.012, dir.y);
  float rim = pow(sunAlign, 4.0) * smoothstep(0.2, 0.62, c2);
  vec3 cloudCol = mix(vec3(0.012, 0.015, 0.024), vec3(0.26, 0.24, 0.22), clamp(rim * 1.35 + pow(sunAlign, 22.0) * 0.85, 0.0, 1.0));
  sky = mix(sky, cloudCol, dens * 0.97);
  sky += vec3(0.85, 0.48, 0.18) * pow(sunAlign, 14.0) * 0.16;
  sky += vec3(1.25, 0.95, 0.55) * pow(sunAlign, 220.0) * 1.6;
  return sky;
}

void main() {
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 sDir = normalize(uSunDir);

  // Two-layer scrolling normal map detail for crisp crisp water micro-facets
  vec2 uv1 = vWorldPos.xz * 0.14 + vec2(uTime * 0.07, uTime * 0.04);
  vec2 uv2 = vWorldPos.xz * 0.31 - vec2(uTime * 0.13, -uTime * 0.09);
  vec3 n1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
  vec3 n2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
  vec3 N = normalize(vNormal + vec3(n1.x + n2.x, 0.0, n1.y + n2.y) * 0.16);
  if (N.y < 0.02) N.y = 0.02;
  N = normalize(N);

  // Schlick Fresnel F0 = 0.02
  float ndotv = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = clamp(0.02 + 0.98 * pow(1.0 - ndotv, 5.0), 0.0, 0.92);

  // Deep teal subsurface scatter & backlit emerald crest scatter
  vec3 subDeep = vec3(0.004, 0.018, 0.022);   // ~#031A1D linear
  vec3 subTeal = vec3(0.008, 0.155, 0.168);   // ~#0B6F73 linear
  vec3 crestScatter = vec3(0.014, 0.258, 0.287); // ~#1E8C93 linear
  float depthFactor = clamp(ndotv, 0.0, 1.0);
  vec3 subsurface = mix(subDeep, subTeal, pow(1.0 - depthFactor, 2.0));
  float sunBack = max(dot(N, -sDir), 0.0) * smoothstep(0.0, 0.22, vHeight);
  subsurface += crestScatter * sunBack * 0.6;

  vec3 R = reflect(-V, N);
  R.y = max(0.008, R.y);
  vec3 skyCol = evalSkyRefl(normalize(R), sDir);

  vec3 col = mix(subsurface, skyCol, fresnel);

  // Glitter path under the sun: a broad sheen plus a tight HDR sparkle.
  float sunRefl = max(dot(R, sDir), 0.0);
  float specTight = pow(sunRefl, 280.0) * 18.0;
  float specBroad = pow(sunRefl, 24.0) * 0.85;
  float specSheen = pow(sunRefl, 6.0) * 0.22;
  col += vec3(1.15, 0.98, 0.72) * (specTight + specBroad + specSheen);

  // Foam on sharp wave crests broken by multi-scale fbm noise
  if (vJacobian < 0.35) {
    float fNoise = fbmO(vWorldPos.xz * 1.4 + uTime * 0.2);
    float foam = smoothstep(0.35, 0.05, vJacobian) * smoothstep(0.35, 0.72, fNoise);
    col = mix(col, vec3(0.80, 0.89, 0.87), foam * 0.8);
  }

  // Cool distance haze. A warm beige haze was turning the horizon into fog.
  float dist = length(uCamPos - vWorldPos);
  float haze = smoothstep(48.0, 170.0, dist);
  col = mix(col, vec3(0.09, 0.10, 0.11), haze * 0.42);

  gl_FragColor = vec4(col, 1.0);
}
`
