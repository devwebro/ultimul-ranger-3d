import * as THREE from 'three';
import type { PropKind } from '../world/gen';
import type { EnemyKind, VehicleKind } from '../game/types';
import type { WeaponId } from '../game/weapons';
import { box, cyl, lumpy, merge, paintGeo } from './geo';
import * as TX from './tex';

/** Modele low-poly făcute din cutii și cilindri: personaje, vehicule, obiecte, arme. Toate privesc spre +X. */

const C = (hex: number) => new THREE.Color(hex);
export const VC = new THREE.MeshLambertMaterial({ vertexColors: true });
const VC_DS = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
/** Personajele: culori pe vârfuri, iar țesătura primește un model de camuflaj gri. */
export const CHAR_MAT = new THREE.MeshLambertMaterial({ vertexColors: true });
const CHAR_PLAIN = new THREE.MeshLambertMaterial({ vertexColors: true });
let camoReady = false;
function ensureCamo() {
  if (camoReady || typeof document === 'undefined') return;
  camoReady = true;
  CHAR_MAT.map = TX.camoGray();
  CHAR_MAT.color.setScalar(1.7);
  CHAR_MAT.needsUpdate = true;
}
const GLOW = (c: number) => new THREE.MeshBasicMaterial({ color: C(c) });

type Parts = THREE.BufferGeometry[];
const P = (list: Parts, g: THREE.BufferGeometry, c: number, j = 0.08, seed = 1) => {
  list.push(paintGeo(g, C(c), j, seed));
};
const meshUV = (list: Parts, mat: THREE.Material): THREE.Mesh => {
  ensureCamo();
  const m = new THREE.Mesh(merge(list, ['uv', 'color']), mat);
  m.castShadow = true;
  return m;
};
const mesh = (list: Parts, mat: THREE.Material = VC, shadow = true): THREE.Mesh => {
  const m = new THREE.Mesh(merge(list, ['color']), mat);
  m.castShadow = shadow;
  m.receiveShadow = false;
  return m;
};

// ---------- arme ----------

const METAL = 0x2a2c2d, POLY = 0x3b3d37, WOOD = 0x6e4c2e, OLIVE = 0x4d5434;

export interface WeaponModel {
  group: THREE.Group;
  muzzle: THREE.Object3D;
  mag: THREE.Object3D | null;
}

