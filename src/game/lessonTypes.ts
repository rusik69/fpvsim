import type { FlightMode, LessonId } from '../data/schemas';

export type { LessonId, FlightMode };

/** Structural subset of FlightModel.state used by the pure lesson validator. */
export interface DroneStateLike {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
  angularVelocity: { x: number; y: number; z: number };
  headingRad: number;
}
