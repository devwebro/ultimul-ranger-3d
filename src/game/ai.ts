import { passWalk } from '../core/grid';
import { angDiff, dist, turnTo, type Vec } from '../core/math';
import { M } from '../world/terrain';
import { TP } from '../world/tiles';
import type { Game } from './game';
import { BODY_CROUCH, BODY_STAND, enemyHeight } from './phys';
import type { Enemy, Vec3 } from './types';
import { WEAPONS } from './weapons';

/** Inamicii merg mai încet decât în 2D: o dală are 2 m. */
const SPEED_K = 0.6;

/** Ochii inamicului. */
export function enemyEye(e: Enemy): Vec3 {
  return { x: e.x, y: e.y, z: e.z + enemyHeight(e) * 0.9 };
}

/** Cât de bine vede inamicul punctul (0..1). */
export function visibilityOf(g: Game, e: Enemy, x: number, y: number, z: number, cover: number, big: boolean): number {
  const dx = x - e.x, dy = y - e.y;
  const d = Math.hypot(dx, dy);
  const il = g.illum(x, y);
  let range = (e.kind === 'sniper' ? 1050 : e.kind === 'dog' ? 380 : 560) * 1.3 * (0.4 + 0.6 * il);
  const toT = Math.atan2(dy, dx);
  const a = Math.abs(angDiff(e.angle, toT));
  // lanterna, noaptea
  if (g.tod === 'night' && e.kind !== 'dog' && a < 0.38 && d < 520) {
    range = Math.max(range, 560);
    cover *= 0.55;
  }
  if (big) range *= 1.35;
  if (d > range) return 0;
  let af = a < 0.95 ? 1 : a < 1.9 ? (d < 180 ? 0.4 : 0) : d < 45 && !g.player.crouch ? 0.3 : 0;
  if (e.seat === 'gunner' || ((e.state === 'combat' || e.state === 'search') && a < 1.7)) af = Math.max(af, 0.9);
  if (af <= 0) return 0;
  const op = g.grid.losOpacity(e.x, e.y, x, y);
  if (op >= 1) return 0;
  const eye = enemyEye(e);
  if (g.world.hf.blocks(eye.x, eye.y, eye.z, x, y, z)) return 0;
  const df = 1 - Math.pow(d / range, 2) * 0.8;
  let v = af * df * (1 - cover) * (1 - op * 0.8);
  if (d < 60 && cover < 0.85 && a < 1.9) v = Math.max(v, 0.9);
  return v;
}

function perceive(g: Game, e: Enemy, dt: number) {
  e.canSee = false;
  e.target = null;
  const p = g.player;
  let best = 0;
  let tgt: Vec3 | null = null;
  let isPlayer = false;
  if (!p.dead && g.state === 'playing') {
    const px = p.vehicle ? p.vehicle.x : p.x, py = p.vehicle ? p.vehicle.y : p.y;
    const pz = p.vehicle ? p.vehicle.z + 1.2 * M : p.z + (p.crouch ? BODY_CROUCH : BODY_STAND) * 0.7;
    let v = visibilityOf(g, e, px, py, pz, p.cover, !!p.vehicle);
    if (e.kind === 'dog') {
      const d = dist(e.x, e.y, px, py);
      if (d < 170 && g.grid.losOpacity(e.x, e.y, px, py) < 1) v = Math.max(v, 0.7 * (1 - d / 170) + 0.2);
    }
    if (v > best) {
      best = v;
      tgt = { x: px, y: py, z: pz };
      isPlayer = true;
    }
  }
  for (const a of g.allies) {
    if (a.state !== 'follow' || a.riding) continue;
    if (Math.abs(a.x - e.x) > 700 || Math.abs(a.y - e.y) > 700) continue;
    const az = a.z + 1.2 * M;
    const v = visibilityOf(g, e, a.x, a.y, az, 0.2, false) * 0.85;
    if (v > best + 0.15) {
      best = v;
      tgt = { x: a.x, y: a.y, z: az };
      isPlayer = false;
    }
  }
  if (best > 0.03 && tgt) {
    e.target = tgt;
    const rate = (e.kind === 'officer' ? 2.7 : e.kind === 'dog' ? 3 : 2.2) * g.diff.detect;
    if (e.state === 'combat' || e.state === 'alarm') {
      e.aware = 1;
      e.canSee = true;
    } else {
      const before = e.aware;
      e.aware = Math.min(1.2, e.aware + best * rate * dt);
      if (e.aware >= 0.4) e.investigate = { x: tgt.x, y: tgt.y };
      if (before < 1 && e.aware >= 1) e.canSee = true;
    }
    if (e.aware >= 1) {
      e.canSee = true;
      if (isPlayer) {
        g.lastSeenGlobal = g.time;
        g.lastKnownGlobal = { x: tgt.x, y: tgt.y };
      }
    }
  } else if (e.state !== 'combat' && e.state !== 'alarm') {
    e.aware = Math.max(0, e.aware - (e.state === 'search' ? 0.05 : 0.12) * dt);
  }
}

