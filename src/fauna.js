import * as THREE from 'three';

const { clamp, smoothstep } = THREE.MathUtils;

const fishVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vFishNormal, vFishEye, vFishColor, vFishLocal;
  void main() {
    vec3 p = position;
    float lengthwise = clamp((p.x + 5.5) / 12.15, 0.0, 1.0);
    float wave = p.x * 1.05 - uTime * 2.38;
    float tail = pow(lengthwise, 1.25);
    p.z += sin(wave) * tail * 1.11;
    p.y += sin(wave * .76 + .6) * (.11 + tail * .38);
    vec3 n = normal;
    n.x -= n.z * cos(wave) * tail * 1.16 + n.y * cos(wave * .76 + .6) * tail * .33;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    vFishNormal = normalize(normalMatrix * n);
    vFishEye = -view.xyz;
    vFishLocal = position;
    vFishColor = vec3(1.0);
    #if defined(USE_COLOR) || defined(USE_COLOR_ALPHA)
      vFishColor = color.rgb;
    #endif
    gl_Position = projectionMatrix * view;
  }
`;

const fishFragment = /* glsl */ `
  uniform float uTime, uFishFade, uFishPart;
  uniform vec3 uFishTint;
  varying vec3 vFishNormal, vFishEye, vFishColor, vFishLocal;
  void main() {
    vec3 n = normalize(vFishNormal);
    vec3 eye = normalize(vFishEye);
    vec3 key = normalize(vec3(-.54,.73,.46));
    vec3 fill = normalize(vec3(.68,.18,.61));
    float keyLight = max(dot(n,key),0.0);
    float fillLight = max(dot(n,fill),0.0);
    float rim = pow(1.0-abs(dot(n,eye)),2.6);
    float glint = pow(max(dot(n,normalize(key+eye)),0.0),22.0);
    vec3 rgb = vFishColor * uFishTint;
    float alpha = 1.0;
    if (uFishPart < .5) {
      float scaleCells = .5 + .5 * sin(vFishLocal.x * 76.0 + cos(vFishLocal.y * 53.0) * 1.9);
      rgb *= (.19 + .53*keyLight + .31*fillLight) * (.86 + .20 * scaleCells);
      rgb += vec3(.23,.36,.46) * glint * (.39+.11*scaleCells);
      rgb += mix(vec3(.45,.18,.69), vec3(.08,.65,.84), keyLight) * rim * .43;
    } else if (uFishPart < 1.5) {
      float foil = .5 + .5*sin(vFishLocal.x * 16.0 - vFishLocal.y * 8.0);
      rgb = mix(vec3(.34,.052,.09),vec3(.92,.27,.19),clamp(.55*keyLight+.48*rim+.13*foil,0.0,1.0));
      alpha = .54 + .35 * rim;
    } else if (uFishPart < 2.5) {
      rgb *= .66 + .53 * keyLight;
      rgb += vec3(.48,.097,.082) * (.36 + glint);
    } else if (uFishPart < 3.5) {
      float drive = .53 + .47*sin(vFishLocal.x * 1.55 - uTime * 2.64);
      rgb = vec3(.13,.92,1.34) * (.63 + 1.1 * drive);
    } else {
      rgb *= .69 + .41 * fillLight;
      rgb += vec3(.17,.24,.29)*glint;
    }
    if (uFishPart > .5 && uFishPart < 1.5) {
      gl_FragColor = vec4(rgb, alpha * uFishFade);
    } else {
      float grain = fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(.06711056,.00583715))));
      if (grain >= uFishFade) discard;
      gl_FragColor = vec4(rgb, 1.0);
    }
  }
`;

const rayVertex = /* glsl */ `
  uniform float uTime;
  attribute vec2 aRayPose;
  varying vec3 vRayNormal, vRayEye, vRayColor;
  varying float vRayVisibility;
  void main() {
    vec3 p = position;
    float tip = clamp(abs(p.x) / 4.28,0.0,1.0);
    float phase = uTime * 1.33 + aRayPose.y - tip * 1.58 - p.z * .22;
    p.y += tip * tip * (.94*sin(phase) + .28*cos(phase*1.1));
    p.z += tip * tip * .23*cos(phase);
    vec3 n = normal;
    n.x -= .48 * sign(p.x) * tip * sin(phase) * n.y;
    mat4 local = modelViewMatrix * instanceMatrix;
    vec4 view = local * vec4(p,1.0);
    vRayNormal = normalize(mat3(local) * n);
    vRayEye = -view.xyz;
    vRayColor = color.rgb;
    vRayVisibility = aRayPose.x;
    gl_Position = projectionMatrix * view;
  }
