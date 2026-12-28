import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MAP_DEFS } from '../src/content/maps';
import {
  PATH_SPACING_CLASSIC,
  PATH_SPACING_PLANE,
  buildGroundPaths,
  buildPathRibbon,
  defaultPathSurface
} from '../src/render/GroundPaths';
import type { MaterialLibrary } from '../src/render/MaterialLibrary';

describe('ground path ribbons', () => {
  it('samples ribbon vertex count and terrain-conforming heights', () => {
    const map = MAP_DEFS['foundry-yard'];
    const terrain = map.terrain!;
    const path = {
      x: 4,
      z: -10,
      width: 8,
      depth: 30,
      yaw: 35,
      color: '#353b3e'
    };
    const classic = buildPathRibbon(path, terrain, false);
    const expectedSegments = Math.ceil(path.depth / PATH_SPACING_CLASSIC);
    expect(classic.segments).toBe(expectedSegments);
    expect(classic.vertexCount).toBe((expectedSegments + 1) * 2);
    expect(classic.indices.length).toBe(expectedSegments * 6);
    expect(classic.uvs.length).toBe(classic.vertexCount * 2);
    for (let i = 0; i < classic.vertexCount; i++) {
      const x = classic.positions[i * 3];
      const y = classic.positions[i * 3 + 1];
      const z = classic.positions[i * 3 + 2];
      expect(Number.isFinite(x)).toBe(true);
      expect(Number.isFinite(z)).toBe(true);
      expect(y).toBeCloseTo(terrain.heightAt(x, z) + 0.04, 5);
    }
    const plane = buildPathRibbon({ ...path, depth: 90 }, terrain, true);
    expect(plane.segments).toBe(Math.ceil(90 / PATH_SPACING_PLANE));
    expect(plane.vertexCount).toBe((plane.segments + 1) * 2);
  });

  it('merges paths by surface and color and exposes map path data', () => {
    const fakeMaterials = {
      surfaceMaterial: () => new THREE.MeshStandardMaterial()
    } as unknown as MaterialLibrary;
    const foundry = MAP_DEFS['foundry-yard'];
    const classicPath = foundry.render.paths?.find((p) => p.color === '#353b3e');
    expect(classicPath).toMatchObject({ x: 0, z: 0, width: 8, depth: 300, yaw: 0 });
    expect(defaultPathSurface('industrial')).toBe('asphalt');
    expect(defaultPathSurface('park')).toBe('dirt');
    expect(defaultPathSurface('alpine')).toBe('gravel');
    const group = buildGroundPaths(foundry, foundry.terrain!, fakeMaterials);
    expect(group.children.length).toBeGreaterThan(0);
    expect(group.children.every((child) => child instanceof THREE.Mesh)).toBe(true);
    const metro = MAP_DEFS['metro-plaza'];
    expect((metro.render.paths ?? []).length).toBeGreaterThanOrEqual(2);
    expect((MAP_DEFS['suburb-village'].render.paths ?? []).length).toBeGreaterThanOrEqual(4);
    expect(MAP_DEFS['alpine-valley'].render.paths?.length).toBeGreaterThanOrEqual(1);
    expect(MAP_DEFS['parking-deck'].render.paths?.length).toBeGreaterThanOrEqual(1);
    expect(MAP_DEFS['ruin-works'].render.paths?.length).toBeGreaterThanOrEqual(1);
    expect(MAP_DEFS['cedar-park'].render.paths?.length).toBeGreaterThanOrEqual(3);
  });
});
