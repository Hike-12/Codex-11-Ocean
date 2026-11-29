import * as THREE from 'three';
import gsap from 'gsap';

const TAU = Math.PI * 2;
const PARTICLES = 35000;
const SHAPES = ['position', 'aKnot', 'aHelix', 'aDome'];

const vertexShader = /* glsl */ `
  attribute vec3 aKnot;
  attribute vec3 aHelix;
  attribute vec3 aDome;
  attribute float aSeed;
  uniform vec4 uFrom;
  uniform vec4 uTo;
  uniform float uMorph;
  uniform float uBurst;
  uniform float uTime;
  uniform float uAspectFit;
  uniform float uPlanktonPixelRatio;
  uniform float uWake;
  uniform vec3 uCursor;
  uniform vec3 uCyan;
  uniform vec3 uViolet;
  uniform vec3 uMagenta;
  varying vec3 vColor;
  varying float vOpacity;

  vec3 curl(vec3 p, float t) {
    return sin(p.yzx + t + vec3(.4, 2.2, 4.2)) - cos(p.zxy - t + vec3(1.3, 2.6, .9));
  }

  void main() {
    vec4 w = mix(uFrom, uTo, uMorph);
    vec3 p = position * w.x + aKnot * w.y + aHelix * w.z + aDome * w.w;
    vec3 samplePoint = p * .87 + vec3(aSeed * 3.4);
    float phase = uTime * .66;
    vec3 current = curl(samplePoint, phase);
    vec3 fine = curl(samplePoint * 1.81, phase * 1.8 + 1.2);
    p += current * (.095 + aSeed * .055 + uBurst * .37) + fine * (.036 + uBurst * .23);
    float speed = length(cos(samplePoint.yzx + phase + vec3(.4, 2.2, 4.2))
                       - sin(samplePoint.zxy - phase + vec3(1.3, 2.6, .9))) * .14;
    speed += uBurst * (.25 + .67 * aSeed);

    float tilt = .13 * sin(uTime * .21) - .14;
    p.xz = mat2(cos(tilt), sin(tilt), -sin(tilt), cos(tilt)) * p.xz;
    p *= uAspectFit;
    vec3 world = (modelMatrix * vec4(p, 1.0)).xyz;
    if (uWake > .002) {
      vec3 delta = world - uCursor;
      float dist = length(delta * vec3(1.0, 1.0, .58));
      float wake = (1.0 - smoothstep(.04, 2.4 * uAspectFit, dist)) * uWake;
      vec3 away = delta / max(length(delta), .025);
      vec3 spin = cross(vec3(.22, .34, .91), away);
      world += (away * 1.12 + spin * (.73 + aSeed * .9)) * wake * uAspectFit;
      speed += wake * 1.34;
    }

    vec4 view = viewMatrix * vec4(world, 1.0);
    float size = mix(.88, 2.65, pow(aSeed, 4.4)) + speed * .34;
    gl_PointSize = uPlanktonPixelRatio * size * clamp(22.0 / -view.z, .65, 1.6);
    vColor = mix(uCyan, uViolet, smoothstep(.20, .66, speed));
    vColor = mix(vColor, mix(uMagenta, vec3(1.0, .69, .9), pow(aSeed, 3.0)), smoothstep(.62, 1.22, speed));
    vOpacity = (.10 + pow(aSeed, 3.0) * .47) * (.72 + speed * .83);
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uPlanktonVisibility;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    vec2 point = gl_PointCoord - .5;
    float r2 = dot(point, point);
    float glow = exp(-r2 * 13.0) * (1.0 - smoothstep(.12, .25, r2));
    gl_FragColor = vec4(vColor * 1.35, glow * vOpacity * uPlanktonVisibility);
  }
`;

