import { DEFAULT_AIRCRAFT_ID } from '../content/aircraft';
import type { AircraftSpec } from '../content/aircraft';
import type { RunKind } from './Run';

export interface AircraftSwapContext {
  kind: RunKind;
  gates: readonly { scale?: number }[];
  indoor?: boolean;
  planeOnly?: boolean;
}

export function wingRaceAllowed(gates: readonly { scale?: number }[]): boolean {
  return gates.every((gate) => (gate.scale ?? 1) >= 4);
}

/** Returns a user-facing rejection reason, or null when the aircraft may be used. */
export function aircraftSwapRejection(
  spec: AircraftSpec,
  context: AircraftSwapContext
): string | null {
  if (context.kind === 'school') {
    return spec.kind === 'multirotor' && spec.id === DEFAULT_AIRCRAFT_ID
      ? null
      : 'Flight School uses the default multirotor';
  }
  if (context.planeOnly) {
    return spec.kind === 'wing' ? null : 'Long-range maps are for fixed-wing aircraft';
  }
  if (spec.kind === 'wing') {
    if (context.indoor) return 'Indoor maps are for multirotors';
    if (
      (context.kind === 'race' || context.kind === 'test') &&
      !wingRaceAllowed(context.gates)
    ) {
      return 'Wings need large-gate courses';
    }
  }
  return null;
}
