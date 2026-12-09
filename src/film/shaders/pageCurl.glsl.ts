// The chart page folds across a moving diagonal, then the group eases into the boat.
// Original shader. The reference film was only used as a timing study.

export const PAGE_CURL_VERTEX = /* glsl */ `
uniform float uFold;
varying vec2 vUv;
varying float vBack;

void main() {
  vUv = uv;
  vec3 p = position;
  vec2 n = normalize(vec2(0.9, 0.42));
  float foldAt = mix(2.35, -0.2, clamp(uFold, 0.0, 1.0));
  float d = dot(p.xy, n) - foldAt;
  vBack = 0.0;
  if (d > 0.0) {
    float ang = min(3.14159265, d * mix(1.7, 8.0, uFold));
    float c = cos(ang);
    float s = sin(ang);
    vec2 closest = p.xy - n * d;
    p.xy = closest + n * (d * c);
    p.z += d * s * 0.72;
    vBack = smoothstep(0.2, 1.35, ang);
  }
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`

export const PAGE_CURL_FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying float vBack;

void main() {
  vec3 chart = texture2D(uMap, vUv).rgb;
  vec3 back = vec3(0.91, 0.92, 0.94);
  gl_FragColor = vec4(mix(chart, back, clamp(vBack, 0.0, 1.0)), 1.0);
}
`
