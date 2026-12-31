import type { TerrainSampler } from './terrain';

export type LinkStatus = 'strong' | 'fair' | 'weak' | 'critical' | 'lost';

export type LinkOccluder =
  | {
      kind: 'box';
      x: number;
      y: number;
      z: number;
      width: number;
      depth: number;
      height: number;
      yaw: number;
    }
  | {
      kind: 'cylinder';
      x: number;
      y: number;
      z: number;
      radius: number;
      height: number;
    };

export interface LinkState {
  quality: number;
  rssiDbm: number;
  distanceM: number;
  lineOfSight: boolean;
  status: LinkStatus;
  obstruction: number;
  occluderHits: number;
  terrainBlocked: boolean;
}

interface Segment {
  x0: number;
  y0: number;
  z0: number;
  dx: number;
  dy: number;
  dz: number;
}

function segmentFromPoints(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number
): Segment {
  return { x0, y0, z0, dx: x1 - x0, dy: y1 - y0, dz: z1 - z0 };
}

function slabInterval(
  p: number,
  d: number,
  min: number,
  max: number,
  range: { tMin: number; tMax: number }
): boolean {
  if (Math.abs(d) < 1e-9) return p >= min && p <= max;
  let t1 = (min - p) / d;
  let t2 = (max - p) / d;
  if (t1 > t2) {
    const tmp = t1;
    t1 = t2;
    t2 = tmp;
  }
  if (t1 > range.tMin) range.tMin = t1;
  if (t2 < range.tMax) range.tMax = t2;
  return range.tMin <= range.tMax;
}

export function segmentIntersectsBox(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  box: Extract<LinkOccluder, { kind: 'box' }>
): boolean {
  const seg = segmentFromPoints(x0, y0, z0, x1, y1, z1);
  const yaw = (box.yaw * Math.PI) / 180;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const lx0 = (seg.x0 - box.x) * cos + (seg.z0 - box.z) * sin;
  const lz0 = -(seg.x0 - box.x) * sin + (seg.z0 - box.z) * cos;
  const ldx = seg.dx * cos + seg.dz * sin;
  const ldz = -seg.dx * sin + seg.dz * cos;
  const range = { tMin: 0, tMax: 1 };
  if (!slabInterval(lx0, ldx, -box.width / 2, box.width / 2, range)) return false;
  if (!slabInterval(seg.y0, seg.dy, box.y, box.y + box.height, range)) return false;
  if (!slabInterval(lz0, ldz, -box.depth / 2, box.depth / 2, range)) return false;
  return range.tMin <= range.tMax;
}

export function segmentIntersectsCylinder(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  cylinder: Extract<LinkOccluder, { kind: 'cylinder' }>
): boolean {
  const seg = segmentFromPoints(x0, y0, z0, x1, y1, z1);
  const range = { tMin: 0, tMax: 1 };
  if (!slabInterval(seg.y0, seg.dy, cylinder.y, cylinder.y + cylinder.height, range)) {
    return false;
  }
  const px = seg.x0 - cylinder.x;
  const pz = seg.z0 - cylinder.z;
  const a = seg.dx * seg.dx + seg.dz * seg.dz;
  const r = cylinder.radius;
  if (a < 1e-9) {
    if (px * px + pz * pz > r * r) return false;
  } else {
    const b = 2 * (px * seg.dx + pz * seg.dz);
    const c = px * px + pz * pz - r * r;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return false;
    const root = Math.sqrt(disc);
    const t1 = (-b - root) / (2 * a);
    const t2 = (-b + root) / (2 * a);
    if (t1 > range.tMin) range.tMin = t1;
    if (t2 < range.tMax) range.tMax = t2;
    if (range.tMin > range.tMax) return false;
  }
  return range.tMin <= range.tMax;
}

const UPDATE_INTERVAL_S = 0.05;
const HOME_ANTENNA_M = 1.6;
export const LINK_LOST_QUALITY = 0.02;
export const LINK_RECOVERY_QUALITY = 0.08;

export class LinkModel {
  readonly state: LinkState = {
    quality: 1,
    rssiDbm: -35,
    distanceM: 0,
    lineOfSight: true,
    status: 'strong',
    obstruction: 0,
    occluderHits: 0,
    terrainBlocked: false
  };
  private rangeM: number;
  private homeX = 0;
  private homeY = HOME_ANTENNA_M;
  private homeZ = 0;
  private timer = UPDATE_INTERVAL_S;
  private dirty = true;
  private lost = false;
  private occluders: readonly LinkOccluder[] = [];