export function weaponModel(id: WeaponId): WeaponModel {
  const g = new THREE.Group();
  const L: Parts = [];
  const magL: Parts = [];
  let mz = 0.3, my = 0.03;
  switch (id) {
    case 'knife':
      P(L, box(0.13, 0, 0, 0.2, 0.03, 0.008), 0xb8bcbe);
      P(L, box(0.0, 0, 0, 0.1, 0.034, 0.03), 0x2a2420);
      P(L, box(0.05, 0, 0, 0.012, 0.06, 0.04), METAL);
      mz = 0.24;
      my = 0;
      break;
    case 'pistol':
    case 'pistol_s':
      P(L, box(0.06, 0.05, 0, 0.2, 0.04, 0.032), METAL);
      P(L, box(0.0, -0.01, 0, 0.05, 0.1, 0.03), POLY);
      P(L, box(0.04, 0.012, 0, 0.04, 0.018, 0.012), METAL);
      if (id === 'pistol_s') P(L, cyl(0, 0, 0, 0.018, 0.018, 0.17, 8).rotateZ(Math.PI / 2).translate(0.24, 0.05, 0), 0x1b1c1d);
      mz = id === 'pistol_s' ? 0.33 : 0.17;
      my = 0.05;
      break;
    case 'smg':
      P(L, box(0.08, 0.05, 0, 0.32, 0.07, 0.045), POLY);
      P(L, cyl(0, 0, 0, 0.012, 0.012, 0.12, 6).rotateZ(Math.PI / 2).translate(0.29, 0.055, 0), METAL);
      P(L, box(0.0, -0.02, 0, 0.05, 0.1, 0.035), POLY);
      P(magL, box(0.1, -0.06, 0, 0.035, 0.16, 0.028), METAL);
      P(L, box(-0.16, 0.05, 0, 0.18, 0.03, 0.02), METAL);
      mz = 0.36;
      my = 0.055;
      break;
    case 'rifle':
      P(L, box(0.05, 0.05, 0, 0.36, 0.075, 0.05), OLIVE);
      P(L, box(0.3, 0.055, 0, 0.2, 0.06, 0.055), POLY);
      P(L, cyl(0, 0, 0, 0.013, 0.013, 0.22, 6).rotateZ(Math.PI / 2).translate(0.5, 0.06, 0), METAL);
      P(L, box(-0.23, 0.035, 0, 0.24, 0.08, 0.04), POLY);
      P(L, box(0.0, -0.02, 0, 0.045, 0.1, 0.035), POLY);
      P(L, box(0.08, 0.1, 0, 0.16, 0.02, 0.02), METAL);
      P(L, box(0.36, 0.1, 0, 0.012, 0.04, 0.012), METAL);
      P(magL, box(0.13, -0.06, 0, 0.05, 0.17, 0.032).rotateZ(-0.18), 0x26282a);
      mz = 0.62;
      my = 0.06;
      break;
    case 'shotgun':
      P(L, cyl(0, 0, 0, 0.018, 0.018, 0.62, 8).rotateZ(Math.PI / 2).translate(0.32, 0.07, 0), METAL);
      P(L, cyl(0, 0, 0, 0.022, 0.022, 0.2, 8).rotateZ(Math.PI / 2).translate(0.3, 0.03, 0), WOOD);
      P(L, box(0.0, 0.05, 0, 0.18, 0.07, 0.045), METAL);
      P(L, box(-0.24, 0.02, 0, 0.32, 0.07, 0.04).rotateZ(0.08), WOOD);
      mz = 0.64;
      my = 0.07;
      break;
    case 'sniper':
      P(L, box(0.1, 0.05, 0, 0.42, 0.07, 0.05), 0x4a3f30);
      P(L, cyl(0, 0, 0, 0.012, 0.014, 0.5, 6).rotateZ(Math.PI / 2).translate(0.55, 0.065, 0), METAL);
      P(L, cyl(0, 0, 0, 0.028, 0.028, 0.3, 10).rotateZ(Math.PI / 2).translate(0.08, 0.135, 0), 0x18191a);
      P(L, cyl(0, 0, 0, 0.034, 0.03, 0.05, 10).rotateZ(Math.PI / 2).translate(0.24, 0.135, 0), 0x18191a);
      P(L, box(-0.25, 0.03, 0, 0.3, 0.09, 0.04), 0x4a3f30);
      P(L, box(0.0, -0.02, 0, 0.045, 0.1, 0.035), 0x3a3026);
      P(L, cyl(0, 0, 0, 0.008, 0.008, 0.06, 5).translate(-0.02, 0.1, 0.035), METAL);
      mz = 0.8;
      my = 0.065;
      break;
    case 'bow': {
      const limb = new THREE.TorusGeometry(0.62, 0.016, 5, 16, 1.5);
      limb.rotateZ(-0.75);
      limb.translate(-0.48, 0, 0);
      P(L, limb, 0x4a3524);
      P(L, box(0.0, 0, 0, 0.04, 0.12, 0.035), 0x2a2018);
      P(L, box(-0.33, 0, 0, 0.004, 0.88, 0.004), 0xd8d0b8);
      P(magL, cyl(0, 0, 0, 0.006, 0.006, 0.7, 5).rotateZ(Math.PI / 2).translate(0.0, 0, 0.02), 0x8a6a40);
      P(magL, box(0.36, 0, 0.02, 0.05, 0.02, 0.006), 0x9a9a9a);
      mz = 0.38;
      my = 0;
      break;
    }
    case 'lmg':
      P(L, box(0.05, 0.05, 0, 0.42, 0.1, 0.07), 0x33362e);
      P(L, cyl(0, 0, 0, 0.018, 0.018, 0.45, 8).rotateZ(Math.PI / 2).translate(0.48, 0.06, 0), METAL);
      P(L, box(-0.26, 0.03, 0, 0.22, 0.09, 0.045), POLY);
      P(L, box(0.0, -0.02, 0, 0.05, 0.1, 0.04), POLY);
      P(magL, box(0.06, -0.05, 0.03, 0.12, 0.1, 0.09), OLIVE);
      P(L, box(0.1, 0.12, 0, 0.18, 0.025, 0.06), METAL);
      mz = 0.72;
      my = 0.06;
      break;
    case 'rpg':
      P(L, cyl(0, 0, 0, 0.045, 0.045, 1.0, 10).rotateZ(Math.PI / 2).translate(0.15, 0.06, 0), 0x3f4a2c);
      P(L, box(0.05, -0.03, 0, 0.04, 0.12, 0.03), POLY);
      P(L, box(0.3, -0.03, 0, 0.04, 0.1, 0.03), POLY);
      P(L, box(0.2, 0.13, 0.02, 0.06, 0.05, 0.03), METAL);
      P(magL, new THREE.ConeGeometry(0.06, 0.22, 8).rotateZ(-Math.PI / 2).translate(0.76, 0.06, 0), 0x56623a);
      P(magL, cyl(0, 0, 0, 0.03, 0.03, 0.12, 8).rotateZ(Math.PI / 2).translate(0.62, 0.06, 0), 0x56623a);
      mz = 0.85;
      my = 0.06;
      break;
    case 'mounted':
      P(L, box(0, 0, 0, 0.5, 0.16, 0.14), METAL);
      P(L, cyl(0, 0, 0, 0.025, 0.025, 0.85, 8).rotateZ(Math.PI / 2).translate(0.65, 0.02, 0), METAL);
      P(L, box(0.05, 0.12, 0, 0.12, 0.06, 0.24), 0x3a3d33);
      P(L, box(-0.32, -0.02, 0, 0.12, 0.08, 0.06), METAL);
      mz = 1.1;
      my = 0.02;
      break;
  }
  const body = mesh(L);
  g.add(body);
  let mag: THREE.Object3D | null = null;
  if (magL.length) {
    mag = mesh(magL);
    g.add(mag);
  }
  const muzzle = new THREE.Object3D();
  muzzle.position.set(mz, my, 0);
  g.add(muzzle);
  return { group: g, muzzle, mag };
}

// ---------- personaje ----------

export interface CharModel {
  root: THREE.Group;
  body: THREE.Group;
  legL: THREE.Object3D;
  legR: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  gun: THREE.Group | null;
  muzzle: THREE.Object3D | null;
  beam: THREE.Mesh | null;
  lamp: THREE.Object3D | null;
  dog: boolean;
  tail?: THREE.Object3D;
  legs?: THREE.Object3D[];
}

interface Outfit {
  shirt: number;
  pants: number;
  vest: number | null;
  head: 'helmet' | 'cap' | 'beret' | 'hood' | 'bare' | 'boonie';
  hat: number;
  skin: number;
  scale: number;
  coat?: boolean;
}

const OUTFITS: Record<EnemyKind | 'ally', Outfit> = {
  soldier: { shirt: 0x5a5f3c, pants: 0x4b4f33, vest: 0x3d4229, head: 'helmet', hat: 0x454a30, skin: 0xb5876a, scale: 1 },
  gunner: { shirt: 0x3f4433, pants: 0x363a2b, vest: 0x22251d, head: 'helmet', hat: 0x2d3026, skin: 0x9b6f55, scale: 1.08 },
  sniper: { shirt: 0x4f5b35, pants: 0x46512f, vest: null, head: 'hood', hat: 0x5c6a3a, skin: 0xa77c60, scale: 1 },
  officer: { shirt: 0x6b6450, pants: 0x3c3a31, vest: null, head: 'cap', hat: 0x3c3a31, skin: 0xc29478, scale: 1 },
  boss: { shirt: 0x2b2a26, pants: 0x24231f, vest: 0x1a1918, head: 'beret', hat: 0x8a1a16, skin: 0xb88a6c, scale: 1.1, coat: true },
  dog: { shirt: 0x5a4632, pants: 0x3a2c20, vest: null, head: 'bare', hat: 0, skin: 0, scale: 1 },
  ally: { shirt: 0x8a8576, pants: 0x5d5a50, vest: null, head: 'bare', hat: 0x3a3028, skin: 0xb98c6e, scale: 1 },
};

