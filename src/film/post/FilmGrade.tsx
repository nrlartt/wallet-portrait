'use client'

/**
 * FilmGrade: a port of the reference deck's final "grade" pass
 * (The Last Boring Slide, gfx.post(): exposure -> bloom add -> AgX/ACES -> sRGB ->
 * contrast -> saturation -> lift/gain -> vignette -> fade -> luma-weighted grain).
 * Must be the LAST effect in every <EffectComposer>, because @react-three/postprocessing
 * forces renderer.toneMapping = NoToneMapping while a composer is mounted.
 */
import { BlendFunction, Effect } from 'postprocessing'
import { forwardRef, useEffect, useState } from 'react'
import { Uniform, Vector3 } from 'three'

const fragment = /* glsl */ `
uniform float uExp, uTone, uCon, uSat, uVig, uGrain, uHal, uFade;
uniform vec3 uLift, uGain, uFadeC;

vec3 toLinG(vec3 c){ return mix(c/12.92, pow((c+.055)/1.055, vec3(2.4)), step(.04045, c)); }
vec3 toSrgbG(vec3 c){ c=max(c,0.); return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-.055, step(.0031308, c)); }
float lumaG(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }
float hashG(vec3 p3){ p3=fract(p3*.1031); p3+=dot(p3,p3.zyx+31.32); return fract((p3.x+p3.y)*p3.z); }

vec3 agxG(vec3 v){
  const mat3 M=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  v=M*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/(4.026069+12.47393);
  vec3 x2=v*v, x4=x2*x2;
  v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
  const mat3 I=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  return pow(max(I*v,0.), vec3(2.2));
}
vec3 acesG(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }

void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor){
  vec2 d = uv - .5;
  vec3 c = max(inputColor.rgb, 0.);
  float hi = smoothstep(.8, 2.5, lumaG(c));
  c *= mix(vec3(1.), vec3(1.+uHal*.12, 1., 1.-uHal*.12), hi);
  c *= uExp;
  if (uTone > 1.5) c = acesG(c); else if (uTone > .5) c = agxG(c);
  c = toSrgbG(c);
  c = (c-.5)*uCon+.5;
  c = mix(vec3(lumaG(c)), c, uSat);
  c = c*uGain + uLift*(1.-c);
  c *= 1. - uVig*smoothstep(.25, 1.05, length(d*vec2(resolution.x/resolution.y, 1.)*1.1));
  c = mix(c, uFadeC, uFade);
  if (uGrain > 0.) {
    float n = hashG(vec3(gl_FragCoord.xy, fract(time*7.3)*97.));
    c += (n-.5)*uGrain*(1.-abs(lumaG(c)-.5));
  }
  c = clamp(c, 0., 1.);
  outputColor = vec4(toLinG(c), inputColor.a);
}
`

export interface FilmGradeParams {
  exposure?: number
  tone?: 'agx' | 'aces' | 'none'
  contrast?: number
  saturation?: number
  vignette?: number
  grain?: number
  halation?: number
  lift?: [number, number, number]
  gain?: [number, number, number]
  fade?: number
  fadeColor?: [number, number, number]
}

export class FilmGradeEffect extends Effect {
  constructor() {
    super('FilmGradeEffect', fragment, {
      blendFunction: BlendFunction.SET,
      uniforms: new Map<string, Uniform>([
        ['uExp', new Uniform(1)],
        ['uTone', new Uniform(1)],
        ['uCon', new Uniform(1)],
        ['uSat', new Uniform(1)],
        ['uVig', new Uniform(0)],
        ['uGrain', new Uniform(0)],
        ['uHal', new Uniform(0)],
        ['uFade', new Uniform(0)],
        ['uLift', new Uniform(new Vector3())],
        ['uGain', new Uniform(new Vector3(1, 1, 1))],
        ['uFadeC', new Uniform(new Vector3())],
      ]),
    })
  }

  set(p: FilmGradeParams) {
    const u = this.uniforms
    u.get('uExp')!.value = p.exposure ?? 1
    u.get('uTone')!.value = p.tone === 'aces' ? 2 : p.tone === 'none' ? 0 : 1
    u.get('uCon')!.value = p.contrast ?? 1
    u.get('uSat')!.value = p.saturation ?? 1
    u.get('uVig')!.value = p.vignette ?? 0
    u.get('uGrain')!.value = p.grain ?? 0
    u.get('uHal')!.value = p.halation ?? 0
    u.get('uFade')!.value = p.fade ?? 0
    ;(u.get('uLift')!.value as Vector3).set(...(p.lift ?? [0, 0, 0]))
    ;(u.get('uGain')!.value as Vector3).set(...(p.gain ?? [1, 1, 1]))
    ;(u.get('uFadeC')!.value as Vector3).set(...(p.fadeColor ?? [0, 0, 0]))
  }
}

export const GRADES = {
  report3d: { tone: 'none', contrast: 1.04 },
  boat: {
    tone: 'aces',
    exposure: 1.02,
    contrast: 1.08,
    saturation: 1.06,
    vignette: 0.18,
    grain: 0.016,
    halation: 0.03,
    lift: [0.0, 0.001, 0.004],
    gain: [1.0, 1.0, 0.98],
  },
  tower: {
    tone: 'aces',
    exposure: 0.82,
    contrast: 1.04,
    saturation: 0.98,
    vignette: 0.1,
    grain: 0.014,
  },
  deep: {
    tone: 'agx',
    exposure: 0.9,
    contrast: 1.16,
    saturation: 1.02,
    vignette: 0.16,
    grain: 0.02,
    gain: [0.98, 1.02, 1.02],
  },
  surface: {
    tone: 'agx',
    exposure: 0.92,
    contrast: 1.14,
    saturation: 0.98,
    vignette: 0.14,
    grain: 0.02,
    gain: [0.96, 1.01, 1.04],
  },
  signature: {
    tone: 'aces',
    exposure: 1,
    contrast: 1.06,
    saturation: 1.1,
    vignette: 0.3,
    grain: 0.028,
    halation: 0.4,
    lift: [-0.002, 0.003, 0.0125],
  },
} satisfies Record<string, FilmGradeParams>

export const FilmGrade = forwardRef<FilmGradeEffect, FilmGradeParams>(function FilmGrade(props, ref) {
  const [effect] = useState(() => new FilmGradeEffect())

  useEffect(() => {
    effect.set(props)
  })

  useEffect(() => {
    if (typeof ref === 'function') ref(effect)
    else if (ref) ref.current = effect
    return () => effect.dispose()
  }, [effect, ref])

  return <primitive object={effect} dispose={null} />
})
