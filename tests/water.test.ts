import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAP_DEFS } from '../src/content/maps';
import { MaterialLibrary } from '../src/render/MaterialLibrary';
import { createWaterMaterial, createWaterSurface } from '../src/render/Water';

describe('water rendering', () => {
  it('creates an animated water material with uTime and fresnel injection', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const mat = createWaterMaterial(lib, '#2d6274');
    expect(mat).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(mat.normalMap).toBeInstanceOf(THREE.DataTexture);
    expect(mat.roughnessMap).toBeInstanceOf(THREE.DataTexture);
    expect(mat.transparent).toBe(true);
    expect(mat.opacity).toBeLessThan(1);
    expect(mat.side).toBe(THREE.DoubleSide);
    const rawTime: unknown = mat.userData.uTime;
    expect(rawTime && typeof rawTime === 'object' && 'value' in rawTime).toBe(true);
    const uTime = rawTime as { value: number };
    expect(uTime.value).toBe(0);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      fragmentShader: '#include <common>\n#include <emissivemap_fragment>'
    };
    (mat.onBeforeCompile as unknown as (s: typeof shader) => void)(shader);
    expect(shader.uniforms.uTime).toBe(uTime);
    expect(shader.fragmentShader).toContain('uniform float uTime');
    expect(shader.fragmentShader).toContain('waterFresnel');
    lib.dispose();
  });

  it('builds finite ellipse water and foam geometry with expected vertex counts', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const terrain = MAP_DEFS['cedar-park'].terrain!;
    const surface = createWaterSurface(
      { kind: 'ellipse', x: -40, z: -55, rx: 16, rz: 12, level: -0.05, bedDepth: 2.5 },
      terrain,
      lib
    );
    expect(surface.group.children.length).toBe(2);
    const waterMesh = surface.group.children[0] as THREE.Mesh;
    const foamMesh = surface.group.children[1] as THREE.Mesh;
    const waterPos = waterMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const foamPos = foamMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    expect(waterPos.count).toBe(66);
    expect(foamPos.count).toBe(130);
    for (const attr of [waterPos, foamPos]) {
      for (let i = 0; i < attr.count * 3; i++) {
        expect(Number.isFinite(attr.array[i] as number)).toBe(true);
      }
    }
    expect(waterMesh.geometry.getAttribute('uv')).toBeTruthy();
    surface.update(1.5);
    const updatedTime: unknown = surface.material.userData.uTime;
    if (!updatedTime || typeof updatedTime !== 'object' || !('value' in updatedTime)) {
      throw new Error('water material missing uTime uniform');
    }
    expect(updatedTime.value).toBe(1.5);
    expect(surface.material.normalMap!.offset.x).toBeGreaterThan(0);
    const spies = surface.group.children.map((child) =>
      vi.spyOn((child as THREE.Mesh).geometry, 'dispose')
    );
    surface.dispose();
    for (const spy of spies) expect(spy).toHaveBeenCalled();
    lib.dispose();
  });

  it('builds polyline and harbor surfaces with water-level foam strips', () => {
    const lib = new MaterialLibrary({ maxAnisotropy: 4, textureSize: 128 });
    const terrain = MAP_DEFS['alpine-fjord'].terrain!;
    const river = createWaterSurface(
      {
        kind: 'polyline',
        points: [
          [0, 0, 0, 20],
          [100, 0, 0, 22],
          [200, 0, 0, 24]
        ],
        bedDepth: 3
      },
      terrain,
      lib
    );
    const riverWater = river.group.children[0] as THREE.Mesh;
    const riverFoam = river.group.children[1] as THREE.Mesh;
    expect((riverWater.geometry.getAttribute('position') as THREE.BufferAttribute).count).toBe(6);
    expect((riverFoam.geometry.getAttribute('position') as THREE.BufferAttribute).count).toBe(12);
    for (const mesh of [riverWater, riverFoam]) {
      const attr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < attr.count * 3; i++) {
        expect(Number.isFinite(attr.array[i] as number)).toBe(true);
      }
    }
    const harbor = createWaterSurface(
      { kind: 'harbor', edgeZ: -55, level: -0.34, width: 200, depth: 120 },
      terrain,
      lib
    );
    const harborWater = harbor.group.children[0] as THREE.Mesh;
    const harborFoam = harbor.group.children[1] as THREE.Mesh;
    expect((harborWater.geometry.getAttribute('position') as THREE.BufferAttribute).count).toBe(4);
    expect((harborFoam.geometry.getAttribute('position') as THREE.BufferAttribute).count).toBe(4);
    river.dispose();
    harbor.dispose();
    lib.dispose();
  });
});