export function charModel(kind: EnemyKind | 'ally', weapon: WeaponId | null, beamTex?: THREE.Texture): CharModel {
  if (kind === 'dog') return dogModel();
  const o = OUTFITS[kind];
  const root = new THREE.Group();
  root.rotation.order = 'YZX';
  const body = new THREE.Group();
  root.add(body);
  // părțile de țesătură primesc camuflajul; pielea, cizmele și curelele rămân netede
  const mat = kind === 'ally' ? CHAR_PLAIN : CHAR_MAT;
  const cloth = (list: Parts, g: THREE.BufferGeometry, c: number, j = 0.08, seed = 1) => P(list, g, c, j, seed);
  const plain = (list: Parts, g: THREE.BufferGeometry, c: number, j = 0.05, seed = 1) => {
    const uv = g.getAttribute('uv');
    if (uv) for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.985, 0.985);
    P(list, g, c, j, seed);
  };
  const cap = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 10);
  const gloves = kind === 'soldier' || kind === 'gunner' || kind === 'boss';
  // picioare (pivot la șold)
  const leg = (side: number) => {
    const piv = new THREE.Group();
    piv.position.set(0, 0.95, side * 0.11);
    const L: Parts = [];
    cloth(L, cap(0.088, 0.66).translate(0, -0.42, 0), o.pants, 0.08, 3);
    plain(L, box(0.06, -0.48, 0, 0.05, 0.12, 0.13), 0x2a2a24, 0.05, 31);
    plain(L, cap(0.075, 0.16).rotateZ(Math.PI / 2).translate(0.05, -0.87, 0), 0x1e1b17, 0.05, 4);
    piv.add(meshUV(L, mat));
    body.add(piv);
    return piv;
  };
  const legL = leg(-1), legR = leg(1);
  // trunchi și cap
  const T: Parts = [];
  cloth(T, box(0, 0.99, 0, 0.24, 0.2, 0.36), o.pants, 0.06, 32);
  cloth(T, cap(0.19, 0.3).scale(0.78, 1, 1.18).translate(0, 1.27, 0), o.shirt, 0.08, 5);
  if (o.vest) {
    cloth(T, box(0.01, 1.3, 0, 0.33, 0.42, 0.44), o.vest, 0.08, 6);
    for (let i = -1; i <= 1; i++) plain(T, box(0.19, 1.17, i * 0.12, 0.06, 0.12, 0.1), o.vest, 0.15, 33 + i);
    plain(T, box(0.19, 1.38, -0.12, 0.05, 0.1, 0.08), o.vest, 0.15, 36);
  }
  if (kind === 'soldier' || kind === 'gunner') cloth(T, box(-0.22, 1.3, 0, 0.18, 0.4, 0.32), 0x4a4a34, 0.08, 37);
  if (o.coat) cloth(T, new THREE.CylinderGeometry(0.25, 0.32, 0.6, 10).scale(0.8, 1, 1.1).translate(0, 0.78, 0), o.shirt, 0.06, 7);
  plain(T, new THREE.CylinderGeometry(0.2, 0.2, 0.07, 12).scale(0.75, 1, 1.12).translate(0, 0.93, 0), 0x2a241c, 0.05, 8);
  plain(T, new THREE.CylinderGeometry(0.055, 0.06, 0.1, 8).translate(0, 1.6, 0), o.skin, 0.05, 9);
  plain(T, new THREE.SphereGeometry(0.118, 12, 9).scale(0.95, 1.1, 0.88).translate(0.01, 1.74, 0), o.skin, 0.05, 10);
  plain(T, box(0.115, 1.73, 0, 0.04, 0.05, 0.035), o.skin, 0.05, 38);
  plain(T, box(0.104, 1.77, -0.045, 0.012, 0.022, 0.03), 0x1a1410);
  plain(T, box(0.104, 1.77, 0.045, 0.012, 0.022, 0.03), 0x1a1410);
  if (o.head === 'helmet') {
    cloth(T, new THREE.SphereGeometry(0.152, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.05, 0.92, 1).translate(-0.005, 1.78, 0), o.hat, 0.08, 11);
    plain(T, new THREE.CylinderGeometry(0.165, 0.165, 0.025, 14).scale(1.05, 1, 1).translate(-0.005, 1.78, 0), o.hat, 0.08, 12);
    plain(T, box(0.09, 1.7, 0, 0.02, 0.1, 0.2), 0x2a241c);
  } else if (o.head === 'cap') {
    cloth(T, new THREE.CylinderGeometry(0.12, 0.125, 0.09, 12).translate(0, 1.86, 0), o.hat, 0.08, 11);
    plain(T, box(0.13, 1.83, 0, 0.12, 0.015, 0.18), o.hat, 0.08, 12);
  } else if (o.head === 'beret') {
    plain(T, new THREE.SphereGeometry(0.14, 12, 6).scale(1, 0.38, 1).rotateX(0.25).translate(-0.01, 1.86, 0.02), o.hat, 0.05, 11);
  } else if (o.head === 'hood') {
    const hood = new THREE.IcosahedronGeometry(0.17, 1);
    lumpy(hood, 0.3, 39);
    cloth(T, hood.scale(1, 1.1, 1).translate(-0.03, 1.78, 0), o.hat, 0.2, 11);
    const sh = new THREE.IcosahedronGeometry(0.3, 1);
    lumpy(sh, 0.4, 40);
    cloth(T, sh.scale(0.8, 0.75, 1.15).translate(0, 1.42, 0), o.hat, 0.25, 13);
  } else {
    plain(T, new THREE.SphereGeometry(0.124, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(-0.01, 1.76, 0), o.hat, 0.1, 11);
  }
  body.add(meshUV(T, mat));
  // brațe (pivot la umăr)
  const arm = (side: number) => {
    const piv = new THREE.Group();
    piv.position.set(0, 1.49, side * 0.28);
    const L: Parts = [];
    cloth(L, cap(0.064, 0.42).translate(0, -0.27, 0), o.shirt, 0.08, 14);
    plain(L, new THREE.SphereGeometry(0.058, 8, 6).scale(1, 1.2, 0.8).translate(0, -0.58, 0), gloves ? 0x24221e : o.skin, 0.05, 15);
    piv.add(meshUV(L, mat));
    body.add(piv);
    return piv;
  };
  const armL = arm(-1), armR = arm(1);
  let gun: THREE.Group | null = null, muzzle: THREE.Object3D | null = null, beam: THREE.Mesh | null = null, lamp: THREE.Object3D | null = null;
  if (weapon) {
    const wm = weaponModel(weapon);
    gun = new THREE.Group();
    gun.add(wm.group);
    gun.position.set(0.32, 1.28, 0.12);
    muzzle = wm.muzzle;
    body.add(gun);
    if (beamTex && kind !== 'boss') {
      lamp = new THREE.Object3D();
      lamp.position.set(wm.muzzle.position.x - 0.05, wm.muzzle.position.y - 0.03, 0.03);
      wm.group.add(lamp);
      const len = 11, rad = 2.8;
      const cg = new THREE.ConeGeometry(rad, len, 14, 1, true);
      cg.translate(0, -len / 2, 0);
      cg.rotateZ(Math.PI / 2);
      beam = new THREE.Mesh(cg, new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, opacity: 0.2, color: 0xffe6b0 }));
      beam.position.copy(lamp.position);
      beam.visible = false;
      beam.renderOrder = 5;
      wm.group.add(beam);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.03, 6, 4), GLOW(0xfff2c0));
      bulb.position.copy(lamp.position);
      bulb.name = 'bulb';
      bulb.visible = false;
      wm.group.add(bulb);
    }
  }
  root.scale.setScalar(o.scale);
  return { root, body, legL, legR, armL, armR, gun, muzzle, beam, lamp, dog: false };
}

