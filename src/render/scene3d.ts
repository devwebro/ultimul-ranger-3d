import * as THREE from 'three';
import { hash2 } from '../core/rng';
import type { Game, TimeOfDay } from '../game/game';
import { eyeHeight } from '../game/phys';
import type { Ally, Enemy, GEvent, Pickup, Prop, Vehicle } from '../game/types';
import { VEH } from '../game/vehicles';
import type { World } from '../world/gen';
import { M } from '../world/terrain';
import { Fx, v3 } from './fx3d';
import { Post } from './post';
import { windUniform } from './geo';
import { charModel, pickupModel, propModel, vehicleModel, type CharModel, type PropModel, type VehModel } from './models';
import * as TX from './tex';
import { ViewModel } from './viewmodel';
import { QUALITY, World3D, type Quality } from './world3d';

interface TodDef {
  zenith: number;
  horizon: number;
  fog: number;
  near: number;
  far: number;
  sun: number;
  sunI: number;
  el: number;
  az: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  exposure: number;
  night: number;
}

const TODS: Record<TimeOfDay, TodDef> = {
  day: { zenith: 0x4f86b8, horizon: 0xc9dcd8, fog: 0xb4c9c6, near: 30, far: 250, sun: 0xfff0d6, sunI: 2.7, el: 0.95, az: 0.7, hemiSky: 0xc4d8e4, hemiGround: 0x5e6a44, hemiI: 1.35, exposure: 1.0, night: 0 },
  dusk: { zenith: 0x2e3a6a, horizon: 0xf0884a, fog: 0xa67460, near: 20, far: 185, sun: 0xffa060, sunI: 1.8, el: 0.16, az: 2.6, hemiSky: 0xa898c0, hemiGround: 0x5a4a38, hemiI: 1.55, exposure: 1.15, night: 0.35 },
  night: { zenith: 0x050a18, horizon: 0x1a2a44, fog: 0x15233a, near: 6, far: 105, sun: 0x9ab4ee, sunI: 0.9, el: 0.85, az: -0.8, hemiSky: 0x8098d0, hemiGround: 0x2a3434, hemiI: 1.25, exposure: 1.3, night: 1 },
  dawn: { zenith: 0x56739f, horizon: 0xf0b090, fog: 0xbca092, near: 14, far: 170, sun: 0xffc7a0, sunI: 1.5, el: 0.2, az: -2.2, hemiSky: 0xc0b8d4, hemiGround: 0x5a5440, hemiI: 1.45, exposure: 1.1, night: 0.25 },
};

const W = (x: number, y: number, z: number) => new THREE.Vector3(x / M, z / M, y / M);

export interface CamState {
  yaw: number;
  pitch: number;
  /** cameră din spate în vehicule */
  chase: boolean;
}

