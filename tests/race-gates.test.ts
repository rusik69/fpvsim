import { beforeAll, describe, expect, it } from 'vitest';
import { BUILTIN_TRACKS } from '../src/content/tracks';
import { gateApertureCenterY, gateScale } from '../src/content/gates';
import { RunCollisionWorld, initRapier } from '../src/render/physics';
import type { GateObject, TrackDef } from '../src/data/schemas';

function gateCenter(g: GateObject): { x: number; y: number; z: number } {
  return { x: g.x, y: gateApertureCenterY(g), z: g.z };
}

function gateForward(g: GateObject): { x: number; z: number } {
  const yaw = (g.yaw * Math.PI) / 180;
  return { x: Math.sin(yaw), z: -Math.cos(yaw) };
}

function legCenterline(track: TrackDef): { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; label: string }[] {
  const gates = track.route.map((id) => track.objects.find((o) => o.id === id) as GateObject);
  const legs: { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; label: string }[] = [];
  const first = gates[0];
  legs.push({
    a: { x: track.start.x, y: 0.7, z: track.start.z },
    b: gateCenter(first),
    label: 'spawn→g1'
  });
  for (let i = 0; i < gates.length; i++) {
    const next = (i + 1) % gates.length;
    legs.push({
      a: gateCenter(gates[i]),
      b: gateCenter(gates[next]),
      label: `g${i + 1}→g${next + 1}`
    });
  }
  return legs;
}

describe('built-in race gate pass-through', () => {
  beforeAll(async () => {
    await initRapier();
  });

  it('sweeps every centerline leg without hitting gates or map geometry', () => {
    expect(BUILTIN_TRACKS).toHaveLength(11);
    for (const track of BUILTIN_TRACKS) {
      const world = new RunCollisionWorld(track.mapId);
      try {
        world.addObjects(track.objects);
        world.commit();
        for (const radius of [0.14, 0.65]) {
          for (const leg of legCenterline(track)) {
            for (let i = 0; i < 4; i++) {
              const t0 = i / 4;
              const t1 = (i + 1) / 4;
              const ax = leg.a.x + (leg.b.x - leg.a.x) * t0;
              const ay = leg.a.y + (leg.b.y - leg.a.y) * t0;
              const az = leg.a.z + (leg.b.z - leg.a.z) * t0;
              const bx = leg.a.x + (leg.b.x - leg.a.x) * t1;
              const by = leg.a.y + (leg.b.y - leg.a.y) * t1;
              const bz = leg.a.z + (leg.b.z - leg.a.z) * t1;
              const hit = world.sweepSphere(ax, ay, az, bx, by, bz, radius);
              expect(hit, `${track.name} ${leg.label} radius ${radius} segment ${i}`).toBe(false);
            }
          }
        }
      } finally {
        world.clear();
        world.dispose();
      }
    }
  });

  it('passes through each scaled gate aperture and hits the frame outside it', () => {
    for (const track of BUILTIN_TRACKS) {
      const world = new RunCollisionWorld(track.mapId);
      try {
        world.addObjects(track.objects);
        world.commit();
        const gates = track.route.map((id) => track.objects.find((o) => o.id === id) as GateObject);
        for (const gate of gates) {
          const scale = gateScale(gate);
          const c = gateCenter(gate);
          const f = gateForward(gate);
          const r = { x: Math.cos((gate.yaw * Math.PI) / 180), z: Math.sin((gate.yaw * Math.PI) / 180) };
          const start = { x: c.x - f.x * 2, y: c.y, z: c.z - f.z * 2 };
          const end = { x: c.x + f.x * 2, y: c.y, z: c.z + f.z * 2 };
          expect(
            world.sweepSphere(start.x, start.y, start.z, end.x, end.y, end.z, 0.14),
            `${track.name} ${gate.id} centre pass`
          ).toBe(false);
          const side = 1.25 * scale;
          const offStart = { x: start.x + r.x * side, y: c.y, z: start.z + r.z * side };
          const offEnd = { x: end.x + r.x * side, y: c.y, z: end.z + r.z * side };
          expect(
            world.sweepSphere(offStart.x, offStart.y, offStart.z, offEnd.x, offEnd.y, offEnd.z, 0.14),
            `${track.name} ${gate.id} post hit`
          ).toBe(true);
        }
      } finally {
        world.clear();
        world.dispose();
      }
    }
  });
});
