import { angDiff, clamp, dist, turnTo } from '../core/math';
import { M } from '../world/terrain';
import { T, TP } from '../world/tiles';
import type { Game } from './game';
import { GRAV, dir3, eyeHeight } from './phys';
import type { Enemy, Input, Player } from './types';
import { WEAPONS, type Slot, type WeaponId } from './weapons';

/** Vitezele eroului, în px/s (o dală = 2 m = 32 px). */
export const SPEED = { crouch: 42, walk: 74, sprint: 120 };
export const JUMP_V = 6.2 * M;
export const PITCH_MAX = 1.45;

export function currentWeapon(p: Player): WeaponId {
  if (p.slot === 'side' && p.side) return p.side;
  if (p.slot === 'main' && p.main) return p.main;
  return 'knife';
}

export function startReload(g: Game): boolean {
  const p = g.player;
  const wid = currentWeapon(p);
  const def = WEAPONS[wid];
  if (!def.ammo || p.reloadT > 0) return false;
  const mag = p.mags[wid] ?? 0;
  if (mag >= def.mag) return false;
  if (p.ammo[def.ammo] <= 0 && !g.infiniteAmmo) return false;
  p.reloadT = def.reload;
  g.emit({ type: 'reload', weapon: wid });
  return true;
}

function finishReload(g: Game) {
  const p = g.player;
  const wid = currentWeapon(p);
  const def = WEAPONS[wid];
  if (!def.ammo) return;
  const mag = p.mags[wid] ?? 0;
  if (g.infiniteAmmo) {
    p.mags[wid] = def.mag;
    return;
  }
  const take = Math.min(def.mag - mag, p.ammo[def.ammo]);
  p.ammo[def.ammo] -= take;
  p.mags[wid] = mag + take;
}

function switchSlot(p: Player, s: Slot) {
  if (s === p.slot) return;
  if (s === 'side' && !p.side) return;
  if (s === 'main' && !p.main) return;
  p.slot = s;
  p.reloadT = 0;
  p.cooldown = Math.max(p.cooldown, 0.35);
}

function melee(g: Game) {
  const p = g.player;
  if (p.meleeT > 0) return;
  p.meleeT = 0.42;
  let best: Enemy | null = null, bd = 50;
  for (const e of g.enemies) {
    if (e.dead || e.vehicle) continue;
    const d = dist(p.x, p.y, e.x, e.y);
    if (d > bd) continue;
    if (Math.abs(e.z - p.z) > 1.4 * M) continue;
    if (Math.abs(angDiff(p.angle, Math.atan2(e.y - p.y, e.x - p.x))) > 0.9) continue;
    best = e;
    bd = d;
  }
  if (!best) {
    g.emit({ type: 'melee', x: p.x, y: p.y, kill: false });
    return;
  }
  const e = best;
  const behind = Math.abs(angDiff(e.angle, Math.atan2(p.y - e.y, p.x - e.x))) > 1.9;
  const unaware = e.state !== 'combat' && e.aware < 0.9;
  if (behind || unaware) {
    g.damageEnemy(e, 999, p.x, p.y, 'player', true, true);
    g.emit({ type: 'melee', x: e.x, y: e.y, kill: true });
    g.emit({ type: 'hit', x: e.x, y: e.y, z: e.z + 1.3 * M, angle: p.angle, blood: true, fromPlayer: true, kill: true });
    g.noise(p.x, p.y, 45, 'step', 'player');
  } else {
    g.damageEnemy(e, WEAPONS.knife.dmg, p.x, p.y, 'player', false, true);
    g.emit({ type: 'melee', x: e.x, y: e.y, kill: e.dead });
    g.emit({ type: 'hit', x: e.x, y: e.y, z: e.z + 1.2 * M, angle: p.angle, blood: true, fromPlayer: true, kill: e.dead });
    g.noise(p.x, p.y, 90, 'step', 'player');
  }
}

/** Punctul din care pleacă gloanțele eroului (ochii). */
export function eyePos(p: Player) {
  return { x: p.x, y: p.y, z: p.z + eyeHeight(p) };
}

