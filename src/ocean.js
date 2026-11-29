import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSpecimens } from './specimens.js';
import { createPlankton } from './plankton.js';
import { shaftsVertex, shaftsFragment, snowVertex, snowFragment, refraction } from './shaders.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
// Scene-linear clear color for #02060d after ACES at 1.15 exposure.
const abyssInk = new THREE.Color(.003796, .007314, .012629);
const cameraPath = new THREE.CatmullRomCurve3([
  [0, 0, 24], [-1.9, .18, 24], [-2.4, .25, 23], [2.1, .22, 22], [2.4, .32, 23],
  [-2.4, .24, 24], [-1.7, 0, 30], [.4, .26, 32], [1.5, .12, 31],
].map((pose) => new THREE.Vector3(...pose)));
const asset = (path) => `${import.meta.env.BASE_URL}${path}`;
const textures = ['caustics-atlas.png', 'basalt-normal.png', 'basalt-roughness.png'];
const models = ['hero-medusae.glb', 'hydrothermal-crystal-vent.glb', 'abyssal-trench-terrain.glb'];

function lightShafts(uniforms) {
  const geometry = new THREE.BufferGeometry();
  const positions = [], uvs = [], shape = [], indices = [];
  const shafts = [
    [-15, -27, -9, 18, 3.1], [-5, -17, -7, 17, 2.7],
    [5, -10, -6, 15, 2.4], [13, -22, -7, 17, 2.9],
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

async function loadTrench(scene, loadModel) {
  const model = await loadModel('abyssal-trench-terrain.glb');
  const silhouette = new THREE.MeshBasicMaterial({ color: '#202b38' });
  model.scene.traverse((mesh) => {
    if (!mesh.isMesh) return;
    mesh.material.normalMap?.dispose();
    mesh.material.roughnessMap?.dispose();
    mesh.material.dispose();
    mesh.material = silhouette;
  });
  model.scene.position.set(0, -136.5, -4);
  model.scene.scale.set(2.2, .52, 1.05);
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
  scene.background = abyssInk;
  scene.fog = new THREE.FogExp2(abyssInk, .018);
  const camera = new THREE.PerspectiveCamera(49, 1, .14, 180);
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), .35, .4, .85);
  composer.addPass(bloom);
  const distortion = new ShaderPass(refraction);
  distortion.uniforms.uVoid.value.copy(abyssInk);
  composer.addPass(distortion);
  composer.addPass(new OutputPass());

  const time = { value: 0 };
  const surfaceLight = { value: 1 };
  const layerDepth = { value: 0 };
  const snowPixelRatio = { value: 1 };
  const opticalUniforms = { uTime: time, uSurfaceLight: surfaceLight, uCaustics: { value: null } };
  const shafts = lightShafts(opticalUniforms);
  const snow = marineSnow({ uTime: time, uDepth: layerDepth, uPixelRatio: snowPixelRatio });
  shafts.visible = false;
  scene.add(shafts, snow, new THREE.HemisphereLight('#9acdda', '#393447', .05));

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
  const optics = loadMap('caustics-atlas.png')
    .then((caustics) => {
      caustics.flipY = false;
      caustics.generateMipmaps = false;
      caustics.minFilter = THREE.LinearFilter;
      opticalUniforms.uCaustics.value = caustics;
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
  const trench = loadTrench(scene, loadModel);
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
    const { progress, route, elapsed, velocity, pointerX, pointerY } = view;
    time.value = elapsed;
    layerDepth.value = progress;
    surfaceLight.value = 1 - smoothstep(progress, .026, 400 / 3900);
    shafts.visible = surfaceLight.value > .003;
    scene.fog.density = lerp(.018, .031, progress);

    const trenchApproach = smoothstep(progress, .81, 1);
    cameraPath.getPoint(route, camera.position);
    camera.position.x += pointerX * .42;
    camera.position.y -= 120 * progress;
    camera.lookAt(pointerX * .52, camera.position.y - .65 + pointerY * .60, lerp(-4, 9, trenchApproach));
    let ray = null;
    if (view.cursorActive) {
      camera.updateMatrixWorld();
      raycaster.setFromCamera(pointer.set(view.cursorX, view.cursorY), camera);
      ray = raycaster.ray;
    }
    specimens.update(camera, view, ray);
    plankton.update(view, ray);
    distortion.uniforms.uTime.value = elapsed;
    distortion.uniforms.uVelocity.value = clamp(velocity, 0, 1);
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
    const stations = [[1100 / 3900, .25], [2500 / 3900, .5], [1, .75], [0, 0]];
    for (const [index, [progress, route]] of stations.entries()) {
      await new Promise(requestAnimationFrame);
      frame.progress = progress;
      frame.route = route;
      render(frame);
      reportProgress(.92 + index * .02);
    }
    reportProgress(1);
  }

  resize();
  const ready = Promise.all([optics, specimens.ready, trench]).then(warmShaders);
  return { resize, render, ready, setFormation: plankton.setFormation };
}
