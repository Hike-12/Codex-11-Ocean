import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { applyBasalt, createSpecimens } from './specimens.js';
import { createPlankton } from './plankton.js';
import {
  surfaceVertex, surfaceFragment, shaftsVertex, shaftsFragment,
  snowVertex, snowFragment, refraction,
} from './shaders.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const nearInk = new THREE.Color('#041428');
const abyssInk = new THREE.Color('#02060d');
const asset = (path) => `${import.meta.env.BASE_URL}${path}`;
const textures = ['caustics-atlas.png', 'water-wave-normal.png', 'basalt-normal.png', 'basalt-roughness.png'];
const models = ['hero-medusae.glb', 'hydrothermal-crystal-vent.glb', 'abyssal-trench-terrain.glb'];

function surfaceMesh(uniforms) {
  const geometry = new THREE.PlaneGeometry(185, 185, 74, 74);
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: surfaceVertex, fragmentShader: surfaceFragment,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, 11.6, -37);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

function lightShafts(uniforms) {
  const geometry = new THREE.BufferGeometry();
  const positions = [], uvs = [], shape = [], indices = [];
  const shafts = [
    [-24, -39, -11, 42, 9], [-17, -31, -18, 44, 11], [-8, -18, -12, 34, 6],
    [-1, -26, -11, 42, 10], [4, -14, -6, 37, 7], [10, -25, -16, 45, 9],
    [18, -35, -12, 44, 11], [28, -43, -19, 46, 10],
  ];
  shafts.forEach(([x, z, drift, length, spread], i) => {
    const start = i * 4;
    const opening = 1.05 + (i % 3) * .42;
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

function marineSnow(uniforms) {
  const count = 4200;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count);
  let state = 1643;
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (random() - .5) * 81;
    positions[i * 3 + 1] = random() * 140 - 130;
    positions[i * 3 + 2] = random() * 89 - 67;
    seeds[i] = random();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms, vertexShader: snowVertex, fragmentShader: snowFragment,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  points.frustumCulled = false;
  return points;
}

async function loadTrench(scene, loadModel, basalt) {
  const [model, maps] = await Promise.all([loadModel('abyssal-trench-terrain.glb'), basalt]);
  model.scene.traverse((mesh) => {
    if (mesh.isMesh) applyBasalt(mesh.material, maps);
  });
  model.scene.position.set(0, -120, -11);
  model.scene.scale.set(1.75, 1.08, 2.25);
  scene.add(model.scene);
}

export function createOcean(canvas, reportProgress) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true });
  if (!context) return null;
  const renderer = new THREE.WebGLRenderer({ canvas, context, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.transmissionResolutionScale = .56;
  const scene = new THREE.Scene();
  scene.background = nearInk.clone();
  scene.fog = new THREE.FogExp2(nearInk, .012);
  const camera = new THREE.PerspectiveCamera(49, 1, .14, 180);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .45, .6, .75);
  composer.addPass(bloom);
  const distortion = new ShaderPass(refraction);
  composer.addPass(distortion);
  composer.addPass(new OutputPass());

  const time = { value: 0 };
  const surfaceLight = { value: 1 };
  const layerDepth = { value: 0 };
  const snowPixelRatio = { value: 1 };
  const opticalUniforms = {
    uTime: time, uSurfaceLight: surfaceLight, uInk: { value: scene.background },
    uCaustics: { value: null }, uWaves: { value: null },
  };
  const surface = surfaceMesh(opticalUniforms);
  const shafts = lightShafts(opticalUniforms);
  const snow = marineSnow({ uTime: time, uDepth: layerDepth, uPixelRatio: snowPixelRatio });
  surface.visible = shafts.visible = false;
  scene.add(surface, shafts, snow);
  scene.add(new THREE.HemisphereLight('#497597', '#262341', .48));
  const cyan = new THREE.PointLight('#00f5d4', 355, 54, 1.7);
  cyan.position.set(-12, -113, -4);
  const violet = new THREE.PointLight('#8b5cf6', 325, 52, 1.7);
  violet.position.set(3.5, -114, -9);
  const fill = new THREE.PointLight('#2b6598', 115, 38, 1.8);
  fill.position.set(0, -116, 13);
  scene.add(cyan, violet, fill);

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
  let opticsReady = false;
  const optics = Promise.all([loadMap('caustics-atlas.png'), loadMap('water-wave-normal.png')])
    .then(([caustics, waves]) => {
      caustics.flipY = false;
      caustics.generateMipmaps = false;
      caustics.minFilter = THREE.LinearFilter;
      opticalUniforms.uCaustics.value = caustics;
      opticalUniforms.uWaves.value = waves;
      opticsReady = true;
    });
  const draco = new DRACOLoader().setWorkerLimit(1);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const modelLoads = new Map(models.map((name) => [name, track(loader.loadAsync(asset(`models/${name}`)))]));
  const loadModel = (name) => modelLoads.get(name);
  const basalt = Promise.all([loadMap('basalt-normal.png'), loadMap('basalt-roughness.png')]).then((maps) => {
    for (const map of maps) map.flipY = false;
    return maps;
  });
  const specimens = createSpecimens(scene, loadModel, basalt, time);
  const trench = loadTrench(scene, loadModel, basalt);
  Promise.allSettled(modelLoads.values()).then(() => draco.dispose());
  const plankton = createPlankton(scene, time);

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
    const { progress, elapsed, velocity, pointerX, pointerY } = view;
    time.value = elapsed;
    layerDepth.value = progress;
    surfaceLight.value = 1 - smoothstep(progress, .026, 400 / 3900);
    surface.visible = shafts.visible = opticsReady && surfaceLight.value > .003;

    const ink = smoothstep(progress, 0, 1);
    scene.background.copy(nearInk).lerp(abyssInk, ink);
    scene.fog.color.copy(scene.background);
    scene.fog.density = lerp(.012, .031, ink);

    const trenchApproach = smoothstep(progress, .81, 1);
    camera.position.set(pointerX * .64 - trenchApproach * .6, -120 * progress, 19 + trenchApproach * 3);
    camera.lookAt(pointerX * 1.65, camera.position.y + lerp(1.9, -5.9, trenchApproach) + pointerY * .95, -20);
    let ray = null;
    if (view.cursorActive) {
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer.set(view.cursorX, view.cursorY), camera);
      ray = raycaster.ray;
    }
    specimens.update(camera, view, ray);
    plankton.update(view, ray);
    distortion.uniforms.uTime.value = elapsed;
    distortion.uniforms.uDepth.value = progress;
    distortion.uniforms.uVelocity.value = clamp(velocity, 0, 1);
  }

  function render(view) {
    updateScene(view);
    composer.render(view.seconds);
  }

  async function warmShaders() {
    reportProgress(.90, 'Compiling shaders');
    await new Promise(requestAnimationFrame);
    const frame = { progress: 0, elapsed: 0, seconds: 0, velocity: 0, pointerX: 0, pointerY: 0 };
    updateScene(frame);
    renderer.setRenderTarget(composer.readBuffer);
    try {
      renderer.compile(scene, camera);
    } finally {
      renderer.setRenderTarget(null);
    }
    // Render each station behind the loader to warm bloom and the transmission pass too.
    const stations = [1100 / 3900, 2500 / 3900, 1, 0];
    for (const [index, progress] of stations.entries()) {
      await new Promise(requestAnimationFrame);
      frame.progress = progress;
      render(frame);
      reportProgress(.92 + index * .02);
    }
    reportProgress(1);
  }

  resize();
  const ready = Promise.all([optics, specimens.ready, trench]).then(warmShaders);
  return { resize, render, ready, setFormation: plankton.setFormation };
}
