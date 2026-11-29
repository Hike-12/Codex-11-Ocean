import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { choreographSpecimens, createSpecimens } from './specimens.js';
import { createPlankton, formationModels } from './plankton.js';
import {
  backdropVertex, backdropFragment, surfaceVertex, surfaceFragment, shaftsVertex, shaftsFragment,
  snowVertex, snowFragment, bubblesVertex, bubblesFragment, projectCaustics, refraction,
} from './shaders.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const abyssInk = new THREE.Color(.00397, .00876, .01815);
const cameraPath = new THREE.CatmullRomCurve3([
  [0, 0, 24], [-4.8, .45, 22], [-6.6, .65, 20], [-1.5, .25, 25], [5.5, .65, 24],
  [6.3, .1, 21], [-4.6, .45, 28], [-1.1, .36, 33], [1.5, .12, 31],
].map((pose) => new THREE.Vector3(...pose)));
const transitionPulse = (progress, start, peak, end) =>
  smoothstep(progress, start, peak) * (1 - smoothstep(progress, peak, end));
const asset = (path) => `${import.meta.env.BASE_URL}${path}`;
const textures = ['caustics-atlas.png', 'water-wave-normal.png', 'basalt-normal.png', 'basalt-roughness.png'];
const models = [
  'hero-medusae.glb', 'oarfish.glb', 'hydrothermal-crystal-vent.glb',
  'bathysphere-wreck.glb', 'gliding-manta.glb', 'abyssal-trench-terrain.glb', ...formationModels,
];

function oceanBackdrop(uniforms) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: backdropVertex, fragmentShader: backdropFragment, uniforms,
    depthTest: false, depthWrite: false,
  }));
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

function causticSurface(uniforms) {
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(155, 155, 42, 42), new THREE.ShaderMaterial({
    vertexShader: surfaceVertex, fragmentShader: surfaceFragment, uniforms,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
  mesh.position.set(0, 9.6, -33);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function lightShafts(uniforms) {
  const geometry = new THREE.BufferGeometry();
  const positions = [], uvs = [], shape = [], indices = [];
  const shafts = [
    [-17, -26, -11, 25, 5.9], [-5, -17, -10, 24, 4.3],
    [4, -10, -7, 23, 5.2], [13, -22, -10, 23, 4.3], [21, -34, -12, 26, 6.1],
  ];
  shafts.forEach(([x, z, drift, length, spread], i) => {
    const start = i * 4;
    const opening = .48 + (i % 3) * .11;
    positions.push(x - spread, 11.3, z, x + spread, 11.3, z,
      x + drift + spread, 11.3 - length, z - 9, x + drift - spread, 11.3 - length, z - 9);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    for (let vertex = 0; vertex < 4; vertex++) shape.push(i * .173, opening / spread);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  });
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('aShaft', new THREE.Float32BufferAttribute(shape, 2));
  geometry.setIndex(indices);
  return new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader: shaftsVertex, fragmentShader: shaftsFragment,
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  }));
}

function driftingParticles(uniforms, bubbles = false) {
  const count = bubbles ? 370 : 6200;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let state = bubbles ? 19729 : 1643;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const near = bubbles && i < 115;
    positions[i * 3] = (random() - .5) * (near ? 27 : 81);
    positions[i * 3 + 1] = random() * 140 - 130;
    positions[i * 3 + 2] = near ? random() * 23 + 2 : random() * 89 - 67;
    seeds[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader: bubbles ? bubblesVertex : snowVertex,
    fragmentShader: bubbles ? bubblesFragment : snowFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  return points;
}

async function loadTrench(scene, loadModel, basalt, optics) {
  const [{ scene: model }, [normalMap, roughnessMap]] = await Promise.all([loadModel('abyssal-trench-terrain.glb'), basalt]);
  const rock = new THREE.MeshStandardMaterial({
    color: '#354a54', roughness: .94, normalMap, roughnessMap,
    normalScale: new THREE.Vector2(.57, .57),
  });
  projectCaustics(rock, optics);
  model.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.material.normalMap?.dispose();
    mesh.material.roughnessMap?.dispose();
    mesh.material.dispose();
    mesh.material = rock;
  });
  model.position.set(0, -130.4, -7);
  model.scale.set(1.72, 1.28, 1.38);
  scene.add(model);
}

