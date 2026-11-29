import * as THREE from 'three';
import { projectCaustics, projectedCaustics } from './shaders.js';
import { createFauna } from './fauna.js';

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const cyan = new THREE.Color('#00f5d4');
const violet = new THREE.Color('#8b5cf6');
const core = new THREE.Color('#02060d');
const ventDepth = -58;

export function choreographSpecimens(progress, pose) {
  const handoff = smoothstep(progress, .27, .51);
  const exit = smoothstep(progress, .79, .94);
  pose.fish = smoothstep(progress, .15, .255) * (1 - smoothstep(progress, .33, .48));
  pose.medusa = (1 - smoothstep(progress, .24, .41)) * (1 - pose.fish);
  pose.vent = smoothstep(progress, .27, .44) * (1 - exit);
  pose.medusaY = -.38 - 103 * progress - 5 * handoff;
  pose.fishY = -3.5 - 103 * progress;
  pose.ventY = ventDepth - 114 * Math.max(0, progress - .49) * smoothstep(progress, .49, .57);
  pose.aimY = lerp(lerp(pose.medusaY, pose.fishY, pose.fish), pose.ventY - 1.15, handoff);
}

const medusaVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPart;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShape;
  varying vec3 vCausticWorld;
  varying float vTip;

  void main() {
    vec3 p = position;
    float tip = 0.0;
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      tip = pow(clamp((color.g - .27) / .71, 0.0, 1.0), .36);
    #endif
    if (uPart > 2.5) tip = smoothstep(.0, 2.1, 1.18 - position.y) * .61;
    float rhythm = uTime * 1.28;
    float pulse = pow(.5 + .5 * sin(rhythm), 2.1);
    float attach = 1.0 - smoothstep(.0, .63, tip);
    float radial = 1.0 - .16 * pulse * attach;
    p.xz *= radial;
    p.y += pulse * .11 * attach;
    float angle = atan(p.z, p.x);
    float trail = rhythm - tip * 5.4 + angle * 1.4;
    p.xz += vec2(sin(trail), cos(trail + .7)) * tip * tip * .31;
    p.y += sin(trail - .75) * .14 * tip;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vView = normalize(-view.xyz);
    vNormal = normalize(normalMatrix * vec3(normal.x / radial, normal.y, normal.z / radial));
    vShape = position;
    vCausticWorld = (modelMatrix * vec4(p, 1.0)).xyz;
    vTip = tip;
    gl_Position = projectionMatrix * view;
  }
`;

const medusaFragment = /* glsl */ `
  ${projectedCaustics}
  uniform float uPart;
  uniform float uVisibility;
  uniform float uGlow;
  uniform vec3 uCyan;
  uniform vec3 uViolet;
  uniform vec3 uCore;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShape;
  varying float vTip;

  void main() {
    float angle = atan(vShape.z, vShape.x);
    vec3 eye = normalize(vView);
    vec3 n = normalize(vNormal);
    float grazing = 1.0 - abs(dot(eye, n));
    vec3 key = normalize(vec3(-.55, .64, .52));
    float keyLight = max(0.0, dot(n, key));
    float specular = pow(max(0.0, dot(eye, reflect(-key, n))), 28.0);
    float indirect = pow(max(0.0, dot(-n, normalize(vec3(.48, .29, -.68)))), 2.0);
    float spread = .5 + .5 * sin(angle + vShape.y * .28 + uTime * .11);
    vec3 neon = mix(uCyan, uViolet, smoothstep(.16, .88, spread));
    float rhythm = .91 + .09 * sin(uTime * 1.28 - vTip * 5.4 + angle * 1.35);
    vec3 color;
    float alpha;
    if (uPart < .5) {
      float rim = pow(grazing, 4.15);
      float folds = pow(.5 + .5 * cos(21.0 * angle), 6.0);
      float hem = smoothstep(.73, 1.78, length(vShape.xz));
      vec3 glass = uCyan * (.050 + keyLight * .25) + uViolet * indirect * .22;
      color = uCore + glass + neon * (.17 * hem + 2.8 * rim + folds * hem * .09) * rhythm;
      color += vec3(.61,.92,1.0) * specular * 1.05;
      alpha = .19 + rim * .62 + hem * .11 + specular * .08;
    } else if (uPart < 1.5) {
      color = mix(neon, vec3(.49, .75, 1.0), .27) * (.31 + pow(grazing, 2.35) * .75);
      alpha = .76;
    } else if (uPart < 2.5) {
      float glow = vTip * vTip;
      color = neon * (.20 + .38 * grazing + 1.48 * glow) * rhythm;
      color += uCyan * .11 * glow;
      alpha = .62 + .36 * glow;
    } else {
      float folds = .55 + .45 * sin(vShape.y * 19.0 + angle * 5.0);
      color = mix(uViolet, vec3(.42,.72,1.0), folds * keyLight) * (.22 + .87 * pow(grazing, 2.7)) * rhythm;
      alpha = .61 + .25 * grazing;
    }
    if (uPart < 1.5) color += uCyan * projectedCaustic() * (.08 + .28 * keyLight);
    gl_FragColor = vec4(color * uGlow, alpha * uVisibility);
  }