function dogModel(): CharModel {
  const root = new THREE.Group();
  root.rotation.order = 'YZX';
  const body = new THREE.Group();
  root.add(body);
  const B: Parts = [];
  P(B, box(0, 0.52, 0, 0.8, 0.3, 0.26), 0x4a3828, 0.15, 21);
  P(B, box(0.45, 0.66, 0, 0.26, 0.24, 0.2), 0x4a3828, 0.15, 22);
  P(B, box(0.62, 0.62, 0, 0.16, 0.12, 0.13), 0x2e231a, 0.1, 23);
  P(B, box(0.42, 0.82, -0.07, 0.06, 0.1, 0.04), 0x2e231a);
  P(B, box(0.42, 0.82, 0.07, 0.06, 0.1, 0.04), 0x2e231a);
  P(B, box(0.1, 0.55, 0, 0.5, 0.26, 0.27), 0x3a2c20, 0.1, 24);
  body.add(mesh(B, CHAR_MAT));
  const legs: THREE.Object3D[] = [];
  for (const [x, z] of [[0.3, -0.09], [0.3, 0.09], [-0.3, -0.09], [-0.3, 0.09]]) {
    const piv = new THREE.Group();
    piv.position.set(x, 0.45, z);
    const L: Parts = [];
    P(L, box(0, -0.22, 0, 0.08, 0.45, 0.08), 0x3e3022, 0.1, 25);
    piv.add(mesh(L, CHAR_MAT));
    body.add(piv);
    legs.push(piv);
  }
  const tail = new THREE.Group();
  tail.position.set(-0.4, 0.62, 0);
  const TL: Parts = [];
  P(TL, box(-0.15, 0.05, 0, 0.3, 0.05, 0.05).rotateZ(0.5), 0x3a2c20);
  tail.add(mesh(TL, CHAR_MAT));
  body.add(tail);
  return { root, body, legL: legs[0], legR: legs[1], armL: legs[2], armR: legs[3], gun: null, muzzle: null, beam: null, lamp: null, dog: true, tail, legs };
}

// ---------- vehicule ----------

export interface VehModel {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Object3D[];
  turret: THREE.Object3D | null;
  turretPitch: THREE.Object3D | null;
  muzzle: THREE.Object3D | null;
  /** locul șoferului (pentru camera din cabină) */
  seat: THREE.Vector3;
  wreck: THREE.Mesh;
  live: THREE.Object3D[];
}

function wheel(r: number, w: number): THREE.BufferGeometry[] {
  const L: Parts = [];
  P(L, cyl(0, 0, 0, r, r, w, 12).rotateX(Math.PI / 2), 0x1b1b1a, 0.05, 31);
  P(L, cyl(0, 0, 0, r * 0.55, r * 0.55, w + 0.02, 8).rotateX(Math.PI / 2), 0x55574e, 0.05, 32);
  return L;
}

