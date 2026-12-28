import { describe, expect, it } from 'vitest';
import {
  abandonedShell,
  adobe,
  archWay,
  barn,
  barrel,
  box,
  car,
  chalet,
  cityBlock,
  crane,
  crate,
  cyl,
  fenceRun,
  hangar,
  hedge,
  house,
  openPavilion,
  pavilion,
  pole,
  pylon,
  rock,
  ruinShell,
  shed,
  sign,
  silo,
  spanBridge,
  tree,
  wallWithOpenings,
  warehouse,
  watchtower,
  waterTower,
  type MapColliderDef
} from '../src/content/structureKit';

const builders: [string, (p: string, x: number, z: number, y?: number, s?: number) => MapColliderDef[]][] = [
  ['house', house],
  ['chalet', chalet],
  ['adobe', adobe],
  ['barn', barn],
  ['warehouse', warehouse],
  ['shed', shed],
  ['pavilion', pavilion],
  ['cityBlock', cityBlock],
  ['ruinShell', ruinShell],
  ['silo', silo],
  ['waterTower', waterTower],
  ['watchtower', watchtower],
  ['crane', crane],
  ['pylon', pylon],
  ['fence', fenceRun],
  ['crate', crate],
  ['barrel', barrel],
  ['car', car],
  ['tree', tree],
  ['rock', rock],
  ['pole', pole],
  ['sign', sign],
  ['hedge', hedge]
];

function spans(cols: MapColliderDef[]): { width: number; depth: number; height: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let height = 0;
  for (const c of cols) {
    expect(Number.isFinite(c.x)).toBe(true);
    expect(Number.isFinite(c.z)).toBe(true);
    expect(Number.isFinite(c.height)).toBe(true);
    expect(c.height).toBeGreaterThan(0);
    if (c.kind === 'box') {
      minX = Math.min(minX, c.x - c.width / 2);
      maxX = Math.max(maxX, c.x + c.width / 2);
      minZ = Math.min(minZ, c.z - c.depth / 2);
      maxZ = Math.max(maxZ, c.z + c.depth / 2);
      expect(c.width).toBeGreaterThan(0);
      expect(c.depth).toBeGreaterThan(0);
    } else {
      minX = Math.min(minX, c.x - c.radius);
      maxX = Math.max(maxX, c.x + c.radius);
      minZ = Math.min(minZ, c.z - c.radius);
      maxZ = Math.max(maxZ, c.z + c.radius);
      expect(c.radius).toBeGreaterThan(0);
    }
    height = Math.max(height, c.y + c.height);
  }
  return { width: maxX - minX, depth: maxZ - minZ, height };
}

