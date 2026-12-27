import type { TerrainSampler } from './terrain';

export type LinkStatus = 'strong' | 'fair' | 'weak' | 'critical' | 'lost';

export interface LinkState {
  quality: number;
  rssiDbm: number;
  distanceM: number;
  lineOfSight: boolean;
  status: LinkStatus;
}

const UPDATE_INTERVAL_S = 0.05;
const HOME_ANTENNA_M = 1.6;

export class LinkModel {
  readonly state: LinkState = {
    quality: 1,
    rssiDbm: -35,
    distanceM: 0,
    lineOfSight: true,
    status: 'strong'
  };
  private rangeM: number;
  private homeX = 0;
  private homeY = HOME_ANTENNA_M;
  private homeZ = 0;
  private timer = UPDATE_INTERVAL_S;
  private dirty = true;

  constructor(rangeM: number) {
    this.rangeM = Math.max(1, rangeM);
  }

  get range(): number {
    return this.rangeM;
  }

  setRange(rangeM: number): void {
    this.rangeM = Math.max(1, rangeM);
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
    this.state.quality = 1;
    this.state.rssiDbm = -35;
    this.state.distanceM = 0;
    this.state.lineOfSight = true;
    this.state.status = 'strong';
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

    const quality = Math.max(0, Math.min(1, rangeQuality * (lineOfSight ? 1 : 0.5)));
    const rssiDbm = quality > 0 ? -35 - 75 * Math.pow(1 - quality, 1.35) : -120;
    const status: LinkStatus =
      quality <= 0.02
        ? 'lost'
        : quality <= 0.2
          ? 'critical'
          : quality <= 0.45
            ? 'weak'
            : quality <= 0.75
              ? 'fair'
              : 'strong';

    this.state.quality = quality;
    this.state.rssiDbm = rssiDbm;
    this.state.distanceM = distanceM;
    this.state.lineOfSight = lineOfSight;
    this.state.status = status;
  }
}
