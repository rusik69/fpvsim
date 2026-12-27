import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier, RunCollisionWorld } from '../src/render/physics';
import { DRONE_RADIUS } from '../src/data/constants';
import type { GateObject } from '../src/data/schemas';

beforeAll(async () => {
  await initRapier();
});

describe('Rapier static collision queries', () => {
  it('sweeps a sphere against map walls and flies through hangar doorways', () => {
    const col = new RunCollisionWorld('foundry-yard');
    // fy-wh-nw: 36 x 30 west hangar, open east/west portals (z=-79..-65, y=0..6.5).
    // A sweep at z=-76 passes through both open ends.
    expect(col.sweepSphere(-55, 3, -76, -105, 3, -76, DRONE_RADIUS)).toBe(false);
    // Off the doorway in z hits the east wall, and flying above the door hits the lintel.
    expect(col.sweepSphere(-55, 3, -62, -70, 3, -62, DRONE_RADIUS)).toBe(true);
    expect(col.sweepSphere(-55, 8, -72, -70, 8, -72, DRONE_RADIUS)).toBe(true);
    // Empty interior, but the roof is solid from inside.
    expect(col.sweepSphere(-80, 3, -72, -80.2, 3, -72.2, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-80, 3, -72, -80, 12, -72, DRONE_RADIUS)).toBe(true);
    // fy-wh-s: south bay open north/south through x=2..18.
    expect(col.sweepSphere(10, 3, 55, 10, 3, 95, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-20, 3, 76, 35, 3, 76, DRONE_RADIUS)).toBe(true);
    expect(col.sweepSphere(0, 1, 0, 10, 1, -10, DRONE_RADIUS)).toBe(false);
    col.dispose();
  });

  it('has north/south fly-through warehouse bays on the harbor map', () => {
    const col = new RunCollisionWorld('harbor-terminal');
    // ht-wh-s at x=-30: open north/south, solid east/west.
    expect(col.sweepSphere(-30, 3, 55, -30, 3, 92, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-58, 3, 74, 0, 3, 74, DRONE_RADIUS)).toBe(true);
    // ht-wh-se at x=28: 18 m portal, solid roof.
    expect(col.sweepSphere(28, 3, 55, 28, 3, 92, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(28, 3, 74, 28, 12, 74, DRONE_RADIUS)).toBe(true);
    col.dispose();
  });

  it('accepts gate aperture passage and collides with gate frame', () => {
    const col = new RunCollisionWorld('foundry-yard');
    const gate: GateObject = { id: 'g', type: 'gate', x: 0, y: 2, z: -20, yaw: 0 };
    col.addGateFrame(gate);
    col.commit();
    // center aperture (y base 2 + 1.1 = 3.1), sweep through front plane
    expect(col.sweepSphere(0, 3.1, -19.5, 0, 3.1, -20.5, DRONE_RADIUS)).toBe(false);
    // within frame near left post
    const yaw = 0;
    const rightX = Math.cos(yaw);
    const postX = gate.x - 1.25;
    expect(col.sweepSphere(postX - 0.2, 3.1, -19.8, postX + 0.2, 3.1, -20.2, DRONE_RADIUS)).toBe(true);
    // hits top cap
    expect(col.sweepSphere(0, 4.2, -19.5, 0, 4.2, -20.5, DRONE_RADIUS)).toBe(true);
    // clears top cap above
    expect(col.sweepSphere(0, 4.5, -19.5, 0, 4.5, -20.5, DRONE_RADIUS)).toBe(false);
    col.dispose();
  });

  it('adds and removes custom boxes and pillars', () => {
    const col = new RunCollisionWorld('harbor-terminal');
    col.addObjects([
      { id: 'b', type: 'box', x: 10, z: 10, yaw: 45, width: 4, depth: 2, height: 3 },
      { id: 'p', type: 'pillar', x: -10, z: 10, radius: 0.5, height: 5 }
    ]);
    col.commit();
    expect(col.colliderCount).toBe(2);
    expect(col.sweepSphere(10, 1.5, 6, 10, 1.5, 12, DRONE_RADIUS)).toBe(true);
    expect(col.sweepSphere(-10, 2.5, 9, -10, 2.5, 11, DRONE_RADIUS)).toBe(true);
    expect(col.sweepSphere(0, 1.5, 0, 0, 1.5, -5, DRONE_RADIUS)).toBe(false);
    col.clear();
    expect(col.colliderCount).toBe(0);
    expect(col.sweepSphere(10, 1.5, 6, 10, 1.5, 12, DRONE_RADIUS)).toBe(false);
    col.dispose();
  });

  it('initializes Rapier only once', async () => {
    await Promise.all([initRapier(), initRapier()]);
    const a = new RunCollisionWorld('foundry-yard');
    const b = new RunCollisionWorld('foundry-yard');
    expect(a.sweepSphere(0, 1, 0, 1, 1, -1, DRONE_RADIUS)).toBe(false);
    expect(b.sweepSphere(0, 1, 0, 1, 1, -1, DRONE_RADIUS)).toBe(false);
  });
});
