import { describe, expect, it } from 'vitest';
import { BUILTIN_TRACKS } from '../src/content/tracks';
import { getMapDef, type MapColliderDef } from '../src/content/maps';
import { TrackDefSchema, type GateObject, type TrackDef } from '../src/data/schemas';
import { CORRIDOR_CLEAR_RADIUS, GATE_APERTURE, GATE_CORRIDOR_TRIM, GATE_OUTER } from '../src/data/constants';

function gateCenter(g: GateObject): { x: number; y: number; z: number } {
  return { x: g.x, y: g.y + GATE_OUTER.height / 2, z: g.z };
}

function gateAxes(g: GateObject): { right: [number, number]; fwd: [number, number] } {
  const r = (g.yaw * Math.PI) / 180;
  return { right: [Math.cos(r), Math.sin(r)], fwd: [Math.sin(r), -Math.cos(r)] };
}

function distanceToBox3D(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  halfX: number,
  halfY: number,
  halfZ: number,
  yawRad: number
): number {
  const dx = px - cx;
  const dz = pz - cz;
  const c = Math.cos(-yawRad);
  const s = Math.sin(-yawRad);
  const lx = dx * c - dz * s;
  const lz = dx * s + dz * c;
  const ly = py - cy;
  const qx = Math.max(Math.abs(lx) - halfX, 0);
  const qy = Math.max(Math.abs(ly) - halfY, 0);
  const qz = Math.max(Math.abs(lz) - halfZ, 0);
  return Math.hypot(qx, qy, qz);
}

function distanceToFrame(p: { x: number; y: number; z: number }, g: GateObject): number {
  const c = gateCenter(g);
  const yaw = (g.yaw * Math.PI) / 180;
  const w = GATE_APERTURE.width;
  const h = GATE_APERTURE.height;
  const ow = GATE_OUTER.width;
  const oh = GATE_OUTER.height;
  const side = (ow - w) / 2;
  const cap = (oh - h) / 2;
  const depthHalf = GATE_OUTER.depth / 2;
  const boxes: [number, number, number, number, number][] = [
    [-(w / 2 + side / 2), 0, side / 2, oh / 2, depthHalf],
    [w / 2 + side / 2, 0, side / 2, oh / 2, depthHalf],
    [0, h / 2 + cap / 2, w / 2, cap / 2, depthHalf],
    [0, -(h / 2 + cap / 2), w / 2, cap / 2, depthHalf]
  ];
  let best = Infinity;
  for (const [lx, ly, hx, hy, hz] of boxes) {
    // local x offset along gate right vector, local y up
    const rv = gateAxes(g).right;
    const bx = c.x + rv[0] * lx;
    const bz = c.z + rv[1] * lx;
    const by = c.y + ly;
    const d = distanceToBox3D(p.x, p.y, p.z, bx, by, bz, hx, hy, hz, yaw);
    best = Math.min(best, d);
  }
  return best;
}

function distanceToMapCollider(p: { x: number; y: number; z: number }, col: MapColliderDef): number {
  if (col.kind === 'box') {
    return distanceToBox3D(
      p.x,
      p.y,
      p.z,
      col.x,
      col.y + col.height / 2,
      col.z,
      col.width / 2,
      col.height / 2,
      col.depth / 2,
      (col.yaw * Math.PI) / 180
    );
  }
  const cy = col.y + col.height / 2;
  const qy = Math.max(Math.abs(p.y - cy) - col.height / 2, 0);
  const radial = Math.max(Math.hypot(p.x - col.x, p.z - col.z) - col.radius, 0);
  return Math.hypot(qy, radial);
}

function trimLeg(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }, trimA: boolean, trimB: boolean) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dy, dz);
  const start = trimA ? Math.min(GATE_CORRIDOR_TRIM, len / 2) : 0;
  const end = trimB ? Math.min(GATE_CORRIDOR_TRIM, len / 2) : 0;
  return { len, start, end };
}

