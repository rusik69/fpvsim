import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MaterialLibrary, TAG_MATERIAL_SPECS } from '../src/render/MaterialLibrary';
import {
  createTerrainMaterial,
  terrainTileMeters,
  terrainWorldUv
} from '../src/render/TerrainMaterial';
import type { MapTag } from '../src/content/structureKit';
import { SURFACE_KINDS } from '../src/render/textures';

describe('MaterialLibrary', () => {
  it('caches materials by tag and color and applies anisotropy', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 8, textureSize: 128 });
    const a = lib.materialForTag('warehouse');
    const b = lib.materialForTag('warehouse');
    expect(a).toBe(b);
    expect(a).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(a.map?.anisotropy).toBe(8);
    expect(a.normalMap?.anisotropy).toBe(8);
    expect(a.roughnessMap?.anisotropy).toBe(8);
    expect(a.map?.image.width).toBe(128);

    const c = lib.materialForTag('warehouse', '#ff0000');
    expect(c).not.toBe(a);

    const s1 = lib.surfaceMaterial('concrete', '#ffffff', 2, 3);
    const s2 = lib.surfaceMaterial('concrete', '#ffffff', 2, 3);
    expect(s1).toBe(s2);
    expect(s1.map?.repeat.x).toBe(2);
    expect(s1.map?.repeat.y).toBe(3);
    expect(s1.normalMap?.anisotropy).toBe(8);
    expect(s1.vertexColors).toBe(false);

    const s3 = lib.surfaceMaterial('concrete', '#ff0000', 2, 3);
    expect(s3).not.toBe(s1);
    lib.dispose();
  });

  it('covers every map tag with a valid material and surface kind', () => {
    const tags = Object.keys(TAG_MATERIAL_SPECS) as MapTag[];
    expect(tags.length).toBeGreaterThanOrEqual(35);
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    for (const tag of tags) {
      const mat = lib.materialForTag(tag);
      expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(Number.isFinite(mat.roughness)).toBe(true);
      expect(Number.isFinite(mat.metalness)).toBe(true);
      const spec = TAG_MATERIAL_SPECS[tag];
      if (spec.kind) expect(SURFACE_KINDS).toContain(spec.kind);
    }
    lib.dispose();
  });

  it('resets caches on dispose and allows rebuilding', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const first = lib.materialForTag('rock');
    const firstSurface = lib.surfaceMaterial('rock');
    lib.dispose();
    const second = lib.materialForTag('rock');
    const secondSurface = lib.surfaceMaterial('rock');
    expect(second).not.toBe(first);
    expect(secondSurface).not.toBe(firstSurface);
    expect(second.map).not.toBe(first.map);
    expect(second.map?.image.width).toBe(128);
    lib.dispose();
  });

  it('creates cached emissive, water, detail and dynamic materials and disposes them', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const water = lib.waterMaterial('#1d4c5c', 2, 3);
    expect(lib.waterMaterial('#1d4c5c', 2, 3)).toBe(water);
    expect(water.normalMap).toBeInstanceOf(THREE.DataTexture);
    expect(water.side).toBe(THREE.DoubleSide);

    const glow = lib.emissiveMaterial('#ffbe76', '#ff9d4b', 2, 0.4, 0.1);
    expect(lib.emissiveMaterial('#ffbe76', '#ff9d4b', 2, 0.4, 0.1)).toBe(glow);
    expect(glow.emissiveIntensity).toBe(2);

    const glass = lib.materialForDetailTag('glass');
    expect(lib.materialForDetailTag('glass')).toBe(glass);
    expect(glass.metalness).toBeGreaterThan(0.3);
    expect(lib.materialForDetailTag('warehouse')).toBe(lib.materialForTag('warehouse'));

    const gateA = lib.createStandardMaterial({ color: '#ffffff' });
    const gateB = lib.createStandardMaterial({ color: '#ffffff' });
    expect(gateA).not.toBe(gateB);
    const sprite = lib.createSpriteMaterial({ transparent: true });
    const basic = lib.createBasicMaterial({ transparent: true });
    const line = lib.createLineMaterial({ color: '#ffffff' });

    const spies = [water, glow, glass, gateA, gateB, sprite, basic, line].map((m) =>
      vi.spyOn(m, 'dispose')
    );
    lib.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalled();
  });

  it('creates a textured vertex-coloured terrain material with world UV helpers', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const mat = createTerrainMaterial(lib, { tileMeters: 12 });
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.map).toBeInstanceOf(THREE.DataTexture);
    expect(mat.normalMap).toBeInstanceOf(THREE.DataTexture);
    expect(mat.roughnessMap).toBeInstanceOf(THREE.DataTexture);
    expect(mat.vertexColors).toBe(true);
    expect(mat.roughness).toBe(0.92);
    expect(mat.metalness).toBe(0.02);
    expect(mat.normalScale.x).toBeCloseTo(0.65, 6);
    expect(mat.normalScale.y).toBeCloseTo(0.65, 6);
    expect(terrainTileMeters(true)).toBe(60);
    expect(terrainTileMeters(false)).toBe(12);
    expect(terrainWorldUv(120, -60, 12)).toEqual([10, -5]);
    const spy = vi.spyOn(mat, 'dispose');
    lib.dispose();
    expect(spy).toHaveBeenCalled();
  });
});
