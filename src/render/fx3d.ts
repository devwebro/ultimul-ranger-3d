import * as THREE from 'three';
import type { Game } from '../game/game';
import type { GEvent } from '../game/types';
import { M } from '../world/terrain';
import * as TX from './tex';

/** Particule, trasoare, pete de sânge și lumini scurte (fulgere de la armă, explozii). */

interface Part {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  max: number;
  size: number;
  grow: number;
  r: number;
  g: number;
  b: number;
  a: number;
  grav: number;
  drag: number;
}

const MAXP = 2600;

class PointPool {
  parts: Part[] = [];
  geo = new THREE.BufferGeometry();
  pos = new Float32Array(MAXP * 3);
  col = new Float32Array(MAXP * 4);
  size = new Float32Array(MAXP);
  points: THREE.Points;
  constructor(additive: boolean, tex: THREE.Texture) {
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTex: { value: tex }, uScale: { value: 600 } },
      vertexShader: `
        attribute float size;
        attribute vec4 color;
        varying vec4 vC;
        uniform float uScale;
        void main() {
          vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform sampler2D uTex;
        varying vec4 vC;
        void main() {
          vec4 t = texture2D(uTex, gl_PointCoord);
          gl_FragColor = vec4(vC.rgb, vC.a * t.a);
          if (gl_FragColor.a < 0.01) discard;
        }`,
    });
    this.points = new THREE.Points(this.geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
  }
  add(p: Part) {
    if (this.parts.length >= MAXP) this.parts.shift();
    this.parts.push(p);
  }
  update(dt: number) {
    const keep: Part[] = [];
    for (const p of this.parts) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vz -= p.grav * dt;
      const k = Math.exp(-p.drag * dt);
      p.vx *= k;
      p.vy *= k;
      p.vz *= k;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      keep.push(p);
    }
    this.parts = keep;
    const n = keep.length;
    for (let i = 0; i < n; i++) {
      const p = keep[i];
      this.pos[i * 3] = p.x;
      this.pos[i * 3 + 1] = p.y;
      this.pos[i * 3 + 2] = p.z;
      const f = Math.min(1, p.life / (p.max * 0.5));
      this.col[i * 4] = p.r;
      this.col[i * 4 + 1] = p.g;
      this.col[i * 4 + 2] = p.b;
      this.col[i * 4 + 3] = p.a * f;
      this.size[i] = p.size;
    }
    this.geo.setDrawRange(0, n);
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('size') as THREE.BufferAttribute).needsUpdate = true;
  }
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
/** Din coordonatele jocului (px) în metri, pe axele three (x, sus, z). */
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x / M, z / M, y / M);

export class Fx {
  group = new THREE.Group();
  add: PointPool;
  norm: PointPool;
  private tracers: THREE.LineSegments;
  private trPos = new Float32Array(400 * 6);
  private trCol = new Float32Array(400 * 6);
  private decals: THREE.InstancedMesh;
  private decalN = 0;
  private flashes: { light: THREE.PointLight; t: number; max: number; power: number }[] = [];
  private rain: THREE.LineSegments | null = null;
  private rainPos: Float32Array | null = null;
  scale = 600;

  constructor() {
    const dot = TX.softDot();
    this.add = new PointPool(true, dot);
    this.norm = new PointPool(false, dot);
    this.group.add(this.norm.points, this.add.points);
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(this.trPos, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.tracers = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.tracers.frustumCulled = false;
    this.group.add(this.tracers);
    const dg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.decals = new THREE.InstancedMesh(dg, new THREE.MeshLambertMaterial({ map: TX.bloodTexture(), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }), 160);
    this.decals.count = 0;
    this.decals.frustumCulled = false;
    this.decals.renderOrder = 1;
    this.group.add(this.decals);
    // două lumini scurte, refolosite (numărul de lumini rămâne fix)
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight(0xffb060, 0, 18, 1.6);
      this.group.add(l);
      this.flashes.push({ light: l, t: 0, max: 1, power: 0 });
    }
  }

