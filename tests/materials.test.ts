import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { MaterialLibrary, TAG_MATERIAL_SPECS } from '../src/render/MaterialLibrary';
import type { MapTag } from '../src/content/maps';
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
});
