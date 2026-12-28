import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAP_DEFS } from '../src/content/maps';
import { buildTerrainPatch } from '../src/render/TerrainPatch';

describe('TerrainPatch', () => {
  it('matches bounds, cell count, sampler heights, UVs and normals', () => {
    const terrain = MAP_DEFS['foundry-yard'].terrain!;
    const region = {
      minX: 0,
      maxX: 100,
      minZ: 0,
      maxZ: 70,
      cellSize: 18,
      offsetY: 0.18
    };
    const base = new THREE.MeshStandardMaterial({ vertexColors: true });
    const patch = buildTerrainPatch(terrain, region, base, 12);
    const cols = Math.ceil(100 / 18);
    const rows = Math.ceil(70 / 18);
    const expectedCount = (cols + 1) * (rows + 1);
    const geo = patch.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const normal = geo.getAttribute('normal') as THREE.BufferAttribute;
    const color = geo.getAttribute('color') as THREE.BufferAttribute;
    expect(pos.count).toBe(expectedCount);
    expect(uv.count).toBe(expectedCount);
    expect(normal.count).toBe(expectedCount);
    expect(color.count).toBe(expectedCount);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(y)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(x).toBeGreaterThanOrEqual(region.minX - 1e-6);
      expect(x).toBeLessThanOrEqual(region.maxX + 1e-6);
      expect(z).toBeGreaterThanOrEqual(region.minZ - 1e-6);
      expect(z).toBeLessThanOrEqual(region.maxZ + 1e-6);
      expect(y).toBeCloseTo(terrain.heightAt(x, z), 6);
      expect(uv.getX(i)).toBeCloseTo(x / 12, 6);
      expect(uv.getY(i)).toBeCloseTo(z / 12, 6);
      expect(Number.isFinite(normal.getX(i))).toBe(true);
      expect(Number.isFinite(normal.getY(i))).toBe(true);
      expect(Number.isFinite(normal.getZ(i))).toBe(true);
      expect(normal.getY(i)).toBeGreaterThan(0);
    }
    expect(patch.position.y).toBeCloseTo(0.18, 6);
    expect(patch.material).not.toBe(base);
    expect((patch.material as THREE.MeshStandardMaterial).polygonOffset).toBe(true);
    expect(patch.receiveShadow).toBe(true);

    const geoSpy = vi.spyOn(geo, 'dispose');
    const matSpy = vi.spyOn(patch.material as THREE.Material, 'dispose');
    patch.dispose();
    expect(geoSpy).toHaveBeenCalled();
    expect(matSpy).toHaveBeenCalled();
    base.dispose();
  });
});