  constructor(rangeM: number) {
    this.rangeM = Math.max(1, rangeM);
  }

  get range(): number {
    return this.rangeM;
  }

  get occluderCount(): number {
    return this.occluders.length;
  }

  setRange(rangeM: number): void {
    this.rangeM = Math.max(1, rangeM);
    this.dirty = true;
  }

  setOccluders(occluders: readonly LinkOccluder[]): void {
    this.occluders = occluders;
    this.dirty = true;
  }

  setHome(x: number, groundY: number, z: number): void {
    this.homeX = x;
    this.homeY = groundY + HOME_ANTENNA_M;
    this.homeZ = z;
    this.dirty = true;
  }

  reset(): void {
    this.timer = UPDATE_INTERVAL_S;
    this.dirty = true;
    this.lost = false;
    this.state.quality = 1;
    this.state.rssiDbm = -35;
    this.state.distanceM = 0;
    this.state.lineOfSight = true;
    this.state.status = 'strong';
    this.state.obstruction = 0;
    this.state.occluderHits = 0;
    this.state.terrainBlocked = false;
  }

  update(
    dt: number,
    x: number,
    y: number,
    z: number,
    terrain: TerrainSampler | null,
    force = false
  ): void {
    this.timer += dt;
    if (!force && !this.dirty && this.timer < UPDATE_INTERVAL_S) return;
    this.timer = 0;
    this.dirty = false;

    const dx = x - this.homeX;
    const dy = y - this.homeY;
    const dz = z - this.homeZ;
    const distanceM = Math.hypot(dx, dz);
    const ratio = distanceM / this.rangeM;
    const rangeQuality = ratio >= 1 ? 0 : Math.max(0, 1 - Math.pow(ratio, 2.2));

    let lineOfSight = true;
    if (terrain && distanceM > 8) {
      const steps = 10;
      for (let i = 1; i <= steps; i++) {
        const t = i / (steps + 1);
        const px = this.homeX + dx * t;
        const pz = this.homeZ + dz * t;
        const py = this.homeY + dy * t;
        if (terrain.heightAt(px, pz) + 0.55 > py) {
          lineOfSight = false;
          break;
        }
      }
    }

    let occluderHits = 0;
    if (distanceM > 3) {
      for (const occluder of this.occluders) {
        const hit =
          occluder.kind === 'box'
            ? segmentIntersectsBox(
                this.homeX,
                this.homeY,
                this.homeZ,
                x,
                y,
                z,
                occluder
              )
            : segmentIntersectsCylinder(
                this.homeX,
                this.homeY,
                this.homeZ,
                x,
                y,
                z,
                occluder
              );
        if (hit) occluderHits++;
      }
    }

    const terrainBlocked = !lineOfSight;
    const terrainFactor = terrainBlocked ? 0.5 : 1;
    const obstacleFactor =
      occluderHits === 0 ? 1 : Math.max(0.2, 0.55 - 0.1 * (occluderHits - 1));
    const quality = Math.max(0, Math.min(1, rangeQuality * terrainFactor * obstacleFactor));
    const obstruction = 1 - terrainFactor * obstacleFactor;
    const lineBlocked = terrainBlocked || occluderHits > 0;
    const rssiDbm = quality > 0 ? -35 - 75 * Math.pow(1 - quality, 1.35) : -120;
    if (!this.lost && quality <= LINK_LOST_QUALITY) this.lost = true;
    else if (this.lost && quality >= LINK_RECOVERY_QUALITY) this.lost = false;
    const rawStatus: LinkStatus =
      quality <= 0.2
        ? 'critical'
        : quality <= 0.45
          ? 'weak'
          : quality <= 0.75
            ? 'fair'
            : 'strong';

    this.state.quality = quality;
    this.state.rssiDbm = rssiDbm;
    this.state.distanceM = distanceM;
    this.state.lineOfSight = !lineBlocked;
    this.state.terrainBlocked = terrainBlocked;
    this.state.occluderHits = occluderHits;
    this.state.obstruction = obstruction;
    this.state.status = this.lost ? 'lost' : rawStatus;
  }
}
