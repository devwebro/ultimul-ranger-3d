import * as THREE from 'three';
import type { Game } from '../game/game';
import { currentWeapon } from '../game/player';
import type { GEvent } from '../game/types';
import { WEAPONS, type WeaponId } from '../game/weapons';
import { box, merge, paintGeo } from './geo';
import { weaponModel, type WeaponModel } from './models';
import * as TX from './tex';

/** Arma din mână, desenată peste scenă cu propria cameră (nu intră în ziduri). */

interface Pose {
  hip: THREE.Vector3;
  ads: THREE.Vector3;
  left: THREE.Vector3;
  /** mărimea armei în mână și înclinarea laterală */
  scale?: number;
  roll?: number;
}

const POSE: Partial<Record<WeaponId, Pose>> = {
  knife: { hip: new THREE.Vector3(0.2, -0.2, -0.48), ads: new THREE.Vector3(0.2, -0.2, -0.48), left: new THREE.Vector3(-0.35, -0.5, 0) },
  pistol: { hip: new THREE.Vector3(0.17, -0.17, -0.5), ads: new THREE.Vector3(0, -0.075, -0.42), left: new THREE.Vector3(-0.02, -0.035, 0.02) },
  pistol_s: { hip: new THREE.Vector3(0.17, -0.17, -0.5), ads: new THREE.Vector3(0, -0.075, -0.42), left: new THREE.Vector3(-0.02, -0.035, 0.02) },
  smg: { hip: new THREE.Vector3(0.16, -0.17, -0.46), ads: new THREE.Vector3(0, -0.105, -0.36), left: new THREE.Vector3(0.2, -0.02, 0) },
  rifle: { hip: new THREE.Vector3(0.15, -0.17, -0.42), ads: new THREE.Vector3(0, -0.122, -0.32), left: new THREE.Vector3(0.3, 0.0, 0) },
  shotgun: { hip: new THREE.Vector3(0.15, -0.17, -0.42), ads: new THREE.Vector3(0, -0.105, -0.32), left: new THREE.Vector3(0.3, 0.0, 0) },
  sniper: { hip: new THREE.Vector3(0.15, -0.17, -0.42), ads: new THREE.Vector3(0, -0.15, -0.28), left: new THREE.Vector3(0.32, 0.0, 0) },
  bow: { hip: new THREE.Vector3(-0.06, -0.1, -0.62), ads: new THREE.Vector3(-0.02, -0.04, -0.56), left: new THREE.Vector3(0.0, 0.0, 0), scale: 0.5, roll: 0.45 },
  lmg: { hip: new THREE.Vector3(0.16, -0.19, -0.42), ads: new THREE.Vector3(0, -0.13, -0.34), left: new THREE.Vector3(0.3, -0.02, 0) },
  rpg: { hip: new THREE.Vector3(0.14, -0.12, -0.3), ads: new THREE.Vector3(0.04, -0.12, -0.24), left: new THREE.Vector3(0.3, -0.06, 0) },
};

function armGeo(len: number, sleeve: number): THREE.Mesh {
  const L = [
    paintGeo(box(0, 0, len / 2 + 0.05, 0.075, 0.075, len), new THREE.Color(sleeve), 0.08, 1),
    paintGeo(box(0, 0, 0.02, 0.07, 0.06, 0.1), new THREE.Color(0x4a4238), 0.05, 2),
  ];
  return new THREE.Mesh(merge(L, ['color']), new THREE.MeshLambertMaterial({ vertexColors: true }));
}

export class ViewModel {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(56, 1, 0.01, 10);
  private hold = new THREE.Group();
  private sway = new THREE.Group();
  private models = new Map<WeaponId, WeaponModel>();
  private cur: WeaponId | null = null;
  private model: WeaponModel | null = null;
  private armR: THREE.Mesh;
  private armL: THREE.Mesh;
  private flash: THREE.Mesh;
  private flashT = 0;
  private kick = 0;
  private raise = 0;
  private melee = 0;
  private toss = 0;
  private bob = 0;
  private swayX = 0;
  private swayY = 0;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  visible = true;

