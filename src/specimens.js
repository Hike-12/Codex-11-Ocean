import * as THREE from 'three';

const { clamp, smoothstep } = THREE.MathUtils;
const cyan = new THREE.Color('#00f5d4');
const violet = new THREE.Color('#8b5cf6');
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
    float spread = .5 + .5 * sin(angle + vShape.y * .28 + uTime * .11);
    vec3 neon = mix(uCyan, uViolet, smoothstep(.16, .88, spread));
    float rhythm = .9 + .1 * sin(uTime * 1.55 - vTip * 5.4 + angle * 1.35);
    vec3 color;
    float alpha;
    if (uPart < .5) {
      float rim = pow(grazing, 5.4);
      float folds = pow(.5 + .5 * cos(14.0 * angle), 7.0);
      float hem = smoothstep(.58, 1.43, length(vShape.xz));
      color = uCore + neon * (.007 + .07 * hem + 3.1 * rim + folds * hem * .045) * rhythm;
      alpha = .38 + rim * .57 + hem * .07;
    } else if (uPart < 1.5) {
      color = neon * (.13 + pow(grazing, 3.0) * .33);
      alpha = .65;
    } else {
      float glow = vTip * vTip;
      color = neon * (.14 + .35 * grazing + 2.05 * glow) * rhythm;
      color += uCyan * .11 * glow;
      alpha = .62 + .36 * glow;
    }
    gl_FragColor = vec4(color, alpha * uVisibility);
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

function limitSpecular(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
    float peak = max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));
    outgoingLight *= min(1.0, 1.72 / max(peak, .0001));
    #include <opaque_fragment>
  `);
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
  const cyanRim = new THREE.PointLight(cyan, 0, 23, 1.8);
  const violetRim = new THREE.PointLight(violet, 0, 23, 1.8);
  const cyanTarget = new THREE.Vector3();
  const violetTarget = new THREE.Vector3();
  const crystalPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 3.5);
  const hit = new THREE.Vector3();
  let medusa;
  let vent;
  scene.add(cyanRim, violetRim);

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
          mesh.material.color.set('#161a21');
          mesh.material.onBeforeCompile = limitSpecular;
          return;
        }
        mesh.material.dispose();
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: '#578289', transmission: .92, ior: 1.48, thickness: 1.2, roughness: .08,
          iridescence: .85, iridescenceThicknessMinimum: 135, iridescenceThicknessMaximum: 415,
          attenuationColor: '#61cde1', attenuationDistance: 4.3,
          emissive: '#53d0cb', emissiveIntensity: .52, emissiveMap: crystalVeins(),
          clearcoat: .2,
        });
        mesh.material.onBeforeCompile = limitSpecular;
      });
      model.position.set(.55, -77.25, -3.5);
      model.rotation.y = -.29;
      cyanRim.position.set(-6, -74, -6);
      violetRim.position.set(6, -76, -6);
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
      cyanRim.intensity = light * 230;
      violetRim.intensity = light * 265;
      if (vent.visible) {
        vent.scale.setScalar(2.7 * fit);
        const hasCursor = ray?.intersectPlane(crystalPlane, hit);
        const x = hasCursor ? clamp(hit.x * .20, -1, 1) : .55 * Math.sin(elapsed * .38);
        const lift = hasCursor ? clamp((hit.y + 77) * .22, -1.3, 1.3) : .7 * Math.cos(elapsed * .52);
        cyanTarget.set(.55 - 6.3 * fit + x, -74.5 + lift, -6.15);
        violetTarget.set(.55 + 6.55 * fit + x, -76.15 + lift, -6.65);
        const ease = 1 - Math.exp(-seconds * 5);
        cyanRim.position.lerp(cyanTarget, ease);
        violetRim.position.lerp(violetTarget, ease);
      }
    }
  }

  return { ready, update };
}
