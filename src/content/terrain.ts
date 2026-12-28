import type { MapId } from '../data/schemas';
import type { MapColliderDef } from './structureKit';
import type { TerrainSampler, TerrainSurface } from '../sim/terrain';
import { PLANE_LAYOUTS } from './planeLayouts';
import { fbm2, ridgedFbm2 } from '../render/textureMath';

export interface NoiseSpec {
  amp: number;
  wavelength: number;
  octaves: number;
}

export interface TerrainDetailSpec {
  amp: number;
  wavelength: number;
  octaves: number;
  ridged: boolean;
  warp: number;
}

export interface TerrainPatchRegion {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  cellSize: number;
  offsetY: number;
}

export interface HillFeature {
  kind: 'hill' | 'basin' | 'plateau' | 'crater' | 'berm';
  x: number;
  z: number;
  rx: number;
  rz: number;
  height: number;
  sharpness?: number;
}

export interface RidgeFeature {
  kind: 'ridge';
  points: [number, number][];
  width: number;
  height: number;
  sharpness?: number;
}

export interface CanyonFeature {
  kind: 'canyon';
  /** Polyline points with floor elevation: [x, z, floorY]. */
  points: [number, number, number][];
  /** Half-width of the canyon corridor in metres. */
  width: number;
  depth: number;
  terrace?: number;
}

export interface DuneFeature {
  kind: 'dune';
  x: number;
  z: number;
  rx: number;
  rz: number;
  height: number;
  wavelength: number;
  angle?: number;
}

export interface MountainFeature {
  kind: 'mountain';
  x: number;
  z: number;
  rx: number;
  rz: number;
  height: number;
  sharpness: number;
  erosion: number;
}

export type TerrainFeature =
  | HillFeature
  | RidgeFeature
  | CanyonFeature
  | DuneFeature
  | MountainFeature;

export interface WaterEllipse {
  kind: 'ellipse';
  x: number;
  z: number;
  rx: number;
  rz: number;
  level: number;
  bedDepth: number;
}

export interface WaterHarbor {
  kind: 'harbor';
  edgeZ: number;
  level: number;
}

export interface WaterPolyline {
  kind: 'polyline';
  /** [x, z, level, width] with width as the full river width. */
  points: [number, number, number, number][];
  bedDepth: number;
}

export type TerrainWater = WaterEllipse | WaterHarbor | WaterPolyline;

export interface RecipePad {
  kind: 'ellipse' | 'rect';
  x?: number;
  z?: number;
  rx?: number;
  rz?: number;
  minX?: number;
  maxX?: number;
  minZ?: number;
  maxZ?: number;
  /** Omit to flatten to the natural height at the pad centre. */
  y?: number;
  blend?: number;
  priority?: number;
}

export interface FarmField {
  polygon: [number, number][];
  surface: TerrainSurface;
}

export interface TerrainSurfaceRules {
  default: TerrainSurface;
  rockSlopeRad?: number;
  rockSurface?: TerrainSurface;
  snowline?: number;
  beachBand?: number;
  farms?: FarmField[];
}

export interface TerrainRecipe {
  base: number;
  macro: NoiseSpec;
  detail?: TerrainDetailSpec;
  detailRegion?: TerrainPatchRegion;
  features: TerrainFeature[];
  pads: RecipePad[];
  waters?: TerrainWater[];
  surface: TerrainSurfaceRules;
}

/** Tags that flatten the ground under their footprint. */
const SOLID_PAD_TAGS: Record<string, true> = {
  warehouse: true,
  'hangar-frame': true,
  'village-house': true,
  'city-building': true,
  'house-wall': true,
  ceiling: true,
  furniture: true,
  roof: true,
  'parking-slab': true,
  'ruin-wall': true,
  'ship-hull': true,
  'ship-bridge': true,
  pyramid: true,
  church: true,
  lighthouse: true,
  windmill: true,
  barn: true,
  'adobe-house': true
};

const AUTO_PAD_MARGIN_M = 8;
const AUTO_PAD_BLEND_M = 20;
const DEFAULT_BLEND_M = 12;

interface CompiledPad {
  ellipse: boolean;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  y: number;
  blend: number;
  priority: number;
  area: number;
}

function planeAirfieldPad(
  layoutId: 'alpine-fjord' | 'canyon-coast' | 'riverlands' | 'granite-ridge'
): RecipePad {
  const af = PLANE_LAYOUTS[layoutId].airfield;
  return {
    kind: 'rect',
    minX: af.x - af.width / 2 - 140,
    maxX: af.x + af.width / 2 + 230,
    minZ: af.z - af.length / 2 - 160,
    maxZ: af.z + af.length / 2 + 160,
    y: af.elevation,
    blend: 260,
    priority: 0
  };
}

function planeVillagePads(
  layoutId: 'alpine-fjord' | 'canyon-coast' | 'riverlands' | 'granite-ridge'
): RecipePad[] {
  return PLANE_LAYOUTS[layoutId].villages.map((v) => ({
    kind: 'ellipse' as const,
    x: v.x,
    z: v.z,
    rx: v.radius + 70,
    rz: v.radius + 70,
    blend: 120,
    priority: 0
  }));
}