  constructor() {
    this.scene.add(this.sway);
    this.sway.add(this.hold);
    this.hemi = new THREE.HemisphereLight(0xcfd8c0, 0x3a3428, 1.2);
    this.sun = new THREE.DirectionalLight(0xfff0d8, 1.6);
    this.sun.position.set(0.5, 1, 0.3);
    this.scene.add(this.hemi, this.sun, new THREE.AmbientLight(0xffffff, 0.9));
    this.hold.scale.setScalar(0.82);
    this.armR = armGeo(0.42, 0x6b7448);
    this.armL = armGeo(0.46, 0x6b7448);
    this.scene.add(this.armR, this.armL);
    const fm = new THREE.MeshBasicMaterial({ map: TX.flashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.22), fm);
    this.flash.visible = false;
    this.scene.add(this.flash);
  }

  resize(aspect: number) {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  private ensure(id: WeaponId) {
    if (this.cur === id) return;
    if (this.model) this.hold.remove(this.model.group);
    let m = this.models.get(id);
    if (!m) {
      m = weaponModel(id);
      m.group.rotation.y = Math.PI / 2;
      m.group.traverse((o) => {
        o.castShadow = false;
        if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).frustumCulled = false;
      });
      this.models.set(id, m);
    }
    this.model = m;
    this.hold.add(m.group);
    if (this.cur !== null) this.raise = 1;
    this.cur = id;
  }

  onEvent(e: GEvent) {
    if (e.type === 'shot' && e.team === 'player' && e.weapon !== 'mounted') {
      const def = WEAPONS[e.weapon];
      this.kick = Math.min(1.6, this.kick + 0.6 + def.recoil * 4);
      if (def.proj === 'bullet' || def.proj === 'rocket') this.flashT = e.weapon === 'pistol_s' ? 0.02 : 0.05;
    } else if (e.type === 'melee') this.melee = 1;
    else if (e.type === 'throw') this.toss = 1;
  }

  look(dx: number, dy: number) {
    this.swayX = Math.max(-1, Math.min(1, this.swayX + dx * 0.002));
    this.swayY = Math.max(-1, Math.min(1, this.swayY + dy * 0.002));
  }

