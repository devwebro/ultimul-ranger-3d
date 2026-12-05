import { Grid, passBoat, passDrive, passWalk } from '../core/grid';
import { angDiff, clamp, dist, segCircle, type Vec } from '../core/math';
import { Rng } from '../core/rng';
import { nearestNode, roadRoute, type PropSpec, type World } from '../world/gen';
import { M, SEA } from '../world/terrain';
import { MAP, T, TILE, TP } from '../world/tiles';
import { updateEnemy } from './ai';
import { MISSIONS, type MissionDef, type ObjDef, missionUpdate, missionTargets } from './missions';
import { BODY_CROUCH, BODY_STAND, GRAV, dir3, enemyHeight, eyeHeight } from './phys';
import { updatePlayer } from './player';
import type { Ally, Charge, Enemy, EnemyKind, GEvent, Input, Pickup, Player, Projectile, Prop, Vehicle, VehicleKind } from './types';
import { VEH, updateVehicle } from './vehicles';
import { AMMO_MAX, AMMO_NAME, WEAPONS, type AmmoType, type WeaponDef, type WeaponId } from './weapons';

export type TimeOfDay = 'day' | 'dusk' | 'night' | 'dawn';

export type Difficulty = 'easy' | 'normal' | 'hard';

export interface DiffDef {
  name: string;
  desc: string;
  /** cât din dauna gloanțelor primește eroul */
  dmg: number;
  /** cât din dauna exploziilor și a loviturilor de vehicul */
  explosive: number;
  /** cadența de tragere a inamicilor */
  fireRate: number;
  /** dispersie suplimentară a gloanțelor inamice */
  spread: number;
  /** timp de reacție suplimentar */
  react: number;
  /** cât de repede te observă */
  detect: number;
  /** cât durează până dau alarma prin radio */
  alarm: number;
  /** intervalul dintre întăriri */
  reinforce: number;
  /** viața inamicilor */
  hp: number;
  /** truse medicale în plus la start */
  medkits: number;
  /** viața se reface singură până la această valoare */
  regenCap: number;
}

export const DIFFICULTY: Record<Difficulty, DiffDef> = {
  easy: { name: 'Recrut', desc: 'Inamici lenți și impreciși, viața se reface parțial.', dmg: 0.17, explosive: 0.45, fireRate: 0.42, spread: 0.12, react: 0.7, detect: 0.6, alarm: 1.8, reinforce: 1.7, hp: 0.8, medkits: 2, regenCap: 60 },
  normal: { name: 'Soldat', desc: 'Echilibrat: lupta deschisă e periculoasă, stealth-ul e răsplătit.', dmg: 0.26, explosive: 0.7, fireRate: 0.5, spread: 0.095, react: 0.35, detect: 0.8, alarm: 1.3, reinforce: 1.3, hp: 0.9, medkits: 1, regenCap: 0 },
  hard: { name: 'Veteran', desc: 'Inamici rapizi și preciși. Câteva gloanțe te doboară.', dmg: 0.42, explosive: 1, fireRate: 0.6, spread: 0.07, react: 0, detect: 1, alarm: 1, reinforce: 1, hp: 1, medkits: 0, regenCap: 0 },
};
export const VIEW_MUL: Record<TimeOfDay, number> = { day: 1, dusk: 0.78, dawn: 0.85, night: 0.3 };

/** Înălțimea obiectelor, în metri. */
const PROP_H: Record<string, number> = {
  barrel: 1.0, fueltank: 5, crate: 0.95, generator: 1.6, antenna: 26, siren: 4.2, lamp: 4.6, tower: 6.5, heli: 3.3,
  cage: 2.2, sandbag: 0.95, tent: 2.4, campfire: 0.5, statue: 3.6, radio_table: 1.1,
};

interface Delayed {
  t: number;
  fn: () => void;
}

const ENEMY_STATS: Record<EnemyKind, { hp: number; armor: number; r: number }> = {
  soldier: { hp: 100, armor: 0, r: 11 },
  gunner: { hp: 140, armor: 25, r: 12 },
  sniper: { hp: 80, armor: 0, r: 11 },
  officer: { hp: 110, armor: 30, r: 11 },
  dog: { hp: 55, armor: 0, r: 10 },
  boss: { hp: 420, armor: 120, r: 13 },
};

export class Game {
  world: World;
  grid: Grid;
  mission: MissionDef;
  missionIndex: number;
  rng: Rng;
  time = 0;
  state: 'playing' | 'won' | 'lost' = 'playing';
  failReason = '';
  player: Player;
  enemies: Enemy[] = [];
  allies: Ally[] = [];
  vehicles: Vehicle[] = [];
  props: Prop[] = [];
  pickups: Pickup[] = [];
  projectiles: Projectile[] = [];
  charges: Charge[] = [];
  events: GEvent[] = [];
  private delayed: Delayed[] = [];
  private nextId = 1;
  heat = 0;
  alarm = false;
  private alarmCalm = 0;
  lastSeenGlobal = -999;
  lastKnownGlobal: Vec | null = null;
  reinforceT = 0;
  reinforcements = 0;
  killsSinceAlarm = 0;
  sirenRunner = 0;
  tod: TimeOfDay;
  rain: boolean;
  objIdx = 0;
  objectives: ObjDef[];
  objDone: boolean[];
  optional: { text: string; ok: boolean }[] = [];
  stats = { kills: 0, stealthKills: 0, shots: 0, hits: 0, headshots: 0, alarms: 0, damage: 0, bodiesFound: 0 };
  godMode = false;
  infiniteAmmo = false;
  prompt: string | null = null;
  explored = new Uint8Array((MAP / 2) * (MAP / 2));
  pathBudget = 0;
  generatorDown = false;
  private propGrid = new Map<number, Prop[]>();
  flags: Record<string, number> = {};
  shake = 0;

  difficulty: Difficulty;
  diff: DiffDef;
  private lastHurt = -99;

  constructor(world: World, missionIndex: number, seed = 1, difficulty: Difficulty = 'normal') {
    this.difficulty = difficulty;
    this.diff = DIFFICULTY[difficulty];
    this.world = world;
    this.grid = world.grid;
    this.missionIndex = missionIndex;
    this.mission = MISSIONS[missionIndex];
    this.rng = new Rng(seed * 977 + missionIndex * 31);
    this.tod = this.mission.tod;
    this.rain = this.mission.rain;
    const s = world.anchors[this.mission.start];
    this.player = {
      x: s.x, y: s.y, z: world.hf.ground(s.x, s.y), vz: 0, onGround: true, pitch: 0, ads: 0, kick: 0, r: 8, vx: 0, vy: 0, angle: this.mission.startAngle ?? -Math.PI / 2,
      hp: 100, maxHp: 100, armor: 0, crouch: false, sprinting: false, moving: 0,
      slot: 'side', side: null, main: null, mags: {},
      ammo: { '9mm': 0, '556': 0, '762': 0, '12g': 0, arrow: 0, rocket: 0 },
      grenades: 0, charges: 0, medkits: 0, cooldown: 0, reloadT: 0, vehicle: null,
      lastLoudShot: -99, cover: 0, building: -1, meleeT: 0, stepT: 0, walk: 0, recoil: 0,
      dead: false, hurtT: 0, healT: 0, items: [],
    };
    const lo = this.mission.loadout;
    const p = this.player;
    p.side = lo.side ?? null;
    p.main = lo.main ?? null;
    if (p.side) p.mags[p.side] = WEAPONS[p.side].mag;
    if (p.main) p.mags[p.main] = WEAPONS[p.main].mag;
    p.slot = p.main ? 'main' : p.side ? 'side' : 'melee';
    for (const [k, v] of Object.entries(lo.ammo ?? {})) p.ammo[k as AmmoType] = v as number;
    p.grenades = lo.grenades ?? 0;
    p.charges = lo.charges ?? 0;
    p.medkits = (lo.medkits ?? 0) + this.diff.medkits;
    p.armor = lo.armor ?? 0;

    this.grid.propBlock.fill(0);
    for (const spec of world.props) this.addProp(spec);
    this.objectives = this.mission.objectives;
    this.objDone = this.objectives.map(() => false);
    this.optional = this.mission.optional.map((o) => ({ text: o.text, ok: true }));
    this.mission.setup(this);
    if (this.mission.startBoat) {
      const b = this.spawnVehicle('boat', s.x, s.y, this.player.angle);
      this.enterVehicle(b);
    }
    this.reveal(true);
  }

  id(): number {
    return this.nextId++;
  }

  emit(e: GEvent) {
    this.events.push(e);
  }

  drainEvents(): GEvent[] {
    const e = this.events;
    this.events = [];
    return e;
  }

  msg(text: string, tone: 'info' | 'radio' | 'warn' | 'good' = 'info') {
    this.emit({ type: 'msg', text, tone });
  }

