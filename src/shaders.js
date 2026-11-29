import { Color } from 'three';

const caustics = /* glsl */ `
  uniform sampler2D uCaustics;
  uniform float uTime;

  vec2 atlasUv(vec2 uv, float frame) {
    vec2 tile = vec2(mod(frame, 4.0), floor(frame / 4.0));
    return (tile * 196.0 + 2.5 + fract(uv) * 192.0) / 784.0;
  }

  float causticLight(vec2 uv) {
    float frame = mod(uTime * 7.0, 16.0);
    float a = texture2D(uCaustics, atlasUv(uv, floor(frame))).r;
    float b = texture2D(uCaustics, atlasUv(uv, mod(floor(frame) + 1.0, 16.0))).r;
    return mix(a, b, fract(frame));
  }
`;

export const shaftsVertex = /* glsl */ `
  attribute vec2 aShaft;
  varying vec2 vUv;
  varying vec2 vShaft;

  void main() {
    vUv = uv;
    vShaft = aShaft;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const shaftsFragment = /* glsl */ `
  ${caustics}
  uniform float uSurfaceLight;
  varying vec2 vUv;
  varying vec2 vShaft;

  void main() {
    float t = vUv.y;
    float width = mix(vShaft.y, 1.0, t);
    float across = (vUv.x - .5) / width + .5;
    float x = abs(across * 2.0 - 1.0);
    float edge = exp(-x * x * 4.8) * (1.0 - smoothstep(.55, 1.0, x));
    float lengthFade = smoothstep(0.0, .08, t) * (1.0 - smoothstep(.18, 1.0, t));
    float shimmer = causticLight(vec2(across * .75 + vShaft.x, t * .58 - uTime * .035));
    float ribbons = sin(across * 29.0 + vShaft.x * 15.0 + uTime * .65) * .5 + .5;
    float strength = edge * lengthFade * (.48 + ribbons * .19 + shimmer * .33);
    float alpha = strength * uSurfaceLight * (.14 + fract(vShaft.x * 3.19) * .18);
    gl_FragColor = vec4(.024, .19, .24, alpha);
  }
`;

export const snowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uDepth;
  attribute float aSeed;
  varying float vOpacity;
  varying float vSeed;

  void main() {
    float slow = uTime * (.18 + aSeed * .20);
    vec3 p = position;
    p.x += sin(slow + p.y * .11 + p.z * .12) * (1.1 + aSeed);
    p.y += cos(slow * .72 + p.x * .27 + aSeed * 12.0) * .65;
    p.z += sin(slow * .81 + p.x * .16 - p.y * .11) * .85;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    float distance = -view.z;
    float size = mix(.65, 1.7, pow(aSeed, 4.0));
    gl_PointSize = uPixelRatio * clamp(size * 18.0 / max(distance, 1.0), .65, 2.75);
    vOpacity = smoothstep(.9, 4.0, distance) * (1.0 - smoothstep(14.0, 58.0, distance));
    vOpacity *= mix(.27, .17, uDepth) * (.16 + aSeed * .62);
    vSeed = aSeed;
    gl_Position = projectionMatrix * view;
  }
`;

export const snowFragment = /* glsl */ `
  varying float vOpacity;
  varying float vSeed;

  void main() {
    float radial = length(gl_PointCoord * 2.0 - 1.0);
    float alpha = (1.0 - smoothstep(.06, .98, radial)) * vOpacity;
    vec3 snow = mix(vec3(.21, .43, .68), vec3(.62, .82, .84), vSeed);
    gl_FragColor = vec4(snow, alpha);
  }
`;

export const refraction = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uVelocity: { value: 0 },
    uAspect: { value: 1 },
    uVoid: { value: new Color() },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uVelocity;
    uniform float uAspect;
    uniform vec3 uVoid;
    varying vec2 vUv;

    void main() {
      vec2 radial = vUv - .5;
      float distance = length(radial * vec2(min(uAspect, 1.6), 1.0));
      vec2 distortion = vec2(sin(vUv.y * 32.0 + uTime * 1.15), cos(vUv.x * 31.0 - uTime * .91));
      vec2 uv = clamp(vUv + distortion * (.00023 + .0011 * uVelocity), .001, .999);
      vec2 separation = radial * distance * (.0004 + .007 * uVelocity);
      vec3 color;
      color.r = texture2D(tDiffuse, uv + separation).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - separation).b;
      vec3 difference = abs(color - uVoid);
      float signal = max(difference.r, max(difference.g, difference.b));
      gl_FragColor = vec4(mix(uVoid, color, smoothstep(.0035, .012, signal)), 1.0);
    }
  `,
};
