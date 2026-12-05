import { dist, type Vec } from '../core/math';
import { roadRoute } from '../world/gen';
import { M } from '../world/terrain';
import { TP } from '../world/tiles';

/** Înălțimea platformei turnurilor de pază. */
export const TOWER_DECK = 5 * M;
import type { Game, TimeOfDay } from './game';
import type { Enemy, Prop, Vehicle, VehicleKind } from './types';
import type { AmmoType, WeaponId } from './weapons';

export type ObjDef =
  | { kind: 'reach'; text: string; at: string; r: number; allies?: number; hint?: string }
  | { kind: 'collect'; text: string; item: string; hint?: string }
  | { kind: 'destroy'; text: string; tag: string; count: number; hint?: string }
  | { kind: 'kill'; text: string; tag: string; hint?: string }
  | { kind: 'free'; text: string; count: number; hint?: string }
  | { kind: 'plant'; text: string; tag: string; count: number; fuse: number; hint?: string };

export interface OptDef {
  kind: 'noAlarm' | 'allAllies' | 'time';
  text: string;
  sec?: number;
}

export interface Loadout {
  side?: WeaponId;
  main?: WeaponId;
  ammo?: Partial<Record<AmmoType, number>>;
  grenades?: number;
  charges?: number;
  medkits?: number;
  armor?: number;
}

export interface MissionDef {
  id: number;
  name: string;
  place: string;
  tod: TimeOfDay;
  rain: boolean;
  brief: string[];
  start: string;
  startAngle?: number;
  startBoat?: boolean;
  loadout: Loadout;
  objectives: ObjDef[];
  optional: OptDef[];
  /** timpul de referință pentru notă (secunde) */
  par: number;
  minAllies?: number;
  setup(g: Game): void;
  onKill?(g: Game, e: Enemy): void;
  onVehicleDestroyed?(g: Game, v: Vehicle): void;
  onPropDestroyed?(g: Game, p: Prop): void;
  onItem?(g: Game, item: string): void;
}

// ---------- ajutoare pentru populare ----------

interface GarrisonOpts {
  guards?: number;
  patrols?: number;
  per?: number;
  towers?: boolean;
  dogs?: number;
  officer?: boolean;
}

function garrison(g: Game, id: string, o: GarrisonOpts) {
  const poi = g.world.pois[id];
  if (!poi) return;
  const n = Math.min(o.guards ?? 0, poi.guards.length);
  for (let i = 0; i < n; i++) {
    const s = poi.guards[i];
    g.spawnEnemy(o.officer && i === 1 ? 'officer' : 'soldier', s.x, s.y, s.a, { base: id });
  }
  const pn = Math.min(o.patrols ?? 0, poi.patrols.length);
  for (let i = 0; i < pn; i++) {
    const loop = poi.patrols[i];
    const per = o.per ?? 1;
    for (let k = 0; k < per; k++) {
      const st = (k * 2 + i) % loop.length;
      const e = g.spawnEnemy('soldier', loop[st].x + k * 8, loop[st].y, 0, { patrol: loop, base: id });
      e.patrolIdx = (st + 1) % loop.length;
    }
  }
  if (o.towers) {
    for (const t of poi.towers) {
      const e = g.spawnEnemy('sniper', t.x, t.y, Math.atan2(poi.y - t.y, poi.x - t.x) + Math.PI, { base: id });
      e.zOff = TOWER_DECK;
      e.z += TOWER_DECK;
    }
  }
  for (let i = 0; i < (o.dogs ?? 0); i++) {
    const loop = poi.patrols[(i + 1) % Math.max(1, poi.patrols.length)];
    if (!loop) break;
    const st = (i * 3 + 1) % loop.length;
    const e = g.spawnEnemy('dog', loop[st].x, loop[st].y, 0, { patrol: loop, base: id });
    e.patrolIdx = (st + 1) % loop.length;
  }
}

function anchor(g: Game, name: string): Vec {
  return g.world.anchors[name];
}

