import { describe, expect, it } from 'vitest';
import { Game } from '../src/game/game';
import { emptyInput } from '../src/game/types';
import { WEAPONS } from '../src/game/weapons';
import { generateWorld } from '../src/world/gen';
import { M } from '../src/world/terrain';
import { MAP, T, TILE } from '../src/world/tiles';

const world = generateWorld();
// un teren de probă: iarbă goală, fără copaci
const X0 = 60, Y0 = 60, S = 30;
for (let y = Y0; y < Y0 + S; y++) for (let x = X0; x < X0 + S; x++) {
  world.tiles[y * MAP + x] = T.GRASS;
  world.treeAt[y * MAP + x] = 0;
}
const px = (t: number) => t * TILE + TILE / 2;

function setup(mission = 0) {
  const g = new Game(world, mission, 5);
  g.enemies = [];
  g.vehicles = [];
  const p = g.player;
  if (p.vehicle) p.vehicle = null;
  const e = g.spawnEnemy('soldier', px(X0 + 5), px(Y0 + 15), 0, { weapon: 'rifle' });
  return { g, e };
}

function place(g: Game, tx: number, ty: number) {
  g.player.x = px(tx);
  g.player.y = px(ty);
  g.player.z = world.hf.ground(g.player.x, g.player.y);
}

function run(g: Game, sec: number, crouch = false) {
  const inp = emptyInput();
  inp.yaw = 0;
  g.player.crouch = crouch;
  for (let i = 0; i < sec * 30; i++) {
    g.update(1 / 30, inp);
    g.drainEvents();
  }
}

describe('stealth', () => {
  it('ziua, în câmp deschis, inamicul te vede în față', () => {
    const { g, e } = setup();
    place(g, X0 + 13, Y0 + 15);
    run(g, 2);
    expect(e.state).toBe('combat');
  });

  it('ghemuit și nemișcat într-un tufiș nu ești văzut de la distanță', () => {
    const { g, e } = setup();
    for (let y = Y0 + 13; y <= Y0 + 17; y++) for (let x = X0 + 15; x <= X0 + 19; x++) world.tiles[y * MAP + x] = T.BUSH;
    place(g, X0 + 17, Y0 + 15);
    run(g, 4, true);
    expect(e.state).not.toBe('combat');
    for (let y = Y0 + 13; y <= Y0 + 17; y++) for (let x = X0 + 15; x <= X0 + 19; x++) world.tiles[y * MAP + x] = T.GRASS;
  });

  it('nu vede prin ziduri', () => {
    const { g, e } = setup();
    for (let y = Y0 + 10; y <= Y0 + 20; y++) world.tiles[y * MAP + X0 + 9] = T.WALL;
    place(g, X0 + 12, Y0 + 15);
    run(g, 3);
    expect(e.state).not.toBe('combat');
    for (let y = Y0 + 10; y <= Y0 + 20; y++) world.tiles[y * MAP + X0 + 9] = T.GRASS;
  });

  it('nu vede în spate, iar cuțitul din spate elimină în liniște', () => {
    const { g, e } = setup();
    e.angle = e.homeAngle = Math.PI;
    place(g, X0 + 6, Y0 + 15);
    g.player.crouch = true;
    run(g, 1, true);
    expect(e.state).not.toBe('combat');
    const inp = emptyInput();
    inp.yaw = Math.atan2(e.y - g.player.y, e.x - g.player.x);
    inp.knife = true;
    g.update(1 / 30, inp);
    expect(e.dead).toBe(true);
    expect(g.stats.stealthKills).toBe(1);
  });

  it('noaptea, în afara luminii, ești greu de văzut', () => {
    const { g, e } = setup(2);
    e.angle = e.homeAngle = 0.7;
    place(g, X0 + 16, Y0 + 15);
    run(g, 3, true);
    expect(e.state).not.toBe('combat');
  });

  it('un foc de armă fără amortizor atrage inamicii din apropiere', () => {
    const { g, e } = setup();
    e.angle = Math.PI;
    place(g, X0 + 14, Y0 + 22);
    g.noise(g.player.x, g.player.y, 700, 'shot', 'player');
    expect(e.state === 'search' || e.state === 'suspicious').toBe(true);
  });

  it('o culme de deal te ascunde complet (linie de vedere 3D)', () => {
    const { g, e } = setup();
    // ridicăm o culme între inamic și erou
    const hf = world.hf;
    const saved = hf.v.slice();
    const V = MAP + 1;
    for (let vy = Y0 + 10; vy <= Y0 + 21; vy++) for (let vx = X0 + 8; vx <= X0 + 10; vx++) hf.v[vy * V + vx] += 4 * M;
    place(g, X0 + 13, Y0 + 15);
    run(g, 3);
    expect(e.state).not.toBe('combat');
    hf.v.set(saved);
  });

  it('un glonț ochit la cap doboară dintr-o lovitură un inamic neatent', () => {
    const { g, e } = setup();
    e.angle = Math.PI;
    place(g, X0 + 12, Y0 + 15);
    const p = g.player;
    p.slot = 'side';
    p.mags.pistol_s = 12;
    const head = e.z + 1.7 * M;
    const eye = p.z + 1.62 * M;
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    const inp = emptyInput();
    inp.yaw = Math.atan2(e.y - p.y, e.x - p.x);
    inp.pitch = Math.atan2(head - eye, d);
    inp.firePressed = inp.fire = true;
    inp.aim = true;
    for (let i = 0; i < 20; i++) {
      g.update(1 / 30, i === 12 ? inp : { ...inp, fire: false, firePressed: false });
      g.drainEvents();
    }
    expect(e.dead).toBe(true);
    expect(g.stats.headshots).toBe(1);
  });

  it('ghemuit în spatele sacilor de nisip, gloanțele inamice se opresc în ei', () => {
    const { g, e } = setup();
    place(g, X0 + 14, Y0 + 15);
    const p = g.player;
    g.addProp({ kind: 'sandbag', x: p.x - 26, y: p.y });
    g.enemies = [];
    p.crouch = true;
    let hits = 0;
    for (let i = 0; i < 30; i++) {
      g.spawnBullet(e.x + 12, e.y, e.z + 1.45 * M, Math.atan2(p.y - e.y, p.x - e.x), Math.atan2(p.z + 0.6 * M - (e.z + 1.45 * M), p.x - e.x), { ...WEAPONS.rifle, spread: 0 }, 'enemy', e.id);
      const hp = p.hp;
      for (let k = 0; k < 10; k++) g.update(1 / 60, { ...emptyInput(), crouch: false });
      if (p.hp < hp) hits++;
    }
    expect(hits).toBe(0);
  });
});
