import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier, RunCollisionWorld } from '../src/render/physics';
import { getDefaultAircraftSpec } from '../src/content/aircraft';
import type { GateObject } from '../src/data/schemas';
import { getMapDef } from '../src/content/maps';

const DRONE_RADIUS = getDefaultAircraftSpec().collisionRadiusM;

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
    const gate: GateObject = { id: 'g', type: 'gate', x: 0, y: 2, z: -20, yaw: 0, scale: 1 };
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

  it('supports the five new map layouts', () => {
    const parking = new RunCollisionWorld('parking-deck');
    expect(parking.sweepSphere(0, 3, -38, 0, 12, -38, DRONE_RADIUS)).toBe(true);
    expect(parking.sweepSphere(0, 3, -25, 0, 3, -55, DRONE_RADIUS)).toBe(false);
    expect(parking.sweepSphere(12, 3, -36, 12, 3, -44, DRONE_RADIUS)).toBe(true);
    parking.dispose();

    const freight = new RunCollisionWorld('freight-depot');
    expect(freight.sweepSphere(0, 3, -5, 0, 3, -80, DRONE_RADIUS)).toBe(false);
    expect(freight.sweepSphere(0, 3, -42, 0, 12, -42, DRONE_RADIUS)).toBe(true);
    expect(freight.sweepSphere(0, 3, -42, 35, 3, -42, DRONE_RADIUS)).toBe(true);
    freight.dispose();

    const plaza = new RunCollisionWorld('metro-plaza');
    expect(plaza.sweepSphere(-62, 3, -65, -80, 3, -65, DRONE_RADIUS)).toBe(true);
    plaza.dispose();

    const park = new RunCollisionWorld('cedar-park');
    expect(park.sweepSphere(-82, 1, -65, -88, 1, -65, DRONE_RADIUS)).toBe(true);
    expect(park.sweepSphere(0, 1, 0, 0, 1, -10, DRONE_RADIUS)).toBe(false);
    park.dispose();

    const ruin = new RunCollisionWorld('ruin-works');
    expect(ruin.sweepSphere(-70, 3, -25, -70, 15, -25, DRONE_RADIUS)).toBe(false);
    expect(ruin.sweepSphere(-70, 3, -25, -70, 3, -60, DRONE_RADIUS)).toBe(true);
    ruin.dispose();
  });

  it('supports the alpine valley, desert mesa and village landmark colliders', () => {
    const alpine = new RunCollisionWorld('alpine-valley');
    expect(alpine.sweepSphere(40, 4, -210, 80, 4, -210, DRONE_RADIUS)).toBe(true);
    expect(alpine.sweepSphere(-263, 5, -260, -257, 5, -260, DRONE_RADIUS)).toBe(true);
    const alpineDeck = getMapDef('alpine-valley').terrain!.heightAt(-150, 80);
    expect(alpine.sweepSphere(-150, alpineDeck + 7, 70, -150, alpineDeck + 7, 90, DRONE_RADIUS)).toBe(true);
    expect(alpine.sweepSphere(-150, alpineDeck + 2, 60, -150, alpineDeck + 2, 80, DRONE_RADIUS)).toBe(false);
    expect(alpine.sweepSphere(0, 2, 0, 0, 2, -40, DRONE_RADIUS)).toBe(false);
    alpine.dispose();

    const mesa = new RunCollisionWorld('desert-mesa');
    expect(mesa.sweepSphere(0, 35, 0, 0, 35, -250, DRONE_RADIUS)).toBe(false);
    expect(mesa.sweepSphere(0, 35, -140, 0, 80, -140, DRONE_RADIUS)).toBe(true);
    expect(mesa.sweepSphere(0, 50, -140, -60, 50, -140, DRONE_RADIUS)).toBe(true);
    expect(mesa.sweepSphere(220, 4, 10, 220, 4, 100, DRONE_RADIUS)).toBe(true);
    expect(mesa.sweepSphere(220, 40, 10, 220, 40, 100, DRONE_RADIUS)).toBe(false);
    expect(mesa.sweepSphere(345, 5, -220, 375, 5, -220, DRONE_RADIUS)).toBe(true);
    mesa.dispose();

    const village = new RunCollisionWorld('suburb-village');
    expect(village.sweepSphere(195, 3, -180, 235, 3, -180, DRONE_RADIUS)).toBe(true);
    expect(village.sweepSphere(40, 3, -50, 40, 3, -10, DRONE_RADIUS)).toBe(true);
    expect(village.sweepSphere(-92, 1, -90, -88, 1, -90, DRONE_RADIUS)).toBe(true);
    expect(village.sweepSphere(0, 2, 0, 0, 2, -30, DRONE_RADIUS)).toBe(false);
    village.dispose();
  });

  it('blocks walls, ceilings and furniture but passes tiny-house doors and the spawn', () => {
    const house = new RunCollisionWorld('tiny-house');
    expect(house.sweepSphere(-7.7, 1.2, 0, -7.2, 1.2, 0, DRONE_RADIUS)).toBe(true);
    expect(house.sweepSphere(-0.5, 1.2, 1, 0.5, 1.2, 1, DRONE_RADIUS)).toBe(true);
    expect(house.sweepSphere(-0.5, 1.2, -2, 0.5, 1.2, -2, DRONE_RADIUS)).toBe(false);
    expect(house.sweepSphere(-3, 1.2, 1, -3, 1.2, 2, DRONE_RADIUS)).toBe(false);
    expect(house.sweepSphere(2, 1.5, -4, 2, 3.5, -4, DRONE_RADIUS)).toBe(true);
    expect(house.sweepSphere(2, 1.2, -4, 2, 2.4, -4, DRONE_RADIUS)).toBe(false);
    expect(house.sweepSphere(-5, 0.3, -1.5, -2, 0.3, -1.5, DRONE_RADIUS)).toBe(true);
    expect(house.sweepSphere(-3, 0.6, -2.6, -3, 0.6, -2.6, DRONE_RADIUS)).toBe(false);
    expect(house.sweepSphere(-3, 0.6, -2.6, -3, 0.6, -2.6, 0.072)).toBe(false);
    house.dispose();
  });

  it('blocks tiny-flat walls, ceiling and furniture but passes doorway and spawn', () => {
    const flat = new RunCollisionWorld('tiny-flat');
    expect(flat.sweepSphere(-6.2, 1.2, 0, -5.8, 1.2, 0, DRONE_RADIUS)).toBe(true);
    expect(flat.sweepSphere(1, 1.2, -3, 2, 1.2, -3, DRONE_RADIUS)).toBe(true);
    expect(flat.sweepSphere(1, 1.2, -0.5, 2, 1.2, -0.5, DRONE_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-1.5, 1.2, -0.5, -1.5, 1.2, 0.5, DRONE_RADIUS)).toBe(false);
    expect(flat.sweepSphere(3, 1.5, -2, 3, 3.2, -2, DRONE_RADIUS)).toBe(true);
    expect(flat.sweepSphere(-3, 0.25, -2.5, 0, 0.25, -2.5, DRONE_RADIUS)).toBe(true);
    expect(flat.sweepSphere(-2, 0.6, -2, -2, 0.6, -2, DRONE_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-2, 0.6, -2, -2, 0.6, -2, 0.072)).toBe(false);
    flat.dispose();
  });

  it('uses the same scaled gate frame boxes for collision', () => {
    const col = new RunCollisionWorld('desert-mesa');
    const gate: GateObject = { id: 'big', type: 'gate', x: 0, y: 2, z: -40, yaw: 0, scale: 4 };
    col.addGateFrame(gate);
    col.commit();
    const centerY = 2 + 1.1 * 4;
    expect(col.sweepSphere(0, centerY, -35, 0, centerY, -45, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(1.25 * 4, centerY, -37, 1.25 * 4, centerY, -43, DRONE_RADIUS)).toBe(true);
    expect(col.sweepSphere(0, centerY + 1.05 * 4, -37, 0, centerY + 1.05 * 4, -43, DRONE_RADIUS)).toBe(true);
    col.dispose();
  });

  it('places distinct signature landmarks on the classic maps', () => {
    const foundry = new RunCollisionWorld('foundry-yard');
    const fg = getMapDef('foundry-yard').terrain!.heightAt(-140, -50);
    expect(foundry.sweepSphere(-140, fg + 7, -58, -140, fg + 7, -42, DRONE_RADIUS)).toBe(false);
    expect(foundry.sweepSphere(-151, fg + 7, -58, -151, fg + 7, -42, DRONE_RADIUS)).toBe(true);
    foundry.dispose();

    const harbor = new RunCollisionWorld('harbor-terminal');
    const hg = getMapDef('harbor-terminal').terrain!.heightAt(162, -30);
    expect(harbor.sweepSphere(154, hg + 5, -30, 170, hg + 5, -30, DRONE_RADIUS)).toBe(true);
    harbor.dispose();

    const park = new RunCollisionWorld('cedar-park');
    const pg = getMapDef('cedar-park').terrain!.heightAt(-138, 62);
    expect(park.sweepSphere(-144, pg + 6, 62, -132, pg + 6, 62, DRONE_RADIUS)).toBe(true);
    park.dispose();

    const desert = new RunCollisionWorld('desert-mesa');
    const dg = getMapDef('desert-mesa').terrain!.heightAt(0, 285);
    expect(desert.sweepSphere(0, dg + 9, 273, 0, dg + 9, 297, DRONE_RADIUS)).toBe(false);
    expect(desert.sweepSphere(17, dg + 9, 273, 17, dg + 9, 297, DRONE_RADIUS)).toBe(true);
    desert.dispose();
  });

  it('exposes unfinished shells and bridges as fly-through gaps', () => {
    const col = new RunCollisionWorld('foundry-yard');
    const terrain = getMapDef('foundry-yard').terrain!;
    const shellGround = terrain.heightAt(-132, 54);
    expect(col.sweepSphere(-132, shellGround + 4, 38, -132, shellGround + 4, 70, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-144, shellGround + 4, 38, -144, shellGround + 4, 70, DRONE_RADIUS)).toBe(true);
    const bridgeGround = terrain.heightAt(118, 0);
    expect(col.sweepSphere(112, bridgeGround + 3, 0, 124, bridgeGround + 3, 0, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(118, bridgeGround + 7.4, -5, 118, bridgeGround + 7.4, 5, DRONE_RADIUS)).toBe(true);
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