function walkableNear(g: Game, x: number, y: number): Vec {
  for (let r = 0; r < 200; r += 16) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      const tx = Math.floor(px / 32), ty = Math.floor(py / 32);
      if (TP[g.grid.tile(tx, ty)].walk && !g.grid.treeIn(tx, ty)) return { x: px, y: py };
      if (r === 0) break;
    }
  }
  return { x, y };
}

/** O patrulă pe jos în junglă, în jurul unui punct. */
function junglePatrol(g: Game, c: Vec, rad: number, count: number) {
  const loop: Vec[] = [];
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    loop.push(walkableNear(g, c.x + Math.cos(a) * rad, c.y + Math.sin(a) * rad));
  }
  for (let i = 0; i < count; i++) {
    const e = g.spawnEnemy('soldier', loop[i % 4].x + i * 10, loop[i % 4].y, 0, { patrol: loop });
    e.patrolIdx = (i + 1) % 4;
  }
}

function loopRoute(g: Game, nodes: string[]): Vec[] {
  const out: Vec[] = [];
  for (let i = 0; i < nodes.length - 1; i++) {
    const r = roadRoute(g.world, nodes[i], nodes[i + 1]);
    if (!r) continue;
    for (const p of r) {
      const last = out[out.length - 1];
      if (!last || dist(last.x, last.y, p.x, p.y) > 40) out.push(p);
    }
  }
  return out;
}

function roadPatrol(g: Game, nodes: string[], kind: VehicleKind, startIdx: number, tag: string | null = null, gunner = true): Vehicle | null {
  const route = loopRoute(g, nodes);
  if (route.length < 3) return null;
  const i0 = ((startIdx % route.length) + route.length) % route.length;
  const p0 = route[i0], p1 = route[(i0 + 1) % route.length];
  const v = g.spawnVehicle(kind, p0.x, p0.y, Math.atan2(p1.y - p0.y, p1.x - p0.x), tag);
  v.enemyOwned = true;
  v.route = route;
  v.loop = true;
  v.routeIdx = (i0 + 1) % route.length;
  const d = g.spawnEnemy('soldier', v.x, v.y, v.angle, { weapon: 'smg' });
  g.seat(d, v, 'driver');
  if (gunner && kind === 'jeep') g.seat(g.spawnEnemy('soldier', v.x, v.y, v.angle), v, 'gunner');
  return v;
}

function parked(g: Game, kind: VehicleKind, at: Vec, angle: number, ox = 0, oy = 0): Vehicle {
  return g.spawnVehicle(kind, at.x + ox, at.y + oy, angle);
}

function lootAround(g: Game, poiId: string, n: number) {
  const poi = g.world.pois[poiId];
  if (!poi) return;
  const kinds: [string, AmmoType | null][] = [['ammo', '556'], ['ammo', '9mm'], ['medkit', null], ['ammo', '12g'], ['ammo', '762'], ['grenade', null]];
  for (let i = 0; i < n; i++) {
    const a = g.rng.range(0, Math.PI * 2), r = g.rng.range(60, poi.r * 0.5);
    const p = walkableNear(g, poi.x + Math.cos(a) * r, poi.y + Math.sin(a) * r);
    const [k, t] = kinds[(i + poiId.length) % kinds.length];
    if (k === 'ammo' && t) g.addPickup({ kind: 'ammo', x: p.x, y: p.y, ammoType: t, amount: t === '12g' ? 8 : t === '762' ? 15 : 30, label: 'Muniție' });
    else if (k === 'medkit') g.addPickup({ kind: 'medkit', x: p.x, y: p.y, amount: 1, label: 'Trusă medicală' });
    else g.addPickup({ kind: 'grenade', x: p.x, y: p.y, amount: 2, label: 'Grenade' });
  }
}