`;

const rayFragment = /* glsl */ `
  varying vec3 vRayNormal, vRayEye, vRayColor;
  varying float vRayVisibility;
  void main() {
    vec3 n = normalize(vRayNormal);
    vec3 eye = normalize(vRayEye);
    float rim = pow(1.0-abs(dot(n,eye)),2.1);
    float top = max(0.0,dot(n, normalize(vec3(-.45,.74,.45))));
    float haze = exp(-pow(length(vRayEye)*.016, 2.0));
    vec3 rgb = vRayColor * (.15 + .43 * top);
    rgb += mix(vec3(.17,.24,.67),vec3(.07,.63,.81),top) * rim * .65;
    gl_FragColor = vec4(rgb, vRayVisibility * haze * (.44 + .38 * rim));
  }
`;

const rayPaths = [
  { depth: 400/3900, phase: .36, scale: 1.36, direction: 1, offset: 2.6 },
  { depth: 1500/3900, phase: -.32, scale: 1.53, direction: -1, offset: 5.5 },
  { depth: 3100/3900, phase: .51, scale: 1.42, direction: 1, offset: 6 },
  { depth: 3100/3900, phase: -.48, scale: 1.11, direction: -1, offset: -.5 },
];

const fishParts = new Map([
  ['Pearlescent scales', 0], ['Copper fin membrane', 1], ['Copper fin rays', 2], ['Lateral photophores', 3],
]);

export function createFauna(scene, loadModel, time) {
  const fishFade = { value: 0 };
  const rayPoses = new THREE.InstancedBufferAttribute(new Float32Array(rayPaths.length * 2), 2);
  rayPoses.setUsage(THREE.DynamicDrawUsage);
  const transform = new THREE.Object3D();
  let fish;
  let rays;

  const ready = Promise.all([
    loadModel('oarfish.glb').then(({ scene: model }) => {
      fish = model;
      fish.visible = false;
      model.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const part = fishParts.get(mesh.material.name) ?? 4;
        const tint = mesh.material.color;
        mesh.material.dispose();
        mesh.material = new THREE.ShaderMaterial({
          uniforms: { uTime: time, uFishFade: fishFade, uFishPart: { value: part }, uFishTint: { value: tint } },
          vertexShader: fishVertex, fragmentShader: fishFragment,
          vertexColors: mesh.geometry.hasAttribute('color'),
          transparent: part === 1, depthWrite: part !== 1,
          side: part === 1 ? THREE.DoubleSide : THREE.FrontSide,
        });
        mesh.frustumCulled = false;
      });
      scene.add(fish);
    }),
    loadModel('gliding-manta.glb').then(({ scene: model }) => {
      const ray = model.getObjectByProperty('isMesh', true);
      ray.material.dispose();
      ray.geometry.setAttribute('aRayPose', rayPoses);
      const material = new THREE.ShaderMaterial({
        uniforms: { uTime: time }, vertexShader: rayVertex, fragmentShader: rayFragment,
        vertexColors: true, transparent: true, depthWrite: false,
      });
      rays = new THREE.InstancedMesh(ray.geometry, material, rayPaths.length);
      rays.name = 'Four gliding mantas';
      rays.frustumCulled = false;
      rays.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      scene.add(rays);
    }),
  ]);

  function update(camera, { elapsed, progress }, pose) {
    if (fish) {
      fish.visible = pose.fish > .002;
      fishFade.value = pose.fish;
      if (fish.visible) {
        const fit = clamp(camera.aspect / 1.55, .31, 1);
        const swim = elapsed * .41;
        fish.scale.setScalar(fit * 2.03);
        fish.position.set(fit * fit * (1.1 + 3.9 * Math.sin(swim)), pose.fishY + .5 * Math.sin(swim * 1.4), -2.8 + 1.8 * Math.cos(swim));
        fish.rotation.set(.12 + .09*Math.cos(swim), -.14 + .26 * Math.sin(swim + .8), -.09 + .12 * Math.cos(swim));
      }
    }
    if (rays) {
      let active = false;
      for (const [index, { depth, phase, scale, direction, offset }] of rayPaths.entries()) {
        const opacity = 1 - smoothstep(Math.abs(progress - depth), .052, .235);
        const t = elapsed * (.138 + index*.011) * direction + phase;
        const x = Math.sin(t) * (18 + index*1.5);
        const y = -120 * depth + offset + 2.45 * Math.sin(t * 1.27 + phase);
        transform.position.set(x, y, -28 - index*1.85 + 10 * Math.cos(t));
        transform.scale.setScalar(scale);
        transform.rotation.set(-.14 + .10 * Math.sin(t), Math.atan2(direction * 19 * Math.cos(t), -direction * 10 * Math.sin(t)),
          .14 * Math.sin(t + phase), 'YXZ');
        transform.updateMatrix();
        rays.setMatrixAt(index, transform.matrix);
        rayPoses.setXY(index, opacity, phase * 4.7);
        active ||= opacity > .008;
      }
      rays.visible = active;
      rays.instanceMatrix.needsUpdate = true;
      rayPoses.needsUpdate = true;
    }
  }

  return { ready, update };
}
