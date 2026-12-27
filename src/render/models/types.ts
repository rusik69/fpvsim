import type * as THREE from 'three';

export interface AircraftVisual {
  readonly group: THREE.Group;
  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void;
  spin(dt: number, motors: readonly number[]): void;
  dispose(): void;
}
