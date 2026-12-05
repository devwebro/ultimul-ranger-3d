import { passBoat, passDrive } from '../core/grid';
import { angDiff, clamp, dist } from '../core/math';
import { M } from '../world/terrain';
import { T } from '../world/tiles';
import type { Game } from './game';
import type { Input, Vehicle, VehicleKind } from './types';

export interface VehDef {
  name: string;
  hp: number;
  r: number;
  accel: number;
  brake: number;
  max: number;
  cruise: number;
  turn: number;
  grip: number;
  len: number;
  wid: number;
  seats: number;
  engine: number;
  /** înălțimea caroseriei, px */
  h: number;
}

export const VEH: Record<VehicleKind, VehDef> = {
  jeep: { name: 'Jeep', hp: 260, r: 22, accel: 260, brake: 520, max: 360, cruise: 210, turn: 2.6, grip: 7, len: 54, wid: 28, seats: 3, engine: 60, h: 2.0 * M },
  atv: { name: 'ATV', hp: 130, r: 15, accel: 330, brake: 560, max: 400, cruise: 240, turn: 3.3, grip: 8, len: 32, wid: 20, seats: 0, engine: 95, h: 1.3 * M },
  truck: { name: 'Camion', hp: 480, r: 30, accel: 170, brake: 420, max: 260, cruise: 170, turn: 1.7, grip: 9, len: 84, wid: 32, seats: 8, engine: 42, h: 3.2 * M },
  boat: { name: 'Barcă', hp: 200, r: 22, accel: 220, brake: 260, max: 330, cruise: 200, turn: 2.1, grip: 2.2, len: 58, wid: 24, seats: 4, engine: 75, h: 1.4 * M },
};

/** Cât de repede merge un vehicul de uscat pe o dală. */
function terrainFactor(t: number): number {
  switch (t) {
    case T.ROAD:
    case T.CONCRETE:
    case T.BRIDGE:
      return 1;
    case T.GRASS:
    case T.SAND:
      return 0.78;
    case T.TALLGRASS:
    case T.FIELD:
      return 0.68;
    case T.BUSH:
      return 0.55;
    case T.MUD:
      return 0.48;
    case T.SHALLOW:
      return 0.4;
    default:
      return 0.6;
  }
}

function driveAI(g: Game, v: Vehicle, dt: number): { throttle: number; steer: number; brake: boolean } {
  const stop = { throttle: 0, steer: 0, brake: true };
  if (v.waitT > 0) {
    v.waitT -= dt;
    return stop;
  }
  if (v.stopped || !v.route || v.route.length === 0) return stop;
  const d = VEH[v.kind];
  let tgt = v.route[v.routeIdx];
  if (dist(v.x, v.y, tgt.x, tgt.y) < 56) {
    v.routeIdx++;
    if (v.routeIdx >= v.route.length) {
      if (v.loop) v.routeIdx = 0;
      else {
        v.stopped = true;
        arrive(g, v);
        return stop;
      }
    }
    tgt = v.route[v.routeIdx];
  }
  if (v.reverseT > 0) {
    v.reverseT -= dt;
    const diff = angDiff(v.angle, Math.atan2(tgt.y - v.y, tgt.x - v.x));
    return { throttle: -1, steer: -Math.sign(diff), brake: false };
  }
  const diff = angDiff(v.angle, Math.atan2(tgt.y - v.y, tgt.x - v.x));
  const steer = clamp(diff * 2.4, -1, 1);
  let throttle = Math.abs(diff) > 1.2 ? 0.3 : Math.abs(diff) > 0.5 ? 0.6 : 1;
  if (v.speed > d.cruise * (Math.abs(diff) > 0.4 ? 0.6 : 1)) throttle = 0;
  // ține distanța față de vehiculul din față
  for (const o of g.vehicles) {
    if (o === v || o.dead) continue;
    const dd = dist(v.x, v.y, o.x, o.y);
    if (dd > 150) continue;
    const ang = Math.abs(angDiff(v.angle, Math.atan2(o.y - v.y, o.x - v.x)));
    if (ang < 0.45 && dd < 120) throttle = Math.min(throttle, 0);
  }
  if (Math.abs(v.speed) < 14 && throttle > 0) {
    v.stuckT += dt;
    if (v.stuckT > 1.5) {
      v.stuckT = 0;
      v.reverseT = 1.1;
    }
  } else v.stuckT = 0;
  return { throttle, steer, brake: false };
}

function arrive(g: Game, v: Vehicle) {
  if (v.cargo > 0) g.unload(v);
  const dr = v.driver;
  if (dr && dr !== 'player' && v.tag !== 'convoy') {
    if (!(v.kind === 'jeep' && v.gunner)) g.dismount(dr);
  }
}

