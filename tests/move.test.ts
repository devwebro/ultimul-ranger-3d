import { describe, expect, it } from 'vitest';
import { Game } from '../src/game/game';
import { SPEED } from '../src/game/player';
import { emptyInput } from '../src/game/types';
import { generateWorld } from '../src/world/gen';
import { M } from '../src/world/terrain';
import { MAP, T, TILE } from '../src/world/tiles';

const world = generateWorld();
const X0 = 60, Y0 = 60, S = 30;
for (let y = Y0; y < Y0 + S; y++) for (let x = X0; x < X0 + S; x++) {
  world.tiles[y * MAP + x] = T.BUSH;
  world.treeAt[y * MAP + x] = 0;
}
const px = (t: number) => t * TILE + TILE / 2;

function walker() {
  const g = new Game(world, 0, 1);
  g.enemies = [];
  g.vehicles = [];
  g.player.vehicle = null;
  const p = g.player;
  p.x = px(X0 + 3);
  p.y = px(Y0 + 15);
  p.z = world.hf.ground(p.x, p.y);
  return g;
}

function walk(g: Game, sec: number) {
  const p = g.player;
  const x0 = p.x, y0 = p.y;
  for (let i = 0; i < sec * 60; i++) {
    const inp = emptyInput();
    inp.yaw = 0;
    inp.my = -1;
    g.update(1 / 60, inp);
    g.drainEvents();
  }
  return Math.hypot(p.x - x0, p.y - y0);
}

describe('mersul prin junglă', () => {
  it('prin tufișuri mergi aproape cu viteza normală, fără să te blochezi', () => {
    const g = walker();
    const d = walk(g, 3);
    expect(d).toBeGreaterThan(SPEED.walk * 3 * 0.75);
    expect(Math.abs(g.player.y - px(Y0 + 15))).toBeLessThan(2);
  });

  it('treci pe lângă un trunchi aflat la jumătate de metru de drum', () => {
    const g = walker();
    const tree = { x: px(X0 + 8), y: px(Y0 + 15) + 0.5 * M + 8, r: 60, trunk: 6, kind: 'broad' as const, variant: 0, rot: 0 };
    world.trees.push(tree);
    const ti = Math.floor(tree.y / TILE) * MAP + Math.floor(tree.x / TILE);
    world.treeAt[ti] = world.trees.length;
    const d = walk(g, 3);
    world.treeAt[ti] = 0;
    world.trees.pop();
    expect(d).toBeGreaterThan(SPEED.walk * 3 * 0.7);
  });
});
