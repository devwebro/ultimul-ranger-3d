import { describe, expect, it } from 'vitest';
import { Game, type Difficulty } from '../src/game/game';
import { emptyInput } from '../src/game/types';
import { generateWorld } from '../src/world/gen';
import { MAP, T, TILE } from '../src/world/tiles';

const world = generateWorld();
for (let y = 60; y < 90; y++) for (let x = 60; x < 90; x++) {
  world.tiles[y * MAP + x] = T.GRASS;
  world.treeAt[y * MAP + x] = 0;
}

/** Cât rezistă eroul nemișcat, în câmp deschis, sub focul a trei soldați. */
function timeToDie(df: Difficulty): number {
  let tot = 0;
  for (let k = 0; k < 6; k++) {
    const g = new Game(world, 0, k + 1, df);
    g.enemies = [];
    g.vehicles = [];
    g.player.vehicle = null;
    for (let i = 0; i < 3; i++) {
      const e = g.spawnEnemy('soldier', 70 * TILE + i * 40, 75 * TILE + i * 30, 0, { weapon: 'rifle' });
      e.aware = 1;
      e.state = 'combat';
      e.lastKnown = { x: 70 * TILE + 300, y: 75 * TILE };
    }
    g.player.x = 70 * TILE + 300;
    g.player.y = 75 * TILE;
    let t = 0;
    while (!g.player.dead && t < 60) {
      g.update(1 / 30, emptyInput());
      g.drainEvents();
      t += 1 / 30;
    }
    tot += t;
  }
  return tot / 6;
}

describe('dificultate', () => {
  it('Recrut e mai ușor decât Soldat, iar Soldat mai ușor decât Veteran', () => {
    const e = timeToDie('easy'), n = timeToDie('normal'), h = timeToDie('hard');
    console.log(`timp până la doborâre: Recrut ${e.toFixed(1)}s, Soldat ${n.toFixed(1)}s, Veteran ${h.toFixed(1)}s`);
    expect(e).toBeGreaterThan(n * 1.3);
    expect(n).toBeGreaterThan(h * 1.3);
    expect(e).toBeGreaterThan(5);
  });

  it('pe Recrut viața se reface parțial după luptă', () => {
    const g = new Game(world, 0, 1, 'easy');
    g.enemies = [];
    g.vehicles = [];
    g.player.vehicle = null;
    g.player.x = 75 * TILE;
    g.player.y = 75 * TILE;
    g.player.hp = 20;
    for (let i = 0; i < 30 * 20; i++) g.update(1 / 30, emptyInput());
    expect(g.player.hp).toBeGreaterThan(55);
    expect(g.player.hp).toBeLessThanOrEqual(60);
  });
});