const RIVER_FIELDS: FarmField[] = [
  { polygon: [[420, -2300], [1500, -2300], [1500, -900], [420, -900]], surface: 'farm' },
  { polygon: [[1720, -650], [3000, -650], [3000, 520], [1720, 520]], surface: 'farm' },
  { polygon: [[320, 1180], [1680, 1180], [1680, 2380], [320, 2380]], surface: 'farm' },
  { polygon: [[-3360, -2050], [-1980, -2050], [-1980, -520], [-3360, -520]], surface: 'farm' },
  { polygon: [[-1700, -2700], [-260, -2700], [-260, -1500], [-1700, -1500]], surface: 'dirt' },
  { polygon: [[-1560, 1420], [-320, 1420], [-320, 2760], [-1560, 2760]], surface: 'farm' },
  { polygon: [[2260, 1520], [3540, 1520], [3540, 2760], [2260, 2760]], surface: 'dirt' },
  { polygon: [[-3880, 1620], [-2520, 1620], [-2520, 2860], [-3880, 2860]], surface: 'farm' }
];

const RECIPES: Record<MapId, TerrainRecipe | null> = {
  'foundry-yard': {
    base: 0,
    macro: { amp: 0.8, wavelength: 80, octaves: 2 },
    detail: { amp: 0.8, wavelength: 34, octaves: 3, ridged: true, warp: 0.25 },
    features: [
      { kind: 'ridge', points: [[-174, -105], [-174, 0], [-174, 105]], width: 16, height: 13 },
      { kind: 'berm', x: 0, z: -140, rx: 155, rz: 11, height: 7 },
      { kind: 'ridge', points: [[174, -95], [174, 0], [174, 95]], width: 12, height: 6 },
      { kind: 'berm', x: 0, z: 141, rx: 145, rz: 10, height: 5 },
      { kind: 'berm', x: 0, z: 118, rx: 105, rz: 8, height: 3.5 }
    ],
    pads: [
      { kind: 'rect', minX: -60, maxX: 60, minZ: -46, maxZ: 56, y: 0, blend: 16, priority: 0 },
      { kind: 'ellipse', x: 0, z: 0, rx: 5.5, rz: 5.5, y: 0, blend: 8, priority: 0 }
    ],
    surface: { default: 'asphalt', rockSlopeRad: 0.62, rockSurface: 'dirt' }
  },
  'harbor-terminal': {
    base: 0,
    macro: { amp: 0.7, wavelength: 90, octaves: 2 },
    detail: { amp: 0.55, wavelength: 30, octaves: 3, ridged: true, warp: 0.2 },
    features: [
      { kind: 'hill', x: -176, z: 20, rx: 14, rz: 85, height: 11 },
      { kind: 'hill', x: 176, z: 40, rx: 10, rz: 55, height: 8 },
      { kind: 'berm', x: 0, z: 137, rx: 150, rz: 10, height: 6 },
      { kind: 'berm', x: 0, z: 120, rx: 130, rz: 7, height: 3 }
    ],
    pads: [
      { kind: 'rect', minX: -130, maxX: 130, minZ: -55, maxZ: -20, y: 0, blend: 10, priority: 0 },
      { kind: 'rect', minX: -58, maxX: 58, minZ: -55, maxZ: 48, y: 0, blend: 16, priority: 0 }
    ],
    waters: [{ kind: 'harbor', edgeZ: -55, level: -0.34 }],
    surface: { default: 'urban', rockSlopeRad: 0.62, rockSurface: 'rock' }
  },
  'metro-plaza': {
    base: 0,
    macro: { amp: 0.6, wavelength: 80, octaves: 2 },
    detail: { amp: 0.65, wavelength: 36, octaves: 3, ridged: false, warp: 0.2 },
    features: [
      { kind: 'hill', x: -164, z: 0, rx: 14, rz: 110, height: 5 },
      { kind: 'hill', x: 164, z: 0, rx: 14, rz: 110, height: 5 },
      { kind: 'berm', x: 0, z: -128, rx: 130, rz: 11, height: 5 },
      { kind: 'berm', x: 0, z: 130, rx: 130, rz: 11, height: 6 },
      { kind: 'basin', x: 0, z: 95, rx: 75, rz: 15, height: -1.8 }
    ],
    pads: [{ kind: 'ellipse', x: 0, z: 0, rx: 65, rz: 55, y: 0, blend: 12, priority: 0 }],
    surface: { default: 'urban', rockSlopeRad: 0.62, rockSurface: 'rock' }
  },
  'cedar-park': {
    base: 0,
    macro: { amp: 1.4, wavelength: 80, octaves: 2 },
    detail: { amp: 1.1, wavelength: 28, octaves: 4, ridged: true, warp: 0.3 },
    features: [
      { kind: 'hill', x: -135, z: -25, rx: 32, rz: 55, height: 9 },
      { kind: 'hill', x: 110, z: -85, rx: 40, rz: 32, height: 8 },
      { kind: 'hill', x: 35, z: 108, rx: 55, rz: 24, height: 8 },
      { kind: 'hill', x: -120, z: 90, rx: 34, rz: 28, height: 7 },
      { kind: 'basin', x: -40, z: -55, rx: 16, rz: 12, height: -2.5 },
      { kind: 'hill', x: 60, z: 85, rx: 40, rz: 22, height: 6 }
    ],
    pads: [
      { kind: 'ellipse', x: -58, z: 25, rx: 9, rz: 9, blend: 8, priority: 0 },
      { kind: 'ellipse', x: 0, z: 0, rx: 5.5, rz: 5.5, blend: 8, priority: 0 }
    ],
    waters: [{ kind: 'ellipse', x: -40, z: -55, rx: 16, rz: 12, level: -0.05, bedDepth: 2.5 }],
    surface: { default: 'grass', rockSlopeRad: 0.5585, rockSurface: 'rock' }
  },
  'freight-depot': {
    base: 0,
    macro: { amp: 0.7, wavelength: 85, octaves: 2 },
    detail: { amp: 0.65, wavelength: 38, octaves: 3, ridged: true, warp: 0.22 },
    features: [
      { kind: 'ridge', points: [[-172, -100], [-172, 0], [-172, 100]], width: 13, height: 7 },
      { kind: 'ridge', points: [[172, -100], [172, 0], [172, 100]], width: 13, height: 6 },
      { kind: 'berm', x: 0, z: 136, rx: 130, rz: 10, height: 5 },
      { kind: 'berm', x: -60, z: -135, rx: 35, rz: 9, height: 4 },
      { kind: 'berm', x: 120, z: -115, rx: 45, rz: 10, height: 4 }
    ],
    pads: [{ kind: 'ellipse', x: 0, z: 0, rx: 5.5, rz: 5.5, blend: 8, priority: 0 }],
    surface: { default: 'asphalt', rockSlopeRad: 0.62, rockSurface: 'dirt' }
  },
  'parking-deck': {
    base: 0,
    macro: { amp: 0.6, wavelength: 80, octaves: 2 },
    detail: { amp: 0.5, wavelength: 34, octaves: 3, ridged: false, warp: 0.18 },
    features: [
      { kind: 'hill', x: -137, z: 15, rx: 12, rz: 80, height: 6 },
      { kind: 'hill', x: 137, z: -25, rx: 10, rz: 65, height: 5 },
      { kind: 'berm', x: 0, z: 113, rx: 100, rz: 9, height: 5 },
      { kind: 'berm', x: 0, z: -112, rx: 95, rz: 8, height: 3.5 }
    ],
    pads: [{ kind: 'ellipse', x: 0, z: 0, rx: 5.5, rz: 5.5, blend: 8, priority: 0 }],
    surface: { default: 'asphalt', rockSlopeRad: 0.62, rockSurface: 'dirt' }
  },
  'ruin-works': {
    base: 0,
    macro: { amp: 1.2, wavelength: 80, octaves: 2 },
    detail: { amp: 0.95, wavelength: 30, octaves: 4, ridged: true, warp: 0.32 },
    features: [
      { kind: 'hill', x: 118, z: -98, rx: 36, rz: 32, height: 9 },
      { kind: 'hill', x: -130, z: 88, rx: 36, rz: 30, height: 9 },
      { kind: 'hill', x: -140, z: -70, rx: 28, rz: 32, height: 6 },
      { kind: 'crater', x: -30, z: -12, rx: 13, rz: 10, height: -2.4, sharpness: 0.8 },
      { kind: 'crater', x: 25, z: 25, rx: 12, rz: 10, height: -2.0, sharpness: 0.8 },
      { kind: 'hill', x: 60, z: -135, rx: 45, rz: 20, height: 5 }
    ],
    pads: [{ kind: 'ellipse', x: 0, z: 0, rx: 5.5, rz: 5.5, blend: 8, priority: 0 }],
    surface: { default: 'dirt', rockSlopeRad: 0.6, rockSurface: 'rock' }
  },
  'alpine-valley': {
    base: 3,
    macro: { amp: 3, wavelength: 140, octaves: 3 },
    detail: { amp: 2.8, wavelength: 110, octaves: 4, ridged: true, warp: 0.35 },
    features: [
      { kind: 'hill', x: -670, z: 0, rx: 140, rz: 560, height: 34 },
      { kind: 'hill', x: -100, z: -535, rx: 420, rz: 80, height: 30 },
      { kind: 'hill', x: 670, z: -100, rx: 130, rz: 360, height: 24 },
      { kind: 'basin', x: -260, z: 150, rx: 120, rz: 75, height: -4.5 },
      {
        kind: 'mountain',
        x: -520,
        z: -420,
        rx: 150,
        rz: 180,
        height: 85,
        sharpness: 1.7,
        erosion: 0.35
      },
      {
        kind: 'mountain',
        x: 560,
        z: 340,
        rx: 140,
        rz: 160,
        height: 70,
        sharpness: 1.6,
        erosion: 0.3
      }
    ],
    pads: [{ kind: 'rect', minX: -60, maxX: 60, minZ: -200, maxZ: 60, y: 3, blend: 20, priority: 0 }],
    waters: [{ kind: 'ellipse', x: -260, z: 150, rx: 120, rz: 75, level: 2, bedDepth: 4.5 }],
    surface: { default: 'grass', rockSlopeRad: 0.5585, rockSurface: 'rock' }
  },
  'desert-mesa': {
    base: 2,
    macro: { amp: 2.5, wavelength: 150, octaves: 3 },
    detail: { amp: 2.2, wavelength: 90, octaves: 4, ridged: true, warp: 0.3 },
    features: [
      { kind: 'hill', x: -660, z: 100, rx: 150, rz: 360, height: 18 },
      { kind: 'hill', x: 660, z: -50, rx: 130, rz: 420, height: 20 },
      { kind: 'berm', x: 0, z: 535, rx: 560, rz: 70, height: 14 },
      {
        kind: 'mountain',
        x: -520,
        z: -420,
        rx: 120,
        rz: 150,
        height: 65,
        sharpness: 1.8,
        erosion: 0.5
      },
      {
        kind: 'mountain',
        x: 560,
        z: 360,
        rx: 130,
        rz: 140,
        height: 70,
        sharpness: 1.8,
        erosion: 0.5
      }
    ],
    pads: [{ kind: 'rect', minX: -45, maxX: 45, minZ: -290, maxZ: 20, y: 2, blend: 16, priority: 0 }],
    surface: { default: 'sand', rockSlopeRad: 0.47, rockSurface: 'red-rock' }
  },
  'suburb-village': {
    base: 2,
    macro: { amp: 1.8, wavelength: 100, octaves: 2 },
    detail: { amp: 1.2, wavelength: 65, octaves: 4, ridged: true, warp: 0.28 },
    features: [
      { kind: 'hill', x: -350, z: -255, rx: 70, rz: 65, height: 11 },
      { kind: 'hill', x: 350, z: -255, rx: 70, rz: 65, height: 10 },
      { kind: 'hill', x: -350, z: 255, rx: 70, rz: 65, height: 12 },
      { kind: 'hill', x: 350, z: 255, rx: 70, rz: 65, height: 10 },
      { kind: 'basin', x: -160, z: -140, rx: 42, rz: 28, height: -2.8 },
      { kind: 'hill', x: 0, z: 265, rx: 180, rz: 30, height: 8 }
    ],
    pads: [{ kind: 'ellipse', x: 0, z: 0, rx: 6, rz: 6, blend: 8, priority: 0 }],
    waters: [{ kind: 'ellipse', x: -160, z: -140, rx: 42, rz: 28, level: 1, bedDepth: 2.8 }],
    surface: { default: 'grass', rockSlopeRad: 0.5585, rockSurface: 'dirt' }
  },
  'tiny-house': null,
  'tiny-flat': null,
  'alpine-fjord': {
    base: 24,
    macro: { amp: 16, wavelength: 1200, octaves: 3 },
    detail: { amp: 45, wavelength: 650, octaves: 5, ridged: true, warp: 0.4 },
    features: [
      { kind: 'hill', x: -3600, z: 0, rx: 1050, rz: 4600, height: 620 },
      { kind: 'hill', x: 2900, z: 0, rx: 1200, rz: 4400, height: 440 },
      { kind: 'hill', x: -300, z: -4300, rx: 3400, rz: 850, height: 400 },
      { kind: 'hill', x: 200, z: 4200, rx: 3400, rz: 800, height: 300 },
      { kind: 'hill', x: -2300, z: -1600, rx: 600, rz: 700, height: 760 },
      { kind: 'hill', x: 2100, z: -800, rx: 700, rz: 900, height: 500 },
      {
        kind: 'mountain',
        x: -2600,
        z: -800,
        rx: 650,
        rz: 1600,
        height: 620,
        sharpness: 1.65,
        erosion: 0.4
      },
      {
        kind: 'mountain',
        x: 2400,
        z: 1200,
        rx: 750,
        rz: 1800,
        height: 520,
        sharpness: 1.7,
        erosion: 0.35
      },
      {
        kind: 'mountain',
        x: 0,
        z: -3800,
        rx: 1800,
        rz: 650,
        height: 680,
        sharpness: 1.55,
        erosion: 0.3
      }
    ],
    pads: [
      planeAirfieldPad('alpine-fjord'),
      ...planeVillagePads('alpine-fjord')
    ],
    waters: [
      {
        kind: 'polyline',
        points: [
          [-1050, -5000, 0, 520],
          [-1400, -3000, 0, 640],
          [-1100, -1200, 0, 560],
          [-1450, 600, 0, 700],
          [-1000, 2200, 0, 600],
          [-1300, 3600, 0, 720],
          [-1050, 5000, 0, 760]
        ],
        bedDepth: 12
      }
    ],
    surface: { default: 'grass', rockSlopeRad: 0.52, rockSurface: 'rock', snowline: 420, beachBand: 50 }
  },
  'canyon-coast': {
    base: 46,
    macro: { amp: 9, wavelength: 1100, octaves: 3 },
    detail: { amp: 26, wavelength: 600, octaves: 5, ridged: true, warp: 0.35 },
    features: [
      { kind: 'hill', x: -3300, z: 0, rx: 650, rz: 3200, height: 190 },
      { kind: 'hill', x: 3400, z: -200, rx: 650, rz: 3600, height: 220 },
      { kind: 'hill', x: 0, z: -4300, rx: 3400, rz: 650, height: 160 },
      {
        kind: 'canyon',
        points: [
          [-1150, -5000, 20],
          [-1080, -3000, 18],
          [-1180, -900, 20],
          [-980, 900, 18],
          [-1100, 2800, 20],
          [-900, 5000, 16]
        ],
        width: 180,
        depth: 5
      },
      {
        kind: 'mountain',
        x: -3000,
        z: 0,
        rx: 600,
        rz: 2600,
        height: 260,
        sharpness: 1.6,
        erosion: 0.45
      },
      {
        kind: 'mountain',
        x: 3600,
        z: -1000,
        rx: 500,
        rz: 1800,
        height: 240,
        sharpness: 1.6,
        erosion: 0.4
      }
    ],
    pads: [
      planeAirfieldPad('canyon-coast'),
      ...planeVillagePads('canyon-coast')
    ],
    waters: [{ kind: 'ellipse', x: 0, z: 3700, rx: 6400, rz: 1900, level: 0, bedDepth: 90 }],
    surface: { default: 'sand', rockSlopeRad: 0.43, rockSurface: 'red-rock', beachBand: 130 }
  },
  riverlands: {
    base: 20,
    macro: { amp: 5.5, wavelength: 1300, octaves: 2 },
    detail: { amp: 16, wavelength: 520, octaves: 4, ridged: false, warp: 0.3 },
    features: [
      { kind: 'hill', x: -3500, z: 0, rx: 600, rz: 2600, height: 65 },
      { kind: 'hill', x: 3500, z: 0, rx: 600, rz: 2600, height: 60 },
      { kind: 'hill', x: 0, z: -4400, rx: 3000, rz: 500, height: 45 },
      { kind: 'hill', x: 2800, z: 3200, rx: 700, rz: 400, height: 38 }
    ],
    pads: [
      planeAirfieldPad('riverlands'),
      ...planeVillagePads('riverlands')
    ],
    waters: [
      {
        kind: 'polyline',
        points: [
          [-1350, -5000, 12, 220],
          [-900, -3200, 12, 260],
          [-1480, -1300, 12, 200],
          [-920, 500, 12, 260],
          [-1500, 2300, 12, 220],
          [-900, 3600, 12, 280],
          [-1250, 5000, 12, 240]
        ],
        bedDepth: 7
      }
    ],
    surface: {
      default: 'grass',
      rockSlopeRad: 0.6,
      rockSurface: 'dirt',
      beachBand: 28,
      farms: RIVER_FIELDS
    }
  },
  'granite-ridge': {
    base: 360,
    macro: { amp: 110, wavelength: 2400, octaves: 4 },
    detail: { amp: 55, wavelength: 520, octaves: 5, ridged: true, warp: 0.42 },
    detailRegion: { minX: -1800, maxX: 2000, minZ: -2800, maxZ: 600, cellSize: 18, offsetY: 0.18 },
    features: [
      {
        kind: 'mountain',
        x: 250,
        z: -950,
        rx: 1900,
        rz: 1750,
        height: 1750,
        sharpness: 1.65,
        erosion: 0.4
      },
      {
        kind: 'mountain',
        x: -1500,
        z: -350,
        rx: 1150,
        rz: 1300,
        height: 1250,
        sharpness: 1.75,
        erosion: 0.42
      },
      {
        kind: 'mountain',
        x: 1750,
        z: -1650,
        rx: 1250,
        rz: 1550,
        height: 1350,
        sharpness: 1.62,
        erosion: 0.38
      },
      {
        kind: 'mountain',
        x: -250,
        z: -2650,
        rx: 1400,
        rz: 950,
        height: 950,
        sharpness: 1.7,
        erosion: 0.35
      },
      {
        kind: 'mountain',
        x: 2600,
        z: 900,
        rx: 900,
        rz: 1100,
        height: 820,
        sharpness: 1.65,
        erosion: 0.35
      },
      { kind: 'basin', x: -420, z: 520, rx: 300, rz: 210, height: -70 }
    ],
    pads: [planeAirfieldPad('granite-ridge'), ...planeVillagePads('granite-ridge')],
    waters: [{ kind: 'ellipse', x: -420, z: 520, rx: 260, rz: 180, level: 360, bedDepth: 18 }],
    surface: {
      default: 'grass',
      rockSlopeRad: 0.52,
      rockSurface: 'rock',
      snowline: 900,
      beachBand: 20
    }
  }
};