export function vehicleModel(kind: VehicleKind, convoy = false): VehModel {
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  const body = new THREE.Group();
  root.add(body);
  const B: Parts = [];
  const wheels: THREE.Object3D[] = [];
  let turret: THREE.Object3D | null = null, turretPitch: THREE.Object3D | null = null, muzzle: THREE.Object3D | null = null;
  const seat = new THREE.Vector3();
  const addWheel = (x: number, y: number, z: number, r: number, w: number) => {
    const m = mesh(wheel(r, w));
    const piv = new THREE.Group();
    piv.position.set(x, y, z);
    piv.add(m);
    body.add(piv);
    wheels.push(piv);
  };
  let wreckSize = [3, 1, 1.6];
  if (kind === 'jeep') {
    const col = 0x56603a;
    P(B, box(0, 0.75, 0, 3.4, 0.55, 1.7), col, 0.06, 41);
    P(B, box(1.15, 1.08, 0, 1.0, 0.2, 1.6), col, 0.06, 42);
    P(B, box(1.72, 0.8, 0, 0.08, 0.4, 1.4), 0x2a2c24);
    P(B, box(0.55, 1.45, -0.78, 0.06, 0.75, 0.06), 0x2a2c24);
    P(B, box(0.55, 1.45, 0.78, 0.06, 0.75, 0.06), 0x2a2c24);
    P(B, box(0.55, 1.82, 0, 0.06, 0.06, 1.6), 0x2a2c24);
    P(B, box(0.52, 1.45, 0, 0.02, 0.6, 1.5), 0x8fa6aa, 0.02);
    P(B, box(-0.2, 1.15, -0.4, 0.5, 0.25, 0.5), 0x2e2a24);
    P(B, box(-0.2, 1.15, 0.4, 0.5, 0.25, 0.5), 0x2e2a24);
    P(B, box(-0.45, 1.5, -0.4, 0.12, 0.5, 0.5), 0x2e2a24);
    P(B, box(-0.45, 1.5, 0.4, 0.12, 0.5, 0.5), 0x2e2a24);
    P(B, box(-1.1, 1.6, -0.8, 0.06, 1.0, 0.06), 0x2a2c24);
    P(B, box(-1.1, 1.6, 0.8, 0.06, 1.0, 0.06), 0x2a2c24);
    P(B, box(-1.1, 2.1, 0, 0.06, 0.06, 1.66), 0x2a2c24);
    P(B, cyl(0, 0, 0, 0.36, 0.36, 0.22, 10).rotateZ(Math.PI / 2).translate(-1.82, 0.9, 0), 0x1b1b1a);
    P(B, box(1.74, 0.95, -0.55, 0.04, 0.12, 0.2), 0xe8e0b0);
    P(B, box(1.74, 0.95, 0.55, 0.04, 0.12, 0.2), 0xe8e0b0);
    P(B, cyl(-0.8, 1.35, 0, 0.06, 0.08, 0.9, 6), 0x2a2c24);
    for (const [x, z] of [[1.15, -0.86], [1.15, 0.86], [-1.1, -0.86], [-1.1, 0.86]]) addWheel(x, 0.4, z, 0.4, 0.28);
    // mitraliera montată
    const tg = new THREE.Group();
    tg.position.set(-0.8, 1.85, 0);
    const pg = new THREE.Group();
    tg.add(pg);
    const wm = weaponModel('mounted');
    pg.add(wm.group);
    muzzle = wm.muzzle;
    turret = tg;
    turretPitch = pg;
    body.add(tg);
    seat.set(-0.1, 1.85, -0.4);
    wreckSize = [3.3, 1.1, 1.7];
  } else if (kind === 'atv') {
    const col = 0x6a5a30;
    P(B, box(0, 0.62, 0, 1.6, 0.3, 0.9), col, 0.06, 51);
    P(B, box(0.55, 0.82, 0, 0.6, 0.22, 1.0), col, 0.06, 52);
    P(B, box(-0.55, 0.8, 0, 0.6, 0.2, 1.0), col, 0.06, 53);
    P(B, box(-0.05, 0.86, 0, 0.6, 0.14, 0.42), 0x1f1d1a);
    P(B, cyl(0.42, 1.0, 0, 0.03, 0.03, 0.4, 5), 0x222222);
    P(B, box(0.42, 1.18, 0, 0.04, 0.04, 0.7), 0x222222);
    P(B, box(0.88, 0.8, 0, 0.04, 0.1, 0.3), 0xe8e0b0);
    for (const [x, z] of [[0.62, -0.55], [0.62, 0.55], [-0.6, -0.55], [-0.6, 0.55]]) addWheel(x, 0.34, z, 0.34, 0.3);
    seat.set(-0.1, 1.65, 0);
    wreckSize = [1.8, 0.8, 1.1];
  } else if (kind === 'truck') {
    const col = convoy ? 0x4a4d48 : 0x4e5636;
    P(B, box(0, 0.95, 0, 5.2, 0.35, 1.95), 0x2a2a26, 0.05, 61);
    P(B, box(1.95, 1.75, 0, 1.25, 1.35, 1.95), col, 0.06, 62);
    P(B, box(2.4, 1.3, 0, 0.5, 0.5, 1.9), col, 0.06, 63);
    P(B, box(2.58, 2.05, 0, 0.04, 0.6, 1.7), 0x8fa6aa, 0.02);
    P(B, box(2.66, 1.2, -0.7, 0.04, 0.16, 0.24), 0xe8e0b0);
    P(B, box(2.66, 1.2, 0.7, 0.04, 0.16, 0.24), 0xe8e0b0);
    P(B, box(-0.75, 1.35, 0, 3.6, 0.5, 2.0), col, 0.06, 64);
    if (convoy) {
      P(B, box(-0.75, 2.2, 0, 3.6, 1.4, 2.0), 0x3f423d, 0.06, 65);
      P(B, box(1.95, 2.48, 0, 1.2, 0.08, 1.9), 0x3f423d);
    } else {
      const cover = new THREE.CylinderGeometry(1.0, 1.0, 3.6, 10, 1, false, 0, Math.PI);
      cover.rotateZ(Math.PI / 2);
      cover.rotateX(Math.PI / 2);
      cover.scale(1, 1.15, 1);
      cover.translate(-0.75, 1.6, 0);
      cover.rotateY(0);
      P(B, cover, 0x5d6040, 0.08, 66);
    }
    for (const [x, z] of [[1.9, -0.95], [1.9, 0.95], [-0.9, -0.95], [-0.9, 0.95], [-1.9, -0.95], [-1.9, 0.95]]) addWheel(x, 0.52, z, 0.52, 0.34);
    if (convoy) {
      const tg = new THREE.Group();
      tg.position.set(-0.6, 3.05, 0);
      const pg = new THREE.Group();
      tg.add(pg);
      const wm = weaponModel('mounted');
      pg.add(wm.group);
      muzzle = wm.muzzle;
      turret = tg;
      turretPitch = pg;
      body.add(tg);
    }
    seat.set(1.9, 2.45, -0.45);
    wreckSize = [5, 1.6, 2];
  } else {
    const col = 0x5a6a5e;
    const s = new THREE.Shape();
    s.moveTo(-1.75, -0.72);
    s.lineTo(0.9, -0.72);
    s.quadraticCurveTo(1.7, -0.6, 1.95, 0);
    s.quadraticCurveTo(1.7, 0.6, 0.9, 0.72);
    s.lineTo(-1.75, 0.72);
    s.lineTo(-1.75, -0.72);
    const hull = new THREE.ExtrudeGeometry(s, { depth: 0.55, bevelEnabled: false });
    hull.rotateX(-Math.PI / 2);
    hull.translate(0, -0.15, 0);
    P(B, hull, col, 0.06, 71);
    P(B, box(-0.2, 0.42, 0, 2.6, 0.06, 1.3), 0x3a3a34);
    P(B, box(-1.9, 0.55, 0, 0.3, 0.7, 0.3), 0x222222);
    P(B, box(-0.4, 0.55, 0, 0.4, 0.25, 1.2), 0x4a3c2c);
    seat.set(-1.0, 1.35, 0);
    wreckSize = [3, 0.6, 1.4];
  }
  const shell = mesh(B);
  body.add(shell);
  const live: THREE.Object3D[] = [...body.children];
  const wreckGeo: Parts = [];
  P(wreckGeo, box(0, wreckSize[1] / 2 + 0.2, 0, wreckSize[0], wreckSize[1], wreckSize[2]), 0x1c1a18, 0.3, 81);
  P(wreckGeo, box(-0.3, wreckSize[1] + 0.35, 0.1, wreckSize[0] * 0.5, 0.4, wreckSize[2] * 0.7), 0x141210, 0.3, 82);
  const wreck = mesh(wreckGeo);
  wreck.visible = false;
  root.add(wreck);
  return { root, body, wheels, turret, turretPitch, muzzle, seat, wreck, live };
}

