import type { MapId } from '../data/schemas';
import { MAP_BOUNDS } from '../data/constants';
import type { TerrainSampler } from '../sim/terrain';
import {
  adobe,
  barn,
  barrel,
  box,
  car,
  chalet,
  cityBlock,
  crane,
  crate,
  fenceRun,
  hedge,
  house,
  pavilion,
  pole,
  pylon,
  rock,
  ruinShell,
  shed,
  sign,
  silo,
  tree,
  warehouse,
  watchtower,
  waterTower,
  type MapColliderDef
} from './structureKit';

export type DressingKind =
  | 'house'
  | 'chalet'
  | 'adobe'
  | 'barn'
  | 'warehouse'
  | 'shed'
  | 'pavilion'
  | 'cityBlock'
  | 'ruinShell'
  | 'silo'
  | 'waterTower'
  | 'watchtower'
  | 'crane'
  | 'container'
  | 'crate'
  | 'barrel'
  | 'fence'
  | 'car'
  | 'tree'
  | 'rock'
  | 'pole'
  | 'sign'
  | 'hedge'
  | 'pylon';

export interface DressingPlan {
  seed: number;
  keepout: { x: number; z: number };
  kinds: Partial<Record<DressingKind, number>>;
}

export const DETAIL_PLANS: Partial<Record<MapId, DressingPlan>> = {
  'foundry-yard': {
    seed: 4101,
    keepout: { x: 75, z: 65 },
    kinds: {
      warehouse: 3,
      shed: 4,
      container: 28,
      crate: 36,
      barrel: 24,
      car: 10,
      fence: 12,
      tree: 20,
      rock: 12,
      pole: 14
    }
  },
  'harbor-terminal': {
    seed: 4202,
    keepout: { x: 70, z: 65 },
    kinds: {
      warehouse: 3,
      shed: 3,
      crane: 3,
      container: 30,
      crate: 28,
      barrel: 22,
      car: 8,
      fence: 10,
      tree: 14,
      rock: 8,
      pole: 14
    }
  },
  'metro-plaza': {
    seed: 4303,
    keepout: { x: 70, z: 65 },
    kinds: {
      cityBlock: 12,
      house: 6,
      shed: 3,
      crate: 24,
      barrel: 16,
      car: 18,
      tree: 30,
      hedge: 20,
      pole: 20,
      sign: 10
    }
  },
  'cedar-park': {
    seed: 4404,
    keepout: { x: 70, z: 60 },
    kinds: {
      pavilion: 6,
      shed: 3,
      crate: 12,
      barrel: 10,
      car: 6,
      fence: 12,
      tree: 120,
      rock: 24,
      pole: 12,
      hedge: 20
    }
  },
  'freight-depot': {
    seed: 4505,
    keepout: { x: 85, z: 110 },
    kinds: {
      warehouse: 4,
      shed: 4,
      container: 36,
      crate: 36,
      barrel: 22,
      car: 10,
      fence: 14,
      tree: 20,
      rock: 8,
      pole: 14
    }
  },
  'parking-deck': {
    seed: 4606,
    keepout: { x: 70, z: 65 },
    kinds: {
      shed: 3,
      cityBlock: 4,
      pavilion: 2,
      container: 12,
      crate: 20,
      barrel: 14,
      car: 24,
      fence: 12,
      tree: 20,
      rock: 8,
      pole: 12
    }
  },
  'ruin-works': {
    seed: 4707,
    keepout: { x: 70, z: 60 },
    kinds: {
      ruinShell: 6,
      warehouse: 2,
      shed: 3,
      crate: 20,
      barrel: 14,
      car: 6,
      fence: 12,
      tree: 26,
      rock: 32,
      pole: 10
    }
  },
  'alpine-valley': {
    seed: 4808,
    keepout: { x: 370, z: 290 },
    kinds: {
      chalet: 16,
      barn: 8,
      shed: 5,
      silo: 7,
      fence: 20,
      crate: 18,
      barrel: 12,
      car: 8,
      tree: 150,
      rock: 40,
      pole: 14
    }
  },
  'desert-mesa': {
    seed: 4909,
    keepout: { x: 370, z: 330 },
    kinds: {
      adobe: 14,
      ruinShell: 6,
      shed: 3,
      waterTower: 3,
      fence: 12,
      crate: 16,
      barrel: 12,
      car: 6,
      rock: 64,
      pole: 10,
      sign: 8
    }
  },
  'suburb-village': {
    seed: 5010,
    keepout: { x: 250, z: 200 },
    kinds: {
      house: 34,
      barn: 5,
      shed: 6,
      fence: 22,
      crate: 12,
      barrel: 10,
      car: 22,
      tree: 140,
      hedge: 40,
      rock: 14,
      pole: 16,
      sign: 8
    }
  }
};

