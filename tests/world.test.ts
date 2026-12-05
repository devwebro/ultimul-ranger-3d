import { describe, expect, it } from 'vitest';
import { passWalk } from '../src/core/grid';
import { generateWorld, roadRoute } from '../src/world/gen';
import { MAP, TP } from '../src/world/tiles';
import { MISSIONS } from '../src/game/missions';
import { M } from '../src/world/terrain';

const world = generateWorld();

describe('lumea', () => {
  it('generarea e deterministă', () => {
    const w2 = generateWorld();
    let diff = 0;
    for (let i = 0; i < MAP * MAP; i++) if (w2.tiles[i] !== world.tiles[i]) diff++;
    expect(diff).toBe(0);
    expect(w2.trees.length).toBe(world.trees.length);
  });

  it('are destul uscat, junglă și apă', () => {
    const count = new Array(TP.length).fill(0);
    for (let i = 0; i < MAP * MAP; i++) count[world.tiles[i]]++;
    const land = count.reduce((s, c, t) => s + (TP[t].walk ? c : 0), 0);
    console.log('dale:', TP.map((p, i) => `${p.name}=${count[i]}`).join(', '), 'copaci', world.trees.length);
    expect(land).toBeGreaterThan(18000);
    expect(count[6]).toBeGreaterThan(3000);
    expect(world.trees.length).toBeGreaterThan(1500);
  });

  it('punctele importante sunt accesibile pe jos de pe plajă', () => {
    const from = world.anchors.beach;
    const skip = new Set(['sea_start', 'village_boat', 'cove_heli', 'helipad']);
    for (const [name, a] of Object.entries(world.anchors)) {
      if (skip.has(name)) continue;
      const path = world.grid.findPath(from.x, from.y, a.x, a.y, passWalk, 60000);
      expect(path, 'drum spre ' + name).not.toBeNull();
    }
  });

  it('pazele și patrulele stau pe dale walkable', () => {
    const bad: string[] = [];
    for (const poi of Object.values(world.pois)) {
      for (const g of poi.guards) if (!TP[world.grid.tileAt(g.x, g.y)].walk) bad.push(`${poi.id} paznic ${g.x / 32},${g.y / 32}`);
      for (const l of poi.patrols) for (const p of l) if (!TP[world.grid.tileAt(p.x, p.y)].walk) bad.push(`${poi.id} patrulă ${p.x / 32},${p.y / 32}`);
    }
    expect(bad).toEqual([]);
    for (const m of MISSIONS) expect(TP[world.grid.tileAt(world.anchors[m.start].x, world.anchors[m.start].y)].walk || m.startBoat, m.name).toBe(true);
  });

  it('drumurile leagă toate nodurile', () => {
    for (const n of world.nodes) {
      const r = roadRoute(world, 'crossC', n.id);
      expect(r, 'drum spre ' + n.id).not.toBeNull();
    }
  });
});

describe('relieful 3D', () => {
  const hf = world.hf;
  it('înălțimile sunt finite și apa e sub nivelul mării', () => {
    for (const h of hf.v) expect(Number.isFinite(h)).toBe(true);
    let wetAbove = 0, landBelow = 0;
    for (let ty = 1; ty < MAP - 1; ty++) for (let tx = 1; tx < MAP - 1; tx++) {
      const t = world.tiles[ty * MAP + tx];
      const h = hf.terrain(tx * 32 + 16, ty * 32 + 16);
      if (t === 0 && h > -8) wetAbove++;
      if (TP[t].walk && t !== 1 && t !== 14 && h < -6) landBelow++;
    }
    expect(wetAbove).toBeLessThan(40);
    expect(landBelow).toBeLessThan(60);
  });

  it('dealul bazei e mai sus decât plaja și clădirile stau pe teren plat', () => {
    const hill = world.anchors.antenna, beach = world.anchors.beach;
    expect(hf.terrain(hill.x, hill.y) - hf.terrain(beach.x, beach.y)).toBeGreaterThan(6 * M);
    for (const b of world.buildings) {
      const hs: number[] = [];
      for (let ty = b.y; ty < b.y + b.h; ty++) for (let tx = b.x; tx < b.x + b.w; tx++) hs.push(hf.terrain(tx * 32 + 16, ty * 32 + 16));
      expect(Math.max(...hs) - Math.min(...hs), b.name).toBeLessThan(0.9 * M);
    }
  });

  it('relieful blochează vederea peste deal', () => {
    const a = world.anchors.hill_west, c = world.anchors.antenna;
    const za = hf.terrain(a.x, a.y), zc = hf.terrain(c.x, c.y);
    expect(zc).toBeGreaterThan(za);
    // de jos, de la nivelul solului, nu vezi un punct jos aflat dincolo de culme
    const far = { x: c.x + 600, y: c.y };
    const zf = hf.terrain(far.x, far.y);
    expect(hf.blocks(a.x, a.y, za + 10, far.x, far.y, zf + 10)).toBe(true);
    expect(hf.blocks(a.x, a.y, za + 10, a.x + 40, a.y, za + 10)).toBe(false);
  });
});