// ---------- obiecte ----------

export interface PropModel {
  root: THREE.Group;
  live: THREE.Object3D;
  wreck: THREE.Object3D | null;
  bulb: THREE.Mesh | null;
  rotor?: THREE.Object3D;
  flame?: THREE.Object3D;
}

export function propModel(kind: PropKind, tag: string | null): PropModel {
  const root = new THREE.Group();
  const L: Parts = [];
  const W: Parts = [];
  let bulb: THREE.Mesh | null = null;
  let rotor: THREE.Object3D | undefined, flame: THREE.Object3D | undefined;
  const extra: THREE.Object3D[] = [];
  switch (kind) {
    case 'barrel': {
      const c = tag ? 0x8a2a1c : 0x9a3420;
      P(L, cyl(0, 0.45, 0, 0.3, 0.3, 0.9, 12), c, 0.06, 101);
      P(L, cyl(0, 0.3, 0, 0.31, 0.31, 0.04, 12), 0x3a2a20);
      P(L, cyl(0, 0.62, 0, 0.31, 0.31, 0.04, 12), 0x3a2a20);
      P(W, cyl(0, 0.2, 0, 0.32, 0.25, 0.4, 8, true), 0x151311, 0.3);
      break;
    }
    case 'fueltank': {
      P(L, cyl(0, 2.3, 0, 2.2, 2.2, 4.6, 20), 0xc8c6ba, 0.04, 102);
      P(L, cyl(0, 4.65, 0, 2.0, 2.2, 0.2, 20), 0xaaa89e);
      P(L, cyl(0, 1.2, 0, 2.23, 2.23, 0.12, 20), 0x8a3a24);
      P(L, cyl(0, 3.4, 0, 2.23, 2.23, 0.12, 20), 0x8a3a24);
      for (let i = 0; i < 9; i++) P(L, box(2.28, 0.3 + i * 0.5, 0, 0.04, 0.04, 0.5), 0x555550);
      P(L, box(2.3, 2.3, -0.25, 0.04, 4.6, 0.04), 0x555550);
      P(L, box(2.3, 2.3, 0.25, 0.04, 4.6, 0.04), 0x555550);
      P(L, cyl(1.6, 0.4, 1.4, 0.12, 0.12, 0.8, 6), 0x444440);
      P(W, cyl(0, 0.8, 0, 2.0, 2.3, 1.6, 12, true), 0x141210, 0.4);
      P(W, box(0.5, 0.3, 0.6, 2.5, 0.6, 1.5, 0.4), 0x1a1816, 0.3);
      break;
    }
    case 'crate': {
      P(L, box(0, 0.45, 0, 0.9, 0.9, 0.9), 0x7a5a36, 0.12, 103);
      P(L, box(0, 0.45, 0.455, 0.92, 0.12, 0.02), 0x5a4026);
      P(L, box(0, 0.45, -0.455, 0.92, 0.12, 0.02), 0x5a4026);
      P(L, box(0.455, 0.45, 0, 0.02, 0.12, 0.92), 0x5a4026);
      P(L, box(-0.455, 0.45, 0, 0.02, 0.12, 0.92), 0x5a4026);
      P(W, box(0.1, 0.06, 0, 0.9, 0.12, 0.5, 0.6), 0x4a3420, 0.3);
      break;
    }
    case 'generator': {
      P(L, box(0, 0.6, 0, 1.7, 1.1, 1.0), 0x3d4a30, 0.08, 104);
      P(L, box(0, 0.06, 0, 1.9, 0.12, 1.1), 0x2a2a26);
      P(L, box(0.86, 0.75, 0, 0.04, 0.5, 0.6), 0x22251e);
      P(L, cyl(-0.6, 1.5, 0.3, 0.06, 0.06, 0.8, 6), 0x2a2a28);
      P(L, box(0.2, 1.2, 0, 0.8, 0.1, 0.6), 0xb8a034);
      P(W, box(0, 0.35, 0, 1.6, 0.7, 0.9), 0x161512, 0.3);
      break;
    }
    case 'antenna': {
      const H = 24;
      for (const [x, z] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) {
        const g = cyl(0, H / 2, 0, 0.05, 0.09, H, 5);
        const top = 0.15;
        // stâlpii se apropie spre vârf
        const pos = g.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i);
          const k = 1 - (y / H) * (1 - top);
          pos.setX(i, pos.getX(i) + x * k);
          pos.setZ(i, pos.getZ(i) + z * k);
        }
        g.computeVertexNormals();
        P(L, g, 0xa8a8a0, 0.05);
      }
      for (let y = 1.5; y < H; y += 2.2) {
        const k = 1 - (y / H) * 0.85;
        P(L, box(0, y, -0.9 * k, 1.8 * k, 0.05, 0.05), 0xb03a2a);
        P(L, box(0, y, 0.9 * k, 1.8 * k, 0.05, 0.05), 0xb03a2a);
        P(L, box(-0.9 * k, y, 0, 0.05, 0.05, 1.8 * k), 0xb03a2a);
        P(L, box(0.9 * k, y, 0, 0.05, 0.05, 1.8 * k), 0xb03a2a);
      }
      P(L, cyl(0.45, 14, 0, 0.6, 0.6, 0.1, 12).rotateZ(Math.PI / 2).translate(0.2, 0, 0), 0xd0d0c8);
      P(L, box(0, 0.5, 0, 2.6, 1, 2.6), 0x6a6a62);
      const red = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), GLOW(0xff3020));
      red.position.y = H + 0.2;
      extra.push(red);
      P(W, box(0, 0.5, 0, 2.6, 1, 2.6), 0x2a2a26, 0.2);
      P(W, box(0.5, 2.5, 0, 0.3, 5, 0.3, 0.3).rotateZ(0.3), 0x1a1a18, 0.2);
      P(W, box(-2, 0.3, 1, 6, 0.3, 0.4, 0.8), 0x1a1a18, 0.2);
      break;
    }
    case 'siren': {
      P(L, cyl(0, 2, 0, 0.06, 0.08, 4, 6), 0x4a4a44);
      P(L, box(0, 4.0, 0, 0.3, 0.3, 0.3), 0x5a5a52);
      P(L, new THREE.ConeGeometry(0.28, 0.5, 10, 1, true).rotateZ(-Math.PI / 2).translate(0.38, 4.0, 0), 0x8a8a80);
      P(L, new THREE.ConeGeometry(0.28, 0.5, 10, 1, true).rotateZ(Math.PI / 2).translate(-0.38, 4.0, 0), 0x8a8a80);
      P(W, cyl(0, 2, 0, 0.06, 0.08, 4, 6), 0x2a2a28);
      break;
    }
    case 'lamp': {
      P(L, cyl(0, 2.2, 0, 0.06, 0.09, 4.4, 6), 0x3a3a36);
      P(L, box(0.35, 4.4, 0, 0.8, 0.06, 0.06), 0x3a3a36);
      P(L, new THREE.ConeGeometry(0.25, 0.22, 10, 1, true).translate(0.72, 4.32, 0), 0x2e2e2a);
      bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), GLOW(0xffe4a0));
      bulb.position.set(0.72, 4.22, 0);
      extra.push(bulb);
      P(W, cyl(0, 2.2, 0, 0.06, 0.09, 4.4, 6), 0x2a2a26);
      break;
    }
    case 'tower': {
      const D = 5;
      for (const [x, z] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) {
        P(L, cyl(x, (D + 2.5) / 2, z, 0.1, 0.12, D + 2.5, 6), 0x5a4630);
      }
      P(L, box(0, D - 0.1, 0, 3.0, 0.2, 3.0), 0x6a5236, 0.1);
      for (const s of [-1, 1]) {
        P(L, box(0, D + 0.55, s * 1.45, 3.0, 0.08, 0.08), 0x5a4630);
        P(L, box(s * 1.45, D + 0.55, 0, 0.08, 0.08, 3.0), 0x5a4630);
        P(L, box(0, D + 0.3, s * 1.45, 3.0, 0.5, 0.05), 0x6a5a40);
      }
      P(L, box(0, D + 2.6, 0, 3.4, 0.15, 3.4), 0x4a4a3a);
      for (let y = 0.6; y < D; y += 0.5) P(L, box(1.6, y, 0, 0.05, 0.05, 0.5), 0x5a4630);
      P(L, box(1.6, D / 2, -0.25, 0.05, D, 0.05), 0x5a4630);
      P(L, box(1.6, D / 2, 0.25, 0.05, D, 0.05), 0x5a4630);
      for (let i = 0; i < 2; i++) P(L, box(0, D * 0.45, 0, 0.06, 0.06, 3.6).rotateX(i ? 0.85 : -0.85).translate(1.3 * (i ? 1 : -1), 0, 0), 0x5a4630);
      break;
    }
    case 'heli': {
      const col = 0x434d36;
      P(L, box(0.5, 1.55, 0, 3.6, 1.6, 1.8), col, 0.05, 105);
      P(L, box(2.55, 1.35, 0, 0.7, 1.1, 1.6), col, 0.05, 106);
      P(L, box(2.3, 1.8, 0, 1.0, 0.7, 1.7), 0x6f8a90, 0.03);
      P(L, box(-2.8, 1.85, 0, 4.2, 0.35, 0.35), col, 0.05, 107);
      P(L, box(-4.8, 2.45, 0, 0.6, 1.3, 0.12), col);
      P(L, box(0.4, 2.5, 0, 1.6, 0.4, 1.0), 0x353d2b);
      P(L, box(0.5, 0.2, -1.0, 3.6, 0.08, 0.1), 0x222222);
      P(L, box(0.5, 0.2, 1.0, 3.6, 0.08, 0.1), 0x222222);
      for (const [x, z] of [[-0.5, -1], [1.5, -1], [-0.5, 1], [1.5, 1]]) P(L, box(x, 0.5, z * 0.85, 0.08, 0.7, 0.08).rotateX(z * 0.35).translate(0, 0, 0), 0x222222);
      const R: Parts = [];
      P(R, box(0, 0, 0, 12, 0.05, 0.35), 0x1d1d1c);
      P(R, box(0, 0, 0, 0.35, 0.05, 12), 0x1d1d1c);
      P(R, cyl(0, -0.1, 0, 0.15, 0.15, 0.3, 8), 0x1d1d1c);
      rotor = mesh(R);
      rotor.position.set(0.4, 2.85, 0);
      extra.push(rotor);
      break;
    }
    case 'cage': {
      for (let i = 0; i < 6; i++) {
        const t = (i / 5) * 2 - 1;
        P(L, cyl(t * 0.95, 1.1, -0.95, 0.03, 0.03, 2.2, 5), 0x6a5a3a);
        P(L, cyl(t * 0.95, 1.1, 0.95, 0.03, 0.03, 2.2, 5), 0x6a5a3a);
        P(L, cyl(-0.95, 1.1, t * 0.95, 0.03, 0.03, 2.2, 5), 0x6a5a3a);
        P(L, cyl(0.95, 1.1, t * 0.95, 0.03, 0.03, 2.2, 5), 0x6a5a3a);
      }
      P(L, box(0, 2.22, 0, 2.1, 0.1, 2.1), 0x5a4a30);
      P(L, box(0, 0.05, 0, 2.0, 0.1, 2.0), 0x4a3a26);
      P(W, box(0.6, 0.06, 0, 2.0, 0.1, 2.0, 0.3), 0x4a3a26);
      for (let i = 0; i < 5; i++) P(W, cyl(0, 0.05, 0, 0.03, 0.03, 2.0, 5).rotateZ(Math.PI / 2).translate(0.2, 0.08, -0.8 + i * 0.4), 0x6a5a3a);
      break;
    }
    case 'sandbag': {
      for (let row = 0; row < 3; row++) {
        for (let i = -2; i <= 2; i++) {
          const x = i * 0.46 + (row % 2) * 0.23;
          if (Math.abs(x) > 1.1) continue;
          const g = new THREE.SphereGeometry(0.3, 8, 5);
          g.scale(0.82, 0.48, 1.0);
          g.translate(0, 0.16 + row * 0.27, x);
          P(L, g, 0x9a8a60, 0.12, 110 + row * 7 + i);
        }
      }
      break;
    }
    case 'tent': {
      const s = new THREE.Shape();
      s.moveTo(-1.5, 0);
      s.lineTo(1.5, 0);
      s.lineTo(0, 2.2);
      s.lineTo(-1.5, 0);
      const g = new THREE.ExtrudeGeometry(s, { depth: 3.4, bevelEnabled: false });
      g.translate(0, 0, -1.7);
      P(L, g, 0x5d6440, 0.1, 120);
      break;
    }
    case 'campfire': {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const st = new THREE.DodecahedronGeometry(0.16, 0);
        st.translate(Math.cos(a) * 0.55, 0.08, Math.sin(a) * 0.55);
        P(L, st, 0x6a6660, 0.2, 130 + i);
      }
      for (let i = 0; i < 3; i++) P(L, cyl(0, 0.15, 0, 0.06, 0.06, 0.8, 5).rotateZ(Math.PI / 2 - 0.3).rotateY((i / 3) * Math.PI * 2).translate(0, 0.1, 0), 0x3a2a1a);
      const F = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.22 - i * 0.05, 0.7 - i * 0.12, 6), new THREE.MeshBasicMaterial({ color: C([0xff8a20, 0xffb040, 0xffe080][i]), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
        cone.position.y = 0.35 - i * 0.04;
        cone.rotation.y = i;
        F.add(cone);
      }
      flame = F;
      extra.push(F);
      break;
    }
    case 'statue': {
      P(L, box(0, 0.4, 0, 1.6, 0.8, 1.6), 0x8a8470, 0.12, 140);
      P(L, box(0, 1.5, 0, 0.8, 1.4, 0.6), 0x9a9278, 0.15, 141);
      P(L, box(0, 2.5, 0, 0.5, 0.6, 0.5), 0x9a9278, 0.15, 142);
      P(L, box(0, 2.9, 0, 0.9, 0.2, 0.7), 0x8a8470, 0.15, 143);
      P(L, box(0.45, 1.6, 0, 0.2, 1.0, 0.2).rotateZ(-0.2), 0x9a9278, 0.15, 144);
      P(L, box(-0.45, 1.6, 0, 0.2, 1.0, 0.2).rotateZ(0.2), 0x9a9278, 0.15, 145);
      break;
    }
    case 'radio_table': {
      P(L, box(0, 0.75, 0, 1.2, 0.06, 0.7), 0x6a4a2e);
      for (const [x, z] of [[-0.55, -0.3], [0.55, -0.3], [-0.55, 0.3], [0.55, 0.3]]) P(L, box(x, 0.37, z, 0.06, 0.74, 0.06), 0x5a3e26);
      break;
    }
  }
  const live = new THREE.Group();
  if (L.length) live.add(mesh(L, kind === 'tent' ? VC_DS : VC));
  for (const e of extra) live.add(e);
  root.add(live);
  let wreck: THREE.Object3D | null = null;
  if (W.length) {
    wreck = mesh(W);
    wreck.visible = false;
    root.add(wreck);
  }
  return { root, live, wreck, bulb, rotor, flame };
}

