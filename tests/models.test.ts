import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildAirfoilLoft,
  buildFuselageLoft,
  buildPropGeometry,
  makeHalfFuselageSections
} from '../src/render/models/geometry';

function bounds(geo: THREE.BufferGeometry): THREE.Box3 {
  geo.computeBoundingBox();
  return geo.boundingBox!;
}

function expectFinite(geo: THREE.BufferGeometry): void {
  const pos = geo.getAttribute('position');
  expect(pos.count).toBeGreaterThan(0);
  for (let i = 0; i < pos.count * 3; i++) {
    expect(Number.isFinite(pos.array[i])).toBe(true);
  }
  const normal = geo.getAttribute('normal');
  expect(normal).toBeTruthy();
  expect(normal.count).toBe(pos.count);
  const uv = geo.getAttribute('uv');
  expect(uv).toBeTruthy();
  expect(uv.count).toBe(pos.count);
}

describe('aircraft model geometry', () => {
  it('lofts a closed airfoil wing with the requested span, chord and sweep', () => {
    const geo = buildAirfoilLoft({
      span: 1.2,
      rootChord: 0.3,
      tipChord: 0.12,
      sweep: -0.15,
      dihedral: 0.03,
      thicknessRoot: 0.13,
      thicknessTip: 0.08,
      washoutDeg: -2,
      yOffset: 0.02,
      zOffset: -0.05,
      spanSegments: 6,
      aroundSegments: 12
    });
    expectFinite(geo);
    const box = bounds(geo);
    expect(box.max.x - box.min.x).toBeCloseTo(1.2, 3);
    expect(box.min.y).toBeGreaterThan(0);
    expect(box.max.y).toBeGreaterThan(0.05);
    expect(box.min.z).toBeLessThan(-0.2);
    expect(box.max.z).toBeGreaterThan(0.05);
    // Swept-forward tips move toward -Z relative to the root.
    const pos = geo.getAttribute('position');
    let rootZ = 0;
    let tipZ = 0;
    let rootCount = 0;
    let tipCount = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      if (Math.abs(x) < 1e-5) {
        rootZ += pos.getZ(i);
        rootCount++;
      }
      if (Math.abs(x - 0.6) < 1e-5) {
        tipZ += pos.getZ(i);
        tipCount++;
      }
    }
    expect(rootCount).toBeGreaterThan(0);
    expect(tipCount).toBeGreaterThan(0);
    expect(tipZ / tipCount).toBeLessThan(rootZ / rootCount);
    geo.dispose();
  });

  it('lofts a capped fuselage with finite normals and UVs', () => {
    const sections = makeHalfFuselageSections(0.8, 0.085, 0.1, 0.02);
    const geo = buildFuselageLoft(sections, 10);
    expectFinite(geo);
    const box = bounds(geo);
    expect(box.max.z - box.min.z).toBeCloseTo(0.8, 3);
    expect(box.max.x - box.min.x).toBeGreaterThan(0.1);
    const index = geo.getIndex();
    expect(index).toBeTruthy();
    expect(index!.count % 3).toBe(0);
    geo.dispose();
  });

  it('builds multirotor and wing propeller geometries with the right spin axis', () => {
    const yProp = buildPropGeometry(0.07, 3, { axis: 'y' });
    expectFinite(yProp);
    const yBox = bounds(yProp);
    expect(yBox.max.y - yBox.min.y).toBeLessThan(0.045);
    let yMaxR = 0;
    const yPos = yProp.getAttribute('position');
    for (let i = 0; i < yPos.count; i++) {
      yMaxR = Math.max(yMaxR, Math.hypot(yPos.getX(i), yPos.getZ(i)));
    }
    expect(yMaxR).toBeGreaterThan(0.065);
    expect(yMaxR).toBeLessThan(0.08);
    const yCount = yPos.count;
    yProp.dispose();

    const twoBlade = buildPropGeometry(0.07, 2, { axis: 'y' });
    expect(twoBlade.getAttribute('position').count).toBeLessThan(yCount);
    twoBlade.dispose();

    const zProp = buildPropGeometry(0.09, 2, { axis: 'z' });
    expectFinite(zProp);
    const zBox = bounds(zProp);
    expect(zBox.max.z - zBox.min.z).toBeLessThan(0.06);
    let zMaxR = 0;
    const zPos = zProp.getAttribute('position');
    for (let i = 0; i < zPos.count; i++) {
      zMaxR = Math.max(zMaxR, Math.hypot(zPos.getX(i), zPos.getY(i)));
    }
    expect(zMaxR).toBeGreaterThan(0.085);
    expect(zMaxR).toBeLessThan(0.1);
    zProp.dispose();
  });
});
