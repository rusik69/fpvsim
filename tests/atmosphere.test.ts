import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { MAP_DEFS } from '../src/content/maps';
import { createAtmosphereSky } from '../src/render/Atmosphere';

describe('AtmosphereSky', () => {
  it('maps render colours and sun direction into shader uniforms with the requested radius', () => {
    const render = MAP_DEFS['alpine-valley'].render;
    const radius = 760;
    const sky = createAtmosphereSky(render, radius);
    expect(sky.material).toBeInstanceOf(THREE.ShaderMaterial);
    expect(sky.material.fog).toBe(false);
    expect(sky.material.toneMapped).toBe(false);
    expect(sky.material.side).toBe(THREE.BackSide);
    expect(sky.material.depthWrite).toBe(false);
    const pos = sky.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    let maxLen = 0;
    for (let i = 0; i < pos.count; i++) {
      maxLen = Math.max(maxLen, Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i)));
    }
    expect(maxLen).toBeCloseTo(radius, 3);
    const u = sky.material.uniforms;
    const colorHex = (name: string): string => {
      const uniform = u[name];
      const value: unknown = uniform?.value;
      if (!(value instanceof THREE.Color)) throw new Error(`missing colour uniform ${name}`);
      return value.getHexString();
    };
    expect(colorHex('uZenith')).toBe(new THREE.Color(render.skyTop).getHexString());
    expect(colorHex('uUpper')).toBe(new THREE.Color(render.skyUpper).getHexString());
    expect(colorHex('uHorizon')).toBe(new THREE.Color(render.skyHorizon).getHexString());
    expect(colorHex('uLower')).toBe(new THREE.Color(render.skyLower).getHexString());
    expect(colorHex('uSunColor')).toBe(new THREE.Color(render.sunColor).getHexString());
    const sunDir = u.uSunDir.value as THREE.Vector3;
    const expectedDir = new THREE.Vector3(...render.sunPos).normalize();
    expect(sunDir.x).toBeCloseTo(expectedDir.x, 5);
    expect(sunDir.y).toBeCloseTo(expectedDir.y, 5);
    expect(sunDir.z).toBeCloseTo(expectedDir.z, 5);
    expect((u.uHaze.value as number).toFixed(1)).toBe((render.cloudiness ?? 0).toFixed(1));

    const cam = new THREE.Vector3(12, 34, -56);
    sky.update(2.5, cam);
    expect(sky.mesh.position.distanceTo(cam)).toBeCloseTo(0, 8);
    expect(u.uTime.value).toBe(2.5);

    const geoSpy = vi.spyOn(sky.mesh.geometry, 'dispose');
    const matSpy = vi.spyOn(sky.material, 'dispose');
    sky.dispose();
    expect(geoSpy).toHaveBeenCalled();
    expect(matSpy).toHaveBeenCalled();
  });
});