// ---------- lucruri de pe jos ----------

export function pickupModel(kind: string, weapon?: string, item?: string): THREE.Object3D {
  if (kind === 'weapon' && weapon) {
    const w = weaponModel(weapon as WeaponId).group;
    w.rotation.x = Math.PI / 2;
    w.position.y = 0.06;
    const g = new THREE.Group();
    g.add(w);
    return g;
  }
  const L: Parts = [];
  switch (kind) {
    case 'ammo':
      P(L, box(0, 0.12, 0, 0.36, 0.24, 0.2), 0x4a5530, 0.08);
      P(L, box(0, 0.25, 0, 0.1, 0.03, 0.05), 0x2a2a24);
      break;
    case 'arrow':
      P(L, cyl(0, 0, 0, 0.008, 0.008, 0.7, 4).rotateZ(Math.PI / 2).translate(0, 0.03, 0), 0x8a6a40);
      break;
    case 'medkit':
      P(L, box(0, 0.1, 0, 0.36, 0.2, 0.24), 0xe8e4da, 0.04);
      P(L, box(0, 0.205, 0, 0.2, 0.012, 0.05), 0xc02020);
      P(L, box(0, 0.205, 0, 0.05, 0.012, 0.16), 0xc02020);
      break;
    case 'armor':
      P(L, box(0, 0.08, 0, 0.5, 0.14, 0.42), 0x2e3324, 0.1);
      break;
    case 'grenade':
      P(L, new THREE.SphereGeometry(0.07, 8, 6).translate(0, 0.07, 0), 0x3d4a2a);
      P(L, new THREE.SphereGeometry(0.07, 8, 6).translate(0.18, 0.07, 0.05), 0x3d4a2a);
      break;
    case 'charge':
      P(L, box(0, 0.08, 0, 0.3, 0.16, 0.2), 0x8a7a50);
      break;
    case 'item':
      if (item === 'radio') {
        P(L, box(0, 0.2, 0, 0.4, 0.4, 0.25), 0x3a4030);
        P(L, cyl(0.12, 0.6, 0.05, 0.01, 0.01, 0.5, 4), 0x222222);
        P(L, box(0.1, 0.3, 0.13, 0.12, 0.08, 0.01), 0x88aa66);
      } else if (item === 'docs') {
        P(L, box(0, 0.04, 0, 0.36, 0.08, 0.27), 0x6a4a2a);
        P(L, box(0, 0.09, 0, 0.32, 0.01, 0.24), 0xd8d0b8);
      } else {
        P(L, box(0, 0.3, 0, 0.45, 0.6, 0.32), 0x4a5032, 0.1);
        P(L, box(0.1, 0.18, 0, 0.2, 0.25, 0.36), 0x3e442a);
      }
      break;
  }
  const m = mesh(L);
  const g = new THREE.Group();
  g.add(m);
  return g;
}

export const beamTexture = (): THREE.Texture => TX.beamTexture();
