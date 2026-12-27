import type { GateObject } from '../data/schemas';
import { GATE_CENTER_OFFSET_Y } from '../data/constants';

export interface GateFrameBox {
  lx: number;
  ly: number;
  lz: number;
  hx: number;
  hy: number;
  hz: number;
}

export function gateScale(gate: Pick<GateObject, 'scale'> | { scale?: number }): number {
  return gate.scale ?? 1;
}

export function gateApertureCenterY(gate: Pick<GateObject, 'y' | 'scale'> | { y: number; scale?: number }): number {
  return gate.y + GATE_CENTER_OFFSET_Y * gateScale(gate);
}

/**
 * Local gate frame boxes relative to the gate origin (gate.x, gate.y, gate.z).
 * +X is gate right, +Y is up, +Z is gate depth. Posts span 0..2.2s height,
 * caps sit centred at local y 0.05s and 2.15s around the 2.0s–tall aperture.
 */
export function gateFrameBoxes(gate: { scale?: number }): GateFrameBox[] {
  const s = gateScale(gate);
  const centerY = GATE_CENTER_OFFSET_Y * s;
  const boxes: GateFrameBox[] = [];
  for (const sign of [-1, 1]) {
    boxes.push({
      lx: 1.25 * s * sign,
      ly: centerY,
      lz: 0,
      hx: 0.05 * s,
      hy: 1.1 * s,
      hz: 0.15 * s
    });
  }
  for (const dy of [-1.05, 1.05]) {
    boxes.push({
      lx: 0,
      ly: centerY + dy * s,
      lz: 0,
      hx: 1.2 * s,
      hy: 0.05 * s,
      hz: 0.15 * s
    });
  }
  return boxes;
}
