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

export const surfaceVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;

  void main() {
    vec3 p = position;
    p.z += sin(p.x * .28 + p.y * .43 + uTime * .95) * .35;
    p.z += cos(p.x * .74 - p.y * .22 - uTime * 1.25) * .16;
    vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

export const surfaceFragment = /* glsl */ `
  ${caustics}
  uniform sampler2D uWaves;
  uniform float uSurfaceLight;
  uniform vec3 uInk;
  varying vec3 vWorld;

  void main() {
    vec2 uv = vWorld.xz * .051;
    vec2 a = texture2D(uWaves, uv + vec2(.024, -.012) * uTime).rg * 2.0 - 1.0;
    vec2 b = texture2D(uWaves, uv * .63 + vec2(-.018, .025) * uTime).rg * 2.0 - 1.0;
    vec2 ripples = a * .64 + b * .36;
    vec3 normal = normalize(vec3(ripples.x * .48, -1.0, ripples.y * .48));
    vec3 look = normalize(cameraPosition - vWorld);
    float fresnel = pow(1.0 - clamp(dot(normal, look), 0.0, 1.0), 3.0);
    float sun = pow(max(0.0, dot(look, normalize(vec3(.09, -.46, .88)))), 12.0);
    float light = causticLight(vWorld.xz * .045 + ripples * .047);
    float glint = pow(light, 2.25) * (.37 + sun * 3.1);
    float distanceFade = 1.0 - smoothstep(28.0, 88.0, length(cameraPosition - vWorld));
    vec3 color = vec3(.002, .021, .055) * (.7 + fresnel);
    color += vec3(.025, .33, .54) * (sun * .49 + glint * distanceFade * uSurfaceLight);
    color += vec3(.015, .19, .23) * light * fresnel * distanceFade;
    gl_FragColor = vec4(mix(uInk, color, distanceFade * uSurfaceLight), 1.0);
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
    float alpha = strength * uSurfaceLight * (.24 + fract(vShaft.x * 3.19) * .23);
    gl_FragColor = vec4(.055, .40, .57, alpha);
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
    float size = mix(.86, 3.45, pow(aSeed, 3.6));
    gl_PointSize = uPixelRatio * clamp(size * 22.0 / max(distance, 1.0), .65, 6.4);
    vOpacity = smoothstep(.9, 4.0, distance) * (1.0 - smoothstep(14.0, 58.0, distance));
    vOpacity *= mix(.86, .53, uDepth) * (.36 + aSeed * .64);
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
    uDepth: { value: 0 },
    uAspect: { value: 1 },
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
    uniform float uDepth;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      vec2 radial = vUv - .5;
      float distance = length(radial * vec2(min(uAspect, 1.6), 1.0));
      vec2 distortion = vec2(sin(vUv.y * 32.0 + uTime * 1.15), cos(vUv.x * 31.0 - uTime * .91));
      vec2 uv = clamp(vUv + distortion * (.00065 + .0022 * uVelocity), .001, .999);
      vec2 separation = radial * distance * (.0024 + .018 * uVelocity);
      vec3 color;
      color.r = texture2D(tDiffuse, uv + separation).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - separation).b;
      float v = 1.0 - smoothstep(.16, .95, distance);
      float veil = smoothstep(.18, .98, vUv.y) * v;
      vec3 haze = mix(vec3(.001, .009, .023), vec3(.002, .001, .005), uDepth);
      float midWater = smoothstep(.10, .31, uDepth) * (1.0 - smoothstep(.52, .84, uDepth));
      vec2 lobe = vec2((vUv.x - .37) * 1.7, (vUv.y - .69) * 2.3);
      vec3 scatter = vec3(.0025, .004, .018) * exp(-dot(lobe, lobe) * 2.1) * midWater;
      color = color * (.73 + .27 * v) + haze * veil + scatter;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};
