export const GRADIENT_SKY_VERTEX = /* glsl */ `
varying vec3 vWorldDir;
void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`

export const GRADIENT_SKY_FRAGMENT = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uHorizonColor;
uniform float uOpacity;
varying vec3 vWorldDir;

void main() {
  float h = clamp(normalize(vWorldDir).y, 0.0, 1.0);
  float t = smoothstep(0.0, 0.32, h);
  vec3 col = mix(uHorizonColor, uZenithColor, t);
  gl_FragColor = vec4(col, uOpacity);
}
`
