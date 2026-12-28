import type { MapId } from '../data/schemas';

export type PlaneMapId = 'alpine-fjord' | 'canyon-coast' | 'riverlands' | 'granite-ridge';
export type VillageStyle = 'alpine' | 'adobe' | 'farm';
export type PlaneLandmarkKind = 'turbine' | 'mast';

export interface PlaneAirfield {
  x: number;
  z: number;
  yaw: number;
  length: number;
  width: number;
  elevation: number;
}

export interface PlaneVillage {
  x: number;
  z: number;
  radius: number;
  count: number;
  style: VillageStyle;
}

export interface PlaneForest {
  x: number;
  z: number;
  radius: number;
  count: number;
  minHeight: number;
  maxHeight: number;
}

export interface PlaneLandmark {
  kind: PlaneLandmarkKind;
  x: number;
  z: number;
  height: number;
}

export interface PlaneLayout {
  id: PlaneMapId;
  name: string;
  airfield: PlaneAirfield;
  villages: PlaneVillage[];
  forests: PlaneForest[];
  landmarks: PlaneLandmark[];
}

export const PLANE_LAYOUTS: Record<PlaneMapId, PlaneLayout> = {
  'alpine-fjord': {
    id: 'alpine-fjord',
    name: 'Alpine Fjord',
    airfield: { x: 0, z: 0, yaw: 0, length: 1500, width: 76, elevation: 12 },
    villages: [
      { x: 920, z: 920, radius: 220, count: 14, style: 'alpine' },
      { x: -760, z: -1180, radius: 180, count: 10, style: 'alpine' },
      { x: 1320, z: -1040, radius: 200, count: 12, style: 'alpine' },
      { x: -2300, z: 2200, radius: 160, count: 10, style: 'alpine' },
      { x: 2100, z: 2800, radius: 150, count: 8, style: 'alpine' }
    ],
    forests: [
      { x: 640, z: 1920, radius: 720, count: 88, minHeight: 16, maxHeight: 32 },
      { x: -380, z: -2080, radius: 780, count: 104, minHeight: 16, maxHeight: 34 },
      { x: 1880, z: 260, radius: 620, count: 72, minHeight: 15, maxHeight: 28 },
      { x: -100, z: 2850, radius: 520, count: 60, minHeight: 14, maxHeight: 26 },
      { x: 1600, z: -2200, radius: 850, count: 110, minHeight: 18, maxHeight: 34 }
    ],
    landmarks: [
      { kind: 'turbine', x: -2360, z: -1560, height: 96 },
      { kind: 'turbine', x: -2180, z: 1220, height: 96 },
      { kind: 'mast', x: 280, z: 430, height: 72 }
    ]
  },
  'canyon-coast': {
    id: 'canyon-coast',
    name: 'Canyon Coast',
    airfield: { x: 0, z: 0, yaw: 0, length: 1600, width: 86, elevation: 40 },
    villages: [
      { x: 1160, z: 720, radius: 210, count: 12, style: 'adobe' },
      { x: -1360, z: 1040, radius: 190, count: 10, style: 'adobe' },
      { x: 1680, z: -820, radius: 200, count: 10, style: 'adobe' },
      { x: -2600, z: 2400, radius: 170, count: 10, style: 'adobe' },
      { x: 2300, z: -2300, radius: 160, count: 9, style: 'adobe' }
    ],
    forests: [],
    landmarks: [
      { kind: 'mast', x: -320, z: 390, height: 82 },
      { kind: 'turbine', x: 3020, z: -1760, height: 88 },
      { kind: 'turbine', x: -2860, z: -1180, height: 88 }
    ]
  },
  riverlands: {
    id: 'riverlands',
    name: 'Riverlands',
    airfield: { x: 0, z: 0, yaw: 0, length: 1500, width: 80, elevation: 18 },
    villages: [
      { x: 940, z: -940, radius: 200, count: 14, style: 'farm' },
      { x: 1120, z: 940, radius: 190, count: 12, style: 'farm' },
      { x: 2360, z: -220, radius: 220, count: 14, style: 'farm' },
      { x: -2440, z: 520, radius: 240, count: 16, style: 'farm' },
      { x: 2800, z: 2500, radius: 180, count: 12, style: 'farm' },
      { x: -2900, z: -2200, radius: 170, count: 11, style: 'farm' }
    ],
    forests: [
      { x: 1940, z: 1680, radius: 660, count: 86, minHeight: 15, maxHeight: 27 },
      { x: -2680, z: -1680, radius: 780, count: 100, minHeight: 15, maxHeight: 29 },
      { x: 640, z: -2460, radius: 700, count: 82, minHeight: 14, maxHeight: 26 },
      { x: -1860, z: 2240, radius: 600, count: 68, minHeight: 14, maxHeight: 25 },
      { x: 2600, z: -2500, radius: 800, count: 110, minHeight: 15, maxHeight: 28 },
      { x: -2600, z: 2600, radius: 750, count: 100, minHeight: 15, maxHeight: 27 }
    ],
    landmarks: [
      { kind: 'turbine', x: 3060, z: -1480, height: 90 },
      { kind: 'turbine', x: 1740, z: 420, height: 72 },
      { kind: 'mast', x: -520, z: -430, height: 62 }
    ]
  },
  'granite-ridge': {
    id: 'granite-ridge',
    name: 'Granite Ridge',
    airfield: { x: 0, z: 3600, yaw: 0, length: 1500, width: 84, elevation: 360 },
    villages: [
      { x: 240, z: 3150, radius: 180, count: 16, style: 'alpine' },
      { x: -1450, z: 950, radius: 150, count: 10, style: 'alpine' },
      { x: 1450, z: 2500, radius: 160, count: 10, style: 'farm' }
    ],
    forests: [
      { x: 900, z: 2300, radius: 700, count: 120, minHeight: 18, maxHeight: 34 },
      { x: -1200, z: 2500, radius: 800, count: 130, minHeight: 18, maxHeight: 34 },
      { x: 1900, z: 600, radius: 650, count: 90, minHeight: 16, maxHeight: 30 },
      { x: -2200, z: -200, radius: 700, count: 90, minHeight: 16, maxHeight: 30 }
    ],
    landmarks: [
      { kind: 'turbine', x: -3200, z: 2600, height: 110 },
      { kind: 'turbine', x: 3400, z: 1800, height: 110 },
      { kind: 'mast', x: 620, z: 3920, height: 64 }
    ]
  }
};