  later(t: number, fn: () => void) {
    this.delayed.push({ t, fn });
  }

  // ---------- creare entități ----------

  addProp(spec: PropSpec): Prop {
    const base: Record<string, [number, number, boolean, boolean, boolean]> = {
      // r, hp, solid, destructible, bulletProof
      barrel: [10, 35, true, true, false],
      fueltank: [40, 260, true, true, true],
      crate: [13, 60, true, true, false],
      generator: [17, 140, true, true, false],
      antenna: [18, 400, true, true, true],
      siren: [7, 30, false, true, false],
      lamp: [5, 12, false, true, false],
      tower: [20, 9999, false, false, true],
      heli: [44, 9999, true, false, true],
      cage: [17, 9999, true, false, true],
      sandbag: [17, 9999, true, false, true],
      tent: [24, 9999, false, false, false],
      campfire: [10, 9999, false, false, false],
      statue: [15, 9999, true, false, true],
      radio_table: [12, 9999, true, false, false],
    };
    const [r, hp, solid, destructible, bulletProof] = base[spec.kind];
    const p: Prop = {
      id: this.id(), kind: spec.kind, x: spec.x, y: spec.y, z: this.world.hf.ground(spec.x, spec.y), h: (PROP_H[spec.kind] ?? 1) * M, r, hp, maxHp: hp, solid, destructible, bulletProof,
      alive: true, tag: spec.tag ?? null, base: spec.base ?? null, angle: spec.angle ?? 0, planted: false, powered: true, hitT: 0,
    };
    this.props.push(p);
    if (p.solid) this.grid.markBlock(p.x, p.y, p.r, true);
    const k = this.propKey(p.x, p.y);
    if (!this.propGrid.has(k)) this.propGrid.set(k, []);
    this.propGrid.get(k)!.push(p);
    return p;
  }

  private propKey(x: number, y: number): number {
    return Math.floor(y / 128) * 1000 + Math.floor(x / 128);
  }

