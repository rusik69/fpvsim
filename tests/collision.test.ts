import { beforeAll, describe, expect, it } from 'vitest';
import { initRapier, RunCollisionWorld } from '../src/render/physics';
import { getAircraftSpec, getDefaultAircraftSpec } from '../src/content/aircraft';
import type { GateObject } from '../src/data/schemas';
import { getMapDef } from '../src/content/maps';
import { Run } from '../src/game/Run';
import { DEFAULT_FLIGHT_TUNING, FIXED_DT } from '../src/sim/flight';

const DRONE_RADIUS = getDefaultAircraftSpec().collisionRadiusM;
const WHOOP_RADIUS = getAircraftSpec('betafpv-meteor75-pro-2-o4').collisionRadiusM;
const IDLE = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };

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

  it('lets tiny whoops fly through tiny-house windows and exterior doors', () => {
    const house = new RunCollisionWorld('tiny-house');
    // Four outer windows (north/south, both sides) and two exterior doors (west/east).
    expect(house.sweepSphere(-3.75, 1.7, -5.4, -3.75, 1.7, -7.6, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(3.75, 1.7, -5.4, 3.75, 1.7, -7.6, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(-3.75, 1.7, 5.4, -3.75, 1.7, 7.6, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(3.75, 1.7, 5.4, 3.75, 1.7, 7.6, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(-6.4, 1.1, -3, -8.6, 1.1, -3, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(6.4, 1.1, -2, 8.6, 1.1, -2, WHOOP_RADIUS)).toBe(false);
    // Side windows and adjacent wall/lintel sections stay solid.
    expect(house.sweepSphere(-6.4, 1.7, -5.25, -8.6, 1.7, -5.25, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(6.4, 1.7, 4.2, 8.6, 1.7, 4.2, WHOOP_RADIUS)).toBe(false);
    expect(house.sweepSphere(-3.75, 0.5, -5.4, -3.75, 0.5, -7.6, WHOOP_RADIUS)).toBe(true);
    expect(house.sweepSphere(-4.6, 1.7, -5.4, -4.6, 1.7, -7.6, WHOOP_RADIUS)).toBe(true);
    expect(house.sweepSphere(-6.4, 2.5, -3, -8.6, 2.5, -3, WHOOP_RADIUS)).toBe(true);
    house.dispose();
  });

  it('lets tiny whoops fly through tiny-flat windows and exterior doors', () => {
    const flat = new RunCollisionWorld('tiny-flat');
    expect(flat.sweepSphere(-3, 1.7, -3.9, -3, 1.7, -6.1, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(3, 1.7, -3.9, 3, 1.7, -6.1, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-3, 1.7, 3.9, -3, 1.7, 6.1, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(3, 1.7, 3.9, 3, 1.7, 6.1, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-4.9, 1.1, 2.8, -7.1, 1.1, 2.8, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(4.9, 1.1, 0.5, 7.1, 1.1, 0.5, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-4.9, 1.7, 1.2, -7.1, 1.7, 1.2, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(4.9, 1.7, -2.5, 7.1, 1.7, -2.5, WHOOP_RADIUS)).toBe(false);
    expect(flat.sweepSphere(-3, 0.5, -3.9, -3, 0.5, -6.1, WHOOP_RADIUS)).toBe(true);
    expect(flat.sweepSphere(3, 2.5, 3.9, 3, 2.5, 6.1, WHOOP_RADIUS)).toBe(true);
    flat.dispose();
  });

  it('flies through the new covered pavilion and double-ended outer hangars', () => {
    const col = new RunCollisionWorld('foundry-yard');
    const terrain = getMapDef('foundry-yard').terrain!;
    const shedY = terrain.heightAt(-154, -122);
    expect(col.sweepSphere(-174, shedY + 3, -122, -134, shedY + 3, -122, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-154, shedY + 10.3, -132, -154, shedY + 10.3, -112, DRONE_RADIUS)).toBe(true);
    const hangarY = terrain.heightAt(-142, 118);
    expect(col.sweepSphere(-163, hangarY + 3, 118, -121, hangarY + 3, 118, DRONE_RADIUS)).toBe(false);
    expect(col.sweepSphere(-163, hangarY + 8, 118, -121, hangarY + 8, 118, DRONE_RADIUS)).toBe(true);
    col.dispose();
  });

  it('flies a live tiny whoop out of the tiny-house window without bouncing', () => {
    const whoop = getAircraftSpec('betafpv-meteor75-pro-2-o4');
    const run = new Run({ kind: 'free', mapId: 'tiny-house', drone: whoop });
    const world = new RunCollisionWorld('tiny-house');
    run.setCollisionSweep((px, py, pz, nx, ny, nz, r) =>
      world.sweepSphere(px, py, pz, nx, ny, nz, r)
    );
    run.armed = true;
    const state = run.flight.state;
    state.position.x = -3.75;
    state.position.y = 1.75;
    state.position.z = -5.7;
    state.velocity.x = 0;
    state.velocity.y = 0;
    state.velocity.z = -6;
    run.drainEvents();
    for (let i = 0; i < 30; i++) run.step(FIXED_DT, IDLE, 'angle', DEFAULT_FLIGHT_TUNING);
    const events = run.drainEvents();
    expect(events.some((event) => event.type === 'crash')).toBe(false);
    expect(run.crashFadeRemaining).toBe(0);
    expect(run.armed).toBe(true);
    expect(run.flight.state.position.z).toBeLessThan(-6.6);
    expect(state.position.z).toBeGreaterThan(-8);
    world.dispose();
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

  it('dresses Foundry Yard outer band with deterministic clutter and hero landmarks', () => {
    const map = getMapDef('foundry-yard');
    const dressed = map.colliders.filter((c) => c.id.startsWith('foundry-yard-dress-'));
    expect(dressed.length).toBeGreaterThan(40);
    expect(map.colliders.some((c) => c.id.startsWith('fy-watchtower'))).toBe(true);
    expect(map.colliders.filter((c) => c.id.startsWith('fy-crane-')).length).toBeGreaterThanOrEqual(2);
    const col = new RunCollisionWorld('foundry-yard');
    const tower = map.colliders.find((c) => c.id === 'fy-watchtower-cabin');
    if (tower) {
      expect(
        col.sweepSphere(tower.x - 10, tower.y + 2, tower.z, tower.x + 10, tower.y + 2, tower.z, DRONE_RADIUS)
      ).toBe(true);
    }
    col.dispose();
  });

  it('dresses Harbor Terminal without placing colliders in water', () => {
    const map = getMapDef('harbor-terminal');
    const terrain = map.terrain!;
    const dressed = map.colliders.filter((c) => c.id.startsWith('harbor-terminal-dress-'));
    expect(dressed.length).toBeGreaterThan(20);
    for (const col of dressed) {
      expect(terrain.waterAt(col.x, col.z)).toBeNull();
    }
    expect(map.colliders.some((c) => c.id.startsWith('ht-cargo-crane-1-'))).toBe(true);
    expect(map.colliders.some((c) => c.id.startsWith('ht-cargo-crane-2-'))).toBe(true);
  });

  it('dresses Cedar Park without colliders in the pond', () => {
    const map = getMapDef('cedar-park');
    const terrain = map.terrain!;
    const dressed = map.colliders.filter((c) => c.id.startsWith('cedar-park-dress-'));
    expect(dressed.length).toBeGreaterThan(50);
    for (const col of dressed) {
      expect(terrain.waterAt(col.x, col.z)).toBeNull();
    }
    expect(terrain.waterAt(-40, -55)).not.toBeNull();
  });

  it('dresses Parking Deck outside the deck footprint', () => {
    const map = getMapDef('parking-deck');
    const dressed = map.colliders.filter((c) => c.id.startsWith('parking-deck-dress-'));
    expect(dressed.length).toBeGreaterThan(30);
    for (const col of dressed) {
      expect(Math.abs(col.x) < 45 && Math.abs(col.z) < 35).toBe(false);
    }
  });

  it('dresses Ruin Works with silos and outer rubble', () => {
    const map = getMapDef('ruin-works');
    const dressed = map.colliders.filter((c) => c.id.startsWith('ruin-works-dress-'));
    expect(dressed.length).toBeGreaterThan(40);
    expect(map.colliders.filter((c) => c.id.startsWith('rw-silo-')).length).toBeGreaterThanOrEqual(3);
  });

  it('dresses Red Mesa with desert buildings without water collisions', () => {
    const map = getMapDef('desert-mesa');
    const terrain = map.terrain!;
    const dressed = map.colliders.filter((c) => c.id.startsWith('desert-mesa-dress-'));
    expect(dressed.length).toBeGreaterThan(30);
    for (const col of dressed) {
      expect(terrain.waterAt(col.x, col.z)).toBeNull();
    }
    expect(map.colliders.some((c) => c.id.startsWith('desert-mesa-dress-waterTower-'))).toBe(true);
  });

  it('dresses Maple Village with houses, hedges and road signs', () => {
    const map = getMapDef('suburb-village');
    const dressed = map.colliders.filter((c) => c.id.startsWith('suburb-village-dress-'));
    expect(dressed.length).toBeGreaterThan(80);
    expect(map.colliders.some((c) => c.id.startsWith('suburb-village-dress-house-'))).toBe(true);
    expect(map.colliders.some((c) => c.id.startsWith('suburb-village-dress-sign-'))).toBe(true);
  });

  it('adds Alpine Fjord village, forest and apron detail without water conflicts', () => {
    const map = getMapDef('alpine-fjord');
    const terrain = map.terrain!;
    expect(terrain.waterAt(-2300, 2200)).toBeNull();
    expect(terrain.waterAt(2100, 2800)).toBeNull();
    expect(map.colliders.some((c) => c.id.startsWith('alpine-fjord-hangar-extra-0-'))).toBe(true);
    expect(map.colliders.some((c) => c.id.startsWith('alpine-fjord-hangar-extra-1-'))).toBe(true);
    expect(map.colliders.some((c) => Math.abs(c.x + 2300) < 20 && Math.abs(c.z - 2200) < 20 && c.id.includes('pavilion'))).toBe(true);
    expect(map.colliders.some((c) => Math.abs(c.x - 2100) < 20 && Math.abs(c.z - 2800) < 20 && c.id.includes('pavilion'))).toBe(true);
  });

  it('adds Canyon Coast villages, bridge and rock field without water conflicts', () => {
    const map = getMapDef('canyon-coast');
    const terrain = map.terrain!;
    expect(map.colliders.filter((c) => c.id.startsWith('canyon-crag-')).length).toBe(20);
    expect(map.colliders.some((c) => c.id === 'canyon-coast-bridge-2-deck')).toBe(true);
    expect(terrain.waterAt(-1228, -2400)).toBeNull();
    expect(terrain.waterAt(-972, -2400)).toBeNull();
    expect(map.colliders.some((c) => Math.abs(c.x + 2600) < 20 && Math.abs(c.z - 2400) < 20 && c.id.includes('pavilion'))).toBe(true);
    expect(map.colliders.some((c) => Math.abs(c.x - 2300) < 20 && Math.abs(c.z + 2300) < 20 && c.id.includes('pavilion'))).toBe(true);
  });

  it('adds Riverlands villages, forests and farmsteads', () => {
    const map = getMapDef('riverlands');
    const terrain = map.terrain!;
    expect(terrain.waterAt(2800, 2500)).toBeNull();
    expect(terrain.waterAt(-2900, -2200)).toBeNull();
    expect(map.colliders.filter((c) => c.id.includes('riverlands-farmstead-') && c.id.endsWith('-silo-body')).length).toBe(4);
    expect(map.colliders.filter((c) => c.id.includes('riverlands-farmstead-') && c.id.endsWith('-barn-body')).length).toBe(4);
    expect(map.colliders.some((c) => Math.abs(c.x - 2800) < 20 && Math.abs(c.z - 2500) < 20 && c.id.includes('pavilion'))).toBe(true);
    expect(map.colliders.some((c) => Math.abs(c.x + 2900) < 20 && Math.abs(c.z + 2200) < 20 && c.id.includes('pavilion'))).toBe(true);
  });

  it('samples Granite Ridge terrain and colliders', () => {
    const map = getMapDef('granite-ridge');
    expect(map.planeOnly).toBe(true);
    expect(map.colliders.length).toBeGreaterThan(0);
    expect(map.colliders.filter((c) => c.id.startsWith('granite-crag-'))).toHaveLength(12);
    const hotel = map.colliders.find((c) => c.id === 'granite-hotel');
    expect(hotel?.kind).toBe('box');
    if (hotel?.kind === 'box') {
      expect(hotel.tag).toBe('chalet');
      expect(hotel.width).toBe(24);
      expect(hotel.depth).toBe(14);
      expect(hotel.height).toBe(9);
    }
    expect(map.colliders.filter((c) => c.id.startsWith('granite-hut-'))).toHaveLength(3);
    expect(map.colliders.filter((c) => c.id.startsWith('granite-pylon-'))).toHaveLength(6);
    expect(map.colliders.filter((c) => c.id.startsWith('granite-car-'))).toHaveLength(6);
    expect(map.colliders.some((c) => c.id === 'granite-cable-base')).toBe(true);
    expect(map.colliders.some((c) => c.id === 'granite-cable-top')).toBe(true);
    expect(map.render.cableLines).toHaveLength(1);
    expect(map.render.cableLines![0].from).toEqual([0, 3300]);
    expect(map.render.cableLines![0].to).toEqual([-250, -1250]);
    expect(map.render.cableLines![0].towerCount).toBe(6);
    expect(map.render.cableLines![0].heightM).toBe(28);
    const terrain = map.terrain!;
    expect(terrain.heightAt(map.spawn.x, map.spawn.z)).toBeCloseTo(360, 1);
    expect(Number.isFinite(terrain.heightAt(250, -950))).toBe(true);
    const col = new RunCollisionWorld('granite-ridge');
    expect(col.sweepSphere(0, 420, 3600, 0, 420, 3500, DRONE_RADIUS)).toBe(false);
    if (hotel?.kind === 'box') {
      const hy = hotel.y + 4.5;
      expect(col.sweepSphere(hotel.x - 20, hy, hotel.z, hotel.x + 20, hy, hotel.z, DRONE_RADIUS)).toBe(
        true
      );
      expect(
        col.sweepSphere(hotel.x, hy, hotel.z + 12, hotel.x, hy, hotel.z + 28, DRONE_RADIUS)
      ).toBe(false);
    }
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