function formations() {
  const targets = SHAPES.map(() => new Float32Array(PARTICLES * 3));
  const seeds = new Float32Array(PARTICLES);
  let state = 71231;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < PARTICLES; i++) {
    // The permutation distributes the first 12,000 vertices over the whole shape.
    const member = (i * 9973) % PARTICLES;
    const t = (member + .5) / PARTICLES;
    const [spiral, knot, helix, dome] = targets;
    const j = i * 3;
    const seed = random();
    const angle = random() * TAU;
    const thickness = Math.sqrt(random());
    const x = Math.cos(angle) * thickness;
    const z = Math.sin(angle) * thickness;
    seeds[i] = seed;

    const turn = t ** .66;
    const spiralAngle = turn * 11.8 - 2.6;
    const chamber = seed > .83 ? .75 + .24 * Math.abs(Math.sin(turn * 94)) : 1;
    const radius = .37 * Math.exp(turn * 2.68) * chamber + x * (.14 + .47 * turn);
    spiral[j] = Math.cos(spiralAngle) * radius + .24;
    spiral[j + 1] = Math.sin(spiralAngle) * radius - .18;
    spiral[j + 2] = z * (.21 + .76 * turn) + Math.sin(spiralAngle) * turn * .62;

    const k = TAU * t;
    const knotRadius = 2.85 + 1.25 * Math.cos(3 * k) + x * .36;
    knot[j] = knotRadius * Math.cos(2 * k);
    knot[j + 1] = knotRadius * Math.sin(2 * k);
    knot[j + 2] = 1.42 * Math.sin(3 * k) + z * .43;

    const rail = seed <= .80;
    const h = rail ? t : Math.round(t * 24) / 24;
    const twist = h * TAU * 2.2 + (i % 2) * Math.PI;
    const helixRadius = rail ? 2.2 + x * .24 : (random() * 2 - 1) * 2.2;
    helix[j] = Math.cos(twist) * helixRadius + x * .12;
    helix[j + 1] = (h - .5) * 9.65 + z * .24;
    helix[j + 2] = Math.sin(twist) * helixRadius + z * .21;

    const latitude = 1 - 2 * t;
    const longitude = member * Math.PI * (3 - Math.sqrt(5));
    const domeRadius = 4.24 + x * .25 - (seed > .91 ? random() * .43 : 0);
    const horizontal = Math.sqrt(1 - latitude ** 2) * domeRadius;
    dome[j] = Math.cos(longitude) * horizontal;
    dome[j + 1] = latitude * domeRadius;
    dome[j + 2] = Math.sin(longitude) * horizontal;
  }

  const geometry = new THREE.BufferGeometry();
  SHAPES.forEach((name, i) => geometry.setAttribute(name, new THREE.BufferAttribute(targets[i], 3)));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  return geometry;
}

export function createPlankton(scene, time) {
  const geometry = formations();
  const from = new THREE.Vector4(1, 0, 0, 0);
  const to = from.clone();
  const morph = { value: 1 };
  const burst = { value: 0 };
  const uniforms = {
    uTime: time, uFrom: { value: from }, uTo: { value: to }, uMorph: morph, uBurst: burst,
    uWake: { value: 0 }, uCursor: { value: new THREE.Vector3() },
    uPlanktonVisibility: { value: 0 }, uPlanktonPixelRatio: { value: 1 }, uAspectFit: { value: 1 },
    uCyan: { value: new THREE.Color('#00f5d4') }, uViolet: { value: new THREE.Color('#8b5cf6') },
    uMagenta: { value: new THREE.Color('#ec4899') },
  };
  const swarm = new THREE.Points(geometry, new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  swarm.position.set(-.95, -120.95, 11);
  swarm.frustumCulled = false;
  swarm.visible = false;
  swarm.renderOrder = 3;
  scene.add(swarm);

  const cursor = uniforms.uCursor.value;
  const cursorPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -swarm.position.z);
  const hit = new THREE.Vector3();
  let tracking = false;
  let target = 0;

  function setFormation(index, immediate) {
    if (target === index && !immediate) return;
    target = index;
    gsap.killTweensOf([morph, burst]);
    from.lerp(to, morph.value);
    to.set(0, 0, 0, 0).setComponent(index, 1);
    if (immediate) {
      morph.value = 1;
      burst.value = 0;
      return;
    }
    morph.value = 0;
    gsap.to(morph, { value: 1, duration: 1.14, ease: 'power2.inOut' });
    gsap.to(burst, {
      keyframes: [{ value: .91, duration: .46, ease: 'sine.out' }, { value: 0, duration: .68, ease: 'sine.inOut' }],
    });
  }

  function resize(width, aspect, ratio) {
    geometry.setDrawRange(0, width < 768 ? 12000 : PARTICLES);
    uniforms.uPlanktonPixelRatio.value = ratio;
    const fit = THREE.MathUtils.clamp(aspect / .92, .54, 1);
    uniforms.uAspectFit.value = fit * .61;
    swarm.position.x = -.95 * fit;
  }

  function update({ progress, seconds }, ray) {
    uniforms.uPlanktonVisibility.value = THREE.MathUtils.smoothstep(progress, .905, .988);
    swarm.visible = uniforms.uPlanktonVisibility.value > .004;
    const intersects = swarm.visible && ray?.intersectPlane(cursorPlane, hit);
    let strength = 0;
    if (intersects) {
      if (!tracking) cursor.copy(hit);
      strength = .36 + Math.min(.98, cursor.distanceTo(hit) * .50);
      cursor.lerp(hit, 1 - Math.exp(-seconds * 20));
    }
    tracking = Boolean(intersects);
    uniforms.uWake.value = THREE.MathUtils.lerp(uniforms.uWake.value, strength, 1 - Math.exp(-seconds * 12));
  }

  return { setFormation, resize, update };
}