  /** Recuzita din apropiere (celule de 128 px). */
  propsNear(x: number, y: number, rad = 128): Prop[] {
    const out: Prop[] = [];
    const c0 = Math.floor((x - rad) / 128), c1 = Math.floor((x + rad) / 128);
    const r0 = Math.floor((y - rad) / 128), r1 = Math.floor((y + rad) / 128);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const l = this.propGrid.get(r * 1000 + c);
      if (l) out.push(...l);
    }
    return out;
  }

  spawnEnemy(kind: EnemyKind, x: number, y: number, angle: number, opts: { weapon?: WeaponId; patrol?: Vec[]; tag?: string; base?: string | null } = {}): Enemy {
    const st0 = ENEMY_STATS[kind];
    const st = { ...st0, hp: Math.round(st0.hp * (this.diff?.hp ?? 1)) };
    let weapon: WeaponId = opts.weapon ?? 'rifle';
    if (!opts.weapon) {
      if (kind === 'soldier') {
        const r = this.rng.next();
        weapon = r < 0.55 ? 'rifle' : r < 0.8 ? 'smg' : 'shotgun';
      } else if (kind === 'gunner') weapon = 'lmg';
      else if (kind === 'sniper') weapon = 'sniper';
      else if (kind === 'officer') weapon = this.rng.chance(0.5) ? 'pistol' : 'smg';
      else if (kind === 'dog') weapon = 'knife';
      else if (kind === 'boss') weapon = 'lmg';
    }
    const e: Enemy = {
      id: this.id(), kind, x, y, z: this.world.hf.ground(x, y), zOff: 0, r: st.r, angle, hp: st.hp, maxHp: st.hp, armor: st.armor, weapon, mag: WEAPONS[weapon].mag,
      state: opts.patrol ? 'patrol' : 'idle', prevState: opts.patrol ? 'patrol' : 'idle', aware: 0, lastKnown: null, lastSeenT: -99,
      investigate: null, home: { x, y }, homeAngle: angle, patrol: opts.patrol ?? null, patrolIdx: 0, path: null, pathIdx: 0, pathT: 0,
      pathGoal: null, cooldown: 0, reloadT: 0, burst: 4, reactT: 0.5, stateT: 0, waitT: this.rng.range(0, 2), dead: false, deadT: 0,
      bodyFound: false, vehicle: null, seat: null, alarmT: 0, tag: opts.tag ?? null, walk: this.rng.range(0, 6), moving: 0, hitT: 0,
      strafe: this.rng.chance(0.5) ? 1 : -1, grenades: kind === 'soldier' || kind === 'officer' ? (this.rng.chance(0.4) ? 1 : 0) : 0,
      base: opts.base ?? null, canSee: false, target: null, muzzleT: 0, stuckT: 0, lastPos: { x, y }, seesBodyCheckT: this.rng.range(0, 0.5),
    };
    this.enemies.push(e);
    return e;
  }

  /** Cel mai apropiat loc unde vehiculul încape întreg pe dale pe care poate merge. */
  parkSpot(kind: VehicleKind, x: number, y: number): Vec {
    const pass = kind === 'boat' ? passBoat : passDrive;
    const r = VEH[kind].r + 2;
    const fits = (sx: number, sy: number) => this.grid.clearLine(sx, sy, sx, sy, pass, r) && !this.solidPropAt(sx, sy, r);
    if (fits(x, y)) return { x, y };
    for (let rad = 16; rad <= 640; rad += 16) {
      const n = Math.max(8, Math.round(rad / 10));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const sx = x + Math.cos(a) * rad, sy = y + Math.sin(a) * rad;
        if (fits(sx, sy)) return { x: sx, y: sy };
      }
    }
    return { x, y };
  }

  spawnVehicle(kind: VehicleKind, x0: number, y0: number, angle: number, tag: string | null = null): Vehicle {
    const d = VEH[kind];
    const { x, y } = this.parkSpot(kind, x0, y0);
    const v: Vehicle = {
      id: this.id(), kind, x, y, z: kind === 'boat' ? this.world.hf.surface(x, y) : this.world.hf.ground(x, y), angle, vx: 0, vy: 0, speed: 0, steer: 0, throttle: 0, hp: d.hp, maxHp: d.hp,
      driver: null, gunner: null, route: null, routeIdx: 0, loop: false, burnT: 0, dead: false, tag, stuckT: 0, reverseT: 0,
      cargo: 0, stopped: false, turretAngle: angle, turretPitch: 0, mountedCd: 0, wheel: 0, enemyOwned: false, hitT: 0, skid: 0, waitT: 0,
    };
    this.vehicles.push(v);
    return v;
  }

  spawnAlly(x: number, y: number, cage: number): Ally {
    const a: Ally = { id: this.id(), x, y, z: this.world.hf.ground(x, y), r: 10, angle: Math.PI / 2, hp: 80, maxHp: 80, state: 'captive', path: null, pathIdx: 0, pathT: 0, walk: 0, moving: 0, cage, riding: null };
    this.allies.push(a);
    return a;
  }

  addPickup(p: Omit<Pickup, 'id' | 't' | 'dropped' | 'z'> & { dropped?: boolean }): Pickup {
    const pk: Pickup = { id: this.id(), t: this.rng.range(0, 6), dropped: false, z: this.world.hf.surface(p.x, p.y), ...p };
    this.pickups.push(pk);
    return pk;
  }

  weaponPickup(w: WeaponId, x: number, y: number, ammo: number, dropped = true): Pickup {
    const def = WEAPONS[w];
    return this.addPickup({ kind: 'weapon', x, y, weapon: w, amount: ammo, ammoType: def.ammo ?? undefined, label: def.name, dropped });
  }

  // ---------- lumină și ascundere ----------

  /** Iluminarea în punct (0..1). */
  illum(x: number, y: number): number {
    if (this.tod === 'day') return 1;
    let base = this.tod === 'night' ? 0.22 : this.tod === 'dusk' ? 0.62 : 0.72;
    for (const p of this.propsNear(x, y, 200)) {
      if (!p.alive && p.kind !== 'fueltank') continue;
      let r = 0;
      if (p.kind === 'lamp' && p.powered) r = 170;
      else if (p.kind === 'campfire') r = 140;
      else if (p.kind === 'fueltank' && !p.alive && this.time - p.hitT < 40) r = 260;
      if (!r) continue;
      const d = dist(x, y, p.x, p.y);
      if (d < r) base = Math.max(base, 1 - (d / r) * 0.6);
    }
    for (const v of this.vehicles) {
      if (v.dead && v.burnT > -40 && dist(x, y, v.x, v.y) < 180) base = Math.max(base, 0.8);
    }
    return base;
  }

  computeCover(): number {
    const p = this.player;
    if (p.vehicle) return 0;
    const t = this.grid.tileAt(p.x, p.y);
    let c = p.crouch ? TP[t].cover : TP[t].coverStand;
    if (p.crouch && c < 0.15) c = 0.15;
    const il = this.illum(p.x, p.y);
    c = 1 - (1 - c) * (0.3 + 0.7 * il);
    if (p.moving > 0.15) c *= p.sprinting ? 0.35 : p.crouch ? 0.85 : 0.6;
    if (this.time - p.lastLoudShot < 0.8) c *= 0.15;
    return clamp(c, 0, 0.97);
  }

  // ---------- zgomot și alarmă ----------

  noise(x: number, y: number, radius: number, kind: 'shot' | 'explosion' | 'step' | 'engine' | 'voice' | 'impact', source: 'player' | 'enemy' | 'env') {
    if (source === 'enemy' && (kind === 'engine' || kind === 'step')) return;
    if (kind === 'step' && this.rain) radius *= 0.6;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = dist(e.x, e.y, x, y);
      if (d > radius) continue;
      let eff = radius;
      if (d > 48 && this.grid.losOpacity(e.x, e.y, x, y) >= 1) eff *= 0.55;
      if (d > eff) continue;
      if (e.state === 'combat' || e.state === 'alarm' || e.state === 'flee') {
        if (source === 'player' && (kind === 'shot' || kind === 'explosion') && e.lastKnown && this.time - e.lastSeenT > 1.5) {
          e.lastKnown = { x: x + this.rng.range(-40, 40), y: y + this.rng.range(-40, 40) };
        }
        continue;
      }
      const jitter = Math.min(120, d * 0.15);
      const pt = { x: x + this.rng.range(-jitter, jitter), y: y + this.rng.range(-jitter, jitter) };
      if (kind === 'explosion' || (kind === 'shot' && (d < eff * 0.7 || source === 'enemy'))) {
        e.aware = Math.max(e.aware, 0.9);
        if (e.state !== 'search') e.prevState = e.state === 'suspicious' ? e.prevState : e.state;
        e.state = 'search';
        e.stateT = 0;
        e.investigate = pt;
        e.path = null;
      } else {
        e.aware = Math.max(e.aware, kind === 'voice' ? 0.55 : 0.45);
        if (e.state === 'idle' || e.state === 'patrol') {
          e.prevState = e.state;
          e.state = 'suspicious';
          e.stateT = 0;
          e.waitT = 0.7;
        }
        if (e.state === 'suspicious' || e.state === 'search') {
          e.investigate = pt;
          e.path = null;
        }
      }
    }
  }

  /** Strigă după ajutor: aliații din jur trec în căutare. */
  shout(from: Enemy) {
    for (const e of this.enemies) {
      if (e === from || e.dead || e.state === 'combat' || e.state === 'alarm') continue;
      const d = dist(e.x, e.y, from.x, from.y);
      if (d > 380) continue;
      if (d > 180 && this.grid.losOpacity(e.x, e.y, from.x, from.y) >= 1) continue;
      e.aware = Math.max(e.aware, 0.85);
      e.prevState = e.state === 'search' || e.state === 'suspicious' ? e.prevState : e.state;
      e.state = 'search';
      e.stateT = 0;
      e.investigate = from.lastKnown ? { ...from.lastKnown } : { x: from.x, y: from.y };
      e.path = null;
    }
  }

  raiseAlarm(x: number, y: number, how: 'siren' | 'radio') {
    if (this.alarm || this.state !== 'playing') return;
    this.alarm = true;
    this.stats.alarms++;
    this.heat = Math.max(this.heat, 2);
    this.reinforceT = 14;
    this.killsSinceAlarm = 0;
    this.alarmCalm = 0;
    this.emit({ type: 'alarm', on: true });
    this.msg(how === 'siren' ? 'ALARMĂ! Sirenele au pornit.' : 'Inamicul a cerut întăriri prin radio!', 'warn');
    for (const o of this.mission.optional.keys()) if (this.mission.optional[o].kind === 'noAlarm') this.optional[o].ok = false;
    const target = this.lastKnownGlobal ?? { x, y };
    for (const e of this.enemies) {
      if (e.dead || e.vehicle || e.state === 'combat') continue;
      if (dist(e.x, e.y, x, y) > 1800) continue;
      e.aware = Math.max(e.aware, 0.9);
      e.prevState = e.state === 'search' || e.state === 'suspicious' ? e.prevState : e.state;
      e.state = 'search';
      e.stateT = 0;
      e.investigate = { x: target.x + this.rng.range(-150, 150), y: target.y + this.rng.range(-150, 150) };
      e.path = null;
    }
  }

  nearestSiren(x: number, y: number, maxD: number): Prop | null {
    let best: Prop | null = null, bd = maxD;
    for (const p of this.props) {
      if (p.kind !== 'siren' || !p.alive || !p.powered) continue;
      const d = dist(x, y, p.x, p.y);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
    return best;
  }

  private updateHeat(dt: number) {
    const inCombat = this.enemies.some((e) => !e.dead && (e.state === 'combat' || e.state === 'alarm'));
    if (!this.alarm) {
      if (inCombat) this.heat = Math.max(this.heat, 1);
      else this.heat = Math.max(0, this.heat - dt * 0.1);
      return;
    }
    if (this.killsSinceAlarm >= 6 && this.heat < 3) {
      this.heat = 3;
      this.msg('Inamicul trimite vehicule blindate după tine!', 'warn');
    }
    if (this.time - this.lastSeenGlobal > 40 && !inCombat) {
      this.alarmCalm += dt;
      if (this.alarmCalm > 15) {
        this.alarmCalm = 0;
        this.heat -= 1;
        if (this.heat < 2) {
          this.alarm = false;
          this.heat = 1;
          this.emit({ type: 'alarm', on: false });
          this.msg('Alarma s-a oprit. Inamicul încă te caută.', 'info');
        }
      }
    } else this.alarmCalm = 0;
    this.reinforceT -= dt;
    if (this.reinforceT <= 0) {
      this.reinforceT = (this.heat >= 3 ? 30 : 45) * this.diff.reinforce;
      if (this.reinforcements < 18) this.spawnReinforcement();
    }
  }

  spawnReinforcement() {
    const target = this.lastKnownGlobal ?? { x: this.player.x, y: this.player.y };
    const near = nearestNode(this.world, target.x, target.y);
    const cand = this.world.nodes
      .map((n) => ({ n, d: dist(n.x, n.y, target.x, target.y) }))
      .filter((c) => c.d > 1300 && c.d < 4200)
      .sort((a, b) => a.d - b.d);
    const from = cand.length ? cand[Math.min(cand.length - 1, this.rng.int(0, 2))].n : null;
    if (!from) return;
    const route = roadRoute(this.world, from.id, near.id);
    if (!route || route.length < 2) return;
    route.push({ x: target.x, y: target.y });
    const jeep = this.heat >= 3 && this.reinforcements % 2 === 1;
    const kind: VehicleKind = jeep ? 'jeep' : 'truck';
    const a = Math.atan2(route[1].y - route[0].y, route[1].x - route[0].x);
    const v = this.spawnVehicle(kind, route[0].x, route[0].y, a);
    v.enemyOwned = true;
    v.route = route;
    v.routeIdx = 1;
    v.cargo = jeep ? 0 : 4;
    const d = this.spawnEnemy('soldier', v.x, v.y, a);
    this.seat(d, v, 'driver');
    d.aware = 0.9;
    if (jeep) {
      const gnr = this.spawnEnemy('soldier', v.x, v.y, a);
      this.seat(gnr, v, 'gunner');
      gnr.aware = 0.9;
    }
    this.reinforcements += jeep ? 2 : 5;
    this.msg(jeep ? 'Un jeep cu mitralieră vine spre tine!' : 'Sosește un camion cu întăriri!', 'warn');
  }

  seat(e: Enemy, v: Vehicle, seat: 'driver' | 'gunner') {
    e.vehicle = v;
    e.seat = seat;
    if (seat === 'driver') v.driver = e;
    else v.gunner = e;
    e.x = v.x;
    e.y = v.y;
  }

  /** Inamicul coboară din vehicul. */
  dismount(e: Enemy) {
    const v = e.vehicle;
    if (!v) return;
    if (v.driver === e) v.driver = null;
    if (v.gunner === e) v.gunner = null;
    e.vehicle = null;
    e.seat = null;
    const spot = this.freeSpotNear(v.x, v.y, VEH[v.kind].r + 16);
    e.x = spot.x;
    e.y = spot.y;
    e.home = { ...spot };
    e.patrol = null;
    if (e.state !== 'combat') {
      e.state = 'search';
      e.stateT = 0;
      e.investigate = this.lastKnownGlobal ? { ...this.lastKnownGlobal } : { x: e.x, y: e.y };
    }
  }

  unload(v: Vehicle) {
    for (let i = 0; i < v.cargo; i++) {
      const spot = this.freeSpotNear(v.x, v.y, VEH[v.kind].r + 14 + i * 4);
      const e = this.spawnEnemy('soldier', spot.x, spot.y, v.angle);
      e.aware = 0.9;
      e.state = 'search';
      e.investigate = this.lastKnownGlobal ? { x: this.lastKnownGlobal.x + this.rng.range(-120, 120), y: this.lastKnownGlobal.y + this.rng.range(-120, 120) } : { x: v.x, y: v.y };
    }
    v.cargo = 0;
  }

  freeSpotNear(x: number, y: number, r: number): Vec {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2 + Math.PI / 2;
      const rr = r + Math.floor(k / 8) * 20;
      const sx = x + Math.cos(a) * rr, sy = y + Math.sin(a) * rr;
      if (TP[this.grid.tileAt(sx, sy)].walk && this.grid.clearLine(sx, sy, sx, sy, passWalk, 9) && !this.solidPropAt(sx, sy, 10)) return { x: sx, y: sy };
    }
    return { x, y };
  }

  solidPropAt(x: number, y: number, r: number): boolean {
    for (const p of this.propsNear(x, y, 64)) if (p.alive && p.solid && dist(x, y, p.x, p.y) < p.r + r) return true;
    return false;
  }

  // ---------- vehicule ----------

  enterVehicle(v: Vehicle) {
    const p = this.player;
    p.vehicle = v;
    v.driver = 'player';
    v.stopped = false;
    v.route = null;
    p.crouch = false;
    p.x = v.x;
    p.y = v.y;
    const cap = VEH[v.kind].seats;
    let n = 0;
    for (const a of this.allies) {
      if (a.state === 'follow' && !a.riding && n < cap && dist(a.x, a.y, v.x, v.y) < 170) {
        a.riding = v;
        n++;
      }
    }
    this.emit({ type: 'enter', kind: v.kind });
  }

  exitVehicle(): boolean {
    const p = this.player;
    const v = p.vehicle;
    if (!v) return false;
    const r = VEH[v.kind].r + 14;
    let spot: Vec | null = null;
    for (const off of [Math.PI / 2, -Math.PI / 2, Math.PI, 0, Math.PI * 0.75, -Math.PI * 0.75]) {
      const a = v.angle + off;
      for (const rr of [r, r + 16]) {
        const sx = v.x + Math.cos(a) * rr, sy = v.y + Math.sin(a) * rr;
        if (TP[this.grid.tileAt(sx, sy)].walk && this.grid.clearLine(sx, sy, sx, sy, passWalk, 9) && !this.solidPropAt(sx, sy, 10)) {
          spot = { x: sx, y: sy };
          break;
        }
      }
      if (spot) break;
    }
    if (!spot) {
      if (v.kind === 'boat') {
        this.msg('Apropie barca de mal ca să cobori.', 'info');
        return false;
      }
      spot = { x: v.x, y: v.y };
    }
    p.vehicle = null;
    v.driver = null;
    p.x = spot.x;
    p.y = spot.y;
    p.z = this.world.hf.ground(spot.x, spot.y);
    p.vz = 0;
    p.vx = v.vx * 0.3;
    p.vy = v.vy * 0.3;
    for (const a of this.allies) {
      if (a.riding === v) {
        a.riding = null;
        const s = this.freeSpotNear(spot.x, spot.y, 22);
        a.x = s.x;
        a.y = s.y;
        a.z = this.world.hf.ground(s.x, s.y);
      }
    }
    this.emit({ type: 'exit' });
    return true;
  }

  damageVehicle(v: Vehicle, dmg: number, source: 'player' | 'enemy' | 'env') {
    if (v.dead) return;
    v.hp -= dmg;
    v.hitT = 0.12;
    if (v.enemyOwned && source === 'player') {
      for (const e of [v.driver, v.gunner]) {
        if (e && e !== 'player' && e.state !== 'combat') {
          e.aware = 1;
          e.lastKnown = { x: this.player.x, y: this.player.y };
        }
      }
    }
    if (v.hp <= 0) {
      v.hp = 0;
      v.dead = true;
      v.burnT = 3;
      v.route = null;
      if (v.driver === 'player') {
        this.exitVehicle();
        this.damagePlayer(12, v.x, v.y, true);
        this.msg('Vehiculul a luat foc! Fugi!', 'warn');
      }
      for (const e of [v.driver, v.gunner]) if (e && e !== 'player') this.dismount(e);
      if (v.cargo > 0) this.unload(v);
      this.mission.onVehicleDestroyed?.(this, v);
    }
  }

  // ---------- daune ----------

  damagePlayer(dmg: number, fx: number, fy: number, direct = false) {
    const p = this.player;
    if (p.dead || this.godMode || this.state !== 'playing') return;
    let d = dmg * (direct ? this.diff.explosive : this.diff.dmg);
    if (p.armor > 0) {
      const a = Math.min(p.armor, d * 0.6);
      p.armor -= a;
      d -= a;
    }
    p.hp -= d;
    p.hurtT = 0.45;
    this.lastHurt = this.time;
    this.stats.damage += d;
    this.emit({ type: 'hit', x: p.x, y: p.y, z: p.z + eyeHeight(p) * 0.7, angle: Math.atan2(p.y - fy, p.x - fx), blood: true, player: true });
    if (p.hp <= 0) {
      p.hp = 0;
      p.dead = true;
      if (p.vehicle) {
        p.vehicle.driver = null;
        p.vehicle = null;
      }
      this.fail('Ai căzut în misiune.');
    }
  }

  damageEnemy(e: Enemy, dmg: number, fx: number, fy: number, source: 'player' | 'enemy' | 'env', silent: boolean, melee = false) {
    if (e.dead) return;
    if (source === 'player' && !melee && e.aware < 1 && e.state !== 'combat') dmg *= 3.2;
    if (e.armor > 0) {
      const a = Math.min(e.armor, dmg * 0.5);
      e.armor -= a;
      dmg -= a;
    }
    e.hp -= dmg;
    e.hitT = 0.15;
    if (e.hp <= 0) {
      this.killEnemy(e, source, fx, fy, silent);
      return;
    }
    if (source === 'player') {
      const p = this.player;
      e.aware = 1;
      e.lastKnown = silent ? { x: fx + this.rng.range(-60, 60), y: fy + this.rng.range(-60, 60) } : { x: p.x, y: p.y };
      e.lastSeenT = this.time - 1;
      if (e.state !== 'combat' && e.state !== 'flee' && e.state !== 'alarm') {
        e.state = 'combat';
        e.stateT = 0;
        e.reactT = 0.4 + this.diff.react;
        this.emit({ type: 'spotted', x: e.x, y: e.y });
      }
      this.shout(e);
      if (e.hp < e.maxHp * 0.3 && e.kind !== 'boss' && e.kind !== 'dog' && !e.vehicle && this.rng.chance(0.35)) {
        e.state = 'flee';
        e.stateT = 0;
        e.path = null;
      }
    }
  }

  killEnemy(e: Enemy, source: 'player' | 'enemy' | 'env', fx: number, fy: number, silent: boolean) {
    e.dead = true;
    e.hp = 0;
    e.deadT = 0;
    e.angle = Math.atan2(e.y - fy, e.x - fx);
    if (source === 'player') {
      this.stats.kills++;
      if (e.aware < 1 && e.state !== 'combat') this.stats.stealthKills++;
      if (this.alarm) this.killsSinceAlarm++;
    }
    if (e.vehicle) {
      const v = e.vehicle;
      if (v.driver === e) v.driver = null;
      if (v.gunner === e) v.gunner = null;
      e.vehicle = null;
      e.seat = null;
    }
    if (this.sirenRunner === e.id) this.sirenRunner = 0;
    this.emit({ type: 'death', x: e.x, y: e.y, angle: e.angle, dog: e.kind === 'dog' });
    if (!silent) this.noise(e.x, e.y, 140, 'voice', 'env');
    // pradă
    if (e.kind !== 'dog') {
      const def = WEAPONS[e.weapon];
      const ammo = def.ammo ? Math.round(def.mag * (e.kind === 'boss' ? 1 : this.rng.range(0.5, 1.2))) + (def.ammo === 'rocket' ? 1 : 0) : 0;
      this.weaponPickup(e.weapon, e.x + this.rng.range(-10, 10), e.y + this.rng.range(-10, 10), ammo);
      const r = this.rng.next();
      if (r < 0.12) this.addPickup({ kind: 'medkit', x: e.x + 12, y: e.y + 6, amount: 1, label: 'Trusă medicală', dropped: true });
      else if (r < 0.24 || e.grenades > 0) this.addPickup({ kind: 'grenade', x: e.x - 10, y: e.y + 8, amount: 1, label: 'Grenadă', dropped: true });
      if (e.kind === 'officer' || e.kind === 'boss') this.addPickup({ kind: 'armor', x: e.x + 4, y: e.y - 12, amount: 50, label: 'Vestă antiglonț', dropped: true });
    }
    this.mission.onKill?.(this, e);
  }

  damageAlly(a: Ally, dmg: number, fx: number, fy: number) {
    if (a.state === 'dead' || a.state === 'captive') return;
    a.hp -= dmg * 0.6;
    this.emit({ type: 'hit', x: a.x, y: a.y, z: a.z + 1.2 * M, angle: Math.atan2(a.y - fy, a.x - fx), blood: true });
    if (a.hp <= 0) {
      a.hp = 0;
      a.state = 'dead';
      a.riding = null;
      this.emit({ type: 'death', x: a.x, y: a.y, angle: Math.atan2(a.y - fy, a.x - fx), dog: false });
      this.msg('Un prizonier a fost ucis!', 'warn');
      for (const o of this.mission.optional.keys()) if (this.mission.optional[o].kind === 'allAllies') this.optional[o].ok = false;
    }
  }

  damageProp(p: Prop, dmg: number, source: 'player' | 'enemy' | 'env', explosive: boolean) {
    if (!p.alive || !p.destructible) return;
    if (p.bulletProof && !explosive) return;
    p.hp -= dmg;
    p.hitT = this.time;
    if (p.hp > 0) return;
    p.alive = false;
    p.hitT = this.time;
    if (p.solid) this.grid.markBlock(p.x, p.y, p.r, false);
    switch (p.kind) {
      case 'barrel':
        this.later(0.12, () => this.explode(p.x, p.y, 105, 130, source, p.z + 0.5 * M));
        break;
      case 'fueltank':
        this.later(0.2, () => this.explode(p.x, p.y, 230, 280, source, p.z + 2 * M));
        this.later(0.7, () => this.explode(p.x + 20, p.y - 10, 140, 80, source, p.z + 4 * M));
        break;
      case 'generator':
        this.explode(p.x, p.y, 80, 60, source, p.z + 0.8 * M);
        this.generatorDown = true;
        for (const q of this.props) {
          if ((q.kind === 'lamp' || q.kind === 'siren') && dist(q.x, q.y, p.x, p.y) < 800) q.powered = false;
        }
        this.msg('Generatorul a căzut: sirenele și luminile bazei sunt oprite.', 'good');
        break;
      case 'antenna':
        this.explode(p.x, p.y, 120, 100, source, p.z + 1.5 * M);
        break;
      case 'crate':
        this.emit({ type: 'impact', x: p.x, y: p.y, z: p.z + 0.5 * M, angle: 0, metal: false, water: false });
        break;
      case 'lamp':
      case 'siren':
        p.powered = false;
        break;
    }
    this.mission.onPropDestroyed?.(this, p);
  }

  explode(x: number, y: number, r: number, dmg: number, source: 'player' | 'enemy' | 'env', z = this.world.hf.ground(x, y)) {
    this.emit({ type: 'explosion', x, y, z, r });
    this.shake = Math.max(this.shake, Math.min(1, r / 200) * (1 - Math.min(1, dist(x, y, this.player.x, this.player.y) / 1400)));
    this.noise(x, y, 1200, 'explosion', source === 'player' ? 'player' : 'env');
    const fall = (d: number) => Math.pow(1 - d / r, 0.7);
    const wallF = (tx: number, ty: number) => (this.grid.losOpacity(x, y, tx, ty) >= 1 ? 0.25 : 1);
    const d3 = (ax: number, ay: number, az: number) => Math.hypot(ax - x, ay - y, (az - z) * 0.8);
    const p = this.player;
    if (!p.dead && !p.vehicle) {
      const d = d3(p.x, p.y, p.z + 0.9 * M);
      if (d < r) this.damagePlayer(dmg * fall(d) * wallF(p.x, p.y), x, y, true);
    }
    for (const e of this.enemies) {
      if (e.dead) continue;
      const d = d3(e.x, e.y, e.z + 0.9 * M);
      if (d < r) this.damageEnemy(e, dmg * fall(d) * wallF(e.x, e.y) * 1.4, x, y, source, false);
    }
    for (const a of this.allies) {
      if (a.riding) continue;
      const d = d3(a.x, a.y, a.z + 0.9 * M);
      if (d < r) this.damageAlly(a, dmg * fall(d) * wallF(a.x, a.y), x, y);
    }
    for (const v of this.vehicles) {
      const d = dist(x, y, v.x, v.y);
      if (d < r + VEH[v.kind].r) this.damageVehicle(v, dmg * 1.5 * fall(Math.max(0, d - VEH[v.kind].r)), source);
    }
    for (const q of this.propsNear(x, y, r + 40)) {
      const d = dist(x, y, q.x, q.y);
      if (d < r + q.r) this.damageProp(q, dmg * 1.2 * fall(Math.max(0, d - q.r)), source, true);
    }
  }

  // ---------- proiectile ----------

  spawnBullet(x: number, y: number, z: number, yaw: number, pitch: number, def: WeaponDef, team: 'player' | 'enemy', owner: number) {
    const kind = def.proj === 'rocket' ? 'rocket' : def.proj === 'arrow' ? 'arrow' : 'bullet';
    const d = dir3(yaw, pitch);
    this.projectiles.push({
      x, y, px: x, py: y, pz: z, vx: d.x * def.speed, vy: d.y * def.speed, dmg: def.dmg, team, life: 3,
      kind, weapon: def.id, traveled: 0, range: def.range, owner, z, vz: d.z * def.speed, fuse: 0, silent: def.noise < 200,
    });
  }

  /** Grenadă aruncată cu viteza dată (px/s). */
  throwGrenade(x: number, y: number, z: number, vx: number, vy: number, vz: number, team: 'player' | 'enemy', owner: number) {
    this.projectiles.push({
      x, y, px: x, py: y, pz: z, vx, vy, dmg: 160, team, life: 8, kind: 'grenade', weapon: 'grenade',
      traveled: 0, range: 9999, owner, z, vz, fuse: 2.4, silent: false,
    });
    this.emit({ type: 'throw', x, y });
  }

  /** Grenadă spre un punct, pe o traiectorie balistică (pentru inamici). */
  throwGrenadeAt(x: number, y: number, z: number, tx: number, ty: number, team: 'player' | 'enemy', owner: number) {
    const d = Math.min(26 * M, dist(x, y, tx, ty));
    const a = Math.atan2(ty - y, tx - x);
    const t = 1.3;
    const tz = this.world.hf.ground(x + Math.cos(a) * d, y + Math.sin(a) * d);
    this.throwGrenade(x, y, z, (Math.cos(a) * d) / t, (Math.sin(a) * d) / t, (tz - z + 0.5 * GRAV * t * t) / t, team, owner);
  }

  private updateProjectiles(dt: number) {
    const out: Projectile[] = [];
    const hf = this.world.hf;
    for (const b of this.projectiles) {
      b.px = b.x;
      b.py = b.y;
      b.pz = b.z;
      if (b.kind === 'grenade') {
        if (this.updateGrenade(b, dt)) out.push(b);
        continue;
      }
      if (b.kind === 'arrow') b.vz -= 0.35 * GRAV * dt;
      const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt, nz = b.z + b.vz * dt;
      const zAt = (t: number) => b.z + (nz - b.z) * t;
      let tHit = 1;
      let what: 'wall' | 'ground' | 'water' | 'prop' | 'vehicle' | 'enemy' | 'player' | 'ally' | null = null;
      let target: Prop | Vehicle | Enemy | Ally | null = null;
      let head = false;
      const tw = this.grid.segmentSolid(b.x, b.y, nx, ny);
      if (tw >= 0 && tw < tHit) {
        tHit = tw;
        what = 'wall';
      }
      const segLen = Math.hypot(nx - b.x, ny - b.y);
      // relieful și apa
      const steps = Math.max(1, Math.ceil(segLen / 14));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        if (t >= tHit) break;
        const x = b.x + (nx - b.x) * t, y = b.y + (ny - b.y) * t, z = zAt(t);
        const tile = this.grid.tileAt(x, y);
        if ((tile === T.DEEP || tile === T.SHALLOW) && z < SEA) {
          tHit = t;
          what = 'water';
          break;
        }
        if (z < hf.ground(x, y)) {
          tHit = t;
          what = 'ground';
          break;
        }
      }
      const mx = (b.x + nx) / 2, my = (b.y + ny) / 2;
      for (const q of this.propsNear(mx, my, segLen / 2 + 60)) {
        if (!q.alive || !q.solid) continue;
        const t = segCircle(b.x, b.y, nx, ny, q.x, q.y, q.r);
        if (t < 0 || t >= tHit || b.traveled + t * segLen <= 14) continue;
        const z = zAt(t);
        if (z < q.z - 8 || z > q.z + q.h) continue;
        tHit = t;
        what = 'prop';
        target = q;
      }
      const pv = this.player.vehicle;
      for (const v of this.vehicles) {
        if (b.team === 'player' && v === pv) continue;
        if (b.team === 'enemy' && this.enemies.find((e) => e.id === b.owner)?.vehicle === v) continue;
        const t = segCircle(b.x, b.y, nx, ny, v.x, v.y, VEH[v.kind].r);
        if (t < 0 || t >= tHit) continue;
        const z = zAt(t);
        if (z < v.z - 8 || z > v.z + VEH[v.kind].h) continue;
        tHit = t;
        what = 'vehicle';
        target = v;
      }
      if (b.team === 'player') {
        for (const e of this.enemies) {
          if (e.dead || (e.vehicle && e.vehicle.kind === 'truck' && e.seat === 'driver')) continue;
          if (Math.abs(e.x - mx) > segLen / 2 + 30 || Math.abs(e.y - my) > segLen / 2 + 30) continue;
          const t = segCircle(b.x, b.y, nx, ny, e.x, e.y, e.r + 2);
          if (t < 0 || t >= tHit) continue;
          const z = zAt(t);
          const h = enemyHeight(e);
          if (z < e.z - 4 || z > e.z + h + 2) continue;
          tHit = t;
          what = 'enemy';
          target = e;
          head = e.kind !== 'dog' && z > e.z + h - 0.3 * M;
        }
      } else {
        const p = this.player;
        if (!p.dead && !p.vehicle) {
          const t = segCircle(b.x, b.y, nx, ny, p.x, p.y, p.r + (p.crouch ? 0 : 2));
          if (t >= 0 && t < tHit) {
            const z = zAt(t);
            if (z >= p.z - 4 && z <= p.z + (p.crouch ? BODY_CROUCH : BODY_STAND) + 2) {
              tHit = t;
              what = 'player';
            }
          }
        }
      }
      for (const a of this.allies) {
        if (a.state !== 'follow' || a.riding) continue;
        if (b.team === 'player' && b.traveled < 40) continue;
        const t = segCircle(b.x, b.y, nx, ny, a.x, a.y, a.r);
        if (t < 0 || t >= tHit) continue;
        const z = zAt(t);
        if (z < a.z - 4 || z > a.z + BODY_STAND) continue;
        tHit = t;
        what = 'ally';
        target = a;
      }
      const hx = b.x + (nx - b.x) * tHit, hy = b.y + (ny - b.y) * tHit, hz = zAt(tHit);
      b.traveled += Math.hypot(segLen, nz - b.z) * tHit;
      const ang = Math.atan2(b.vy, b.vx);
      const fallOff = b.traveled > b.range * 0.6 ? clamp(1 - ((b.traveled - b.range * 0.6) / (b.range * 0.4)) * 0.45, 0.55, 1) : 1;
      const dmg = b.dmg * fallOff;
      const src = b.team;
      if (what) {
        b.x = hx;
        b.y = hy;
        b.z = hz;
        if (b.kind === 'rocket') {
          const sp = Math.hypot(b.vx, b.vy, b.vz) || 1;
          this.explode(hx - (b.vx / sp) * 6, hy - (b.vy / sp) * 6, 115, b.dmg, src, hz - (b.vz / sp) * 6);
          continue;
        }
        if (what === 'wall' || what === 'ground') {
          this.emit({ type: 'impact', x: hx, y: hy, z: hz, angle: ang, metal: false, water: false });
          if (b.kind === 'arrow' && b.team === 'player' && this.rng.chance(0.6)) this.dropArrow(hx - Math.cos(ang) * 8, hy - Math.sin(ang) * 8);
          if (!b.silent) this.noise(hx, hy, 90, 'impact', 'env');
        } else if (what === 'water') {
          this.emit({ type: 'impact', x: hx, y: hy, z: SEA, angle: ang, metal: false, water: true });
        } else if (what === 'prop') {
          const q = target as Prop;
          this.emit({ type: 'impact', x: hx, y: hy, z: hz, angle: ang, metal: q.kind !== 'crate' && q.kind !== 'sandbag', water: false });
          this.damageProp(q, dmg, src, false);
          if (b.kind === 'arrow' && b.team === 'player' && this.rng.chance(0.5)) this.dropArrow(hx - Math.cos(ang) * 10, hy - Math.sin(ang) * 10);
        } else if (what === 'vehicle') {
          const v = target as Vehicle;
          this.emit({ type: 'impact', x: hx, y: hy, z: hz, angle: ang, metal: true, water: false });
          this.emit({ type: 'vhit', x: hx, y: hy });
          const exposed = v.kind === 'jeep' || v.kind === 'atv' || v.kind === 'boat';
          if (exposed && this.rng.chance(0.3)) {
            const occ = [v.driver, v.gunner].filter((o) => o !== null);
            const o = occ.length ? occ[this.rng.int(0, occ.length - 1)] : null;
            if (o === 'player') this.damagePlayer(dmg * 0.6, b.px, b.py);
            else if (o && b.team === 'player') this.damageEnemy(o, dmg, b.px, b.py, 'player', b.silent);
            else this.damageVehicle(v, dmg * 0.5, src);
          } else this.damageVehicle(v, dmg * (b.kind === 'arrow' ? 0.1 : 0.5), src);
        } else if (what === 'enemy') {
          const e = target as Enemy;
          this.stats.hits++;
          if (head) this.stats.headshots++;
          const d = head ? dmg * 2.4 : dmg;
          this.damageEnemy(e, d, b.px - Math.cos(ang) * 200, b.py - Math.sin(ang) * 200, 'player', b.silent);
          this.emit({ type: 'hit', x: hx, y: hy, z: hz, angle: ang, blood: e.kind !== 'boss' || e.armor <= 0, head, fromPlayer: true, kill: e.dead });
          if (b.kind === 'arrow' && this.rng.chance(0.75)) this.dropArrow(e.x + this.rng.range(-8, 8), e.y + this.rng.range(-8, 8));
        } else if (what === 'player') {
          this.damagePlayer(dmg, b.px, b.py);
        } else if (what === 'ally') {
          this.damageAlly(target as Ally, dmg, b.px, b.py);
        }
        continue;
      }
      b.x = nx;
      b.y = ny;
      b.z = nz;
      if (b.traveled > b.range) {
        if (b.kind === 'rocket') this.explode(b.x, b.y, 115, b.dmg, src, b.z);
        else if (b.kind === 'arrow' && b.team === 'player' && TP[this.grid.tileAt(b.x, b.y)].walk) this.dropArrow(b.x, b.y);
        continue;
      }
      b.life -= dt;
      if (b.life > 0) out.push(b);
    }
    this.projectiles = out;
  }

  private dropArrow(x: number, y: number) {
    if (!TP[this.grid.tileAt(x, y)].walk) return;
    this.addPickup({ kind: 'arrow', x, y, amount: 1, ammoType: 'arrow', label: 'Săgeată', dropped: true });
  }

  private updateGrenade(b: Projectile, dt: number): boolean {
    const hf = this.world.hf;
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    const blocked = (x: number, y: number) => {
      const t = this.grid.tileAt(x, y);
      if (TP[t].solid || this.grid.treeIn(Math.floor(x / TILE), Math.floor(y / TILE)) && this.grid.segmentSolid(b.x, b.y, x, y) >= 0) return true;
      if (t === T.FENCE && b.z < hf.ground(x, y) + 2.2 * M) return true;
      for (const q of this.propsNear(x, y, 64)) if (q.alive && q.solid && dist(x, y, q.x, q.y) < q.r + 3 && b.z < q.z + q.h) return true;
      return false;
    };
    if (blocked(nx, b.y)) b.vx *= -0.45;
    else b.x = nx;
    if (blocked(b.x, ny)) b.vy *= -0.45;
    else b.y = ny;
    b.vz -= GRAV * dt;
    b.z += b.vz * dt;
    const tile = this.grid.tileAt(b.x, b.y);
    const wet = tile === T.DEEP || tile === T.SHALLOW;
    const g = hf.ground(b.x, b.y);
    if (wet && b.z < SEA) {
      b.vx *= Math.exp(-4 * dt);
      b.vy *= Math.exp(-4 * dt);
      if (b.vz < -1 * M) b.vz = -1 * M;
    }
    if (b.z <= g) {
      b.z = g;
      if (Math.abs(b.vz) > 2 * M) this.noise(b.x, b.y, 60, 'impact', 'env');
      b.vz = -b.vz * 0.3;
      b.vx *= 0.55;
      b.vy *= 0.55;
    }
    b.fuse -= dt;
    if (b.fuse <= 0) {
      this.explode(b.x, b.y, wet && b.z < SEA - 8 ? 70 : 135, b.dmg, b.team, b.z + 4);
      return false;
    }
    return true;
  }

  // ---------- interacțiune ----------

  private findInteraction(): { label: string; act: () => void } | null {
    const p = this.player;
    if (p.dead) return null;
    if (p.vehicle) return { label: 'Coboară din vehicul', act: () => this.exitVehicle() };
    let best: { d: number; label: string; act: () => void } | null = null;
    // la persoana întâi contează și unde privești
    const consider = (d: number, label: string, act: () => void, x?: number, y?: number) => {
      if (x !== undefined && y !== undefined && dist(p.x, p.y, x, y) > 20) d += Math.abs(angDiff(p.angle, Math.atan2(y - p.y, x - p.x))) * 30;
      if (!best || d < best.d) best = { d, label, act };
    };
    for (const v of this.vehicles) {
      if (v.dead || v.driver) continue;
      const d = dist(p.x, p.y, v.x, v.y);
      if (d < VEH[v.kind].r + 30) consider(d - 10, 'Urcă în ' + VEH[v.kind].name.toLowerCase(), () => this.enterVehicle(v), v.x, v.y);
    }
    for (const pk of this.pickups) {
      if (pk.kind !== 'weapon' || !pk.weapon) continue;
      const d = dist(p.x, p.y, pk.x, pk.y);
      if (d > 44) continue;
      const def = WEAPONS[pk.weapon];
      const cur = def.slot === 'main' ? p.main : p.side;
      if (cur === pk.weapon) continue;
      consider(d, cur ? `Schimbă ${WEAPONS[cur].name} cu ${def.name}` : `Ia ${def.name}`, () => this.takeWeapon(pk), pk.x, pk.y);
    }
    for (const q of this.props) {
      if (!q.alive) continue;
      const d = dist(p.x, p.y, q.x, q.y);
      if (d > q.r + 34) continue;
      if (q.kind === 'cage' && q.tag === 'cage') consider(d, 'Eliberează prizonierul', () => this.freeCage(q), q.x, q.y);
      if (q.tag && !q.planted && p.charges > 0 && this.plantable(q.tag)) consider(d, 'Pune încărcătura explozivă', () => this.plant(q), q.x, q.y);
    }
    return best;
  }

  plantable(tag: string): boolean {
    const o = this.objectives[this.objIdx];
    return !!o && o.kind === 'plant' && o.tag === tag;
  }

  plant(q: Prop) {
    const p = this.player;
    if (p.charges <= 0) return;
    p.charges--;
    q.planted = true;
    this.charges.push({ x: q.x, y: q.y, z: q.z + Math.min(q.h, 1.2 * M), prop: q.id, t: 99, armed: false });
    this.emit({ type: 'plant', x: q.x, y: q.y });
    this.noise(p.x, p.y, 50, 'step', 'player');
  }

  armCharges(fuse: number) {
    for (const c of this.charges) {
      if (!c.armed) {
        c.armed = true;
        c.t = fuse;
      }
    }
  }

  freeCage(q: Prop) {
    q.alive = false;
    if (q.solid) this.grid.markBlock(q.x, q.y, q.r, false);
    q.solid = false;
    const a = this.allies.find((x) => x.cage === q.id);
    if (a) {
      a.state = 'follow';
      this.emit({ type: 'free', x: a.x, y: a.y });
      this.msg('Prizonier eliberat. Te urmează.', 'good');
    }
    this.noise(q.x, q.y, 90, 'impact', 'player');
  }

  takeWeapon(pk: Pickup) {
    const p = this.player;
    if (!pk.weapon) return;
    const def = WEAPONS[pk.weapon];
    const slot = def.slot === 'main' ? 'main' : 'side';
    const cur = p[slot];
    if (cur) {
      const cd = WEAPONS[cur];
      const leftover = p.mags[cur] ?? 0;
      this.weaponPickup(cur, p.x + this.rng.range(-8, 8), p.y + this.rng.range(-8, 8), leftover);
      if (cd.ammo && leftover > 0) p.mags[cur] = 0;
    }
    p[slot] = pk.weapon;
    p.mags[pk.weapon] = 0;
    if (def.ammo) {
      const take = Math.min(pk.amount, def.mag);
      p.mags[pk.weapon] = take;
      this.addAmmo(def.ammo, pk.amount - take);
    }
    p.slot = slot;
    p.reloadT = 0;
    this.pickups = this.pickups.filter((x) => x !== pk);
    this.emit({ type: 'pickup', label: def.name });
  }

  addAmmo(t: AmmoType, n: number) {
    this.player.ammo[t] = Math.min(AMMO_MAX[t], this.player.ammo[t] + n);
  }

  private updatePickups(dt: number) {
    const p = this.player;
    const keep: Pickup[] = [];
    for (const pk of this.pickups) {
      pk.t += dt;
      const d = p.dead || p.vehicle ? 999 : dist(p.x, p.y, pk.x, pk.y);
      let taken = false;
      if (d < 24) {
        switch (pk.kind) {
          case 'weapon': {
            const def = WEAPONS[pk.weapon!];
            const slot = def.slot === 'main' ? 'main' : 'side';
            if (p[slot] === pk.weapon) {
              if (def.ammo && pk.amount > 0 && p.ammo[def.ammo] < AMMO_MAX[def.ammo]) {
                this.addAmmo(def.ammo, pk.amount);
                this.emit({ type: 'pickup', label: `+${pk.amount} ${AMMO_NAME[def.ammo]}` });
                taken = true;
              }
            } else if (!p[slot]) {
              this.takeWeapon(pk);
              continue;
            }
            break;
          }
          case 'ammo':
          case 'arrow':
            if (pk.ammoType && p.ammo[pk.ammoType] < AMMO_MAX[pk.ammoType]) {
              this.addAmmo(pk.ammoType, pk.amount);
              this.emit({ type: 'pickup', label: pk.kind === 'arrow' ? '+1 săgeată' : `+${pk.amount} ${AMMO_NAME[pk.ammoType]}` });
              taken = true;
            }
            break;
          case 'medkit':
            if (p.medkits < 5) {
              p.medkits++;
              this.emit({ type: 'pickup', label: 'Trusă medicală' });
              taken = true;
            }
            break;
          case 'armor':
            if (p.armor < 100) {
              p.armor = Math.min(100, p.armor + pk.amount);
              this.emit({ type: 'pickup', label: 'Vestă antiglonț' });
              taken = true;
            }
            break;
          case 'grenade':
            if (p.grenades < 6) {
              p.grenades = Math.min(6, p.grenades + pk.amount);
              this.emit({ type: 'pickup', label: pk.amount > 1 ? `${pk.amount} grenade` : 'Grenadă' });
              taken = true;
            }
            break;
          case 'charge':
            p.charges += pk.amount;
            this.emit({ type: 'pickup', label: 'Încărcături explozive' });
            taken = true;
            break;
          case 'item':
            p.items.push(pk.item!);
            this.emit({ type: 'pickup', label: pk.label });
            this.mission.onItem?.(this, pk.item!);
            taken = true;
            break;
        }
      }
      if (!taken) keep.push(pk);
    }
    this.pickups = keep;
  }

  // ---------- aliați ----------

  private updateAllies(dt: number) {
    const p = this.player;
    for (const a of this.allies) {
      if (a.state !== 'follow') continue;
      if (a.riding) {
        if (a.riding.dead && a.riding.burnT <= 0) {
          a.riding = null;
        } else {
          a.x = a.riding.x;
          a.y = a.riding.y;
          continue;
        }
      }
      const tx = p.vehicle ? p.vehicle.x : p.x, ty = p.vehicle ? p.vehicle.y : p.y;
      const d = dist(a.x, a.y, tx, ty);
      a.moving = 0;
      if (d < 46 || p.dead) continue;
      a.pathT -= dt;
      if (!a.path || a.pathT <= 0) {
        a.pathT = 1.2;
        if (this.grid.clearLine(a.x, a.y, tx, ty, passWalk, 9)) a.path = [{ x: tx, y: ty }];
        else if (this.pathBudget > 0) {
          this.pathBudget--;
          a.path = this.grid.findPath(a.x, a.y, tx, ty, passWalk, 5000) ?? [{ x: tx, y: ty }];
        }
        a.pathIdx = 0;
      }
      if (!a.path) continue;
      let wp = a.path[Math.min(a.pathIdx, a.path.length - 1)];
      if (dist(a.x, a.y, wp.x, wp.y) < 14 && a.pathIdx < a.path.length - 1) {
        a.pathIdx++;
        wp = a.path[a.pathIdx];
      }
      const ang = Math.atan2(wp.y - a.y, wp.x - a.x);
      a.angle = ang;
      const sp = (d > 260 ? 175 : 128) * TP[this.grid.tileAt(a.x, a.y)].speed;
      this.moveActor(a, Math.cos(ang) * sp * dt, Math.sin(ang) * sp * dt);
      a.moving = 1;
      a.walk += dt * 9;
    }
  }

  /** Mișcare cu coliziuni (dale, copaci, recuzită, vehicule oprite). */
  moveActor(a: { x: number; y: number; r: number }, dx: number, dy: number): boolean {
    const hit = this.grid.moveCircle(a, a.r, dx, dy, passWalk, true);
    let h2 = false;
    for (const q of this.propsNear(a.x, a.y, 80)) {
      if (!q.alive || !q.solid) continue;
      const ddx = a.x - q.x, ddy = a.y - q.y;
      const rr = a.r + q.r;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < rr * rr) {
        const d = Math.sqrt(d2) || 0.01;
        a.x = q.x + (ddx / d) * rr;
        a.y = q.y + (ddy / d) * rr;
        h2 = true;
      }
    }
    for (const v of this.vehicles) {
      const vr = VEH[v.kind].r;
      const ddx = a.x - v.x, ddy = a.y - v.y;
      const rr = a.r + vr * 0.8;
      const d2 = ddx * ddx + ddy * ddy;
      if (d2 < rr * rr && Math.abs(v.speed) < 60) {
        const d = Math.sqrt(d2) || 0.01;
        a.x = v.x + (ddx / d) * rr;
        a.y = v.y + (ddy / d) * rr;
        h2 = true;
      }
    }
    if (h2) this.grid.resolve(a, a.r, passWalk, true);
    return hit || h2;
  }

  // ---------- vehicule: coliziuni cu oamenii ----------

  private vehicleImpacts() {
    for (const v of this.vehicles) {
      if (Math.abs(v.speed) < 70) continue;
      const vr = VEH[v.kind].r;
      if (v.kind === 'boat') continue;
      for (const e of this.enemies) {
        if (e.dead || e.vehicle) continue;
        if (dist(e.x, e.y, v.x, v.y) < vr + e.r) {
          const src = v.driver === 'player' ? 'player' : 'env';
          this.damageEnemy(e, Math.abs(v.speed) * 1.2, v.x, v.y, src, false, true);
          this.damageVehicle(v, 3, 'env');
          this.emit({ type: 'crash', x: e.x, y: e.y, power: 0.3 });
        }
      }
      for (const a of this.allies) {
        if (a.state !== 'follow' || a.riding) continue;
        if (dist(a.x, a.y, v.x, v.y) < vr + a.r) this.damageAlly(a, Math.abs(v.speed) * 0.5, v.x, v.y);
      }
      const p = this.player;
      if (!p.dead && !p.vehicle && dist(p.x, p.y, v.x, v.y) < vr + p.r) {
        this.damagePlayer(Math.abs(v.speed) * 0.22, v.x, v.y, true);
        const a = Math.atan2(p.y - v.y, p.x - v.x);
        this.moveActor(p, Math.cos(a) * 24, Math.sin(a) * 24);
      }
      for (const q of this.propsNear(v.x, v.y, 80)) {
        if (!q.alive) continue;
        if ((q.kind === 'lamp' || q.kind === 'siren' || q.kind === 'crate' || q.kind === 'barrel') && dist(q.x, q.y, v.x, v.y) < vr + q.r) {
          this.damageProp(q, 999, v.driver === 'player' ? 'player' : 'env', true);
        }
      }
    }
    // vehicul contra vehicul
    for (let i = 0; i < this.vehicles.length; i++) {
      for (let j = i + 1; j < this.vehicles.length; j++) {
        const a = this.vehicles[i], b = this.vehicles[j];
        const rr = VEH[a.kind].r + VEH[b.kind].r;
        const ddx = b.x - a.x, ddy = b.y - a.y;
        const d2 = ddx * ddx + ddy * ddy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.01;
        const nx = ddx / d, ny = ddy / d;
        const push = (rr - d) / 2;
        a.x -= nx * push;
        a.y -= ny * push;
        b.x += nx * push;
        b.y += ny * push;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel > 0) {
          a.vx -= nx * rel * 0.6;
          a.vy -= ny * rel * 0.6;
          b.vx += nx * rel * 0.6;
          b.vy += ny * rel * 0.6;
          if (rel > 90) {
            this.damageVehicle(a, rel * 0.12, 'env');
            this.damageVehicle(b, rel * 0.12, a.driver === 'player' ? 'player' : 'env');
            this.emit({ type: 'crash', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, power: Math.min(1, rel / 300) });
          }
        }
      }
    }
  }

  // ---------- bucla ----------

  fail(reason: string) {
    if (this.state !== 'playing') return;
    this.state = 'lost';
    this.failReason = reason;
    this.emit({ type: 'lost', reason });
  }

  win() {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.emit({ type: 'won' });
  }

  reveal(force = false) {
    const p = this.player;
    const cx = Math.floor(p.x / (TILE * 2)), cy = Math.floor(p.y / (TILE * 2));
    const R = 9;
    if (!force && (this.time * 4) % 1 > 0.25) return;
    for (let y = cy - R; y <= cy + R; y++) for (let x = cx - R; x <= cx + R; x++) {
      if (x < 0 || y < 0 || x >= MAP / 2 || y >= MAP / 2) continue;
      if ((x - cx) ** 2 + (y - cy) ** 2 <= R * R) this.explored[y * (MAP / 2) + x] = 1;
    }
  }

  update(dt: number, input: Input) {
    if (this.state === 'lost') {
      this.time += dt;
      return;
    }
    this.time += dt;
    this.pathBudget = 8;
    this.shake = Math.max(0, this.shake - dt * 2.5);
    // întârzieri (explozii în lanț)
    if (this.delayed.length) {
      const now = this.delayed;
      this.delayed = [];
      for (const d of now) {
        d.t -= dt;
        if (d.t <= 0) d.fn();
        else this.delayed.push(d);
      }
    }
    this.player.cover = this.computeCover();
    const pl = this.player;
    if (this.diff.regenCap > 0 && !pl.dead && pl.hp < this.diff.regenCap && this.time - this.lastHurt > 6) pl.hp = Math.min(this.diff.regenCap, pl.hp + 4 * dt);
    updatePlayer(this, input, dt);
    const it = this.findInteraction();
    this.prompt = it ? it.label : null;
    if (input.interact && it) it.act();

    const hf = this.world.hf;
    for (const e of this.enemies) {
      updateEnemy(this, e, dt);
      if (!e.dead || e.deadT < 0.5) e.z = e.vehicle ? e.vehicle.z + 0.6 * M : hf.ground(e.x, e.y) + e.zOff;
    }
    for (const v of this.vehicles) updateVehicle(this, v, dt, v.driver === 'player' ? input : null);
    this.vehicleImpacts();
    this.updateProjectiles(dt);
    this.updateAllies(dt);
    for (const a of this.allies) a.z = a.riding ? a.riding.z + 0.6 * M : hf.ground(a.x, a.y);
    this.updatePickups(dt);
    for (const c of this.charges) {
      if (!c.armed || c.t <= -1) continue;
      c.t -= dt;
      if (c.t <= 0) {
        c.t = -1;
        const q = this.props.find((x) => x.id === c.prop);
        this.explode(c.x, c.y, 160, 260, 'player', c.z);
        if (q && q.alive) this.damageProp(q, 99999, 'player', true);
      }
    }
    this.updateHeat(dt);
    this.reveal();
    const p = this.player;
    const tx = Math.floor((p.vehicle ? p.vehicle.x : p.x) / TILE), ty = Math.floor((p.vehicle ? p.vehicle.y : p.y) / TILE);
    p.building = tx >= 0 && ty >= 0 && tx < MAP && ty < MAP ? this.world.buildingAt[ty * MAP + tx] - 1 : -1;
    if (this.state === 'playing') missionUpdate(this);
    // curățare
    if (this.enemies.length > 160) this.enemies = this.enemies.filter((e) => !e.dead || e.deadT < 120);
  }

  // ---------- utilitare pentru HUD și bot ----------

  currentObjective(): ObjDef | null {
    return this.objectives[this.objIdx] ?? null;
  }

  objectiveTargets(): Vec[] {
    return missionTargets(this);
  }

  /** Unghiul relativ al unui punct față de privirea unui inamic (pentru teste). */
  static facing(e: Enemy, x: number, y: number): number {
    return Math.abs(angDiff(e.angle, Math.atan2(y - e.y, x - e.x)));
  }
}