export const TERRAIN_RECIPES = RECIPES;

// ---------------------------------------------------------------------------
// Deterministic noise
// ---------------------------------------------------------------------------

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function terrainSeed(mapId: MapId): number {
  return hashString(mapId);
}

export function mountainFeatureHeight(
  feature: MountainFeature,
  x: number,
  z: number,
  seed: number,
  featureIndex: number
): number {
  const dx = (x - feature.x) / feature.rx;
  const dz = (z - feature.z) / feature.rz;
  const d = Math.hypot(dx, dz);
  if (d >= 1) return 0;
  const profile = Math.pow(1 - d, feature.sharpness);
  const ridge =
    ridgedFbm2(
      x / (feature.rx * 0.22),
      z / (feature.rz * 0.22),
      seed + featureIndex * 101,
      3
    ) *
      2 -
    1;
  return Math.max(0, feature.height * profile * (1 + feature.erosion * ridge));
}

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const n00 = hash2(ix, iz, seed);
  const n10 = hash2(ix + 1, iz, seed);
  const n01 = hash2(ix, iz + 1, seed);
  const n11 = hash2(ix + 1, iz + 1, seed);
  const a = n00 + (n10 - n00) * u;
  const b = n01 + (n11 - n01) * u;
  return a + (b - a) * v;
}