function checkCorridor(track: TrackDef): void {
  const map = getMapDef(track.mapId);
  const gates = track.route.map((id) => track.objects.find((o) => o.id === id) as GateObject);
  const spawn = { x: track.start.x, y: 0.7, z: track.start.z };
  const legs: { a: { x: number; y: number; z: number }; b: { x: number; y: number; z: number }; trimA: boolean; trimB: boolean; label: string }[] = [];
  const first = gateCenter(gates[0]);
  legs.push({ a: spawn, b: first, trimA: false, trimB: true, label: 'spawn→g1' });
  for (let i = 0; i < gates.length; i++) {
    const next = (i + 1) % gates.length;
    legs.push({
      a: gateCenter(gates[i]),
      b: gateCenter(gates[next]),
      trimA: true,
      trimB: true,
      label: `g${i + 1}→g${next + 1}`
    });
  }
  for (const leg of legs) {
    const { len, start, end } = trimLeg(leg.a, leg.b, leg.trimA, leg.trimB);
    const usable = len - start - end;
    expect(usable, `${track.name} ${leg.label} too short`).toBeGreaterThan(0.5);
    const steps = Math.max(2, Math.ceil(usable / 0.25));
    for (let i = 0; i <= steps; i++) {
      const t = start + ((len - start - end) * i) / steps;
      const p = {
        x: leg.a.x + ((leg.b.x - leg.a.x) * t) / len,
        y: leg.a.y + ((leg.b.y - leg.a.y) * t) / len,
        z: leg.a.z + ((leg.b.z - leg.a.z) * t) / len
      };
      for (const col of map.colliders) {
        const d = distanceToMapCollider(p, col);
        expect(d, `${track.name} ${leg.label} hits map collider ${col.id}`).toBeGreaterThanOrEqual(CORRIDOR_CLEAR_RADIUS);
      }
      for (const gate of gates) {
        const d = distanceToFrame(p, gate);
        expect(d, `${track.name} ${leg.label} hits gate ${gate.id}`).toBeGreaterThanOrEqual(CORRIDOR_CLEAR_RADIUS);
      }
    }
  }
}

describe('built-in tracks', () => {
  it('match schema and required counts/names', () => {
    expect(BUILTIN_TRACKS).toHaveLength(11);
    const counts: Record<string, number> = {};
    for (const t of BUILTIN_TRACKS) {
      expect(TrackDefSchema.safeParse(t).success, t.name).toBe(true);
      expect(t.laps).toBe(3);
      counts[t.mapId] = (counts[t.mapId] ?? 0) + 1;
    }
    expect(counts).toEqual({
      'foundry-yard': 3,
      'harbor-terminal': 3,
      'metro-plaza': 1,
      'cedar-park': 1,
      'freight-depot': 1,
      'parking-deck': 1,
      'ruin-works': 1
    });
    expect(BUILTIN_TRACKS.filter((t) => t.mapId === 'foundry-yard').map((t) => t.objects.length)).toEqual([5, 7, 9]);
    expect(BUILTIN_TRACKS.filter((t) => t.mapId === 'harbor-terminal').map((t) => t.objects.length)).toEqual([5, 7, 9]);
    expect(BUILTIN_TRACKS.map((t) => t.name)).toEqual([
      'Apron Sprint',
      'Container Run',
      'Foundry Loop',
      'Quay Dash',
      'Stack Slalom',
      'Harbor Long Haul',
      'Plaza Circuit',
      'Cedar Park Loop',
      'Freight Run',
      'Deck Dash',
      'Ruin Run'
    ]);
    for (const id of ['plaza-circuit', 'park-loop', 'freight-run', 'deck-dash', 'ruin-run']) {
      const track = BUILTIN_TRACKS.find((t) => t.id === id)!;
      expect(track, id).toBeTruthy();
      expect(track.route, id).toHaveLength(5);
      expect(track.laps, id).toBe(3);
    }
  });

  it('has first gate 15–30 m away at 2–5 m, gate bases 1–10 m, unique positions and unique route ids', () => {
    for (const t of BUILTIN_TRACKS) {
      const gates = t.route.map((id) => t.objects.find((o) => o.id === id) as GateObject);
      expect(new Set(t.route).size).toBe(t.route.length);
      const positions = new Set(gates.map((g) => `${g.x},${g.z}`));
      expect(positions.size).toBe(gates.length);
      const first = gates[0];
      const dist = Math.hypot(first.x - t.start.x, first.z - t.start.z);
      expect(dist, t.name).toBeGreaterThanOrEqual(15);
      expect(dist, t.name).toBeLessThanOrEqual(30);
      expect(first.y, t.name).toBeGreaterThanOrEqual(2);
      expect(first.y, t.name).toBeLessThanOrEqual(5);
      for (const g of gates) {
        expect(g.y, `${t.name} ${g.id}`).toBeGreaterThanOrEqual(1);
        expect(g.y, `${t.name} ${g.id}`).toBeLessThanOrEqual(10);
      }
    }
  });

  it('keeps a clear 3 m corridor on every leg including last gate to gate 1', () => {
    for (const t of BUILTIN_TRACKS) checkCorridor(t);
  });
});