/** Garnizoanele obișnuite ale insulei; `heavy` primește paza completă. */
function populate(g: Game, heavy: string[], light: number) {
  const all = ['air', 'hill', 'camp', 'depot', 'plant', 'village'];
  for (const id of all) {
    if (heavy.includes(id)) garrison(g, id, { guards: 12, patrols: 3, per: id === 'air' ? 2 : 1, towers: true, dogs: id === 'air' ? 2 : 1, officer: true });
    else garrison(g, id, { guards: Math.max(1, Math.round(light * 4)), patrols: light > 0.5 ? 1 : 0, towers: light > 0.6, officer: light > 0.7 });
  }
  for (const cp of ['cp_north', 'cp_center', 'cp_east']) garrison(g, cp, { guards: light > 0.4 ? 2 : 1 });
  for (const id of all) lootAround(g, id, heavy.includes(id) ? 4 : 2);
  // bărcile de la debarcader și din golf
  parked(g, 'boat', anchor(g, 'village_boat'), Math.PI / 2);
}

function addCoveHeli(g: Game) {
  const c = anchor(g, 'cove_heli');
  g.addProp({ kind: 'heli', x: c.x, y: c.y, tag: 'heli_cove' });
}

// ---------- misiunile ----------

export const MISSIONS: MissionDef[] = [
  {
    id: 0,
    name: 'Debarcarea',
    place: 'Plaja Sudică și satul de pescari',
    tod: 'day',
    rain: false,
    brief: [
      'Echipa ta a căzut în ambuscadă la sosirea pe insula Valea Tăcerii. Ai rămas singur.',
      'Armata privată a Colonelului Draven controlează drumurile, satele și aerodromul.',
      'Ajungi cu barca pe plaja sudică. Ia echipamentul ascuns de echipă, recuperează stația radio din satul de pescari și du-o la ruinele templului din junglă.',
    ],
    start: 'sea_start',
    startAngle: -Math.PI / 2,
    startBoat: true,
    loadout: { side: 'pistol_s', ammo: { '9mm': 24 }, medkits: 1 },
    objectives: [
      { kind: 'reach', text: 'Ajunge pe plaja sudică', at: 'beach', r: 150, hint: 'W/S: accelerezi și frânezi, A/D: direcția. Apasă E ca să cobori din barcă.' },
      { kind: 'collect', text: 'Ia echipamentul din ascunzătoarea echipei', item: 'gear', hint: 'Ascunzătoarea e o colibă la est de plajă. Ghemuiește-te (C) în iarba înaltă și în tufișuri ca să nu fii văzut.' },
      { kind: 'collect', text: 'Recuperează stația radio din satul de pescari', item: 'radio', hint: 'Satul e la vest, peste râu. Atacă din spate cu F, în liniște. Cadavrele găsite dau de bănuit.' },
      { kind: 'reach', text: 'Du stația radio la ruinele templului', at: 'ruins', r: 130, hint: 'Ruinele sunt la nord, în inima junglei. Harta mare: M.' },
    ],
    optional: [
      { kind: 'noAlarm', text: 'Fără alarmă' },
      { kind: 'time', text: 'Sub 15 minute', sec: 900 },
    ],
    par: 600,
    setup(g) {
      populate(g, [], 0.55);
      garrison(g, 'village', { guards: 5, patrols: 2, officer: true });
      junglePatrol(g, { x: 104 * 32, y: 168 * 32 }, 150, 1);
      const c = anchor(g, 'cache');
      g.addPickup({ kind: 'item', x: c.x, y: c.y, item: 'gear', amount: 1, label: 'Echipamentul echipei' });
      const r = anchor(g, 'radio');
      g.addPickup({ kind: 'item', x: r.x, y: r.y, item: 'radio', amount: 1, label: 'Stația radio' });
      parked(g, 'atv', c, 0, 90, 70);
      parked(g, 'jeep', anchor(g, 'village_center'), 0, 120, 0);
    },
    onItem(g, item) {
      if (item === 'gear') {
        const p = g.player;
        if (!p.main) {
          p.main = 'bow';
          p.mags.bow = 1;
          p.slot = 'main';
        }
        g.addAmmo('arrow', 8);
        g.addAmmo('9mm', 24);
        p.grenades += 2;
        p.medkits += 1;
        g.msg('Ai găsit un arc, săgeți, grenade și o trusă medicală. Arcul e silențios.', 'good');
      }
    },
  },
  {
    id: 1,
    name: 'Lanțurile',
    place: 'Tabăra de prizonieri',
    tod: 'dusk',
    rain: false,
    brief: [
      'Prin radio afli că trei oameni din echipa ta sunt vii, închiși în tabăra de prizonieri din vest.',
      'Eliberează-i și du-i la golful de vest, unde te așteaptă un elicopter. Prizonierii te urmează, dar nu au arme.',
      'La amurg umbrele sunt lungi. Câinii de pază te simt chiar și prin tufișuri.',
    ],
    start: 'm2_start',
    startAngle: Math.PI,
    loadout: { side: 'pistol_s', main: 'bow', ammo: { '9mm': 36, arrow: 10 }, grenades: 1, medkits: 2 },
    objectives: [
      { kind: 'free', text: 'Eliberează cei 3 prizonieri din tabără', count: 3, hint: 'Tabăra e la vest, pe drum. Cuștile sunt în colțul de nord-vest. Apasă E lângă o cușcă.' },
      { kind: 'reach', text: 'Du prizonierii la golful de vest (minim 2)', at: 'cove', r: 160, allies: 2, hint: 'Prizonierii te urmează. Poți urca cu ei într-un camion sau într-un jeep.' },
    ],
    optional: [
      { kind: 'allAllies', text: 'Toți prizonierii în viață' },
      { kind: 'noAlarm', text: 'Fără alarmă' },
    ],
    par: 720,
    minAllies: 2,
    setup(g) {
      populate(g, ['camp'], 0.6);
      for (const q of g.props) if (q.kind === 'cage') g.spawnAlly(q.x, q.y, q.id);
      addCoveHeli(g);
      parked(g, 'truck', anchor(g, 'camp_gate'), 0, 120, -60);
      parked(g, 'atv', anchor(g, 'ruins'), Math.PI, -90, 40);
      roadPatrol(g, ['crossC', 'camp', 'crossC', 'village', 'crossC'], 'jeep', 6);
      junglePatrol(g, { x: 75 * 32, y: 90 * 32 }, 200, 2);
    },
  },
  {
    id: 2,
    name: 'Focul',
    place: 'Depozitul de combustibil',
    tod: 'night',
    rain: true,
    brief: [
      'Draven își alimentează vehiculele și elicopterele din depozitul de combustibil din est.',
      'Pune câte o încărcătură pe fiecare din cele trei rezervoare mari, apoi pleacă repede: explodează la 20 de secunde după ultima.',
      'E noapte și plouă: pașii se aud mai greu, dar lanternele gărzilor te prind ușor. Evită lumina felinarelor.',
    ],
    start: 'm3_start',
    startAngle: -Math.PI / 2,
    loadout: { side: 'pistol_s', main: 'smg', ammo: { '9mm': 120 }, charges: 3, grenades: 2, medkits: 2 },
    objectives: [
      { kind: 'plant', text: 'Pune încărcături pe cele 3 rezervoare', tag: 'tank', count: 3, fuse: 20, hint: 'Depozitul e la nord-est de plantație. Apasă E lângă fiecare rezervor.' },
      { kind: 'destroy', text: 'Îndepărtează-te! Rezervoarele explodează', tag: 'tank', count: 3 },
      { kind: 'reach', text: 'Ajunge la punctul de extracție de lângă plantație', at: 'm3_extract', r: 150 },
    ],
    optional: [
      { kind: 'noAlarm', text: 'Fără alarmă' },
      { kind: 'time', text: 'Sub 12 minute', sec: 720 },
    ],
    par: 540,
    setup(g) {
      populate(g, ['depot'], 0.5);
      parked(g, 'atv', anchor(g, 'm3_start'), -Math.PI / 2, 60, 0);
      roadPatrol(g, ['depot', 'plant', 'beach', 'plant', 'depot'], 'jeep', 4);
      junglePatrol(g, { x: 150 * 32, y: 150 * 32 }, 160, 2);
    },
  },
  {
    id: 3,
    name: 'Convoiul',
    place: 'Drumurile insulei',
    tod: 'day',
    rain: false,
    brief: [
      'Un camion blindat duce planurile lui Draven între aerodrom și depozit, păzit de două jeepuri cu mitraliere.',
      'Ai un lansator de rachete. Oprește convoiul, distruge camionul blindat și ia documentele din epavă.',
      'Apoi du documentele la ruinele templului. Când convoiul e atacat, gărzile opresc și trag.',
    ],
    start: 'm4_start',
    startAngle: Math.PI / 2,
    loadout: { side: 'pistol', main: 'rpg', ammo: { '9mm': 60, rocket: 5 }, grenades: 3, medkits: 2, armor: 25 },
    objectives: [
      { kind: 'destroy', text: 'Distruge camionul blindat din convoi', tag: 'convoy', count: 1, hint: 'Convoiul circulă pe drumurile insulei. Așteaptă-l la o curbă. Lângă tine e o pușcă de asalt.' },
      { kind: 'collect', text: 'Ia documentele din epava camionului', item: 'docs' },
      { kind: 'reach', text: 'Du documentele la ruinele templului', at: 'ruins', r: 130 },
    ],
    optional: [{ kind: 'time', text: 'Sub 10 minute', sec: 600 }],
    par: 480,
    setup(g) {
      populate(g, [], 0.65);
      const nodes = ['crossN', 'crossE', 'depot', 'plant', 'beach', 'village', 'crossC', 'air_s', 'air_in', 'air_e', 'crossN'];
      const lead = roadPatrol(g, nodes, 'jeep', 6);
      const truck = roadPatrol(g, nodes, 'truck', 3, 'convoy', false);
      const tail = roadPatrol(g, nodes, 'jeep', 0);
      if (truck) {
        truck.hp = truck.maxHp = 900;
        const gnr = g.spawnEnemy('gunner', truck.x, truck.y, truck.angle);
        g.seat(gnr, truck, 'gunner');
      }
      void lead;
      void tail;
      const s = anchor(g, 'm4_start');
      g.weaponPickup('rifle', s.x + 40, s.y + 10, 90, false);
      parked(g, 'jeep', s, Math.PI / 2, -70, 40);
    },
    onVehicleDestroyed(g, v) {
      if (v.tag === 'convoy') {
        const p = g.freeSpotNear(v.x, v.y, 46);
        g.addPickup({ kind: 'item', x: p.x, y: p.y, item: 'docs', amount: 1, label: 'Documentele lui Draven' });
        g.msg('Camionul a sărit în aer. Documentele au căzut lângă epavă.', 'good');
      }
    },
  },
  {
    id: 4,
    name: 'Liniștea',
    place: 'Baza de pe deal',
    tod: 'night',
    rain: false,
    brief: [
      'Antena de pe deal îi leagă pe oamenii lui Draven de aliații lor de pe continent.',
      'Taie întâi curentul: generatorul bazei alimentează sirenele și luminile. Apoi pune o încărcătură pe antenă.',
      'Ai o pușcă cu lunetă și un pistol cu amortizor. Lunetiștii din turnuri văd departe.',
    ],
    start: 'm5_start',
    startAngle: 0,
    loadout: { side: 'pistol_s', main: 'sniper', ammo: { '9mm': 48, '762': 20 }, charges: 1, grenades: 2, medkits: 2 },
    objectives: [
      { kind: 'destroy', text: 'Distruge generatorul bazei', tag: 'generator', count: 1, hint: 'Generatorul e în partea de sud-vest a bazei, lângă un șopron. Câteva gloanțe îl opresc.' },
      { kind: 'plant', text: 'Pune încărcătura pe antena de comunicații', tag: 'antenna', count: 1, fuse: 15 },
      { kind: 'destroy', text: 'Îndepărtează-te! Antena explodează', tag: 'antenna', count: 1 },
      { kind: 'reach', text: 'Ajunge la punctul de extracție de lângă lac', at: 'm5_extract', r: 150 },
    ],
    optional: [{ kind: 'noAlarm', text: 'Fără alarmă' }],
    par: 600,
    setup(g) {
      populate(g, ['hill'], 0.5);
      parked(g, 'atv', anchor(g, 'm5_start'), 0, -40, 50);
      roadPatrol(g, ['crossN', 'hill', 'crossN', 'air_e', 'crossN'], 'jeep', 2);
    },
  },
  {
    id: 5,
    name: 'Colonelul',
    place: 'Aerodromul',
    tod: 'dawn',
    rain: false,
    brief: [
      'Colonelul Draven se pregătește să fugă de pe insulă. E în cartierul general de la aerodrom, cu gărzile lui.',
      'Elimină-l, apoi ia elicopterul de pe aerodrom. Ai o pușcă de asalt, grenade și o vestă antiglonț.',
      'Dacă se dă alarma, vin camioane și jeepuri din toată insula.',
    ],
    start: 'm6_start',
    startAngle: -Math.PI / 2,
    loadout: { side: 'pistol', main: 'rifle', ammo: { '9mm': 60, '556': 210 }, grenades: 4, medkits: 3, armor: 60 },
    objectives: [
      { kind: 'kill', text: 'Elimină-l pe Colonelul Draven', tag: 'draven', hint: 'Cartierul general e clădirea mare de beton din mijlocul aerodromului. Draven poartă vestă grea.' },
      { kind: 'reach', text: 'Ajunge la elicopterul de pe aerodrom', at: 'helipad', r: 130 },
    ],
    optional: [
      { kind: 'time', text: 'Sub 12 minute', sec: 720 },
      { kind: 'noAlarm', text: 'Fără alarmă' },
    ],
    par: 600,
    setup(g) {
      populate(g, ['air'], 0.6);
      const hq = anchor(g, 'hq_inside');
      g.spawnEnemy('boss', hq.x, hq.y, Math.PI / 2, { tag: 'draven', base: 'air' });
      g.spawnEnemy('gunner', hq.x + 60, hq.y + 40, Math.PI / 2, { base: 'air' });
      const door = anchor(g, 'hq_door');
      g.spawnEnemy('gunner', door.x + 30, door.y + 10, Math.PI / 2, { base: 'air' });
      parked(g, 'jeep', anchor(g, 'm6_start'), -Math.PI / 2, 60, 20);
      parked(g, 'jeep', anchor(g, 'air_jeep'), 0);
      parked(g, 'truck', anchor(g, 'air_truck'), Math.PI);
      roadPatrol(g, ['air_in', 'air_e', 'crossN', 'air_e', 'air_in'], 'jeep', 3);
    },
    onKill(g, e) {
      if (e.tag === 'draven') g.msg('Colonelul Draven a fost eliminat!', 'good');
    },
  },
];

