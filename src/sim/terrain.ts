export type TerrainSurface =
  | 'grass'
  | 'forest'
  | 'rock'
  | 'snow'
  | 'sand'
  | 'red-rock'
  | 'canyon'
  | 'farm'
  | 'asphalt'
  | 'urban'
  | 'dirt'
  | 'water'
  | 'indoor';

export interface TerrainSampler {
  /** Solid terrain elevation (may be below a water surface). */
  heightAt(x: number, z: number): number;
  /** Water surface elevation when the point lies over water, otherwise null. */
  waterAt(x: number, z: number): number | null;
  /** Effective flight contact surface: waterAt ?? heightAt. */
  groundAt(x: number, z: number): number;
  /** atan(|grad h|) in radians, clamped to [0, PI/2]. */
  slopeRadAt(x: number, z: number): number;
  /** Visual / biome surface classification. */
  surfaceAt(x: number, z: number): TerrainSurface;
}