function macroNoise(x: number, z: number, spec: NoiseSpec, seed: number): number {
  let sum = 0;
  let amp = spec.amp;
  let freq = 1 / spec.wavelength;
  for (let o = 0; o < spec.octaves; o++) {
    sum += (valueNoise(x * freq, z * freq, seed + o * 1013) * 2 - 1) * amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum;
}

function smoothFalloff(t: number): number {
  if (t <= 0) return 1;
  if (t >= 1) return 0;
  return t * t * (3 - 2 * t);
}

function segmentDistanceSq(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = 0;
  if (len2 > 1e-12) {
    t = ((px - ax) * dx + (pz - az) * dz) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const qx = ax + dx * t - px;
  const qz = az + dz * t - pz;
  return qx * qx + qz * qz;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function pointInPolygon(x: number, z: number, polygon: [number, number][]): boolean {
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = polygon[i][0];
    const zi = polygon[i][1];
    const xj = polygon[j][0];
    const zj = polygon[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// ---------------------------------------------------------------------------
// Sampler construction
// ---------------------------------------------------------------------------

function ellipsePadArea(rx: number, rz: number): number {
  return Math.PI * rx * rz;
}

function buildSampler(mapId: MapId, recipe: TerrainRecipe, colliders: readonly MapColliderDef[]): TerrainSampler {
  const seed = hashString(mapId);
  const features = recipe.features;
  const waters = recipe.waters ?? [];
  const surfaceRules = recipe.surface;
  const rockSlopeRad = surfaceRules.rockSlopeRad ?? 0.5585;
  const rockSurface = surfaceRules.rockSurface ?? 'rock';
  const slopeEps = 0.5;

  const rawElevation = (x: number, z: number): number => {
    let h = recipe.base + macroNoise(x, z, recipe.macro, seed);
    const detail = recipe.detail;
    if (detail && detail.amp !== 0) {
      const warpAmp = detail.warp * detail.wavelength * 0.2;
      let wx = x;
      let wz = z;
      if (warpAmp !== 0) {
        const wl = detail.wavelength * 2;
        wx += (fbm2(x / wl, z / wl, seed + 7001, 2) * 2 - 1) * warpAmp;
        wz += (fbm2(x / wl + 3.7, z / wl - 1.9, seed + 7002, 2) * 2 - 1) * warpAmp;
      }
      const nx = wx / detail.wavelength;
      const nz = wz / detail.wavelength;
      const n = detail.ridged
        ? ridgedFbm2(nx, nz, seed + 7013, detail.octaves)
        : fbm2(nx, nz, seed + 7013, detail.octaves);
      h += (n * 2 - 1) * detail.amp;
    }
    for (let i = 0; i < features.length; i++) {
      const f = features[i];
      if (f.kind === 'hill' || f.kind === 'basin' || f.kind === 'plateau' || f.kind === 'crater' || f.kind === 'berm') {
        const dx = (x - f.x) / f.rx;
        const dz = (z - f.z) / f.rz;
        const r2 = dx * dx + dz * dz;
        if (r2 >= 1) continue;
        const sharpness = f.sharpness ?? 1;
        const t = sharpness === 1 ? r2 : Math.pow(r2, 1 / sharpness);
        h += f.height * smoothFalloff(t);
      } else if (f.kind === 'ridge') {
        let best = Infinity;
        const pts = f.points;
        for (let p = 0; p < pts.length - 1; p++) {
          const d = segmentDistanceSq(x, z, pts[p][0], pts[p][1], pts[p + 1][0], pts[p + 1][1]);
          if (d < best) best = d;
        }
        const dist = Math.sqrt(best);
        if (dist < f.width) {
          const t = dist / f.width;
          const sharpness = f.sharpness ?? 1;
          h += f.height * smoothFalloff(sharpness === 1 ? t : Math.pow(t, sharpness));
        }
      } else if (f.kind === 'canyon') {
        let best = Infinity;
        let floor = f.points[0][2];
        const pts = f.points;
        for (let p = 0; p < pts.length - 1; p++) {
          const ax = pts[p][0];
          const az = pts[p][1];
          const bx = pts[p + 1][0];
          const bz = pts[p + 1][1];
          const dx = bx - ax;
          const dz = bz - az;
          const len2 = dx * dx + dz * dz;
          let t = 0;
          if (len2 > 1e-12) {
            t = ((x - ax) * dx + (z - az) * dz) / len2;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const qx = ax + dx * t - x;
          const qz = az + dz * t - z;
          const d2 = qx * qx + qz * qz;
          if (d2 < best) {
            best = d2;
            floor = pts[p][2] + (pts[p + 1][2] - pts[p][2]) * t;
          }
        }
        const dist = Math.sqrt(best);
        if (dist < f.width) {
          const t = dist / f.width;
          // Flat floor through the centre, steep stepped walls rising to the rim.
          const wall = t < 0.55 ? 0 : t * t * (3 - 2 * t);
          if (h > floor) h = floor + (h - floor) * wall;
        }
      } else if (f.kind === 'dune') {
        const dx = (x - f.x) / f.rx;
        const dz = (z - f.z) / f.rz;
        const r2 = dx * dx + dz * dz;
        if (r2 >= 1) continue;
        const angle = f.angle ?? 0;
        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        const along = (x - f.x) * ca + (z - f.z) * sa;
        const wave = 0.5 + 0.5 * Math.sin((along / f.wavelength) * Math.PI * 2);
        h += f.height * smoothFalloff(r2) * wave;
      } else if (f.kind === 'mountain') {
        h += mountainFeatureHeight(f, x, z, seed, i);
      }
    }
    return h;
  };

  const carveWater = (h: number, x: number, z: number): number => {
    for (let i = 0; i < waters.length; i++) {
      const w = waters[i];
      if (w.kind === 'ellipse') {
        const dx = (x - w.x) / w.rx;
        const dz = (z - w.z) / w.rz;
        const d2 = dx * dx + dz * dz;
        if (d2 < 1) {
          const bed = w.level - w.bedDepth * (1 - d2);
          if (h > bed) h = bed;
        }
      } else if (w.kind === 'harbor') {
        // Harbour solid reference stays at 0 so ship colliders keep authored offsets.
        if (z < w.edgeZ) h = 0;
      } else {
        const pts = w.points;
        for (let p = 0; p < pts.length - 1; p++) {
          const ax = pts[p][0];
          const az = pts[p][1];
          const bx = pts[p + 1][0];
          const bz = pts[p + 1][1];
          const dx = bx - ax;
          const dz = bz - az;
          const len2 = dx * dx + dz * dz;
          let t = 0;
          if (len2 > 1e-12) {
            t = ((x - ax) * dx + (z - az) * dz) / len2;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const qx = ax + dx * t - x;
          const qz = az + dz * t - z;
          const dist = Math.hypot(qx, qz);
          const width = pts[p][3] + (pts[p + 1][3] - pts[p][3]) * t;
          const half = width * 0.5;
          if (dist < half) {
            const level = pts[p][2] + (pts[p + 1][2] - pts[p][2]) * t;
            const k = dist / half;
            const bed = level - w.bedDepth * (1 - k * k);
            if (h > bed) h = bed;
            break;
          }
        }
      }
    }
    return h;
  };

  // Pads are compiled from explicit recipe pads and solid collider footprints.
  const pads: CompiledPad[] = [];
  for (const raw of recipe.pads) {
    let cx = raw.x ?? 0;
    let cz = raw.z ?? 0;
    let rx = raw.rx ?? 1;
    let rz = raw.rz ?? 1;
    let area: number;
    if (raw.kind === 'rect') {
      cx = ((raw.minX ?? 0) + (raw.maxX ?? 0)) / 2;
      cz = ((raw.minZ ?? 0) + (raw.maxZ ?? 0)) / 2;
      rx = Math.abs((raw.maxX ?? 0) - (raw.minX ?? 0)) / 2;
      rz = Math.abs((raw.maxZ ?? 0) - (raw.minZ ?? 0)) / 2;
      area = 4 * rx * rz;
    } else {
      area = ellipsePadArea(rx, rz);
    }
    const y = raw.y !== undefined ? raw.y : carveWater(rawElevation(cx, cz), cx, cz);
    pads.push({
      ellipse: raw.kind === 'ellipse',
      cx,
      cz,
      rx,
      rz,
      y,
      blend: raw.blend ?? DEFAULT_BLEND_M,
      priority: raw.priority ?? 0,
      area
    });
  }
  for (const col of colliders) {
    if (!SOLID_PAD_TAGS[col.tag]) continue;
    let radius: number;
    if (col.kind === 'box') {
      radius = Math.hypot(col.width / 2, col.depth / 2) + AUTO_PAD_MARGIN_M;
    } else {
      radius = col.radius + AUTO_PAD_MARGIN_M;
    }
    const y = carveWater(rawElevation(col.x, col.z), col.x, col.z);
    pads.push({
      ellipse: true,
      cx: col.x,
      cz: col.z,
      rx: radius,
      rz: radius,
      y,
      blend: AUTO_PAD_BLEND_M,
      priority: 1,
      area: Math.PI * radius * radius
    });
  }
  pads.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return b.area - a.area;
  });

  const applyPads = (h: number, x: number, z: number): number => {
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (p.ellipse) {
        const nx = (x - p.cx) / p.rx;
        const nz = (z - p.cz) / p.rz;
        const d = Math.sqrt(nx * nx + nz * nz);
        if (d <= 1) return p.y;
        const outer = 1 + p.blend / Math.max(p.rx, p.rz);
        if (d < outer) {
          const k = (d - 1) / (outer - 1);
          return p.y + (h - p.y) * smoothFalloff(k);
        }
      } else {
        const dx = Math.max(0, Math.abs(x - p.cx) - p.rx);
        const dz = Math.max(0, Math.abs(z - p.cz) - p.rz);
        if (dx === 0 && dz === 0) return p.y;
        const dist = Math.hypot(dx, dz);
        if (dist < p.blend) {
          const k = dist / p.blend;
          return p.y + (h - p.y) * smoothFalloff(k);
        }
      }
    }
    return h;
  };

  const heightAt = (x: number, z: number): number => {
    const h = carveWater(rawElevation(x, z), x, z);
    return applyPads(h, x, z);
  };

  const waterAt = (x: number, z: number): number | null => {
    for (let i = 0; i < waters.length; i++) {
      const w = waters[i];
      if (w.kind === 'ellipse') {
        const dx = (x - w.x) / w.rx;
        const dz = (z - w.z) / w.rz;
        if (dx * dx + dz * dz <= 1) return w.level;
      } else if (w.kind === 'harbor') {
        if (z < w.edgeZ - 0.25) return w.level;
      } else {
        const pts = w.points;
        for (let p = 0; p < pts.length - 1; p++) {
          const ax = pts[p][0];
          const az = pts[p][1];
          const bx = pts[p + 1][0];
          const bz = pts[p + 1][1];
          const dx = bx - ax;
          const dz = bz - az;
          const len2 = dx * dx + dz * dz;
          let t = 0;
          if (len2 > 1e-12) {
            t = ((x - ax) * dx + (z - az) * dz) / len2;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const qx = ax + dx * t - x;
          const qz = az + dz * t - z;
          const dist = Math.hypot(qx, qz);
          const width = pts[p][3] + (pts[p + 1][3] - pts[p][3]) * t;
          if (dist <= width * 0.5) {
            return pts[p][2] + (pts[p + 1][2] - pts[p][2]) * t;
          }
        }
      }
    }
    return null;
  };

  const groundAt = (x: number, z: number): number => {
    const w = waterAt(x, z);
    return w !== null ? w : heightAt(x, z);
  };

  const slopeRadAt = (x: number, z: number): number => {
    const dx = (heightAt(x + slopeEps, z) - heightAt(x - slopeEps, z)) / (2 * slopeEps);
    const dz = (heightAt(x, z + slopeEps) - heightAt(x, z - slopeEps)) / (2 * slopeEps);
    const slope = Math.atan(Math.hypot(dx, dz));
    return slope < 0 ? 0 : slope > Math.PI / 2 ? Math.PI / 2 : slope;
  };

  const inBeachBand = (x: number, z: number, band: number, h: number): boolean => {
    const elevationOk = (level: number): boolean => h >= level && h - level <= band;
    for (let i = 0; i < waters.length; i++) {
      const w = waters[i];
      if (w.kind === 'ellipse') {
        const dx = (x - w.x) / w.rx;
        const dz = (z - w.z) / w.rz;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d > 1) {
          const dist = (d - 1) * Math.min(w.rx, w.rz);
          if (dist <= band && elevationOk(w.level)) return true;
        }
      } else if (w.kind === 'polyline') {
        const pts = w.points;
        for (let p = 0; p < pts.length - 1; p++) {
          const ax = pts[p][0];
          const az = pts[p][1];
          const bx = pts[p + 1][0];
          const bz = pts[p + 1][1];
          const dx = bx - ax;
          const dz = bz - az;
          const len2 = dx * dx + dz * dz;
          let t = 0;
          if (len2 > 1e-12) {
            t = ((x - ax) * dx + (z - az) * dz) / len2;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
          }
          const qx = ax + dx * t - x;
          const qz = az + dz * t - z;
          const dist = Math.hypot(qx, qz);
          const width = pts[p][3] + (pts[p + 1][3] - pts[p][3]) * t;
          const half = width * 0.5;
          const level = pts[p][2] + (pts[p + 1][2] - pts[p][2]) * t;
          if (dist > half && dist <= half + band && elevationOk(level)) return true;
        }
      } else if (w.edgeZ < 0 && z >= w.edgeZ && z <= w.edgeZ + band) {
        if (elevationOk(w.level)) return true;
      }
    }
    return false;
  };

  const surfaceAt = (x: number, z: number): TerrainSurface => {
    if (waterAt(x, z) !== null) return 'water';
    const h = heightAt(x, z);
    const slope = slopeRadAt(x, z);
    if (surfaceRules.snowline !== undefined && h >= surfaceRules.snowline && slope <= 0.58) {
      return 'snow';
    }
    if (surfaceRules.farms) {
      for (let i = 0; i < surfaceRules.farms.length; i++) {
        const farm = surfaceRules.farms[i];
        if (pointInPolygon(x, z, farm.polygon)) return farm.surface;
      }
    }
    if (
      surfaceRules.beachBand !== undefined &&
      inBeachBand(x, z, surfaceRules.beachBand, h)
    ) {
      return 'sand';
    }
    if (slope >= rockSlopeRad) return rockSurface;
    return surfaceRules.default;
  };

  return { heightAt, waterAt, groundAt, slopeRadAt, surfaceAt };
}

const samplerCache = new Map<MapId, TerrainSampler | null>();

export function createTerrain(
  mapId: MapId,
  solidColliders: readonly MapColliderDef[]
): TerrainSampler | null {
  const recipe = TERRAIN_RECIPES[mapId];
  const sampler = recipe ? buildSampler(mapId, recipe, solidColliders) : null;
  samplerCache.set(mapId, sampler);
  return sampler;
}

export function groundHeightAt(mapId: MapId, x: number, z: number): number {
  const sampler = samplerCache.get(mapId);
  return sampler ? sampler.heightAt(x, z) : 0;
}

export function liftColliders<T extends MapColliderDef>(
  colliders: readonly T[],
  terrain: TerrainSampler | null
): T[] {
  if (!terrain) return colliders.slice();
  const out: T[] = [];
  for (const col of colliders) {
    out.push({ ...col, y: col.y + terrain.heightAt(col.x, col.z) });
  }
  return out;
}
