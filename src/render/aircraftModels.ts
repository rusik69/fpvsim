import type { AircraftSpec } from '../content/aircraft';
import { MultirotorModel } from './models/MultirotorModel';
import { WingModel } from './models/WingModel';
import type { AircraftVisual } from './models/types';

export type { AircraftVisual };

export function createAircraftVisual(spec: AircraftSpec): AircraftVisual {
  return spec.kind === 'wing' ? new WingModel(spec) : new MultirotorModel(spec);
}