export class Renderer3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  world3d: World3D;
  fx = new Fx();
  vm = new ViewModel();
  q: Quality;
  private sun: THREE.DirectionalLight;
  private hemi: THREE.HemisphereLight;
  private sky: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private stars: THREE.Points;
  private spots: THREE.SpotLight[] = [];
  private points: THREE.PointLight[] = [];
  private dyn = new THREE.Group();
  private enemies = new Map<number, CharModel>();
  private allies = new Map<number, CharModel>();
  private vehicles = new Map<number, VehModel>();
  private props = new Map<number, PropModel>();
  private pickups = new Map<number, THREE.Object3D>();
  private nades: THREE.Mesh[] = [];
  private charges: THREE.Mesh[] = [];
  private beamTex = TX.beamTexture();
  private ring: THREE.Texture = TX.ringTexture();
  private ringGeo = new THREE.PlaneGeometry(1.4, 1.4).rotateX(-Math.PI / 2);
  private pickupCache = new Map<string, THREE.Object3D>();
  game: Game | null = null;
  tod: TodDef = TODS.day;
  todName: TimeOfDay = 'day';
  w = 1;
  h = 1;
  fov = 75;
  eyeH = 1.62;
  private deathT = 0;
  fps = 0;
  private fpsAcc = 0;
  private fpsN = 0;
  drawCalls = 0;
  tris = 0;
  post: Post | null = null;
  qualityName: keyof typeof QUALITY;
  private hurt = 0;

  constructor(canvas: HTMLCanvasElement, public world: World, quality: keyof typeof QUALITY) {
    this.q = QUALITY[quality];
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixel));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera = new THREE.PerspectiveCamera(75, 1, 0.08, 1400);
    this.camera.rotation.order = 'YXZ';
    this.scene.fog = new THREE.Fog(0xb4c9c6, 30, 250);
    // lumini
    this.hemi = new THREE.HemisphereLight(0xc4d8e4, 0x4e5a34, 1.1);
    this.sun = new THREE.DirectionalLight(0xfff0d6, 2.6);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.q.shadows, this.q.shadows);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -42;
    sc.right = sc.top = 42;
    sc.near = 1;
    sc.far = 320;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.06;
    this.scene.add(this.hemi, this.sun, this.sun.target);
    const nSpot = quality === 'low' ? 1 : 3, nPoint = quality === 'low' ? 2 : 4;
    for (let i = 0; i < nSpot; i++) {
      const s = new THREE.SpotLight(0xfff0c8, 0, 34, 0.42, 0.55, 1.2);
      this.scene.add(s, s.target);
      this.spots.push(s);
    }
    for (let i = 0; i < nPoint; i++) {
      const l = new THREE.PointLight(0xffc880, 0, 22, 1.4);
      this.scene.add(l);
      this.points.push(l);
    }
    // cerul
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZen: { value: new THREE.Color() },
        uHor: { value: new THREE.Color() },
        uSun: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() },
        uNight: { value: 0 },
        uTime: { value: 0 },
        uCloud: { value: 0.5 },
        uCloudCol: { value: new THREE.Color(1, 1, 1) },
      },
      vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }`,
      fragmentShader: `
        uniform vec3 uZen, uHor, uSun, uSunCol, uCloudCol; uniform float uNight, uTime, uCloud; varying vec3 vD;
        float hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }
        float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += vn(p) * a; p *= 2.07; a *= 0.5; } return s; }
        void main(){
          vec3 d = normalize(vD);
          float h = clamp(d.y, -0.2, 1.0);
          vec3 c = mix(uHor, uZen, pow(max(h, 0.0), 0.55));
          float s = max(dot(d, normalize(uSun)), 0.0);
          c += uSunCol * (pow(s, 900.0) * (uNight > 0.5 ? 0.6 : 3.0) + pow(s, 12.0) * 0.25 * (1.0 - uNight * 0.7) + pow(s, 3.0) * 0.12 * (1.0 - uNight));
          // nori: zgomot proiectat pe un plan înalt, mișcat de vânt
          if (d.y > 0.0) {
            vec2 cp = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.012, uTime * 0.004);
            float n = fbm(cp);
            float cov = smoothstep(1.0 - uCloud, 1.15 - uCloud * 0.5, n);
            float shade = fbm(cp + vec2(0.35, 0.2));
            vec3 cc = mix(uCloudCol, uCloudCol * 0.55, smoothstep(0.35, 0.75, shade));
            cc += uSunCol * pow(s, 6.0) * 0.6 * (1.0 - uNight);
            float fade = smoothstep(0.0, 0.18, d.y);
            c = mix(c, cc, cov * fade * 0.92);
          }
          if (d.y < 0.0) c = mix(c, uHor * 0.6, clamp(-d.y * 4.0, 0.0, 1.0));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1000, 24, 12), this.skyMat);
    this.sky.renderOrder = -1;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
    const sp = new Float32Array(1500 * 3);
    for (let i = 0; i < 1500; i++) {
      const a = hash2(i, 1, 900) * Math.PI * 2, e = Math.asin(hash2(i, 2, 900) * 0.95 + 0.05);
      sp.set([Math.cos(a) * Math.cos(e) * 900, Math.sin(e) * 900, Math.sin(a) * Math.cos(e) * 900], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85 }));
    this.stars.frustumCulled = false;
    this.scene.add(this.stars);
    this.world3d = new World3D(world, this.q);
    this.scene.add(this.world3d.group, this.dyn, this.fx.group);
    for (let i = 0; i < 6; i++) {
      const n = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), new THREE.MeshLambertMaterial({ color: 0x3d4a2a }));
      n.visible = false;
      n.castShadow = true;
      this.dyn.add(n);
      this.nades.push(n);
    }
    for (let i = 0; i < 4; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.2), new THREE.MeshLambertMaterial({ color: 0x8a7a50, emissive: 0x000000 }));
      c.visible = false;
      this.dyn.add(c);
      this.charges.push(c);
    }
    this.qualityName = quality;
    this.renderer.info.autoReset = false;
    this.makePost();
    this.resize();
  }

  private makePost() {
    if (this.post) {
      this.post.composer.dispose();
      this.post = null;
    }
    if (this.q.post) this.post = new Post(this.renderer, this.scene, this.camera, this.vm.scene, this.vm.camera, this.q.msaa);
  }

  resize() {
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.renderer.setSize(this.w, this.h, false);
    this.camera.aspect = this.w / this.h;
    this.camera.updateProjectionMatrix();
    this.vm.resize(this.w / this.h);
    this.post?.setSize(this.w, this.h, Math.min(window.devicePixelRatio || 1, this.q.pixel));
    this.fx.setScale(this.h * Math.min(window.devicePixelRatio || 1, this.q.pixel), this.camera.fov);
  }

  setQuality(name: keyof typeof QUALITY) {
    this.q = QUALITY[name];
    this.world3d.q = this.q;
    this.qualityName = name;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.q.pixel));
    this.makePost();
    this.resize();
  }

  // ---------- momentul zilei ----------

  setTod(tod: TimeOfDay, rain: boolean) {
    this.todName = tod;
    const d = { ...TODS[tod] };
    if (rain) {
      d.near *= 0.6;
      d.far *= 0.62;
      d.sunI *= 0.6;
      d.fog = new THREE.Color(d.fog).multiplyScalar(tod === 'night' ? 1 : 0.75).getHex();
      d.horizon = new THREE.Color(d.horizon).lerp(new THREE.Color(0x203038), 0.5).getHex();
    }
    this.tod = d;
    const fog = this.scene.fog as THREE.Fog;
    fog.color.setHex(d.fog);
    fog.near = d.near;
    fog.far = d.far;
    this.renderer.setClearColor(d.fog);
    this.renderer.toneMappingExposure = d.exposure;
    this.sun.color.setHex(d.sun);
    this.sun.intensity = d.sunI;
    this.hemi.color.setHex(d.hemiSky);
    this.hemi.groundColor.setHex(d.hemiGround);
    this.hemi.intensity = d.hemiI;
    const sd = new THREE.Vector3(Math.cos(d.az) * Math.cos(d.el), Math.sin(d.el), Math.sin(d.az) * Math.cos(d.el));
    this.skyMat.uniforms.uZen.value.setHex(d.zenith);
    this.skyMat.uniforms.uHor.value.setHex(d.horizon);
    this.skyMat.uniforms.uSun.value.copy(sd);
    this.skyMat.uniforms.uSunCol.value.setHex(d.sun);
    this.skyMat.uniforms.uNight.value = d.night;
    const cloudCol: Record<TimeOfDay, number> = { day: 0xf4f6f6, dusk: 0xe8a07a, night: 0x2a3448, dawn: 0xf0c0b0 };
    this.skyMat.uniforms.uCloudCol.value.setHex(cloudCol[tod]);
    if (rain) this.skyMat.uniforms.uCloudCol.value.multiplyScalar(0.55);
    this.skyMat.uniforms.uCloud.value = rain ? 0.95 : tod === 'day' ? 0.45 : 0.55;
    this.stars.visible = tod === 'night' && !rain;
    const wm = this.world3d.waterMat.uniforms;
    wm.uSunDir.value.copy(sd);
    wm.uSunCol.value.setHex(d.sun).multiplyScalar(d.sunI / 2.7);
    wm.uSky.value.setHex(d.horizon).lerp(new THREE.Color(d.zenith), 0.3);
    wm.uDeep.value.setHex(0x0d3c44).multiplyScalar(0.25 + 0.75 * (1 - d.night * 0.8));
    wm.uShallow.value.setHex(0x3c8f86).multiplyScalar(0.25 + 0.75 * (1 - d.night * 0.8));
    this.vm.setLight(new THREE.Color(d.hemiSky), new THREE.Color(d.hemiGround), d.hemiI * 1.1, new THREE.Color(d.sun), d.sunI * 0.7);
    this.fx.setRain(rain, this.scene);
    if (this.post) {
      const u = this.post.grade.uniforms;
      const tint: Record<TimeOfDay, [number, number, number]> = { day: [1.02, 1.0, 0.96], dusk: [1.06, 0.97, 0.9], night: [0.9, 0.97, 1.1], dawn: [1.04, 0.98, 0.96] };
      (u.uTint.value as THREE.Vector3).set(...tint[tod]);
      u.uSat.value = rain ? 0.92 : tod === 'night' ? 0.95 : 1.1;
      u.uVig.value = tod === 'night' ? 0.45 : 0.32;
      this.post.bloom.strength = tod === 'night' ? 0.55 : tod === 'day' ? 0.3 : 0.45;
    }
  }

  // ---------- jocul ----------

  setGame(g: Game) {
    this.game = g;
    for (const m of this.enemies.values()) this.dyn.remove(m.root);
    for (const m of this.allies.values()) this.dyn.remove(m.root);
    for (const m of this.vehicles.values()) this.dyn.remove(m.root);
    for (const m of this.props.values()) this.dyn.remove(m.root);
    for (const m of this.pickups.values()) this.dyn.remove(m);
    this.enemies.clear();
    this.allies.clear();
    this.vehicles.clear();
    this.props.clear();
    this.pickups.clear();
    this.fx.clear();
    for (const q of g.props) {
      const pm = propModel(q.kind, q.tag);
      pm.root.position.copy(W(q.x, q.y, q.z));
      pm.root.rotation.y = -q.angle;
      pm.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = q.kind !== 'lamp' && q.kind !== 'siren';
          o.receiveShadow = true;
        }
      });
      this.dyn.add(pm.root);
      this.props.set(q.id, pm);
    }
    this.setTod(g.tod, g.rain);
    this.deathT = 0;
    this.eyeH = eyeHeight(g.player) / M;
  }

  private enemyModel(e: Enemy): CharModel {
    let m = this.enemies.get(e.id);
    if (!m) {
      m = charModel(e.kind, e.kind === 'dog' ? null : e.weapon, this.beamTex);
      m.root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh && !((o as THREE.Mesh).material instanceof THREE.MeshBasicMaterial)) o.castShadow = true;
      });
      this.dyn.add(m.root);
      this.enemies.set(e.id, m);
    }
    return m;
  }

  private animChar(m: CharModel, walk: number, moving: number, aiming: boolean, dt: number) {
    const amp = Math.min(1, moving);
    if (m.dog && m.legs) {
      const s = Math.sin(walk * 1.3);
      m.legs[0].rotation.z = s * 0.7 * amp;
      m.legs[3].rotation.z = s * 0.7 * amp;
      m.legs[1].rotation.z = -s * 0.7 * amp;
      m.legs[2].rotation.z = -s * 0.7 * amp;
      if (m.tail) m.tail.rotation.x = Math.sin(walk * 3 + performance.now() / 200) * 0.4;
      return;
    }
    const s = Math.sin(walk);
    m.legL.rotation.z = s * 0.65 * amp;
    m.legR.rotation.z = -s * 0.65 * amp;
    const k = Math.min(1, dt * 10);
    if (aiming) {
      m.armR.rotation.z += (1.45 - m.armR.rotation.z) * k;
      m.armR.rotation.x += (-0.25 - m.armR.rotation.x) * k;
      m.armL.rotation.z += (1.5 - m.armL.rotation.z) * k;
      m.armL.rotation.x += (0.55 - m.armL.rotation.x) * k;
      if (m.gun) m.gun.rotation.z += (0 - m.gun.rotation.z) * k;
    } else {
      m.armR.rotation.z += (0.75 + s * 0.1 * amp - m.armR.rotation.z) * k;
      m.armR.rotation.x += (-0.2 - m.armR.rotation.x) * k;
      m.armL.rotation.z += (0.95 - s * 0.1 * amp - m.armL.rotation.z) * k;
      m.armL.rotation.x += (0.5 - m.armL.rotation.x) * k;
      if (m.gun) m.gun.rotation.z += (-0.55 - m.gun.rotation.z) * k;
    }
    if (!m.gun) {
      m.armR.rotation.z = -s * 0.5 * amp;
      m.armL.rotation.z = s * 0.5 * amp;
      m.armR.rotation.x = m.armL.rotation.x = 0;
    }
    m.body.position.y = Math.abs(Math.cos(walk)) * 0.04 * amp;
  }

  private syncEnemies(g: Game, dt: number, cam: THREE.Vector3) {
    const seen = new Set<number>();
    const night = this.tod.night > 0.9;
    const lampCands: { m: CharModel; d: number }[] = [];
    for (const e of g.enemies) {
      seen.add(e.id);
      const m = this.enemyModel(e);
      const pos = W(e.x, e.y, e.z);
      const d = pos.distanceTo(cam);
      const far = this.tod.far + 15;
      m.root.visible = d < far;
      if (!m.root.visible) continue;
      if (e.vehicle) {
        const vm = this.vehicles.get(e.vehicle.id);
        if (e.vehicle.kind === 'truck' && e.seat === 'driver') m.root.visible = false;
        if (vm) {
          vm.root.updateMatrixWorld();
          const seat = e.seat === 'gunner' && vm.turret ? vm.turret.position.clone().add(new THREE.Vector3(-0.5, -1.75, 0)) : vm.seat.clone().add(new THREE.Vector3(0, -1.2, 0));
          pos.copy(seat.applyMatrix4(vm.root.matrixWorld));
        }
      }
      m.root.position.copy(pos);
      if (e.dead) {
        const k = Math.min(1, e.deadT / 0.45);
        m.root.rotation.y = -e.angle + Math.PI;
        m.root.rotation.z = (Math.PI / 2) * (k * k);
        m.root.position.y = pos.y + (m.dog ? 0.0 : 0.12) * k;
        if (m.beam) m.beam.visible = false;
        if (m.gun) m.gun.visible = false;
        continue;
      }
      m.root.rotation.y = -e.angle;
      m.root.rotation.z = 0;
      if (m.gun) m.gun.visible = true;
      const aiming = e.state === 'combat' || e.state === 'search' || e.state === 'alarm' || e.state === 'suspicious';
      this.animChar(m, e.walk, e.moving, aiming, dt);
      if (m.beam) {
        const on = night && d < 110;
        m.beam.visible = on;
        const bulb = m.gun?.getObjectByName('bulb');
        if (bulb) bulb.visible = on;
        if (on) lampCands.push({ m, d });
      }
    }
    for (const [id, m] of this.enemies) {
      if (!seen.has(id)) {
        this.dyn.remove(m.root);
        this.enemies.delete(id);
      }
    }
    // lanternele adevărate: cele mai apropiate
    lampCands.sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i];
      const c = lampCands[i];
      if (!c || !c.m.lamp) {
        s.intensity = 0;
        continue;
      }
      c.m.root.updateMatrixWorld(true);
      c.m.lamp.getWorldPosition(s.position);
      const dir = new THREE.Vector3(1, 0, 0).transformDirection(c.m.lamp.matrixWorld);
      s.target.position.copy(s.position).addScaledVector(dir, 10);
      s.intensity = 38;
    }
  }

  private syncAllies(g: Game, dt: number) {
    const seen = new Set<number>();
    for (const a of g.allies) {
      seen.add(a.id);
      let m = this.allies.get(a.id);
      if (!m) {
        m = charModel('ally', null);
        m.root.traverse((o) => (o.castShadow = true));
        this.dyn.add(m.root);
        this.allies.set(a.id, m);
      }
      this.poseAlly(m, a, dt);
    }
    for (const [id, m] of this.allies) {
      if (!seen.has(id)) {
        this.dyn.remove(m.root);
        this.allies.delete(id);
      }
    }
  }

  private poseAlly(m: CharModel, a: Ally, dt: number) {
    m.root.visible = !a.riding;
    m.root.position.copy(W(a.x, a.y, a.z));
    if (a.state === 'dead') {
      m.root.rotation.y = -a.angle;
      m.root.rotation.z = Math.min(Math.PI / 2, m.root.rotation.z + dt * 4);
      return;
    }
    m.root.rotation.y = -a.angle;
    m.root.rotation.z = 0;
    if (a.state === 'captive') {
      m.legL.rotation.z = m.legR.rotation.z = 0;
      m.armL.rotation.set(0.3, 0, -0.45);
      m.armR.rotation.set(-0.3, 0, -0.45);
      m.body.position.y = -0.5;
      m.legL.rotation.z = 1.4;
      m.legR.rotation.z = 1.4;
      return;
    }
    m.body.position.y = 0;
    this.animChar(m, a.walk, a.moving, false, dt);
  }

  private syncVehicles(g: Game, t: number) {
    const hf = this.world.hf;
    const seen = new Set<number>();
    for (const v of g.vehicles) {
      seen.add(v.id);
      let m = this.vehicles.get(v.id);
      if (!m) {
        m = vehicleModel(v.kind, v.tag === 'convoy');
        m.root.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = true;
        });
        this.dyn.add(m.root);
        this.vehicles.set(v.id, m);
      }
      this.poseVehicle(m, v, hf, t);
    }
    for (const [id, m] of this.vehicles) {
      if (!seen.has(id)) {
        this.dyn.remove(m.root);
        this.vehicles.delete(id);
      }
    }
  }

  private poseVehicle(m: VehModel, v: Vehicle, hf: World['hf'], t: number) {
    const d = VEH[v.kind];
    m.root.position.copy(W(v.x, v.y, v.z));
    m.root.rotation.order = 'YZX';
    m.root.rotation.y = -v.angle;
    if (v.kind === 'boat') {
      m.root.position.y += Math.sin(t * 2 + v.id) * 0.05;
      m.root.rotation.z = Math.sin(t * 1.3 + v.id) * 0.03 + Math.min(0.12, Math.abs(v.speed) / 3000);
      m.root.rotation.x = Math.sin(t * 1.7 + v.id) * 0.03;
    } else {
      const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
      const hl = (d.len / 2) * 0.8, hw = (d.wid / 2) * 0.9;
      const hF = hf.ground(v.x + ca * hl, v.y + sa * hl), hB = hf.ground(v.x - ca * hl, v.y - sa * hl);
      const hR = hf.ground(v.x - sa * hw, v.y + ca * hw), hL = hf.ground(v.x + sa * hw, v.y - ca * hw);
      m.root.rotation.z = Math.atan2(hF - hB, d.len * 0.8);
      m.root.rotation.x = -Math.atan2(hR - hL, d.wid * 0.9);
      m.root.position.y = Math.max(hF, hB, hR, hL, v.z) / M * 0.5 + (hF + hB + hR + hL) / 4 / M * 0.5;
    }
    for (const w of m.wheels) w.rotation.z = -v.wheel / 1.3;
    if (m.turret && m.turretPitch) {
      m.turret.rotation.y = -(v.turretAngle - v.angle);
      m.turretPitch.rotation.z = v.turretPitch;
    }
    for (const o of m.live) o.visible = !v.dead;
    m.wreck.visible = v.dead;
    if (v.dead && v.burnT > -35 && Math.random() < 0.5) this.fx.fire(m.root.position.clone().setY(m.root.position.y + 1), v.kind === 'truck' ? 1.6 : 1.1);
    else if (!v.dead && v.hp < d.hp * 0.35 && Math.random() < 0.15) this.fx.fire(m.root.position.clone().setY(m.root.position.y + 1.2), 0.4);
  }

  private syncProps(g: Game, t: number) {
    const lit = this.tod.night > 0.2;
    const lightCands: { p: THREE.Vector3; d: number; i: number; c: number }[] = [];
    const cam = this.camera.position;
    for (const q of g.props) {
      const m = this.props.get(q.id);
      if (!m) continue;
      const d = m.root.position.distanceTo(cam);
      m.root.visible = d < this.tod.far + 40 || q.kind === 'antenna';
      if (!m.root.visible) continue;
      m.live.visible = q.alive || (!m.wreck && q.kind !== 'cage');
      if (m.wreck) m.wreck.visible = !q.alive;
      if (m.bulb) {
        m.bulb.visible = q.alive && q.powered;
        (m.bulb.material as THREE.MeshBasicMaterial).color.setHex(lit ? 0xffe8b0 : 0x8a8470).multiplyScalar(lit ? 4 : 1);
        if (lit && q.alive && q.powered) lightCands.push({ p: m.root.position.clone().add(new THREE.Vector3(0.7, 4, 0)), d, i: 11, c: 0xffd08a });
      }
      if (m.rotor) m.rotor.rotation.y += 0.002;
      if (m.flame) {
        m.flame.scale.set(1 + Math.sin(t * 17 + q.id) * 0.12, 1 + Math.sin(t * 23) * 0.2, 1 + Math.cos(t * 19) * 0.12);
        if (lit) lightCands.push({ p: m.root.position.clone().add(new THREE.Vector3(0, 0.8, 0)), d, i: 22 + Math.sin(t * 20) * 4, c: 0xff9a40 });
        if (Math.random() < 0.3) this.fx.fire(m.root.position.clone().setY(m.root.position.y + 0.3), 0.35);
      }
      if (q.kind === 'fueltank' && !q.alive && g.time - q.hitT < 40) {
        if (Math.random() < 0.7) this.fx.fire(m.root.position.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0.6, (Math.random() - 0.5) * 3)), 2.2);
        lightCands.push({ p: m.root.position.clone().add(new THREE.Vector3(0, 3, 0)), d, i: 60, c: 0xff7a30 });
      }
    }
    lightCands.sort((a, b) => a.d - b.d);
    for (let i = 0; i < this.points.length; i++) {
      const l = this.points[i];
      const c = lightCands[i];
      if (!c || c.d > 90) {
        l.intensity = 0;
        continue;
      }
      l.position.copy(c.p);
      l.color.setHex(c.c);
      l.intensity = c.i;
    }
    // încărcăturile puse
    let ci = 0;
    for (const c of g.charges) {
      if (c.t <= -1 || ci >= this.charges.length) continue;
      const mesh = this.charges[ci++];
      mesh.visible = true;
      mesh.position.copy(W(c.x, c.y, c.z));
      const mat = mesh.material as THREE.MeshLambertMaterial;
      mat.emissive.setHex(c.armed && Math.sin(t * (c.t < 5 ? 20 : 8)) > 0 ? 0xff2010 : 0x000000);
    }
    for (; ci < this.charges.length; ci++) this.charges[ci].visible = false;
  }

  private syncPickups(g: Game, t: number) {
    const seen = new Set<number>();
    for (const pk of g.pickups) {
      seen.add(pk.id);
      let o = this.pickups.get(pk.id);
      if (!o) {
        o = this.makePickup(pk);
        this.dyn.add(o);
        this.pickups.set(pk.id, o);
      }
      const base = W(pk.x, pk.y, pk.z);
      o.position.copy(base);
      if (pk.kind === 'item') {
        o.children[0].position.y = 0.15 + Math.sin(t * 2 + pk.id) * 0.06;
        o.children[0].rotation.y = t * 0.8;
      }
      o.visible = base.distanceTo(this.camera.position) < 80;
    }
    for (const [id, o] of this.pickups) {
      if (!seen.has(id)) {
        this.dyn.remove(o);
        this.pickups.delete(id);
      }
    }
  }

  private makePickup(pk: Pickup): THREE.Object3D {
    const key = pk.kind + ':' + (pk.weapon ?? '') + ':' + (pk.item ?? '');
    let proto = this.pickupCache.get(key);
    if (!proto) {
      proto = pickupModel(pk.kind, pk.weapon, pk.item);
      proto.traverse((o) => (o.castShadow = true));
      this.pickupCache.set(key, proto);
    }
    const g = new THREE.Group();
    const inner = proto.clone();
    g.add(inner);
    inner.rotation.y = hash2(pk.id, 1, 3) * 6.28;
    if (pk.kind === 'item' || (pk.kind === 'weapon' && !pk.dropped)) {
      const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ map: this.ring, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      ring.position.y = 0.04;
      g.add(ring);
    }
    return g;
  }

  private syncGrenades(g: Game) {
    let i = 0;
    for (const b of g.projectiles) {
      if (b.kind !== 'grenade' || i >= this.nades.length) continue;
      const n = this.nades[i++];
      n.visible = true;
      n.position.copy(W(b.x, b.y, b.z + 1));
    }
    for (; i < this.nades.length; i++) this.nades[i].visible = false;
  }

  /** Efecte pentru evenimente (flacăra armelor inamice, sânge, explozii). */
  onEvent(e: GEvent) {
    const g = this.game;
    if (!g) return;
    this.fx.handle(e, g);
    this.vm.onEvent(e);
    if (e.type === 'shot') {
      if (e.team === 'enemy') {
        const m = this.enemies.get(e.owner);
        const p = new THREE.Vector3();
        if (m?.muzzle && m.root.visible) m.muzzle.getWorldPosition(p);
        else p.copy(W(e.x, e.y, e.z));
        const dir = new THREE.Vector3(Math.cos(e.angle), Math.sin(e.pitch), Math.sin(e.angle)).normalize();
        this.fx.muzzle(p, dir);
        if (p.distanceTo(this.camera.position) < 70) this.fx.flash(p, 6, 0.06);
      } else if (e.weapon === 'mounted') {
        const v = g.player.vehicle;
        const m = v ? this.vehicles.get(v.id) : null;
        const p = new THREE.Vector3();
        if (m?.muzzle) m.muzzle.getWorldPosition(p);
        else p.copy(W(e.x, e.y, e.z));
        this.fx.muzzle(p, new THREE.Vector3(Math.cos(e.angle), Math.sin(e.pitch), Math.sin(e.angle)));
        this.fx.flash(p, 8, 0.05);
      } else if (e.weapon !== 'pistol_s' && e.weapon !== 'bow' && e.weapon !== 'knife') {
        const dir = new THREE.Vector3();
        this.camera.getWorldDirection(dir);
        this.fx.flash(this.camera.position.clone().addScaledVector(dir, 1.2), 7, 0.05);
      }
    }
  }

  // ---------- camera ----------

  /** Poziționează camera: la persoana întâi, în vehicul sau în meniu. */
  updateCamera(g: Game, cs: CamState, dt: number, t: number, demo?: { x: number; y: number }) {
    const cam = this.camera;
    if (demo) {
      const hf = this.world.hf;
      const h = Math.max(hf.terrain(demo.x, demo.y), 0) / M;
      const tgt = new THREE.Vector3(demo.x / M, h + 16, demo.y / M);
      cam.position.lerp(tgt, Math.min(1, dt * 1.5));
      if (cam.position.distanceTo(tgt) > 60) cam.position.copy(tgt);
      cam.rotation.set(-0.22, cs.yaw, 0);
      this.setFov(70);
      return;
    }
    const p = g.player;
    const v = p.vehicle;
    let fov = this.fov;
    if (v) {
      const m = this.vehicles.get(v.id);
      if (m) {
        m.root.updateMatrixWorld(true);
        if (cs.chase) {
          const back = VEH[v.kind].len / M + 5.5;
          const center = W(v.x, v.y, v.z).add(new THREE.Vector3(0, 1.6, 0));
          const dir = new THREE.Vector3(Math.cos(cs.yaw) * Math.cos(cs.pitch), Math.sin(cs.pitch), Math.sin(cs.yaw) * Math.cos(cs.pitch));
          const want = center.clone().addScaledVector(dir, -back).add(new THREE.Vector3(0, 1.8, 0));
          const gh = this.world.hf.surface(want.x * M, want.z * M) / M + 0.8;
          if (want.y < gh) want.y = gh;
          cam.position.lerp(want, Math.min(1, dt * 10));
          cam.lookAt(center.clone().addScaledVector(dir, 6).add(new THREE.Vector3(0, 0.6, 0)));
          cam.rotation.z = 0;
        } else {
          cam.position.copy(m.seat.clone().applyMatrix4(m.root.matrixWorld));
          cam.rotation.set(cs.pitch, -cs.yaw - Math.PI / 2, 0);
        }
      }
      fov = 74;
    } else if (p.dead) {
      this.deathT += dt;
      const k = Math.min(1, this.deathT / 0.8);
      const base = W(p.x, p.y, p.z);
      cam.position.set(base.x, base.y + this.eyeH * (1 - k) + 0.25 * k, base.z);
      cam.rotation.set(cs.pitch * (1 - k) - 0.2 * k, -cs.yaw - Math.PI / 2, 0.9 * k);
    } else {
      const want = eyeHeight(p) / M;
      this.eyeH += (want - this.eyeH) * Math.min(1, dt * 10);
      const base = W(p.x, p.y, p.z);
      const mv = Math.min(1.3, p.moving) * (p.onGround ? 1 : 0) * (1 - p.ads * 0.8);
      const bob = Math.sin(p.walk * 0.5) * 0.035 * mv;
      const sway = Math.cos(p.walk * 0.25) * 0.02 * mv;
      cam.position.set(base.x - Math.sin(cs.yaw) * sway, base.y + this.eyeH + bob, base.z + Math.cos(cs.yaw) * sway);
      const roll = p.hurtT > 0 ? Math.sin(p.hurtT * 30) * 0.02 : 0;
      cam.rotation.set(cs.pitch, -cs.yaw - Math.PI / 2, roll);
      const wid = p.slot === 'main' ? p.main : p.slot === 'side' ? p.side : null;
      const adsFov = wid === 'sniper' ? 17 : wid === 'rpg' ? 55 : 52;
      fov = this.fov + (adsFov - this.fov) * p.ads + (p.sprinting ? 6 : 0);
    }
    if (g.shake > 0) {
      cam.position.x += (Math.random() - 0.5) * g.shake * 0.25;
      cam.position.y += (Math.random() - 0.5) * g.shake * 0.25;
      cam.rotation.z += (Math.random() - 0.5) * g.shake * 0.03;
    }
    void t;
    this.setFov(fov);
  }

  private setFov(f: number) {
    if (Math.abs(this.camera.fov - f) > 0.05) {
      this.camera.fov += (f - this.camera.fov) * 0.35;
      this.camera.updateProjectionMatrix();
      this.fx.setScale(this.h * Math.min(window.devicePixelRatio || 1, this.q.pixel), this.camera.fov);
    }
  }

  /** Proiectează un punct din joc pe ecran (pixeli CSS) sau null dacă e în spate. */
  project(x: number, y: number, z: number): { x: number; y: number } | null {
    const v = W(x, y, z).project(this.camera);
    if (v.z > 1 || v.z < -1) return null;
    return { x: (v.x * 0.5 + 0.5) * this.w, y: (-v.y * 0.5 + 0.5) * this.h };
  }

  // ---------- desenare ----------

  draw(dt: number, t: number, showVm: boolean) {
    const g = this.game;
    const cam = this.camera;
    windUniform.value = t;
    this.world3d.waterMat.uniforms.uTime.value = t;
    this.skyMat.uniforms.uTime.value = t;
    if (g) {
      this.syncVehicles(g, t);
      this.syncEnemies(g, dt, cam.position);
      this.syncAllies(g, dt);
      this.syncProps(g, t);
      this.syncPickups(g, t);
      this.syncGrenades(g);
    }
    this.world3d.update(cam.position.x, cam.position.z, this.tod.far);
    // umbre doar în jurul camerei
    const sd = this.skyMat.uniforms.uSun.value as THREE.Vector3;
    const snap = 2;
    const tx = Math.round(cam.position.x / snap) * snap, tz = Math.round(cam.position.z / snap) * snap;
    const ty = Math.round(cam.position.y);
    this.sun.target.position.set(tx, ty, tz);
    this.sun.position.set(tx + sd.x * 160, ty + sd.y * 160, tz + sd.z * 160);
    this.sky.position.copy(cam.position);
    this.stars.position.copy(cam.position);
    this.fx.update(dt, g, cam);
    if (g && showVm) this.vm.update(g, dt, t);
    const r = this.renderer;
    r.info.reset();
    const vmOn = !!g && showVm && !g.player.vehicle && !g.player.dead;
    if (this.post) {
      const p = g?.player;
      this.hurt += ((p && !p.dead && (p.hurtT > 0 || p.hp < 30) ? 0.25 : 0) - this.hurt) * Math.min(1, dt * 6);
      this.post.grade.uniforms.uHurt.value = this.hurt;
      this.post.render(vmOn, t);
    } else {
      r.autoClear = true;
      r.render(this.scene, cam);
      if (vmOn) {
        r.autoClear = false;
        r.clearDepth();
        r.render(this.vm.scene, this.vm.camera);
        r.autoClear = true;
      }
    }
    this.drawCalls = r.info.render.calls;
    this.tris = r.info.render.triangles;
    this.fpsAcc += dt;
    this.fpsN++;
    if (this.fpsAcc >= 0.5) {
      this.fps = this.fpsN / this.fpsAcc;
      this.fpsAcc = 0;
      this.fpsN = 0;
    }
  }
}

export { v3 };
export type { Prop };