function fire(g: Game, wid: WeaponId) {
  const p = g.player;
  const def = WEAPONS[wid];
  const mag = p.mags[wid] ?? 0;
  if (!g.infiniteAmmo) p.mags[wid] = mag - 1;
  const moveF = p.sprinting ? 2.2 : p.moving > 0.2 ? 1.4 : 1;
  const adsF = 1 - p.ads * (def.id === 'sniper' ? 0.9 : 0.6);
  const spread = (def.spread * (p.crouch ? 0.65 : 1) * moveF + p.recoil) * adsF;
  const eye = eyePos(p);
  for (let i = 0; i < def.pellets; i++) {
    const ry = (g.rng.next() + g.rng.next() - 1) * spread;
    const rp = (g.rng.next() + g.rng.next() - 1) * spread * 0.7;
    g.spawnBullet(eye.x, eye.y, eye.z - 0.05 * M, p.angle + ry, p.pitch + rp, def, 'player', 0);
  }
  p.recoil = Math.min(0.18, p.recoil + def.recoil * 0.35);
  p.kick += def.recoil * (p.ads > 0.5 ? 0.45 : 0.7) * (p.crouch ? 0.75 : 1);
  p.cooldown = 1 / def.rate;
  g.stats.shots++;
  g.noise(p.x, p.y, def.noise, 'shot', 'player');
  if (def.noise > 200) p.lastLoudShot = g.time;
  g.emit({ type: 'shot', x: eye.x, y: eye.y, z: eye.z, weapon: wid, angle: p.angle, pitch: p.pitch, team: 'player', owner: 0 });
  if ((p.mags[wid] ?? 0) <= 0) startReload(g);
}

function vertical(g: Game, p: Player, input: Input, dt: number) {
  const hf = g.world.hf;
  const ground = hf.ground(p.x, p.y);
  if (p.onGround) {
    if (input.jump && !p.crouch) {
      p.vz = JUMP_V;
      p.onGround = false;
      g.noise(p.x, p.y, 70, 'step', 'player');
    } else if (p.z - ground < 0.6 * M) {
      // lipit de pantă la coborâre
      p.z = ground;
      p.vz = 0;
      return;
    } else p.onGround = false;
  }
  p.vz -= GRAV * 1.6 * dt;
  p.z += p.vz * dt;
  if (p.z <= ground) {
    const fall = -p.vz;
    p.z = ground;
    p.vz = 0;
    p.onGround = true;
    if (fall > 9 * M) g.damagePlayer((fall - 9 * M) * 0.5, p.x, p.y, true);
    if (fall > 3 * M) {
      const tile = g.grid.tileAt(p.x, p.y);
      g.emit({ type: 'step', x: p.x, y: p.y, water: tile === T.SHALLOW || tile === T.MUD });
    }
  }
}

