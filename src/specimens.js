import * as THREE from 'three';

const { clamp, smoothstep } = THREE.MathUtils;
const cyan = new THREE.Color('#00f5d4');
const violet = new THREE.Color('#8b5cf6');
const magenta = new THREE.Color('#ec4899');
const core = new THREE.Color('#02060d');

const medusaVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPart;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShape;
  varying float vTip;

  void main() {
    vec3 p = position;
    float tip = 0.0;
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      tip = pow(clamp((color.g - .27) / .71, 0.0, 1.0), .36);
    #endif
    float rhythm = uTime * 1.55;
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
    vTip = tip;
    gl_Position = projectionMatrix * view;
  }
`;

const medusaFragment = /* glsl */ `
  uniform float uTime;
  uniform float uPart;
  uniform float uVisibility;
  uniform vec3 uCyan;
  uniform vec3 uViolet;
  uniform vec3 uCore;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vShape;
  varying float vTip;

  void main() {
    float angle = atan(vShape.z, vShape.x);
    float grazing = 1.0 - abs(dot(normalize(vView), normalize(vNormal)));
    float spread = .5 + .5 * sin(angle * 2.0 + vShape.y * 1.15 + uTime * .29);
    vec3 neon = mix(uCyan, uViolet, smoothstep(.16, .88, spread));
    float rhythm = .9 + .1 * sin(uTime * 1.55 - vTip * 5.4 + angle * 1.35);
    vec3 color;
    float alpha;
    if (uPart < .5) {
      float rim = pow(grazing, 3.2);
      float folds = pow(.5 + .5 * cos(14.0 * angle), 7.0);
      float hem = smoothstep(.58, 1.43, length(vShape.xz));
      color = uCore * 1.6 + neon * (.035 + .32 * hem + 2.2 * rim + folds * hem * .11) * rhythm;
      alpha = .21 + rim * .63 + hem * .13;
    } else if (uPart < 1.5) {
      color = neon * (.27 + pow(grazing, 2.0) * .45);
      alpha = .65;
    } else {
      float glow = vTip * vTip;
      color = neon * (.32 + .45 * grazing + 2.15 * glow) * rhythm;
      color += uCyan * .11 * glow;
      alpha = .62 + .36 * glow;
    }
    gl_FragColor = vec4(color, alpha * uVisibility);
  }
`;

export function applyBasalt(material, [normal, roughness]) {
  material.normalMap?.dispose();
  material.roughnessMap?.dispose();
  material.normalMap = normal;
  material.roughnessMap = roughness;
  material.roughness = .94;
  material.normalScale.set(.72, .72);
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

export function createSpecimens(scene, loadModel, basalt, time) {
  const visibility = { value: 0 };
  const lamp = new THREE.PointLight('#00f5d4', 0, 29, 1.8);
  const lampTarget = new THREE.Vector3();
  const crystalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 3.5);
  const hit = new THREE.Vector3();
  let medusa;
  let vent;
  scene.add(lamp);

  const ready = Promise.all([
    loadModel('hero-medusae.glb').then(({ scene: model }) => {
      medusa = model;
      model.visible = false;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const part = mesh.name === 'Bell' ? 0 : mesh.geometry.hasAttribute('color') ? 2 : 1;
        mesh.material.dispose();
        mesh.material = new THREE.ShaderMaterial({
          uniforms: {
            uPart: { value: part }, uTime: time, uVisibility: visibility,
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
    Promise.all([loadModel('hydrothermal-crystal-vent.glb'), basalt]).then(([{ scene: model }, maps]) => {
      vent = model;
      model.visible = false;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        if (mesh.material.name === 'Volcanic basalt') {
          applyBasalt(mesh.material, maps);
          return;
        }
        mesh.material.dispose();
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: '#7ee0e6', transmission: .92, ior: 1.48, thickness: 1.2, roughness: .08,
          iridescence: .85, iridescenceThicknessMinimum: 135, iridescenceThicknessMaximum: 415,
          attenuationColor: '#61cde1', attenuationDistance: 4.3,
          emissive: '#67f5ee', emissiveIntensity: 1.5, emissiveMap: crystalVeins(),
          clearcoat: .2,
        });
      });
      model.position.set(.55, -77.25, -3.5);
      model.rotation.y = -.29;
      lamp.position.set(1, -75, 2);
      scene.add(model);
    }),
  ]);

  function update(camera, view, ray) {
    const { elapsed, seconds, pointerX, pointerY } = view;
    const y = camera.position.y;
    const fit = clamp(camera.aspect / .85, .59, 1);
    if (medusa) {
      visibility.value = 1 - smoothstep(Math.abs(y + 34), 11, 23);
      medusa.visible = visibility.value > .005;
      if (medusa.visible) {
        medusa.scale.setScalar(2.62 * fit);
        medusa.position.set(-.6 * fit, -34.6 + Math.sin(elapsed * .71) * .49, -3.6);
        medusa.rotation.set(pointerY * .14 + .06, pointerX * .25, -.095 + Math.sin(elapsed * .44) * .075);
      }
    }
    if (vent) {
      const light = 1 - smoothstep(Math.abs(y + 77), 9, 20);
      vent.visible = light > .003;
      lamp.intensity = light * 205;
      if (vent.visible) {
        vent.scale.setScalar(2.7 * fit);
        lampTarget.set(-.5 + 5 * Math.cos(elapsed * .48), -76.3 + Math.sin(elapsed * .68) * 1.9,
          -.9 + 3.4 * Math.sin(elapsed * .48));
        if (ray?.intersectPlane(crystalPlane, hit)) {
          lampTarget.x = clamp(hit.x, -6, 7);
          lampTarget.y = clamp(hit.y + 1.6, -82, -72);
          lampTarget.z = 1.5 + Math.cos(elapsed * .6) * 1.4;
        }
        lamp.position.lerp(lampTarget, 1 - Math.exp(-seconds * 5));
        lamp.color.copy(cyan).lerp(magenta, clamp((lamp.position.x + 6) / 13, 0, 1));
      }
    }
  }

  return { ready, update };
}