  update(g: Game, dt: number, t: number) {
    const p = g.player;
    const id = p.vehicle ? null : currentWeapon(p);
    this.hold.visible = this.armR.visible = this.armL.visible = !!id && this.visible && !p.dead;
    if (!id) {
      this.flash.visible = false;
      return;
    }
    this.ensure(id);
    const pose = POSE[id] ?? POSE.rifle!;
    const def = WEAPONS[id];
    const ads = p.ads;
    // poziția de bază: șold sau ochire
    const pos = pose.hip.clone().lerp(pose.ads, ads);
    const rot = new THREE.Euler(0, 0, 0);
    // legănat la mers
    const mv = Math.min(1.4, p.moving) * (p.onGround ? 1 : 0.2);
    this.bob += dt * (p.sprinting ? 11 : p.crouch ? 6 : 8.5) * (mv > 0.1 ? 1 : 0);
    const bobK = (1 - ads * 0.85) * mv;
    pos.x += Math.sin(this.bob) * 0.012 * bobK;
    pos.y += Math.abs(Math.cos(this.bob)) * 0.016 * bobK - 0.008 * bobK;
    // respirație
    pos.y += Math.sin(t * 1.6) * 0.0025 * (1 - ads * 0.7);
    // sprint
    if (p.sprinting) {
      pos.add(new THREE.Vector3(-0.04, -0.06, 0.04));
      rot.y += 0.55;
      rot.x -= 0.25;
    }
    // recul
    this.kick = Math.max(0, this.kick - dt * 9);
    pos.z += this.kick * 0.045;
    rot.x += this.kick * 0.09;
    // reîncărcare: arma coboară și se rotește
    let rl = 0;
    if (p.reloadT > 0 && def.reload > 0) {
      rl = 1 - p.reloadT / def.reload;
      const s = Math.sin(Math.min(1, rl) * Math.PI);
      pos.y -= s * 0.12;
      rot.z += s * 0.55;
      rot.x += s * 0.25;
    }
    if (this.model?.mag) {
      const mag = this.model.mag;
      if (id === 'bow') mag.visible = (p.mags.bow ?? 0) > 0 || rl > 0.7;
      else if (id === 'rpg') mag.visible = (p.mags.rpg ?? 0) > 0 || rl > 0.6;
      else {
        const out = rl > 0.2 && rl < 0.75 ? Math.sin(((rl - 0.2) / 0.55) * Math.PI) : 0;
        mag.position.set(0, -out * 0.25, out * 0.05);
        mag.visible = out < 0.95;
      }
    }
    // schimbarea armei
    this.raise = Math.max(0, this.raise - dt * 3.2);
    pos.y -= this.raise * this.raise * 0.3;
    rot.x -= this.raise * 0.6;
    // cuțit și grenadă
    if (this.melee > 0) {
      this.melee = Math.max(0, this.melee - dt * 3.5);
      const s = Math.sin((1 - this.melee) * Math.PI);
      if (id === 'knife') {
        pos.x -= s * 0.18;
        pos.z -= s * 0.12;
        rot.y += s * 1.2;
        rot.z -= s * 0.6;
      } else {
        pos.y -= s * 0.08;
        rot.x -= s * 0.4;
      }
    }
    if (this.toss > 0) {
      this.toss = Math.max(0, this.toss - dt * 3);
      const s = Math.sin((1 - this.toss) * Math.PI);
      pos.y -= s * 0.15;
      rot.z -= s * 0.4;
    }
    // întârzierea față de mouse
    this.swayX *= Math.exp(-8 * dt);
    this.swayY *= Math.exp(-8 * dt);
    const sk = 1 - ads * 0.8;
    this.sway.rotation.set(this.swayY * 0.06 * sk, this.swayX * 0.08 * sk, 0);
    this.hold.position.copy(pos);
    this.hold.scale.setScalar(0.82 * (pose.scale ?? 1));
    rot.z += (pose.roll ?? 0) * (1 - ads * 0.6);
    this.hold.rotation.copy(rot);
    // brațele: mâna dreaptă la mâner, stânga sub țeavă
    const right = new THREE.Vector3(0, -0.02, 0.02);
    const left = pose.left.clone();
    if (id === 'knife') left.set(-0.4, -0.6, 0.1);
    this.hold.updateMatrixWorld(true);
    const m = this.model!.group.matrixWorld;
    const rw = right.clone().applyMatrix4(m);
    const lw = left.clone().applyMatrix4(m);
    this.placeArm(this.armR, rw, new THREE.Vector3(0.36, -0.62, -0.22));
    this.placeArm(this.armL, lw, new THREE.Vector3(-0.3, -0.64, -0.24));
    this.armL.visible = this.armL.visible && id !== 'knife';
    // flacăra
    this.flashT -= dt;
    if (this.flashT > 0 && this.model) {
      this.flash.visible = true;
      this.model.muzzle.getWorldPosition(this.flash.position);
      this.flash.rotation.set(0, 0, Math.random() * 6.28);
      const s = id === 'smg' || id === 'pistol' ? 0.8 : id === 'rpg' ? 2 : id === 'shotgun' || id === 'lmg' ? 1.4 : 1.1;
      this.flash.scale.setScalar(s * (0.8 + Math.random() * 0.4));
    } else this.flash.visible = false;
    // luneta: ascundem arma când ochești complet
    if (id === 'sniper' && ads > 0.85) this.hold.visible = this.armR.visible = this.armL.visible = false;
  }

  private placeArm(arm: THREE.Mesh, hand: THREE.Vector3, shoulder: THREE.Vector3) {
    arm.position.copy(hand);
    arm.lookAt(shoulder);
    const len = hand.distanceTo(shoulder);
    arm.scale.set(1, 1, Math.max(0.3, Math.min(1.4, len / 0.46)));
  }

  /** Lumina armei urmează momentul zilei. */
  setLight(hemiSky: THREE.Color, hemiGround: THREE.Color, hemiI: number, sunCol: THREE.Color, sunI: number) {
    this.hemi.color.copy(hemiSky);
    this.hemi.groundColor.copy(hemiGround);
    this.hemi.intensity = hemiI;
    this.sun.color.copy(sunCol);
    this.sun.intensity = sunI;
  }

  /** Poziția flăcării în spațiul camerei (pentru lumina din scenă). */
  muzzleLocal(): THREE.Vector3 | null {
    if (!this.model) return null;
    const v = new THREE.Vector3();
    this.model.muzzle.getWorldPosition(v);
    return v;
  }
}