// ---------- motorul de obiective ----------

function alliesNear(g: Game, at: Vec, r: number): number {
  let n = 0;
  for (const a of g.allies) {
    if (a.state === 'dead' || a.state === 'captive') continue;
    if (dist(a.x, a.y, at.x, at.y) < r + 120) n++;
  }
  return n;
}

function complete(g: Game, o: ObjDef): boolean {
  const p = g.player;
  switch (o.kind) {
    case 'reach': {
      const at = g.world.anchors[o.at];
      const px = p.vehicle ? p.vehicle.x : p.x, py = p.vehicle ? p.vehicle.y : p.y;
      if (dist(px, py, at.x, at.y) > o.r) return false;
      if (o.allies && alliesNear(g, at, o.r) < o.allies) return false;
      return true;
    }
    case 'collect':
      return p.items.includes(o.item);
    case 'destroy': {
      let n = 0;
      for (const q of g.props) if (q.tag === o.tag && !q.alive) n++;
      for (const v of g.vehicles) if (v.tag === o.tag && v.dead) n++;
      return n >= o.count;
    }
    case 'kill': {
      const t = g.enemies.filter((e) => e.tag === o.tag);
      return t.length > 0 && t.every((e) => e.dead);
    }
    case 'free':
      return g.allies.filter((a) => a.state !== 'captive').length >= o.count;
    case 'plant':
      return g.props.filter((q) => q.tag === o.tag && (q.planted || !q.alive)).length >= o.count;
  }
}