describe('structureKit archetypes', () => {
  it('returns finite unique colliders for every builder with scale support', () => {
    for (const [name, builder] of builders) {
      const cols = builder(`test-${name}`, 10, -20, 30, 1);
      expect(cols.length, name).toBeGreaterThan(0);
      const ids = new Set<string>();
      for (const c of cols) {
        expect(c.id.startsWith(`test-${name}`), `${name}:${c.id}`).toBe(true);
        expect(ids.has(c.id), `duplicate ${c.id}`).toBe(false);
        ids.add(c.id);
        expect(c.tag.length).toBeGreaterThan(0);
        expect(Number.isFinite(c.x)).toBe(true);
        expect(Number.isFinite(c.z)).toBe(true);
        expect(Number.isFinite(c.y)).toBe(true);
      }
      const base = builder(`test-${name}`, 0, 0, 0, 1);
      const doubled = builder(`test-${name}`, 0, 0, 0, 2);
      const one = spans(base);
      const two = spans(doubled);
      expect(two.width, `${name} width`).toBeCloseTo(one.width * 2, 4);
      expect(two.depth, `${name} depth`).toBeCloseTo(one.depth * 2, 4);
      expect(two.height, `${name} height`).toBeCloseTo(one.height * 2, 4);
    }
  });

  it('matches nominal archetype footprints', () => {
    expect(spans(house('h', 0, 0))).toEqual({ width: 12, depth: 9, height: 6 });
    expect(spans(chalet('c', 0, 0))).toEqual({ width: 13, depth: 10, height: 8 });
    expect(spans(adobe('a', 0, 0))).toEqual({ width: 12, depth: 10, height: 5 });
    expect(spans(barn('b', 0, 0))).toEqual({ width: 18, depth: 12, height: 8 });
    expect(spans(warehouse('w', 0, 0))).toEqual({ width: 28, depth: 20, height: 9 });
    expect(spans(shed('s', 0, 0))).toEqual({ width: 12, depth: 9, height: 5 });
    expect(spans(cityBlock('cb', 0, 0))).toEqual({ width: 24, depth: 20, height: 28 });
    expect(spans(ruinShell('r', 0, 0)).width).toBeCloseTo(20, 4);
    expect(spans(ruinShell('r', 0, 0)).depth).toBeCloseTo(16, 4);
    expect(spans(silo('si', 0, 0)).width).toBeCloseTo(4.8, 5);
    expect(spans(silo('si', 0, 0)).height).toBeCloseTo(11, 5);
    expect(spans(waterTower('wt', 0, 0)).height).toBeCloseTo(14, 5);
    expect(spans(watchtower('wtw', 0, 0)).width).toBeLessThanOrEqual(6.01);
    expect(spans(watchtower('wtw', 0, 0)).height).toBeCloseTo(14, 5);
    expect(spans(crane('cr', 0, 0)).width).toBeCloseTo(24, 4);
    expect(spans(crane('cr', 0, 0)).height).toBeCloseTo(22, 5);
    expect(spans(pylon('py', 0, 0)).height).toBeCloseTo(28, 5);
    expect(spans(pylon('py', 0, 0)).width).toBeCloseTo(1.6, 5);
    expect(spans(fenceRun('fe', 0, 0))).toEqual({ width: 3, depth: 0.12, height: 0.9 });
    expect(spans(crate('crt', 0, 0))).toEqual({ width: 1.2, depth: 1.2, height: 1.2 });
    expect(spans(barrel('br', 0, 0))).toEqual({ width: 0.76, depth: 0.76, height: 1.1 });
    expect(spans(car('car', 0, 0))).toEqual({ width: 4, depth: 2, height: 1.5 });
    expect(spans(tree('tr', 0, 0))).toEqual({ width: 0.9, depth: 0.9, height: 6 });
    expect(spans(pole('pl', 0, 0))).toEqual({ width: 0.44, depth: 0.44, height: 6 });
    expect(spans(sign('sg', 0, 0))).toEqual({ width: 2, depth: 0.15, height: 1.2 });
    expect(spans(hedge('hg', 0, 0))).toEqual({ width: 3, depth: 1, height: 0.9 });
    const rockSpan = spans(rock('rk', 0, 0));
    expect(rockSpan.width / 2).toBeGreaterThanOrEqual(1.4);
    expect(rockSpan.width / 2).toBeLessThanOrEqual(2.6);
  });

  it('keeps wall openings passable and preserves the moved primitives', () => {
    const wall = wallWithOpenings('w', 0, 0, 'x', 10, 0.3, 3, 'house-wall', [
      { from: -0.7, to: 0.7, bottom: 0, top: 2.2 },
      { from: 2.5, to: 3.8, bottom: 1.0, top: 2.2 }
    ]);
    expect(wall.length).toBeGreaterThan(0);
    for (const seg of wall) {
      if (seg.kind !== 'box') continue;
      const coversDoor = Math.abs(seg.x) < 0.7 && seg.y < 1 && seg.y + seg.height > 0.5;
      expect(coversDoor).toBe(false);
    }
    expect(hangar({ id: 'hg', x: 0, z: 0, width: 20, depth: 14, height: 8, tunnel: 'x', doorWidth: 8, doorHeight: 5 }).length).toBeGreaterThan(0);
    expect(abandonedShell('ab', 0, 0, 20, 16, 8).length).toBeGreaterThan(0);
    expect(spanBridge('br', 0, 0, 20, 5, 6).length).toBeGreaterThan(0);
    expect(archWay('ar', 0, 0, 12, 4, 10, 6, 7).length).toBe(3);
    expect(openPavilion('pv', 0, 0, 16, 12, 6).length).toBe(7);
    expect(box('b', 0, 0, 1, 1, 1, 'crate').kind).toBe('box');
    expect(cyl('c', 0, 0, 1, 1, 'barrel').kind).toBe('cylinder');
  });
});