export function updateVehicle(g: Game, v: Vehicle, dt: number, input: Input | null) {
  const d = VEH[v.kind];
  v.hitT -= dt;
  if (v.dead) {
    if (v.burnT > 0) {
      v.burnT -= dt;
      if (v.burnT <= 0) {
        v.burnT = -0.001;
        g.explode(v.x, v.y, 150, 170, 'env');
        for (const a of g.allies) {
          if (a.riding === v) {
            a.riding = null;
            g.damageAlly(a, 999, v.x, v.y);
          }
        }
      }
    } else v.burnT -= dt;
    v.vx *= Math.exp(-3 * dt);
    v.vy *= Math.exp(-3 * dt);
    v.speed *= Math.exp(-3 * dt);
    const dx0 = v.x, dy0 = v.y;
    g.grid.moveCircle(v, d.r, v.vx * dt, v.vy * dt, v.kind === 'boat' ? passBoat : passDrive, true);
    if (Math.hypot(v.x - dx0, v.y - dy0) > Math.hypot(v.vx, v.vy) * dt + 10) {
      v.x = dx0;
      v.y = dy0;
      v.vx = v.vy = 0;
    }
    v.z = v.kind === 'boat' ? g.world.hf.surface(v.x, v.y) : g.world.hf.ground(v.x, v.y);
    return;
  }
  let throttle = 0, steer = 0, brake = false;
  if (v.driver === 'player' && input) {
    throttle = -input.my;
    steer = input.mx;
    brake = input.brake;
  } else if (v.driver && v.driver !== 'player') {
    ({ throttle, steer, brake } = driveAI(g, v, dt));
  } else brake = v.kind !== 'boat';
  v.throttle = throttle;
  v.steer += (steer - v.steer) * Math.min(1, 10 * dt);

  const fx = Math.cos(v.angle), fy = Math.sin(v.angle);
  let vf = v.vx * fx + v.vy * fy;
  let vl = -v.vx * fy + v.vy * fx;
  const tile = g.grid.tileAt(v.x, v.y);
  const tf = v.kind === 'boat' ? 1 : terrainFactor(tile);
  const max = d.max * tf * (v.hp < d.hp * 0.3 ? 0.7 : 1);
  if (throttle > 0) {
    if (vf < 0) vf += d.brake * throttle * dt;
    else if (vf < max) vf += d.accel * throttle * dt * (0.6 + 0.4 * tf);
  } else if (throttle < 0) {
    if (vf > 12) vf -= d.brake * -throttle * dt;
    else if (vf > -max * 0.4) vf -= d.accel * 0.7 * -throttle * dt;
  } else {
    vf *= Math.exp(-(v.kind === 'boat' ? 0.5 : 0.9) * dt);
  }
  if (vf > max) vf += (max - vf) * Math.min(1, 3 * dt);
  if (brake) vf *= Math.exp(-2.6 * dt);
  const grip = d.grip * (brake ? 0.25 : 1);
  vl *= Math.exp(-grip * dt);
  v.skid = Math.abs(vl);
  const turnF = clamp(vf / 110, -1, 1);
  v.angle += d.turn * v.steer * turnF * dt * (brake ? 1.3 : 1);
  const nfx = Math.cos(v.angle), nfy = Math.sin(v.angle);
  v.vx = nfx * vf - nfy * vl;
  v.vy = nfy * vf + nfx * vl;
  const before = Math.hypot(v.vx, v.vy);
  const ox = v.x, oy = v.y;
  let hit = g.grid.moveCircle(v, d.r, v.vx * dt, v.vy * dt, v.kind === 'boat' ? passBoat : passDrive, v.kind !== 'boat');
  // siguranță: dacă rezolvarea coliziunii aruncă vehiculul mai departe decât s-ar fi mișcat, îl oprim pe loc
  if (Math.hypot(v.x - ox, v.y - oy) > before * dt + 10) {
    v.x = ox;
    v.y = oy;
    v.vx = v.vy = 0;
    hit = true;
  }
  if (hit) {
    const realV = Math.hypot(v.x - ox, v.y - oy) / dt;
    const impact = before - realV;
    if (impact > 150) {
      g.damageVehicle(v, (impact - 150) * 0.12, 'env');
      g.emit({ type: 'crash', x: v.x + nfx * d.r, y: v.y + nfy * d.r, power: Math.min(1, impact / 400) });
      if (v.driver === 'player') g.shake = Math.max(g.shake, Math.min(0.6, impact / 600));
    }
    const k = realV / (before || 1);
    v.vx *= k;
    v.vy *= k;
    if (impact > 80) {
      v.vx -= nfx * vf * 0.2;
      v.vy -= nfy * vf * 0.2;
    }
  }
  // recuzita solidă
  for (const q of g.propsNear(v.x, v.y, 90)) {
    if (!q.alive || !q.solid) continue;
    const ddx = v.x - q.x, ddy = v.y - q.y;
    const rr = d.r + q.r;
    const d2 = ddx * ddx + ddy * ddy;
    if (d2 < rr * rr) {
      const dd = Math.sqrt(d2) || 0.01;
      v.x = q.x + (ddx / dd) * rr;
      v.y = q.y + (ddy / dd) * rr;
      const sp = Math.hypot(v.vx, v.vy);
      if (sp > 120 && (q.kind === 'crate' || q.kind === 'barrel')) g.damageProp(q, 999, v.driver === 'player' ? 'player' : 'env', true);
      else {
        v.vx *= 0.4;
        v.vy *= 0.4;
        if (sp > 160) g.damageVehicle(v, sp * 0.05, 'env');
      }
    }
  }
  v.speed = v.vx * nfx + v.vy * nfy;
  v.wheel += v.speed * dt * 0.2;
  v.z = v.kind === 'boat' ? g.world.hf.surface(v.x, v.y) : g.world.hf.ground(v.x, v.y);
  // zgomotul motorului
  if (v.driver && Math.abs(v.speed) > 10 && Math.floor(g.time * 2) !== Math.floor((g.time - dt) * 2)) {
    g.noise(v.x, v.y, 180 + Math.abs(v.speed) * 0.6, 'engine', v.driver === 'player' ? 'player' : 'enemy');
  }
}