const KIND_RADIUS: Record<DressingKind, number> = {
  house: 6,
  chalet: 6.5,
  adobe: 6,
  barn: 9,
  warehouse: 14,
  shed: 6,
  pavilion: 8,
  cityBlock: 12,
  ruinShell: 10,
  silo: 2.4,
  waterTower: 2.4,
  watchtower: 4.3,
  crane: 12,
  container: 6,
  crate: 0.6,
  barrel: 0.38,
  fence: 1.5,
  car: 2,
  tree: 0.45,
  rock: 2.6,
  pole: 0.22,
  sign: 1,
  hedge: 1.5,
  pylon: 0.8
};

const CONTAINER_COLORS = ['#b4532a', '#356f7c', '#c39a2c', '#3e6d88', '#5f7f62'];

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildKind(
  kind: DressingKind,
  prefix: string,
  x: number,
  z: number,
  yawDeg: number
): MapColliderDef[] {
  switch (kind) {
    case 'house':
      return house(prefix, x, z, yawDeg);
    case 'chalet':
      return chalet(prefix, x, z, yawDeg);
    case 'adobe':
      return adobe(prefix, x, z, yawDeg);
    case 'barn':
      return barn(prefix, x, z, yawDeg);
    case 'warehouse':
      return warehouse(prefix, x, z, yawDeg);
    case 'shed':
      return shed(prefix, x, z, yawDeg);
    case 'pavilion':
      return pavilion(prefix, x, z, yawDeg);
    case 'cityBlock':
      return cityBlock(prefix, x, z, yawDeg);
    case 'ruinShell':
      return ruinShell(prefix, x, z, yawDeg);
    case 'silo':
      return silo(prefix, x, z, yawDeg);
    case 'waterTower':
      return waterTower(prefix, x, z, yawDeg);
    case 'watchtower':
      return watchtower(prefix, x, z, yawDeg);
    case 'crane':
      return crane(prefix, x, z, yawDeg);
    case 'container': {
      const color =
        CONTAINER_COLORS[(Math.abs(Math.floor(x + z)) + prefix.length) % CONTAINER_COLORS.length];
      return [box(`${prefix}-c`, x, z, 12, 2.8, 2.6, 'container', { yaw: yawDeg, color })];
    }
    case 'crate':
      return crate(prefix, x, z, yawDeg);
    case 'barrel':
      return barrel(prefix, x, z, yawDeg);
    case 'fence':
      return fenceRun(prefix, x, z, yawDeg);
    case 'car':
      return car(prefix, x, z, yawDeg);
    case 'tree':
      return tree(prefix, x, z, yawDeg);
    case 'rock':
      return rock(prefix, x, z, yawDeg);
    case 'pole':
      return pole(prefix, x, z, yawDeg);
    case 'sign':
      return sign(prefix, x, z, yawDeg);
    case 'hedge':
      return hedge(prefix, x, z, yawDeg);
    case 'pylon':
      return pylon(prefix, x, z, yawDeg);
  }
}

export function buildMapDressing(
  mapId: MapId,
  terrain: TerrainSampler | null,
  existing: readonly MapColliderDef[],
  plan: DressingPlan
): MapColliderDef[] {
  const bounds = MAP_BOUNDS[mapId];
  const rng = mulberry32((plan.seed + hashString(mapId)) >>> 0);
  const all: MapColliderDef[] = [...existing];
  const out: MapColliderDef[] = [];

  for (const kind of Object.keys(plan.kinds) as DressingKind[]) {
    const count = Math.max(0, Math.floor(plan.kinds[kind] ?? 0));
    if (count === 0) continue;
    const radiusA = KIND_RADIUS[kind];
    let placed = 0;
    for (let attempt = 0; attempt < count * 80 && placed < count; attempt++) {
      const side = Math.floor(rng() * 4);
      const along = (rng() * 2 - 1) * 0.94;
      const depth = 0.5 + rng() * 0.44;
      let x: number;
      let z: number;
      if (side === 0 || side === 1) {
        x = (side === 0 ? -1 : 1) * bounds.x * depth;
        z = along * bounds.z;
      } else {
        x = along * bounds.x;
        z = (side === 2 ? -1 : 1) * bounds.z * depth;
      }
      if (Math.abs(x) <= plan.keepout.x && Math.abs(z) <= plan.keepout.z) continue;
      if (Math.abs(x) > bounds.x * 0.94 || Math.abs(z) > bounds.z * 0.94) continue;
      if (terrain) {
        if (terrain.waterAt(x, z) !== null) continue;
        if (terrain.slopeRadAt(x, z) > 0.55) continue;
      }
      let blocked = false;
      for (const col of all) {
        const radiusB =
          col.kind === 'box' ? Math.max(col.width, col.depth) / 2 : col.radius;
        if (Math.hypot(x - col.x, z - col.z) < radiusA + radiusB + 3) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      const yawDeg = Math.round(rng() * 360);
      const prefix = `${mapId}-dress-${kind}-${placed}`;
      const built = buildKind(kind, prefix, x, z, yawDeg);
      const groundY = terrain ? terrain.heightAt(x, z) : 0;
      const placedCols = built.map((c) => ({ ...c, y: c.y + groundY }));
      out.push(...placedCols);
      all.push(...placedCols);
      placed++;
    }
  }
  return out;
}