export function createOcean(canvas, reportProgress) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.transmissionResolutionScale = .56;
  const scene = new THREE.Scene();
  scene.background = abyssInk;
  scene.fog = new THREE.FogExp2(abyssInk, .018);
  const camera = new THREE.PerspectiveCamera(49, 1, .14, 180);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const specimenPose = {};
  const trenchCyan = new THREE.PointLight('#00f5d4', 0, 52, 1.8);
  const trenchViolet = new THREE.PointLight('#8b5cf6', 0, 55, 1.8);
  trenchCyan.position.set(-13, -120, -8);
  trenchViolet.position.set(13, -119, -15);
  scene.add(trenchCyan, trenchViolet);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .44, .49, .78);
  composer.addPass(bloom);
  const distortion = new ShaderPass(refraction);
  composer.addPass(distortion);
  composer.addPass(new OutputPass());

  const time = { value: 0 };
  const surfaceLight = { value: 1 };
  const layerDepth = { value: 0 };
  const snowPixelRatio = { value: 1 };
  const projections = { uTime: time, uCaustics: { value: null }, uCausticStrength: { value: 1 } };
  const opticalUniforms = { ...projections, uSurfaceLight: surfaceLight, uWaves: { value: null } };
  const backdrop = oceanBackdrop({ uTime: time, uDepth: layerDepth });
  const surface = causticSurface(opticalUniforms);
  const shafts = lightShafts(opticalUniforms);
  const particleUniforms = { uTime: time, uDepth: layerDepth, uPixelRatio: snowPixelRatio, uVelocity: distortion.uniforms.uVelocity };
  const snow = driftingParticles(particleUniforms);
  const bubbles = driftingParticles(particleUniforms, true);
  surface.visible = shafts.visible = false;
  scene.add(backdrop, surface, shafts, snow, bubbles, new THREE.HemisphereLight('#9acdda', '#393447', .10));

  const textureLoader = new THREE.TextureLoader();
  let completed = 0;
  const total = textures.length + models.length;
  const track = async (loading) => {
    const value = await loading;
    reportProgress(.88 * ++completed / total);
    return value;
  };
  async function fetchMap(name) {
    const texture = await textureLoader.loadAsync(asset(`textures/${name}`));
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.NoColorSpace;
    return texture;
  }
  const textureLoads = new Map(textures.map((name) => [name, track(fetchMap(name))]));
  const loadMap = (name) => textureLoads.get(name);
  const optics = Promise.all([loadMap('caustics-atlas.png'), loadMap('water-wave-normal.png')])
    .then(([caustics, waves]) => {
      caustics.flipY = false;
      caustics.generateMipmaps = false;
      caustics.minFilter = THREE.LinearFilter;
      opticalUniforms.uCaustics.value = caustics;
      opticalUniforms.uWaves.value = waves;
    });
  const draco = new DRACOLoader().setWorkerLimit(1);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const modelLoads = new Map(models.map((name) => [name, track(loader.loadAsync(asset(`models/${name}`)))]));
  const loadModel = (name) => modelLoads.get(name);
  const basalt = Promise.all([loadMap('basalt-normal.png'), loadMap('basalt-roughness.png')]).then((maps) => {
    for (const map of maps) map.flipY = false;
    return maps;
  });
  const specimens = createSpecimens(scene, loadModel, basalt, projections);
  const trench = loadTrench(scene, loadModel, basalt, projections);
  Promise.allSettled(modelLoads.values()).then(() => draco.dispose());
  const plankton = createPlankton(scene, time, loadModel);

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const composerRatio = Math.min(pixelRatio, 1.5, Math.sqrt(1_000_000 / (width * height)));
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    distortion.uniforms.uAspect.value = camera.aspect;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    composer.setPixelRatio(composerRatio);
    composer.setSize(width, height);
    bloom.setSize(width * composerRatio * .58, height * composerRatio * .58);
    snowPixelRatio.value = composerRatio;
    plankton.resize(window.innerWidth, camera.aspect, composerRatio);
  }

  function updateScene(view) {
    const { progress, route, elapsed, velocity, pointerX, pointerY } = view;
    time.value = elapsed;
    layerDepth.value = progress;
    surfaceLight.value = 1 - smoothstep(progress, .02, .44);
    surface.visible = shafts.visible = surfaceLight.value > .003;
    projections.uCausticStrength.value = lerp(1.3, .42, smoothstep(progress, .04, 1));
    scene.fog.density = lerp(.018, .027, progress);

    const trenchApproach = smoothstep(progress, .73, .97);
    trenchCyan.intensity = trenchApproach * 315;
    trenchViolet.intensity = trenchApproach * 365;
    choreographSpecimens(progress, specimenPose);
    cameraPath.getPoint(route, camera.position);
    camera.position.x += pointerX * .42;
    camera.position.y -= 120 * progress;
    const trenchAim = camera.position.y - .82 - 7.8 * Math.sin(Math.PI * trenchApproach);
    camera.lookAt(pointerX * .52, lerp(specimenPose.aimY - .35, trenchAim, trenchApproach) + pointerY * .60,
      lerp(-4, 9, trenchApproach));
    const pulse = Math.max(transitionPulse(progress, .06, .16, .25),
      transitionPulse(progress, .27, .40, .55), transitionPulse(progress, .73, .85, .98));
    if (!view.reduced) camera.rotateZ(.030 * Math.sin(route * Math.PI * 4) * (1 - trenchApproach) + pointerX * .008);
    let ray = null;
    if (view.cursorActive) {
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer.set(view.cursorX, view.cursorY), camera);
      ray = raycaster.ray;
    }
    specimens.update(camera, view, ray, specimenPose);
    plankton.update(view, ray);
    distortion.uniforms.uTime.value = elapsed;
    distortion.uniforms.uVelocity.value = clamp(velocity, 0, 1);
    distortion.uniforms.uTransition.value = view.reduced ? 0 : pulse * (.67 + .33 * velocity);
  }

  function render(view) {
    updateScene(view);
    composer.render(view.seconds);
  }

  async function warmShaders() {
    reportProgress(.90, 'Compiling shaders');
    await new Promise(requestAnimationFrame);
    const frame = { progress: 0, route: 0, elapsed: 0, seconds: 0, velocity: 0, pointerX: 0, pointerY: 0 };
    updateScene(frame);
    renderer.setRenderTarget(composer.readBuffer);
    try {
      renderer.compile(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
    }
    // Render each station behind the loader to warm bloom and the transmission pass too.
    const stations = [[1100 / 3900, .25], [2500 / 3900, .5], [3100 / 3900, .64], [1, .75], [0, 0]];
    for (const [index, [progress, route]] of stations.entries()) {
      await new Promise(requestAnimationFrame);
      frame.progress = progress;
      frame.route = route;
      render(frame);
      reportProgress(.92 + index * .07 / (stations.length - 1));
    }
    reportProgress(1);
  }

  resize();
  const ready = Promise.all([optics, specimens.ready, trench, plankton.ready]).then(warmShaders);
  return { resize, render, ready, setFormation: plankton.setFormation };
}