  setScale(viewH: number, fov: number) {
    this.scale = viewH / (2 * Math.tan((fov * Math.PI) / 360));
    (this.add.points.material as THREE.ShaderMaterial).uniforms.uScale.value = this.scale;
    (this.norm.points.material as THREE.ShaderMaterial).uniforms.uScale.value = this.scale;
  }

  flash(p: THREE.Vector3, power: number, dur: number, color = 0xffb060) {
    let best = this.flashes[0];
    for (const f of this.flashes) if (f.t <= 0 || f.power * (f.t / f.max) < best.power * (best.t / best.max)) best = f;
    best.light.position.copy(p);
    best.light.color.setHex(color);
    best.t = best.max = dur;
    best.power = power;
  }

  blood(p: THREE.Vector3, dir: number, n: number, head = false) {
    for (let i = 0; i < n; i++) {
      const a = dir + rnd(-0.7, 0.7);
      const s = rnd(1, head ? 5 : 3.5);
      this.norm.add({ x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * s, vy: rnd(0, 2.5), vz: Math.sin(a) * s, life: rnd(0.3, 0.7), max: 0.7, size: rnd(0.05, 0.12), grow: 0.05, r: rnd(0.35, 0.55), g: 0.02, b: 0.02, a: 0.95, grav: 9, drag: 1.5 });
    }
  }