`;

function applyBasalt(material, [normal, roughness]) {
  material.normalMap?.dispose();
  material.roughnessMap?.dispose();
  material.normalMap = normal;
  material.roughnessMap = roughness;
  material.roughness = .94;
  material.normalScale.set(.25, .25);
}

function crystalVeins() {
  const width = 64, height = 128;
  const pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    const v = y / height;
    for (let x = 0; x < width; x++) {
      const u = x / width * Math.PI * 2;
      const main = Math.sin(u * 3 + v * 12 + Math.sin(v * 14) * .65);
      const branch = Math.sin(u * 5 - v * 26) * Math.sin(u * 2 + v * 8);
      const light = Math.max(0, 1 - Math.abs(main) * 5) ** 2 * .74
        + Math.max(0, branch - .78) * .75;
      const i = (y * width + x) * 4;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 27 + 220 * light;
      pixels[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(pixels, width, height);
  texture.wrapS = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export function createSpecimens(scene, loadModel, basalt, optics) {
  const visibility = { value: 0 };
  const glow = { value: 1 };
  const coverage = { value: 0 };
  const emissiveMaterials = new Map();
  const cyanRim = new THREE.PointLight(cyan, 0, 23, 1.8);
  const violetRim = new THREE.PointLight(violet, 0, 23, 1.8);
  const fill = new THREE.PointLight('#94c5ea', 0, 28, 1.9);
  const cyanTarget = new THREE.Vector3();
  const violetTarget = new THREE.Vector3();
  const crystalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 3.5);
  const hit = new THREE.Vector3();
  const fauna = createFauna(scene, loadModel, optics.uTime);
  const beacon = new THREE.PointLight('#8af7ff', 0, 5.8, 2);
  let medusa;
  let vent;
  scene.add(cyanRim, violetRim, fill);

  const ready = Promise.all([
    fauna.ready,
    loadModel('hero-medusae.glb').then(({ scene: model }) => {
      medusa = model;
      model.visible = false;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const part = mesh.name === 'Bell' ? 0 : mesh.name === 'Oral_arms' ? 3 : mesh.geometry.hasAttribute('color') ? 2 : 1;
        mesh.material.dispose();
        mesh.material = new THREE.ShaderMaterial({
          uniforms: {
            ...optics, uPart: { value: part }, uVisibility: visibility, uGlow: glow,
            uCyan: { value: cyan }, uViolet: { value: violet }, uCore: { value: core },
          },
          vertexShader: medusaVertex, fragmentShader: medusaFragment,
          vertexColors: part === 2, transparent: true, depthWrite: false,
          side: part === 0 ? THREE.DoubleSide : THREE.FrontSide,
        });
        mesh.renderOrder = part === 0 ? 2 : 1;
      });
      scene.add(model);
    }),
    Promise.all([
      loadModel('hydrothermal-crystal-vent.glb'), loadModel('bathysphere-wreck.glb'), basalt,
    ]).then(([{ scene: model }, { scene: wreck }, maps]) => {
      vent = model;
      model.visible = false;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        projectCaustics(mesh.material, optics, coverage);
        if (mesh.material.name === 'Volcanic basalt') {
          applyBasalt(mesh.material, maps);
          mesh.material.color.set('#293443');
          return;
        }
        if (mesh.material.name === 'Deepwater coral') {
          mesh.material.color.set('#856c95');
          mesh.material.emissive.set('#623784');
          emissiveMaterials.set(mesh.material, .58);
          return;
        }
        mesh.material.dispose();
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: '#65989e', transmission: .92, ior: 1.48, thickness: 1.2, roughness: .08,
          iridescence: .85, iridescenceThicknessMinimum: 135, iridescenceThicknessMaximum: 415,
          attenuationColor: '#61cde1', attenuationDistance: 4.3,
          emissive: '#53d0cb', emissiveIntensity: .81, emissiveMap: crystalVeins(),
          clearcoat: .2,
        });
        projectCaustics(mesh.material, optics, coverage);
        emissiveMaterials.set(mesh.material, .81);
      });
      cyanRim.position.set(-6, ventDepth + 3, -6);
      violetRim.position.set(6, ventDepth + 1, -6);
      wreck.position.set(.28, -1.37, 1.15);
      wreck.rotation.set(-.03, -.25, -.12);
      wreck.scale.setScalar(.90);
      wreck.traverse((mesh) => {
        if (!mesh.isMesh) return;
        if (mesh.material.name === 'Viewport glass') {
          mesh.material.dispose();
          mesh.material = new THREE.MeshPhysicalMaterial({
            color: '#8bb8b7', transmission: .94, ior: 1.46, thickness: .13, roughness: .11,
            clearcoat: .48, attenuationColor: '#58d8dd', attenuationDistance: 1.8,
          });
          mesh.geometry.computeBoundingSphere();
          beacon.position.copy(mesh.geometry.boundingSphere.center);
          beacon.position.z -= .32;
        }
        if (mesh.material.name === 'Pitted pressure hull') {
          mesh.material.normalMap = maps[0];
          mesh.material.roughnessMap = maps[1];
          mesh.material.normalScale.set(.34, .34);
          mesh.material.roughness = .72;
        }
        if (mesh.material.emissiveIntensity > 1) {
          emissiveMaterials.set(mesh.material, Math.min(mesh.material.emissiveIntensity, 2.7));
        }
        projectCaustics(mesh.material, optics, coverage);
      });
      wreck.add(beacon);
      model.add(wreck);
      scene.add(model);
    }),
  ]);

  function update(camera, view, ray, pose) {
    const { elapsed, seconds, pointerX, pointerY } = view;
    fauna.update(camera, view, pose);
    if (medusa) {
      visibility.value = pose.medusa;
      glow.value = .72 + .28 * pose.medusa;
      medusa.visible = visibility.value > .005;
      if (medusa.visible) {
        const fit = clamp(camera.aspect / .75, .61, 1);
        const departure = 1 - pose.medusa;
        medusa.scale.setScalar(3.27 * fit * (1 - departure * .38));
        medusa.position.set((.10 - 5.6 * departure) * fit, pose.medusaY + Math.sin(elapsed * .67) * .48, -3.3 - 3 * departure);
        medusa.rotation.set(pointerY * .14 + .09, pointerX * .22, -.055 + Math.sin(elapsed * .41) * .062 + .20 * departure);
      }
    }
    if (vent) {
      const light = pose.vent;
      coverage.value = light;
      vent.visible = light > .003;
      cyanRim.intensity = light * 285;
      violetRim.intensity = light * 305;
      fill.intensity = light * 80;
      beacon.intensity = light * (6.0 + .52 * Math.sin(elapsed * 1.45));
      if (vent.visible) {
        const fit = clamp(camera.aspect / .96, .48, 1);
        vent.scale.setScalar(2.38 * fit * (.67 + .33 * light));
        vent.position.set(.18 + 3.8 * (1 - light) * fit, pose.ventY, -4.6);
        vent.rotation.set(0, -.20 + (1 - light) * .32, -.13 * (1 - light));
        for (const [material, intensity] of emissiveMaterials) material.emissiveIntensity = intensity * (.35 + .65 * light);
        const hasCursor = ray?.intersectPlane(crystalPlane, hit);
        const x = hasCursor ? clamp(hit.x * .20, -1, 1) : .55 * Math.sin(elapsed * .38);
        const lift = hasCursor ? clamp((hit.y - pose.ventY) * .22, -1.3, 1.3) : .7 * Math.cos(elapsed * .52);
        cyanTarget.set(vent.position.x - 6.8 * fit + x, pose.ventY + 3.3 + lift, -.7);
        violetTarget.set(vent.position.x + 7.5 * fit + x, pose.ventY + 1.45 + lift, -7.8);
        fill.position.set(vent.position.x + .4, pose.ventY + 3, 3.3);
        const ease = 1 - Math.exp(-seconds * 5);
        cyanRim.position.lerp(cyanTarget, ease);
        violetRim.position.lerp(violetTarget, ease);
      }
    }
  }

  return { ready, update };
}
