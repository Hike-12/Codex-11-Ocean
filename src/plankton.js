import * as THREE from 'three';
import gsap from 'gsap';
import { MeshSurfaceSampler } from 'three/addons/math/MeshSurfaceSampler.js';

const PARTICLES = 35000;
const SHAPES = ['position', 'aManta', 'aRelic'];
export const formationModels = ['target-nautilus.glb', 'target-manta.glb', 'target-coral-relic.glb'];

const vertexShader = /* glsl */ `
  attribute vec3 aManta;
  attribute vec3 aRelic;
  attribute float aSeed;
  uniform vec3 uFrom;
  uniform vec3 uTo;
  uniform float uMorph;
  uniform float uBurst;
  uniform float uTime;
  uniform float uAspectFit;
  uniform float uPlanktonPixelRatio;
  uniform float uWake;
  uniform vec3 uCursor;
  uniform vec3 uCyan;
  uniform vec3 uViolet;
  uniform vec3 uBlue;
  varying vec3 vColor;
  varying float vOpacity;

  vec3 curl(vec3 p, float t) {
    return sin(p.yzx + t + vec3(.4, 2.2, 4.2)) - cos(p.zxy - t + vec3(1.3, 2.6, .9));
  }

  void main() {
    vec3 w = mix(uFrom, uTo, uMorph);
    vec3 p = position * w.x + aManta * w.y + aRelic * w.z;
    vec3 samplePoint = p * .87 + vec3(aSeed * 3.4);
    float phase = uTime * .66;
    vec3 current = curl(samplePoint, phase);
    vec3 fine = curl(samplePoint * 1.81, phase * 1.8 + 1.2);
    p += current * (.075 + aSeed * .04 + uBurst * .31) + fine * (.028 + uBurst * .19);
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
    float size = mix(.92, 2.05, pow(aSeed, 4.4)) + speed * .14;
    gl_PointSize = uPlanktonPixelRatio * size * clamp(22.0 / -view.z, .55, 1.25);
    float luminance = smoothstep(.16, .76, aSeed + .13 * sin(p.y * .7 + p.x * .5));
    vColor = mix(uBlue, uCyan, luminance);
    vColor = mix(vColor, uViolet, smoothstep(.19, .99, speed + .11 * (p.z + 1.0)));
    vOpacity = (.13 + pow(aSeed, 2.6) * .42) * (.73 + speed * .71);
    gl_Position = projectionMatrix * view;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uPlanktonVisibility;
  varying vec3 vColor;
  varying float vOpacity;

  void main() {
    float point = 1.0 - smoothstep(.095, .5, length(gl_PointCoord - .5));
    gl_FragColor = vec4(vColor * 1.26, point * vOpacity * uPlanktonVisibility);
  }
`;

function populateFormations(geometry, models) {
  const seeds = new Float32Array(PARTICLES);
  let state = 71231;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < PARTICLES; i++) seeds[i] = random();
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));

  const point = new THREE.Vector3();
  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  models.forEach(({ scene }, target) => {
    scene.updateMatrixWorld(true);
    let mesh;
    scene.traverse((object) => { if (object.isMesh) mesh = object; });
    const box = new THREE.Box3().setFromObject(scene);
    box.getCenter(center);
    box.getSize(size);
    const scale = 9.8 / Math.max(size.x, size.y, size.z);
    const sampler = new MeshSurfaceSampler(mesh).setRandomGenerator(random).build();
    const positions = new Float32Array(PARTICLES * 3);
    for (let i = 0; i < PARTICLES; i++) {
      sampler.sample(point);
      point.applyMatrix4(mesh.matrixWorld).sub(center).multiplyScalar(scale).toArray(positions, i * 3);
    }
    geometry.setAttribute(SHAPES[target], new THREE.BufferAttribute(positions, 3));
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
}

export function createPlankton(scene, time, loadModel) {
  const geometry = new THREE.BufferGeometry();
  const ready = Promise.all(formationModels.map(loadModel)).then((models) => populateFormations(geometry, models));
  const from = new THREE.Vector3(1, 0, 0);
  const to = from.clone();
  const morph = { value: 1 };
  const burst = { value: 0 };
  const uniforms = {
    uTime: time, uFrom: { value: from }, uTo: { value: to }, uMorph: morph, uBurst: burst,
    uWake: { value: 0 }, uCursor: { value: new THREE.Vector3() },
    uPlanktonVisibility: { value: 0 }, uPlanktonPixelRatio: { value: 1 }, uAspectFit: { value: 1 },
    uCyan: { value: new THREE.Color('#20e5ed') }, uViolet: { value: new THREE.Color('#9a63ef') },
    uBlue: { value: new THREE.Color('#245cf1') },
  };
  const swarm = new THREE.Points(geometry, new THREE.ShaderMaterial({
    vertexShader, fragmentShader, uniforms, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  swarm.position.set(0, -117.25, 9);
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
    to.set(0, 0, 0).setComponent(index, 1);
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
    uniforms.uAspectFit.value = fit;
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

  return { ready, setFormation, resize, update };
}