  decal(x: number, y: number, z: number, size: number) {
    const i = this.decalN % 160;
    this.decalN++;
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y + 0.03, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * 6.28), new THREE.Vector3(size, 1, size));
    this.decals.setMatrixAt(i, m);
    this.decals.count = Math.min(160, this.decalN);
    this.decals.instanceMatrix.needsUpdate = true;
  }

  dust(p: THREE.Vector3, n: number, col: [number, number, number], spread = 1.5) {
    for (let i = 0; i < n; i++) {
      this.norm.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-spread, spread), vy: rnd(0.5, 2.5), vz: rnd(-spread, spread), life: rnd(0.4, 0.9), max: 0.9, size: rnd(0.12, 0.3), grow: 0.6, r: col[0], g: col[1], b: col[2], a: 0.6, grav: 2, drag: 2.5 });
    }
  }

  sparks(p: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      this.add.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-4, 4), vy: rnd(0, 4), vz: rnd(-4, 4), life: rnd(0.1, 0.3), max: 0.3, size: rnd(0.03, 0.06), grow: 0, r: 1, g: 0.75, b: 0.35, a: 1, grav: 9, drag: 1 });
    }
  }

  splash(p: THREE.Vector3, n: number) {
    for (let i = 0; i < n; i++) {
      this.norm.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-1, 1), vy: rnd(1.5, 4), vz: rnd(-1, 1), life: rnd(0.4, 0.8), max: 0.8, size: rnd(0.08, 0.18), grow: 0.2, r: 0.8, g: 0.88, b: 0.9, a: 0.7, grav: 9.8, drag: 0.6 });
    }
  }

  explosion(p: THREE.Vector3, r: number) {
    const k = r / 135;
    for (let i = 0; i < 40 * k + 10; i++) {
      const a = rnd(0, 6.28), e = rnd(0.1, 1.2), s = rnd(2, 9) * k;
      this.add.add({ x: p.x, y: p.y + 0.4, z: p.z, vx: Math.cos(a) * Math.cos(e) * s, vy: Math.sin(e) * s, vz: Math.sin(a) * Math.cos(e) * s, life: rnd(0.25, 0.6), max: 0.6, size: rnd(0.8, 2.0) * k, grow: 3 * k, r: 1, g: rnd(0.45, 0.7), b: 0.15, a: 0.9, grav: -1, drag: 3 });
    }
    for (let i = 0; i < 30 * k + 8; i++) {
      const a = rnd(0, 6.28), s = rnd(0.5, 3) * k;
      this.norm.add({ x: p.x + rnd(-1, 1), y: p.y + rnd(0.3, 1.5), z: p.z + rnd(-1, 1), vx: Math.cos(a) * s, vy: rnd(1, 4) * k, vz: Math.sin(a) * s, life: rnd(1.5, 3.5), max: 3.5, size: rnd(1.0, 2.2) * k, grow: 1.6 * k, r: 0.16, g: 0.15, b: 0.14, a: 0.65, grav: -0.4, drag: 1.2 });
    }
    for (let i = 0; i < 24 * k; i++) {
      const a = rnd(0, 6.28), s = rnd(4, 12) * k;
      this.norm.add({ x: p.x, y: p.y + 0.3, z: p.z, vx: Math.cos(a) * s, vy: rnd(3, 9), vz: Math.sin(a) * s, life: rnd(0.8, 1.6), max: 1.6, size: rnd(0.06, 0.14), grow: 0, r: 0.12, g: 0.1, b: 0.08, a: 1, grav: 9.8, drag: 0.4 });
    }
    this.flash(p.clone().setY(p.y + 1.5), 60 * k, 0.45);
  }

  fire(p: THREE.Vector3, k = 1) {
    this.add.add({ x: p.x + rnd(-0.4, 0.4) * k, y: p.y, z: p.z + rnd(-0.4, 0.4) * k, vx: rnd(-0.3, 0.3), vy: rnd(1.5, 3), vz: rnd(-0.3, 0.3), life: rnd(0.3, 0.7), max: 0.7, size: rnd(0.4, 0.9) * k, grow: -0.5, r: 1, g: rnd(0.4, 0.65), b: 0.12, a: 0.85, grav: -1, drag: 1 });
    if (Math.random() < 0.5) this.norm.add({ x: p.x, y: p.y + 1, z: p.z, vx: rnd(-0.3, 0.3), vy: rnd(1, 2), vz: rnd(-0.3, 0.3), life: rnd(1.5, 3), max: 3, size: 0.6 * k, grow: 1, r: 0.12, g: 0.11, b: 0.1, a: 0.45, grav: -0.3, drag: 0.5 });
  }

  muzzle(p: THREE.Vector3, dir: THREE.Vector3) {
    for (let i = 0; i < 3; i++) {
      this.add.add({ x: p.x + dir.x * i * 0.08, y: p.y + dir.y * i * 0.08, z: p.z + dir.z * i * 0.08, vx: dir.x * 2, vy: dir.y * 2, vz: dir.z * 2, life: 0.05, max: 0.05, size: 0.25 - i * 0.05, grow: 0, r: 1, g: 0.8, b: 0.45, a: 1, grav: 0, drag: 0 });
    }
    this.norm.add({ x: p.x, y: p.y, z: p.z, vx: dir.x + rnd(-0.2, 0.2), vy: 0.5, vz: dir.z + rnd(-0.2, 0.2), life: 0.8, max: 0.8, size: 0.12, grow: 0.5, r: 0.6, g: 0.6, b: 0.58, a: 0.25, grav: -0.3, drag: 2 });
  }

  /** Evenimentele jocului devin efecte. */
  handle(e: GEvent, g: Game) {
    switch (e.type) {
      case 'hit': {
        const p = v3(e.x, e.y, e.z);
        if (e.blood) this.blood(p, e.angle, e.head ? 14 : 7, e.head);
        break;
      }
      case 'impact': {
        const p = v3(e.x, e.y, e.z);
        if (e.water) this.splash(p, 6);
        else if (e.metal) this.sparks(p, 6);
        else this.dust(p, 4, [0.45, 0.4, 0.32], 0.8);
        break;
      }
      case 'explosion':
        this.explosion(v3(e.x, e.y, e.z), e.r);
        break;
      case 'death': {
        if (!e.vehicle) {
          const z = g.world.hf.ground(e.x, e.y);
          this.decal(e.x / M + Math.cos(e.angle) * 0.6, z / M, e.y / M + Math.sin(e.angle) * 0.6, e.dog ? 1.2 : 1.9);
        }
        break;
      }
    }
  }

  setRain(on: boolean, scene: THREE.Scene) {
    if (on && !this.rain) {
      const N = 3500;
      this.rainPos = new Float32Array(N * 6);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3).setUsage(THREE.DynamicDrawUsage));
      this.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x9aa8b0, transparent: true, opacity: 0.35, depthWrite: false }));
      this.rain.frustumCulled = false;
      for (let i = 0; i < N; i++) {
        const x = rnd(-25, 25), y = rnd(0, 25), z = rnd(-25, 25);
        this.rainPos.set([x, y, z, x + 0.05, y - 0.6, z + 0.02], i * 6);
      }
      scene.add(this.rain);
    }
    if (this.rain) this.rain.visible = on;
  }

  update(dt: number, g: Game | null, cam: THREE.Camera) {
    this.add.update(dt);
    this.norm.update(dt);
    for (const f of this.flashes) {
      f.t -= dt;
      f.light.intensity = f.t > 0 ? f.power * (f.t / f.max) : 0;
    }
    // trasoare din proiectilele vii
    let n = 0;
    if (g) {
      for (const b of g.projectiles) {
        if (n >= 400) break;
        if (b.kind === 'grenade') continue;
        const ax = b.px / M, ay = b.pz / M, az = b.py / M;
        const bx = b.x / M, by = b.z / M, bz = b.y / M;
        const len = Math.hypot(bx - ax, by - ay, bz - az) || 1;
        const tl = b.kind === 'bullet' ? Math.min(len, 9) : len;
        const sx = bx - ((bx - ax) / len) * tl, sy = by - ((by - ay) / len) * tl, sz = bz - ((bz - az) / len) * tl;
        this.trPos.set([sx, sy, sz, bx, by, bz], n * 6);
        const c = b.kind === 'rocket' ? [1, 0.6, 0.2] : b.kind === 'arrow' ? [0.5, 0.45, 0.35] : b.team === 'player' ? [1, 0.85, 0.5] : [1, 0.55, 0.35];
        const k = b.kind === 'bullet' ? 0.75 : 1;
        this.trCol.set([0, 0, 0, c[0] * k, c[1] * k, c[2] * k], n * 6);
        n++;
        if (b.kind === 'rocket') this.norm.add({ x: bx, y: by, z: bz, vx: rnd(-0.3, 0.3), vy: rnd(0, 0.5), vz: rnd(-0.3, 0.3), life: 1.2, max: 1.2, size: 0.4, grow: 1.2, r: 0.5, g: 0.5, b: 0.48, a: 0.5, grav: -0.2, drag: 1 });
      }
    }
    this.tracers.geometry.setDrawRange(0, n * 2);
    (this.tracers.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.tracers.geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    if (this.rain && this.rain.visible && this.rainPos) {
      const P = this.rainPos;
      const cp = cam.position;
      for (let i = 0; i < P.length; i += 6) {
        let y = P[i + 1] - 22 * dt;
        let x = P[i], z = P[i + 2];
        if (y < cp.y - 8) {
          y = cp.y + 18 + Math.random() * 6;
          x = cp.x + rnd(-25, 25);
          z = cp.z + rnd(-25, 25);
        }
        if (Math.abs(x - cp.x) > 26) x = cp.x + rnd(-25, 25);
        if (Math.abs(z - cp.z) > 26) z = cp.z + rnd(-25, 25);
        P[i] = x;
        P[i + 1] = y;
        P[i + 2] = z;
        P[i + 3] = x + 0.04;
        P[i + 4] = y - 0.7;
        P[i + 5] = z + 0.02;
      }
      (this.rain.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  clear() {
    this.add.parts = [];
    this.norm.parts = [];
    this.decals.count = 0;
    this.decalN = 0;
  }
}

export { v3 };
