import type { AircraftSpec } from '../content/aircraft';
import { clamp, smoothstep } from './math';

export type BatteryWarning = 'ok' | 'low' | 'critical' | 'empty';

export interface BatteryTelemetry {
  voltageV: number;
  cellVoltageV: number;
  currentA: number;
  usedMah: number;
  remainingMah: number;
  soc: number;
  flightTimeSec: number;
  warning: BatteryWarning;
  powerScale: number;
}

export class BatteryModel {
  readonly spec: AircraftSpec;
  state: BatteryTelemetry;

  constructor(spec: AircraftSpec) {
    this.spec = spec;
    this.state = {
      voltageV: spec.batteryCells * 4.2,
      cellVoltageV: 4.2,
      currentA: 0,
      usedMah: 0,
      remainingMah: spec.batteryCapacityMah,
      soc: 1,
      flightTimeSec: 0,
      warning: 'ok',
      powerScale: 1
    };
    this.reset();
  }

  reset(): void {
    const s = this.state;
    s.remainingMah = this.spec.batteryCapacityMah;
    s.usedMah = 0;
    s.soc = 1;
    s.voltageV = this.spec.batteryCells * 4.2;
    s.cellVoltageV = 4.2;
    s.currentA = 0;
    s.flightTimeSec = 0;
    s.warning = 'ok';
    s.powerScale = 1;
  }

  step(dt: number, motors: readonly number[], draining: boolean): void {
    const s = this.state;
    const spec = this.spec;
    const loadFraction =
      ((motors[0] ?? 0) ** 2 +
        (motors[1] ?? 0) ** 2 +
        (motors[2] ?? 0) ** 2 +
        (motors[3] ?? 0) ** 2) /
      4;
    const powerW = draining ? 0.4 + spec.maxPowerW * loadFraction : 0;
    const currentA = draining ? powerW / Math.max(1, s.voltageV) : 0;
    s.currentA = currentA;
    s.usedMah += (currentA * dt) / 3.6;
    s.remainingMah = Math.max(0, spec.batteryCapacityMah - s.usedMah);
    s.soc = s.remainingMah / spec.batteryCapacityMah;
    if (draining) s.flightTimeSec += dt;
    const vocCell = 3.3 + 0.9 * s.soc;
    s.voltageV = Math.max(
      spec.batteryCells * 2.8,
      spec.batteryCells * vocCell - currentA * spec.packResistanceOhm
    );
    s.cellVoltageV = s.voltageV / spec.batteryCells;
    const fade = smoothstep(3.3, 3.5, vocCell);
    const voltageScale = clamp(s.voltageV / (spec.batteryCells * 4.2), 0, 1);
    s.powerScale = voltageScale ** 1.5 * fade;
    if (s.remainingMah <= 0 || s.powerScale <= 0.02) s.warning = 'empty';
    else if (s.soc <= 0.12 || s.cellVoltageV < 3.4) s.warning = 'critical';
    else if (s.soc <= 0.25 || s.cellVoltageV < 3.55) s.warning = 'low';
    else s.warning = 'ok';
  }

  get powerScale(): number {
    return this.state.powerScale;
  }

  get isEmpty(): boolean {
    return this.state.remainingMah <= 0;
  }
}