export function updatePlayer(g: Game, input: Input, dt: number) {
  const p = g.player;
  if (p.dead) return;
  p.cooldown -= dt;
  p.hurtT -= dt;
  p.meleeT -= dt;
  p.healT -= dt;
  p.recoil = Math.max(0, p.recoil - dt * 0.45);
  if (p.reloadT > 0) {
    p.reloadT -= dt;
    if (p.reloadT <= 0) finishReload(g);
  }
  if (input.heal && p.medkits > 0 && p.hp < p.maxHp && p.healT <= 0) {
    p.medkits--;
    p.hp = Math.min(p.maxHp, p.hp + 50);
    p.healT = 1;
    g.emit({ type: 'pickup', label: 'Te-ai bandajat (+50 viață)' });
  }
  p.angle = input.yaw;
  p.pitch = clamp(input.pitch, -PITCH_MAX, PITCH_MAX);

  const v = p.vehicle;
  if (v) {
    p.x = v.x;
    p.y = v.y;
    p.z = v.z + 0.5 * M;
    p.vz = 0;
    p.onGround = true;
    p.ads = 0;
    p.moving = Math.abs(v.speed) / 120;
    p.crouch = false;
    p.sprinting = false;
    if (v.kind === 'jeep' && !v.dead) {
      v.turretAngle = turnTo(v.turretAngle, input.yaw, 7 * dt);
      v.turretPitch = clamp(input.pitch, -0.35, 0.6);
      v.mountedCd -= dt;
      if (input.fire && v.mountedCd <= 0) {
        const def = WEAPONS.mounted;
        v.mountedCd = 1 / def.rate;
        const tx = v.x - Math.cos(v.angle) * 8, ty = v.y - Math.sin(v.angle) * 8, tz = v.z + 2.3 * M;
        const r = (g.rng.next() + g.rng.next() - 1) * def.spread;
        const rp = (g.rng.next() + g.rng.next() - 1) * def.spread * 0.5;
        g.spawnBullet(tx, ty, tz, v.turretAngle + r, v.turretPitch + rp, def, 'player', 0);
        g.stats.shots++;
        g.noise(v.x, v.y, def.noise, 'shot', 'player');
        p.lastLoudShot = g.time;
        g.emit({ type: 'shot', x: tx + Math.cos(v.turretAngle) * 26, y: ty + Math.sin(v.turretAngle) * 26, z: tz, weapon: 'mounted', angle: v.turretAngle, pitch: v.turretPitch, team: 'player', owner: 0 });
      }
    }
    return;
  }

  // arme
  if (input.slot) switchSlot(p, input.slot);
  if (input.cycle) {
    const order: Slot[] = ['melee', 'side', 'main'].filter((s) => s === 'melee' || (s === 'side' && p.side) || (s === 'main' && p.main)) as Slot[];
    const i = order.indexOf(p.slot);
    switchSlot(p, order[(i + (input.cycle > 0 ? 1 : order.length - 1)) % order.length]);
  }

  // mișcare, relativă la privire
  let fwd = -input.my, side = input.mx;
  const len = Math.hypot(fwd, side);
  if (len > 1) {
    fwd /= len;
    side /= len;
  }
  if (input.crouch) p.crouch = !p.crouch;
  p.sprinting = input.sprint && fwd > 0.3 && !input.aim;
  if (p.sprinting) p.crouch = false;
  const wid = currentWeapon(p);
  const def = WEAPONS[wid];
  const aimable = wid !== 'knife' && !p.sprinting && p.reloadT <= 0;
  p.ads = clamp(p.ads + (input.aim && aimable ? 1 : -1) * dt * 7, 0, 1);
  const ca = Math.cos(p.angle), sa = Math.sin(p.angle);
  const mx = ca * fwd - sa * side, my = sa * fwd + ca * side;
  const tile = g.grid.tileAt(p.x, p.y);
  let speed = p.crouch ? SPEED.crouch : p.sprinting ? SPEED.sprint : SPEED.walk;
  speed *= Math.max(0.45, 0.35 + 0.65 * TP[tile].speed) * def.weight * (p.reloadT > 0 ? 0.85 : 1) * (1 - p.ads * 0.4);
  const k = Math.min(1, (p.onGround ? 12 : 2) * dt);
  p.vx += (mx * speed - p.vx) * k;
  p.vy += (my * speed - p.vy) * k;
  g.moveActor(p, p.vx * dt, p.vy * dt);
  vertical(g, p, input, dt);
  const sp = Math.hypot(p.vx, p.vy);
  p.moving = sp / SPEED.walk;
  p.walk += dt * sp * 0.13;
  if (p.moving > 0.15 && p.onGround) {
    p.stepT -= dt;
    if (p.stepT <= 0) {
      p.stepT = p.sprinting ? 0.3 : p.crouch ? 0.6 : 0.42;
      const water = tile === T.SHALLOW || tile === T.MUD;
      if (!p.crouch) g.noise(p.x, p.y, p.sprinting ? 170 : water ? 90 : 55, 'step', 'player');
      g.emit({ type: 'step', x: p.x, y: p.y, water });
    }
  }

  // tragere
  if (input.knife) melee(g);
  else if (wid === 'knife') {
    if (input.firePressed) melee(g);
  } else {
    if (input.reload) startReload(g);
    const want = (def.auto ? input.fire : input.firePressed) && !p.sprinting;
    if (want && p.cooldown <= 0 && p.reloadT <= 0) {
      if ((p.mags[wid] ?? 0) <= 0) {
        if (!startReload(g)) {
          g.emit({ type: 'empty' });
          p.cooldown = 0.35;
        }
      } else fire(g, wid);
    }
  }
  if (input.grenade && p.grenades > 0 && p.cooldown <= 0) {
    p.grenades--;
    p.cooldown = 0.6;
    const e = eyePos(p);
    const d = dir3(p.angle, p.pitch + 0.18);
    const s = 15.5 * M;
    g.throwGrenade(e.x + d.x * 8, e.y + d.y * 8, e.z, d.x * s + p.vx * 0.5, d.y * s + p.vy * 0.5, d.z * s, 'player', 0);
  }
}