function enterCombat(g: Game, e: Enemy) {
  if (e.state !== 'search' && e.state !== 'suspicious') e.prevState = e.state;
  e.state = 'combat';
  e.stateT = 0;
  e.reactT = (e.kind === 'sniper' ? 1.1 : 0.35 + g.rng.range(0, 0.35)) + g.diff.react;
  e.aware = 1;
  if (e.target) {
    e.lastKnown = { x: e.target.x, y: e.target.y };
    e.lastSeenT = g.time;
  }
  g.emit({ type: 'spotted', x: e.x, y: e.y });
  if (e.kind === 'dog') g.emit({ type: 'bark', x: e.x, y: e.y });
  g.shout(e);
}

/** Mergi spre țintă (direct sau pe drum calculat). Întoarce true la sosire. */
export function moveTo(g: Game, e: Enemy, goal: Vec, speed: number, dt: number, face = true): boolean {
  const d = dist(e.x, e.y, goal.x, goal.y);
  e.moving = 0;
  // lunetiștii din turnuri nu coboară
  if (e.zOff > 0) {
    if (face && d > 16) e.angle = turnTo(e.angle, Math.atan2(goal.y - e.y, goal.x - e.x), 3 * dt);
    return true;
  }
  speed *= SPEED_K;
  if (d < 16) {
    e.path = null;
    return true;
  }
  e.pathT -= dt;
  if (!e.path || !e.pathGoal || dist(e.pathGoal.x, e.pathGoal.y, goal.x, goal.y) > 48 || e.pathT <= 0) {
    if (g.grid.clearLine(e.x, e.y, goal.x, goal.y, passWalk, 10)) {
      e.path = [{ ...goal }];
      e.pathT = 1.5;
    } else if (g.pathBudget > 0) {
      g.pathBudget--;
      e.path = g.grid.findPath(e.x, e.y, goal.x, goal.y, passWalk, 7000) ?? [{ ...goal }];
      e.pathT = 4 + g.rng.range(0, 2);
    } else if (!e.path) return false;
    e.pathIdx = 0;
    e.pathGoal = { ...goal };
  }
  let wp = e.path[Math.min(e.pathIdx, e.path.length - 1)];
  while (dist(e.x, e.y, wp.x, wp.y) < 14 && e.pathIdx < e.path.length - 1) {
    e.pathIdx++;
    wp = e.path[e.pathIdx];
  }
  const ang = Math.atan2(wp.y - e.y, wp.x - e.x);
  if (face) e.angle = turnTo(e.angle, ang, 7 * dt);
  const sp = speed * Math.max(0.5, TP[g.grid.tileAt(e.x, e.y)].speed);
  const ox = e.x, oy = e.y;
  g.moveActor(e, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
  const moved = dist(ox, oy, e.x, e.y);
  e.moving = moved / (dt * 50 || 1);
  e.walk += moved * 0.13;
  if (moved < sp * dt * 0.25) {
    e.stuckT += dt;
    if (e.stuckT > 0.8) {
      e.stuckT = 0;
      e.path = null;
      e.pathT = 0;
      const side = ang + (g.rng.chance(0.5) ? 1.6 : -1.6);
      g.moveActor(e, Math.cos(side) * 12, Math.sin(side) * 12);
    }
  } else e.stuckT = 0;
  return false;
}

function lookAround(g: Game, e: Enemy, base: number) {
  e.angle = base + Math.sin(g.time * 0.7 + e.id) * 0.9;
}

function fireAt(g: Game, e: Enemy, tgt: Vec3) {
  const def = WEAPONS[e.weapon];
  if (e.reloadT > 0 || e.cooldown > 0) return;
  if (e.mag <= 0) {
    e.reloadT = def.reload * 1.15;
    return;
  }
  const d = dist(e.x, e.y, tgt.x, tgt.y);
  const p = g.player;
  const moving = p.moving > 0.3 ? 0.035 : 0;
  const fresh = e.stateT < 1.2 ? 0.05 : 0;
  const spread = (e.kind === 'sniper' ? 0.014 + (g.diff.spread - 0.07) * 0.3 : def.spread + g.diff.spread) + moving + fresh;
  const base = Math.atan2(tgt.y - e.y, tgt.x - e.x);
  const mz = e.z + enemyHeight(e) * 0.8;
  const pitch = Math.atan2(tgt.z - mz, d);
  for (let i = 0; i < def.pellets; i++) {
    const r = (g.rng.next() + g.rng.next() - 1) * spread;
    const rp = (g.rng.next() + g.rng.next() - 1) * spread * 0.45;
    g.spawnBullet(e.x + Math.cos(base) * 12, e.y + Math.sin(base) * 12, mz, base + r, pitch + rp, def, 'enemy', e.id);
  }
  e.mag--;
  e.muzzleT = 0.06;
  e.cooldown = 1 / (def.rate * g.diff.fireRate);
  if (def.auto) {
    e.burst--;
    if (e.burst <= 0) {
      e.burst = 3 + g.rng.int(0, 4);
      e.cooldown = 0.6 + g.rng.range(0, 0.8);
    }
  } else e.cooldown += g.rng.range(0.15, 0.5);
  if (e.kind === 'sniper') e.cooldown = 2.2;
  g.noise(e.x, e.y, def.noise * 0.8, 'shot', 'enemy');
  g.emit({ type: 'shot', x: e.x + Math.cos(base) * 14, y: e.y + Math.sin(base) * 14, z: mz, weapon: e.weapon, angle: base, pitch, team: 'enemy', owner: e.id });
}

function checkBodies(g: Game, e: Enemy) {
  for (const o of g.enemies) {
    if (!o.dead || o.bodyFound || o === e || o.kind === 'dog') continue;
    const d = dist(e.x, e.y, o.x, o.y);
    if (d > 300) continue;
    if (Math.abs(angDiff(e.angle, Math.atan2(o.y - e.y, o.x - e.x))) > 1.1) continue;
    if (g.illum(o.x, o.y) < 0.5 && d > 140) continue;
    if (g.grid.losOpacity(e.x, e.y, o.x, o.y) >= 0.7) continue;
    o.bodyFound = true;
    g.stats.bodiesFound++;
    e.aware = Math.max(e.aware, 0.9);
    if (e.state !== 'search') e.prevState = e.state === 'suspicious' ? e.prevState : e.state;
    e.state = 'search';
    e.stateT = 0;
    e.investigate = { x: o.x, y: o.y };
    e.path = null;
    g.heat = Math.max(g.heat, 1);
    g.emit({ type: 'spotted', x: e.x, y: e.y });
    g.shout(e);
    if (e.kind === 'officer') g.later(4, () => !e.dead && g.raiseAlarm(e.x, e.y, 'radio'));
    return;
  }
}

function returnHome(e: Enemy) {
  e.state = e.patrol ? 'patrol' : 'idle';
  e.prevState = e.state;
  e.stateT = 0;
  e.aware = Math.min(e.aware, 0.25);
  e.investigate = null;
  e.path = null;
  e.waitT = 0;
}

function randomPointNear(g: Game, x: number, y: number, r: number): Vec {
  for (let i = 0; i < 8; i++) {
    const a = g.rng.range(0, Math.PI * 2), d = g.rng.range(r * 0.3, r);
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
    if (TP[g.grid.tileAt(px, py)].walk) return { x: px, y: py };
  }
  return { x, y };
}

function mounted(g: Game, e: Enemy, dt: number) {
  const v = e.vehicle!;
  e.x = v.x;
  e.y = v.y;
  if (v.dead) {
    g.dismount(e);
    return;
  }
  perceive(g, e, dt);
  if (e.aware >= 1 && e.state !== 'combat') {
    e.state = 'combat';
    e.stateT = 0;
    e.reactT = 0.6 + g.diff.react;
    g.emit({ type: 'spotted', x: e.x, y: e.y });
    g.shout(e);
  }
  if (e.state !== 'combat') {
    e.angle = e.seat === 'gunner' ? v.angle + Math.sin(g.time * 0.6 + e.id) * 1.4 : v.angle;
    if (e.seat === 'gunner') v.turretAngle = e.angle;
    return;
  }
  if (e.canSee && e.target) {
    e.lastKnown = { ...e.target };
    e.lastSeenT = g.time;
  }
  if (!g.alarm) {
    e.alarmT += dt;
    if (e.alarmT > 6 * g.diff.alarm) g.raiseAlarm(e.x, e.y, 'radio');
  }
  if (e.seat === 'gunner') {
    if (e.canSee && e.target) {
      const a = Math.atan2(e.target.y - v.y, e.target.x - v.x);
      v.turretAngle = turnTo(v.turretAngle, a, 4 * dt);
      e.angle = v.turretAngle;
      e.reactT -= dt;
      v.mountedCd -= dt;
      const tz = v.z + (v.kind === 'truck' ? 3.4 : 2.3) * M;
      v.turretPitch = Math.atan2(e.target.z - tz, dist(v.x, v.y, e.target.x, e.target.y));
      if (e.reactT <= 0 && Math.abs(angDiff(v.turretAngle, a)) < 0.15 && v.mountedCd <= 0) {
        const def = WEAPONS.mounted;
        const tx = v.x - Math.cos(v.angle) * 8, ty = v.y - Math.sin(v.angle) * 8;
        const sp = def.spread + 0.04 + (g.diff.spread - 0.07);
        const r = (g.rng.next() + g.rng.next() - 1) * sp;
        const rp = (g.rng.next() + g.rng.next() - 1) * sp * 0.45;
        g.spawnBullet(tx + Math.cos(v.turretAngle) * 20, ty + Math.sin(v.turretAngle) * 20, tz, v.turretAngle + r, v.turretPitch + rp, def, 'enemy', e.id);
        e.burst--;
        v.mountedCd = e.burst <= 0 ? 0.9 : 1 / (def.rate * 0.7 * (g.diff.fireRate / 0.6));
        if (e.burst <= 0) e.burst = 5 + g.rng.int(0, 4);
        g.noise(v.x, v.y, def.noise * 0.8, 'shot', 'enemy');
        g.emit({ type: 'shot', x: tx + Math.cos(v.turretAngle) * 26, y: ty + Math.sin(v.turretAngle) * 26, z: tz, weapon: 'mounted', angle: v.turretAngle, pitch: v.turretPitch, team: 'enemy', owner: e.id });
      }
    }
    if (g.time - e.lastSeenT > 12 && e.stateT > 12) {
      e.state = 'search';
      e.stateT = 0;
    }
  } else if (e.seat === 'driver') {
    // șoferul oprește ca să tragă mitraliorul; fără mitralior, coboară și luptă
    if (e.canSee) v.waitT = Math.max(v.waitT, 5);
    const hasGunner = v.gunner && !v.gunner.dead;
    if (!hasGunner && v.kind !== 'truck' && v.tag !== 'convoy' && e.stateT > 1.5) g.dismount(e);
    if (v.kind === 'truck' && v.cargo > 0 && e.canSee && dist(v.x, v.y, e.target!.x, e.target!.y) < 500) {
      v.stopped = true;
      g.unload(v);
      if (v.tag !== 'convoy') g.dismount(e);
    }
  }
}

export function updateEnemy(g: Game, e: Enemy, dt: number) {
  if (e.dead) {
    e.deadT += dt;
    return;
  }
  e.cooldown -= dt;
  e.hitT -= dt;
  e.muzzleT -= dt;
  e.stateT += dt;
  if (e.reloadT > 0) {
    e.reloadT -= dt;
    if (e.reloadT <= 0) e.mag = WEAPONS[e.weapon].mag;
  }
  if (e.vehicle) {
    mounted(g, e, dt);
    return;
  }
  const p = g.player;
  const far = Math.abs(e.x - p.x) > 1500 || Math.abs(e.y - p.y) > 1500;
  if (far && e.state !== 'combat' && e.state !== 'alarm') {
    // departe: doar mișcare de rutină, fără percepție
    if (e.state === 'patrol' && e.patrol) patrolStep(g, e, dt);
    else if (e.state !== 'idle') {
      const goal = e.investigate ?? e.home;
      if (moveTo(g, e, goal, 90, dt) || e.stateT > 30) returnHome(e);
    }
    return;
  }
  perceive(g, e, dt);
  if (e.aware >= 1 && e.state !== 'combat' && e.state !== 'alarm' && e.state !== 'flee') enterCombat(g, e);
  else if (e.aware >= 0.4 && (e.state === 'idle' || e.state === 'patrol')) {
    e.prevState = e.state;
    e.state = 'suspicious';
    e.stateT = 0;
    e.waitT = 0.9;
    if (e.kind === 'dog') g.emit({ type: 'bark', x: e.x, y: e.y });
  }
  if (e.state !== 'combat' && e.state !== 'alarm' && e.kind !== 'dog') {
    e.seesBodyCheckT -= dt;
    if (e.seesBodyCheckT <= 0) {
      e.seesBodyCheckT = 0.5;
      checkBodies(g, e);
    }
  }

  switch (e.state) {
    case 'idle': {
      if (dist(e.x, e.y, e.home.x, e.home.y) > 20) moveTo(g, e, e.home, 70, dt);
      else {
        e.moving = 0;
        lookAround(g, e, e.homeAngle);
      }
      break;
    }
    case 'patrol':
      patrolStep(g, e, dt);
      break;
    case 'suspicious': {
      if (!e.investigate) {
        returnHome(e);
        break;
      }
      const a = Math.atan2(e.investigate.y - e.y, e.investigate.x - e.x);
      if (e.waitT > 0) {
        e.waitT -= dt;
        e.angle = turnTo(e.angle, a, 4 * dt);
        e.moving = 0;
      } else if (dist(e.x, e.y, e.investigate.x, e.investigate.y) > 30 && e.stateT < 14) {
        moveTo(g, e, e.investigate, e.kind === 'dog' ? 120 : 72, dt);
      } else {
        e.moving = 0;
        lookAround(g, e, a);
        if (e.stateT > 6 || e.aware < 0.2) returnHome(e);
      }
      if (e.aware < 0.15 && e.stateT > 2) returnHome(e);
      break;
    }
    case 'search': {
      if (!e.investigate) e.investigate = e.lastKnown ?? randomPointNear(g, e.x, e.y, 200);
      if (moveTo(g, e, e.investigate, e.kind === 'dog' ? 160 : 105, dt)) {
        e.waitT -= dt;
        e.moving = 0;
        lookAround(g, e, e.angle);
        if (e.waitT <= 0) {
          e.waitT = 1.5 + g.rng.range(0, 1.5);
          e.investigate = randomPointNear(g, e.investigate.x, e.investigate.y, 260);
        }
      }
      if (e.stateT > 28) returnHome(e);
      break;
    }
    case 'combat':
      combat(g, e, dt);
      break;
    case 'alarm': {
      const s = e.investigate;
      const siren = s ? g.nearestSiren(s.x, s.y, 40) : null;
      if (!s || !siren || g.alarm) {
        e.state = 'combat';
        if (g.sirenRunner === e.id) g.sirenRunner = 0;
        break;
      }
      if (moveTo(g, e, s, 150, dt) || dist(e.x, e.y, s.x, s.y) < 34) {
        g.raiseAlarm(e.x, e.y, 'siren');
        g.sirenRunner = 0;
        e.state = 'combat';
        e.stateT = 0;
      }
      if (e.stateT > 25) {
        e.state = 'combat';
        g.sirenRunner = 0;
      }
      break;
    }
    case 'flee': {
      const from = e.lastKnown ?? { x: p.x, y: p.y };
      const a = Math.atan2(e.y - from.y, e.x - from.x);
      moveTo(g, e, { x: e.x + Math.cos(a) * 120, y: e.y + Math.sin(a) * 120 }, 150, dt);
      if (e.stateT > 4) {
        e.state = 'combat';
        e.stateT = 2;
      }
      break;
    }
  }
}

function patrolStep(g: Game, e: Enemy, dt: number) {
  if (!e.patrol || e.patrol.length === 0) {
    e.state = 'idle';
    return;
  }
  if (e.waitT > 0) {
    e.waitT -= dt;
    e.moving = 0;
    lookAround(g, e, e.homeAngle);
    return;
  }
  const t = e.patrol[e.patrolIdx % e.patrol.length];
  if (moveTo(g, e, t, e.kind === 'dog' ? 80 : 62, dt)) {
    e.patrolIdx = (e.patrolIdx + 1) % e.patrol.length;
    e.waitT = 1.2 + g.rng.range(0, 2.2);
    e.homeAngle = e.angle;
  }
}

function combat(g: Game, e: Enemy, dt: number) {
  const tgt = e.canSee && e.target ? e.target : null;
  if (tgt) {
    e.lastKnown = { x: tgt.x, y: tgt.y };
    e.lastSeenT = g.time;
  }
  // alarma
  if (!g.alarm && e.kind !== 'dog') {
    if (e.kind === 'soldier' && !g.sirenRunner && e.stateT > 0.8) {
      const s = g.nearestSiren(e.x, e.y, 700);
      if (s) {
        g.sirenRunner = e.id;
        e.state = 'alarm';
        e.stateT = 0;
        e.investigate = { x: s.x, y: s.y };
        e.path = null;
        return;
      }
    }
    e.alarmT += dt;
    const limit = (e.kind === 'officer' ? 3.5 : e.kind === 'boss' ? 2 : 10) * g.diff.alarm;
    if (e.alarmT > limit) g.raiseAlarm(e.x, e.y, 'radio');
  }
  const def = WEAPONS[e.weapon];
  if (tgt) {
    const d = dist(e.x, e.y, tgt.x, tgt.y);
    const a = Math.atan2(tgt.y - e.y, tgt.x - e.x);
    e.angle = turnTo(e.angle, a, (e.kind === 'dog' ? 9 : 5) * dt);
    e.reactT -= dt;
    if (e.kind === 'dog') {
      if (d > 26) moveTo(g, e, tgt, 215, dt);
      else if (e.cooldown <= 0) {
        e.cooldown = 0.9;
        const pl = g.player;
        if (dist(pl.x, pl.y, tgt.x, tgt.y) < 5 && !pl.vehicle) g.damagePlayer(28, e.x, e.y);
        else {
          const al = g.allies.find((x) => dist(x.x, x.y, tgt.x, tgt.y) < 5);
          if (al) g.damageAlly(al, 28, e.x, e.y);
        }
        g.emit({ type: 'bark', x: e.x, y: e.y });
      }
      return;
    }
    if (e.reactT <= 0 && d < def.range * 0.95 && Math.abs(angDiff(e.angle, a)) < 0.25) fireAt(g, e, tgt);
    const pref = e.kind === 'sniper' ? 0 : e.weapon === 'shotgun' ? 150 : e.weapon === 'smg' || e.weapon === 'pistol' ? 230 : e.weapon === 'lmg' ? 380 : 320;
    if (pref === 0) {
      e.moving = 0;
      return;
    }
    if (d > pref + 70) moveTo(g, e, tgt, 110, dt, false);
    else if (d < pref - 90) {
      const back = { x: e.x - Math.cos(a) * 60, y: e.y - Math.sin(a) * 60 };
      moveTo(g, e, back, 80, dt, false);
    } else {
      if (g.rng.next() < dt * 0.5) e.strafe *= -1;
      const sa = a + (Math.PI / 2) * e.strafe;
      const ox = e.x, oy = e.y;
      if (e.zOff <= 0) g.moveActor(e, Math.cos(sa) * 33 * dt, Math.sin(sa) * 33 * dt);
      e.moving = dist(ox, oy, e.x, e.y) / (dt * 50 || 1);
      e.walk += dist(ox, oy, e.x, e.y) * 0.13;
    }
    return;
  }
  const lk = e.lastKnown;
  if (!lk) {
    e.state = 'search';
    e.stateT = 0;
    return;
  }
  if (g.time - e.lastSeenT > 14) {
    e.state = 'search';
    e.stateT = 0;
    e.investigate = { ...lk };
    return;
  }
  if (e.kind === 'sniper') {
    e.angle = turnTo(e.angle, Math.atan2(lk.y - e.y, lk.x - e.x), 3 * dt);
    return;
  }
  const since = g.time - e.lastSeenT;
  const dl = dist(e.x, e.y, lk.x, lk.y);
  if (e.grenades > 0 && since > 1.2 && since < 6 && dl > 110 && dl < 330 && g.rng.next() < dt * 0.6) {
    e.grenades--;
    g.throwGrenadeAt(e.x, e.y, e.z + 1.6 * M, lk.x, lk.y, 'enemy', e.id);
    return;
  }
  if (moveTo(g, e, lk, 120, dt)) {
    e.state = 'search';
    e.stateT = 0;
    e.investigate = randomPointNear(g, lk.x, lk.y, 200);
  }
}