export function missionUpdate(g: Game) {
  const m = g.mission;
  if (m.minAllies) {
    const alive = g.allies.filter((a) => a.state !== 'dead').length;
    if (alive < m.minAllies) {
      g.fail('Prea mulți prizonieri au murit.');
      return;
    }
  }
  if (!g.flags.started) {
    g.flags.started = 1;
    const o = g.objectives[0];
    if (o) {
      g.emit({ type: 'objective', text: o.text, done: false });
      if (o.hint) g.msg(o.hint, 'radio');
    }
  }
  const o = g.objectives[g.objIdx];
  if (!o) return;
  if (!complete(g, o)) return;
  g.objDone[g.objIdx] = true;
  if (o.kind === 'plant') {
    g.armCharges(o.fuse);
    g.msg(`Încărcăturile explodează în ${o.fuse} de secunde. Fugi!`, 'warn');
  }
  g.objIdx++;
  const next = g.objectives[g.objIdx];
  g.emit({ type: 'objective', text: o.text, done: true });
  if (next) {
    g.emit({ type: 'objective', text: next.text, done: false });
    if (next.hint) g.msg(next.hint, 'radio');
  } else {
    m.optional.forEach((op, i) => {
      if (op.kind === 'time' && op.sec !== undefined && g.time > op.sec) g.optional[i].ok = false;
      if (op.kind === 'allAllies' && g.allies.some((a) => a.state === 'dead')) g.optional[i].ok = false;
    });
    g.win();
  }
}

