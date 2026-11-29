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

export const projectedCaustics = /* glsl */ `
  ${caustics}
  uniform float uCausticStrength;
  varying vec3 vCausticWorld;

  float projectedCaustic() {
    vec2 uv = (vCausticWorld.xz + vCausticWorld.y * vec2(.62, .29)) * .115;
    return pow(causticLight(uv + vec2(.035, -.021) * uTime), 2.1) * uCausticStrength;
  }
`;

export function projectCaustics(material, optics, visibility = { value: 1 }) {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, optics, { uCoverage: visibility });
    shader.vertexShader = 'varying vec3 vCausticWorld;\n' + shader.vertexShader.replace('#include <project_vertex>', `
      vCausticWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #include <project_vertex>
    `);
    shader.fragmentShader = projectedCaustics + 'uniform float uCoverage;\n' + shader.fragmentShader
      .replace('#include <opaque_fragment>', `
        float coverage = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056, .00583715))));
        if (coverage >= uCoverage) discard;
        outgoingLight += projectedCaustic() * diffuseColor.rgb * vec3(.23, .84, 1.0);
        float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
        outgoingLight *= min(1.0, 2.08 / max(peak, .0001));
        #include <opaque_fragment>
      `);
  };
}

export const backdropVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, .999, 1.0);
  }
`;

export const backdropFragment = /* glsl */ `
  uniform float uDepth;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec3 top = mix(vec3(.00894, .02892, .053), vec3(.0078, .0141, .03557), uDepth);
    vec3 bottom = mix(vec3(.00397, .00876, .01815), vec3(.00282, .00571, .01207), uDepth);
    float height = pow(vUv.y, 1.36);
    float center = (vUv.x - .49) * 1.97;
    float basin = exp(-center * center);
    vec3 pigment = mix(bottom, top, height * (.81 + .19 * basin));
    float beam = ((vUv.x - .51) * 1.8 + (1.0 - vUv.y) * .59 + .019 * sin(uTime * .23)) * 2.85;
    float light = exp(-beam * beam) * pow(vUv.y, 2.6);
    pigment += vec3(.002, .019, .024) * light * (1.0 - smoothstep(.06, .40, uDepth));
    float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715)))) - .5;
    gl_FragColor = vec4(pigment + grain * .00065, 1.0);
  }
`;

export const surfaceVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  void main() {
    vec3 p = position;
    p.z += .19 * sin(p.x * .22 + p.y * .34 + uTime * .92);
    p.z += .10 * cos(p.x * .55 - p.y * .24 - uTime);
    vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

export const surfaceFragment = /* glsl */ `
  ${caustics}
  uniform sampler2D uWaves;
  uniform float uSurfaceLight;
  varying vec3 vWorld;
  void main() {
    vec2 uv = vWorld.xz * .038;
    vec2 wave = texture2D(uWaves, uv + vec2(.014, -.021) * uTime).rg * 2.0 - 1.0;
    float shimmer = causticLight(uv + wave * .066);
    float distanceFade = 1.0 - smoothstep(25.0, 73.0, length(cameraPosition - vWorld));
    float breakUp = .67 + .33 * sin(vWorld.x * .076 + vWorld.z * .1 + uTime * .31);
    float line = pow(shimmer, 2.75) * distanceFade * breakUp * uSurfaceLight;
    gl_FragColor = vec4(.034, .28, .34, line * .44);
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
    float alpha = strength * uSurfaceLight * (.21 + fract(vShaft.x * 3.19) * .24);
    gl_FragColor = vec4(.028, .24, .32, alpha);
  }
`;

export const snowVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uDepth;
  uniform float uVelocity;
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
    gl_PointSize = uPixelRatio * clamp(size * 18.0 / max(distance, 1.0), .65, 2.75) * (1.0 + .85 * uVelocity);
    vOpacity = smoothstep(.9, 4.0, distance) * (1.0 - smoothstep(14.0, 58.0, distance));
    vOpacity *= mix(.45, .25, uDepth) * (.25 + aSeed * .68);
    vSeed = aSeed;
    gl_Position = projectionMatrix * view;
  }
`;

export const bubblesVertex = /* glsl */ `
  attribute float aSeed;
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uVelocity;
  varying float vStrength;
  void main() {
    vec3 p = position;
    p.y = mod(p.y + 137.0 + uTime * (.16 + aSeed * .29), 151.0) - 137.0;
    p.x += .48 * sin(uTime * .38 + p.z * .21 + aSeed * 14.0);
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    float d = -view.z;
    float size = mix(2.4, 12.0, aSeed * aSeed);
    gl_PointSize = uPixelRatio * clamp(size * 14.0 / max(d, 2.0), 1.7, 16.0) * (1.0 + .45 * uVelocity);
    vStrength = smoothstep(1.5, 5.0, d) * (1.0 - smoothstep(14.0, 40.0, d)) * (.25 + aSeed * .50);
    gl_Position = projectionMatrix * view;
  }
`;

export const bubblesFragment = /* glsl */ `
  uniform float uVelocity;
  varying float vStrength;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    p.x *= 1.0 + .55 * uVelocity;
    float r = length(p);
    float edge = (r - .76) * 7.0;
    float shell = exp(-edge * edge) * (1.0 - smoothstep(.87, 1.0, r));
    float flash = exp(-dot(p - vec2(-.27,.41), p - vec2(-.27,.41)) * 42.0);
    vec3 tint = mix(vec3(.09,.32,.52), vec3(.30,.71,.80), flash);
    gl_FragColor = vec4(tint, (shell * .36 + flash * .58) * vStrength);
  }
`;

export const snowFragment = /* glsl */ `
  uniform float uVelocity;
  varying float vOpacity;
  varying float vSeed;

  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    p.x *= 1.0 + 1.15 * uVelocity;
    float radial = length(p);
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
    uTransition: { value: 0 },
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
    uniform float uTransition;
    uniform float uAspect;
    varying vec2 vUv;

    void main() {
      vec2 radial = vUv - .5;
      float distance = length(radial * vec2(min(uAspect, 1.6), 1.0));
      vec2 distortion = vec2(sin(vUv.y * 24.0 + uTime * 1.15), cos(vUv.x * 23.0 - uTime * .91));
      float wave = sin(distance * 17.0 - uTime * 3.2);
      vec2 warp = radial * distance * wave * (.0015 + .039 * uTransition);
      vec2 uv = clamp(vUv + warp + distortion * (.0007 + .0025 * uVelocity), .001, .999);
      vec2 separation = radial * distance * (.0004 + .009 * uVelocity + .022 * uTransition);
      vec3 color;
      color.r = texture2D(tDiffuse, uv + separation).r;
      color.g = texture2D(tDiffuse, uv).g;
      color.b = texture2D(tDiffuse, uv - separation).b;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};