export interface PlateHouseSpec {
  x: number;
  z: number;
  yaw: number;
  width: number;
  depth: number;
  height: number;
}

function hashSeed(id: string, index: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= Math.imul(index + 1, 374761393);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Deterministic house ring around a village centre. */
export function villageHouseSpecs(village: PlaneVillage, mapId: MapId): PlateHouseSpec[] {
  const out: PlateHouseSpec[] = [];
  const styleBase =
    village.style === 'adobe'
      ? { width: [12, 18], depth: [10, 14], height: [5, 8] }
      : village.style === 'alpine'
        ? { width: [13, 19], depth: [10, 14], height: [6, 11] }
        : { width: [14, 22], depth: [11, 16], height: [5, 9] };
  for (let i = 0; i < village.count; i++) {
    const seed = hashSeed(mapId, i * 17 + Math.round(village.x * 0.01 + village.z * 0.02));
    const ring = i % 3;
    const angle = (i / village.count) * Math.PI * 2 + ((seed & 255) / 255) * 0.35;
    const radial =
      ring === 0
        ? village.radius * (0.28 + ((seed >>> 8) & 255) / 255 * 0.18)
        : ring === 1
          ? village.radius * (0.56 + ((seed >>> 12) & 255) / 255 * 0.16)
          : village.radius * (0.82 + ((seed >>> 16) & 255) / 255 * 0.14);
    const w = styleBase.width[0] + ((seed >>> 3) & 15) / 15 * (styleBase.width[1] - styleBase.width[0]);
    const d = styleBase.depth[0] + ((seed >>> 7) & 15) / 15 * (styleBase.depth[1] - styleBase.depth[0]);
    const h = styleBase.height[0] + ((seed >>> 11) & 15) / 15 * (styleBase.height[1] - styleBase.height[0]);
    out.push({
      x: village.x + Math.cos(angle) * radial,
      z: village.z + Math.sin(angle) * radial,
      yaw: ((seed >>> 20) & 255) / 255 * 180,
      width: w,
      depth: d,
      height: h
    });
  }
  return out;
}