/** Punctele spre care arată HUD-ul pentru obiectivul curent. */
export function missionTargets(g: Game): Vec[] {
  const o = g.objectives[g.objIdx];
  if (!o) return [];
  switch (o.kind) {
    case 'reach':
      return [g.world.anchors[o.at]];
    case 'collect': {
      const pk = g.pickups.find((p) => p.kind === 'item' && p.item === o.item);
      if (pk) return [{ x: pk.x, y: pk.y }];
      if (o.item === 'docs') return g.vehicles.filter((v) => v.tag === 'convoy').map((v) => ({ x: v.x, y: v.y }));
      return [];
    }
    case 'destroy': {
      const out: Vec[] = [];
      for (const q of g.props) if (q.tag === o.tag && q.alive) out.push({ x: q.x, y: q.y });
      for (const v of g.vehicles) if (v.tag === o.tag && !v.dead) out.push({ x: v.x, y: v.y });
      return out;
    }
    case 'kill':
      return g.enemies.filter((e) => e.tag === o.tag && !e.dead).map((e) => ({ x: e.x, y: e.y }));
    case 'free':
      return g.props.filter((q) => q.kind === 'cage' && q.alive).map((q) => ({ x: q.x, y: q.y }));
    case 'plant':
      return g.props.filter((q) => q.tag === o.tag && q.alive && !q.planted).map((q) => ({ x: q.x, y: q.y }));
  }
}

/** Nota misiunii, din statistici. */
export function grade(g: Game): { letter: string; score: number } {
  let s = 100;
  s -= g.stats.alarms * 15;
  s -= Math.max(0, g.time - g.mission.par) / 12;
  s -= g.stats.damage / 12;
  s += g.stats.stealthKills * 2;
  s += g.optional.filter((o) => o.ok).length * 8;
  const acc = g.stats.shots > 0 ? g.stats.hits / g.stats.shots : 1;
  s += (acc - 0.4) * 20;
  s = Math.max(0, Math.min(130, s));
  const letter = s >= 105 ? 'S' : s >= 85 ? 'A' : s >= 65 ? 'B' : s >= 45 ? 'C' : 'D';
  return { letter, score: Math.round(s) };
}
