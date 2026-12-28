import type { MapId } from '../data/schemas';
import { MAP_BOUNDS, PLANE_MAP_IDS } from '../data/constants';
import type { TerrainSampler } from '../sim/terrain';
import { createTerrain, liftColliders } from './terrain';
import { PLANE_LAYOUTS, villageHouseSpecs, type PlaneMapId } from './planeLayouts';

export type MapTag =
  | 'warehouse'
  | 'hangar-frame'
  | 'container'
  | 'roof'
  | 'column'
  | 'pipe-rack'
  | 'pipe-support'
  | 'floodlight'
  | 'gantry-leg'
  | 'gantry-beam'
  | 'bollard'
  | 'lamppost'
  | 'crane'
  | 'stack'
  | 'ship-hull'
  | 'ship-bridge'
  | 'city-building'
  | 'tree'
  | 'parking-slab'
  | 'ruin-wall'
  | 'village-house'
  | 'roof-pitched'
  | 'house-wall'
  | 'furniture'
  | 'ceiling'
  | 'rock'
  | 'wind-turbine'
  | 'bridge'
  | 'car'
  | 'hedge'
  | 'pyramid'
  | 'church'
  | 'lighthouse'
  | 'windmill'
  | 'arch'
  | 'barn'
  | 'adobe-house'
  | 'radio-mast'
  | 'chalet'
  | 'pylon';

export interface BoxColliderDef {
  kind: 'box';
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  y: number;
  yaw: number;
  tag: MapTag;
  color?: string;
}

export interface CylinderColliderDef {
  kind: 'cylinder';
  id: string;
  x: number;
  z: number;
  radius: number;
  height: number;
  y: number;
  tag: MapTag;
  color?: string;
}

export type MapColliderDef = BoxColliderDef | CylinderColliderDef;

export interface MapRenderSpec {
  groundStyle:
    | 'industrial'
    | 'harbor'
    | 'city'
    | 'park'
    | 'warehouse'
    | 'parking'
    | 'ruins'
    | 'suburb'
    | 'desert'
    | 'farm'
    | 'wood'
    | 'carpet'
    | 'alpine'
    | 'canyon'
    | 'riverlands';
  skyTop: string;
  skyUpper: string;
  skyHorizon: string;
  skyLower: string;
  background: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  ambient: number;
  sunColor: string;
  sunIntensity: number;
  sunPos: [number, number, number];
  fenceColor: string;
  water?:
    | { kind: 'pond'; x: number; z: number; width: number; depth: number }
    | { kind: 'harbor'; edgeZ: number };
  paths?: { x: number; z: number; width: number; depth: number; yaw: number; color: string }[];
  cableLines?: {
    from: [number, number];
    to: [number, number];
    towerCount: number;
    heightM: number;
  }[];
  pointLights?: { x: number; y: number; z: number; color: string; intensity: number; distance: number }[];
  decor:
    | 'industrial'
    | 'harbor'
    | 'city'
    | 'park'
    | 'warehouse'
    | 'parking'
    | 'ruins'
    | 'village'
    | 'airfield'
    | 'desert'
    | 'indoor'
    | 'alpine-fjord'
    | 'canyon-coast'
    | 'riverlands'
    | 'granite-ridge';
  fence?: boolean;
  indoor?: boolean;
  overviewCamera?: { position: [number, number, number]; target: [number, number, number] };
  cameraNear?: number;
  cameraFar?: number;
  skyRadius?: number;
  shadowFollow?: boolean;
  cloudiness?: number;
  sunDisc?: boolean;
  exposure?: number;
}

export interface MapDef {
  id: MapId;
  name: string;
  bounds: { x: number; z: number };
  spawn: { x: number; z: number; yaw: number };
  apron?: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: MapColliderDef[];
  render: MapRenderSpec;
  terrain?: TerrainSampler | null;
  planeOnly?: boolean;
}

function box(
  id: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  tag: MapTag,
  opts: { y?: number; yaw?: number; color?: string } = {}
): BoxColliderDef {
  return {
    kind: 'box',
    id,
    x,
    z,
    width,
    depth,
    height,
    y: opts.y ?? 0,
    yaw: opts.yaw ?? 0,
    tag,
    color: opts.color
  };
}

function cyl(
  id: string,
  x: number,
  z: number,
  radius: number,
  height: number,
  tag: MapTag,
  color?: string
): CylinderColliderDef {
  return { kind: 'cylinder', id, x, z, radius, height, y: 0, tag, color };
}

interface HangarSpec {
  id: string;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  /** Tunnel axis: 'x' opens east/west faces, 'z' opens north/south faces. */
  tunnel: 'x' | 'z';
  doorWidth: number;
  doorHeight: number;
  roof?: boolean;
}

/** Hollow, open-ended warehouse shell: walls + roof + doorway frames, with empty interior. */
function hangar(spec: HangarSpec): BoxColliderDef[] {
  const { id, x, z, width, depth, height, tunnel, doorWidth, doorHeight } = spec;
  const hasRoof = spec.roof !== false;
  const wall = 0.8;
  const roofT = 0.45;
  const frameT = 0.35;
  const frameDepth = wall + 0.3;
  const halfW = width / 2;
  const halfD = depth / 2;
  const out: BoxColliderDef[] = [];

  if (tunnel === 'z') {
    // East/west side walls run the full depth; north/south faces contain doorways.
    out.push(box(`${id}-wall-e`, x + halfW - wall / 2, z, wall, depth, height, 'warehouse'));
    out.push(box(`${id}-wall-w`, x - halfW + wall / 2, z, wall, depth, height, 'warehouse'));
    const innerW = width - 2 * wall;
    const pierW = (innerW - doorWidth) / 2;
    for (const side of [-1, 1]) {
      const face = side < 0 ? 'n' : 's';
      const zf = z + side * (halfD - wall / 2);
      out.push(
        box(`${id}-wall-${face}-l`, x - doorWidth / 2 - pierW / 2, zf, pierW, wall, height, 'warehouse'),
        box(`${id}-wall-${face}-r`, x + doorWidth / 2 + pierW / 2, zf, pierW, wall, height, 'warehouse'),
        box(`${id}-wall-${face}-top`, x, zf, doorWidth, wall, height - doorHeight, 'warehouse', {
          y: doorHeight
        }),
        box(`${id}-frame-${face}-l`, x - doorWidth / 2 - frameT / 2, zf, frameT, frameDepth, doorHeight + frameT, 'hangar-frame'),
        box(`${id}-frame-${face}-r`, x + doorWidth / 2 + frameT / 2, zf, frameT, frameDepth, doorHeight + frameT, 'hangar-frame'),
        box(`${id}-frame-${face}-top`, x, zf, doorWidth + 2 * frameT, frameDepth, frameT, 'hangar-frame', {
          y: doorHeight
        })
      );
    }
  } else {
    // North/south side walls run the full width; east/west faces contain doorways.
    out.push(box(`${id}-wall-n`, x, z - halfD + wall / 2, width, wall, height, 'warehouse'));
    out.push(box(`${id}-wall-s`, x, z + halfD - wall / 2, width, wall, height, 'warehouse'));
    const innerD = depth - 2 * wall;
    const pierD = (innerD - doorWidth) / 2;
    for (const side of [-1, 1]) {
      const face = side < 0 ? 'w' : 'e';
      const xf = x + side * (halfW - wall / 2);
      out.push(
        box(`${id}-wall-${face}-l`, xf, z - doorWidth / 2 - pierD / 2, wall, pierD, height, 'warehouse'),
        box(`${id}-wall-${face}-r`, xf, z + doorWidth / 2 + pierD / 2, wall, pierD, height, 'warehouse'),
        box(`${id}-wall-${face}-top`, xf, z, wall, doorWidth, height - doorHeight, 'warehouse', {
          y: doorHeight
        }),
        box(`${id}-frame-${face}-l`, xf, z - doorWidth / 2 - frameT / 2, frameDepth, frameT, doorHeight + frameT, 'hangar-frame'),
        box(`${id}-frame-${face}-r`, xf, z + doorWidth / 2 + frameT / 2, frameDepth, frameT, doorHeight + frameT, 'hangar-frame'),
        box(`${id}-frame-${face}-top`, xf, z, frameDepth, doorWidth + 2 * frameT, frameT, 'hangar-frame', {
          y: doorHeight
        })
      );
    }
  }
  if (hasRoof) out.push(box(`${id}-roof`, x, z, width, depth, roofT, 'roof', { y: height }));
  return out;
}

/** Open unfinished concrete frame: two doorway walls, low side walls, columns and overhead beams. */
function abandonedShell(
  prefix: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number
): MapColliderDef[] {
  const out: MapColliderDef[] = [];
  const wall = 0.7;
  const door = Math.min(width * 0.42, 12);
  const side = (width - door) / 2;
  const halfW = width / 2;
  const halfD = depth / 2;
  for (const sz of [-1, 1]) {
    const wz = z + sz * (halfD - wall / 2);
    out.push(box(`${prefix}-wall-${sz}-l`, x - door / 2 - side / 2, wz, side, wall, height, 'ruin-wall'));
    out.push(box(`${prefix}-wall-${sz}-r`, x + door / 2 + side / 2, wz, side, wall, height, 'ruin-wall'));
  }
  for (const sx of [-1, 1]) {
    out.push(
      box(`${prefix}-low-${sx}`, x + sx * (halfW - wall / 2), z, wall, depth, height * 0.36, 'ruin-wall')
    );
    for (const sz of [-1, 1]) {
      out.push(
        box(
          `${prefix}-col-${sx}-${sz}`,
          x + sx * (halfW - 0.45),
          z + sz * (halfD - 0.45),
          0.9,
          0.9,
          height,
          'column'
        )
      );
    }
  }
  for (const sx of [-0.24, 0.24]) {
    out.push(
      box(
        `${prefix}-beam-${sx}`,
        x + sx * width,
        z,
        0.55,
        depth * 0.9,
        0.6,
        'gantry-beam',
        { y: height - 0.6 }
      )
    );
  }
  return out;
}

/** Bridge deck with edge rails and supports, leaving the span open underneath. */
function spanBridge(
  prefix: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  deckY: number,
  thickness = 0.8,
  supportH = deckY
): MapColliderDef[] {
  const out: MapColliderDef[] = [
    box(`${prefix}-deck`, x, z, width, depth, thickness, 'bridge', { y: deckY })
  ];
  const alongX = width >= depth;
  const supportOff = (alongX ? width : depth) / 2 - 2;
  for (const side of [-1, 1]) {
    const px = alongX ? x + side * supportOff : x;
    const pz = alongX ? z : z + side * supportOff;
    out.push(cyl(`${prefix}-support-${side}`, px, pz, 0.45, supportH, 'column'));
  }
  for (const edge of [-1, 1]) {
    const rx = alongX ? x : x + edge * (width / 2 - 0.18);
    const rz = alongX ? z + edge * (depth / 2 - 0.18) : z;
    out.push(
      box(
        `${prefix}-rail-${edge}`,
        rx,
        rz,
        alongX ? width : 0.3,
        alongX ? 0.3 : depth,
        0.8,
        'bridge',
        { y: deckY + thickness }
      )
    );
  }
  return out;
}

function archWay(
  prefix: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  openingW: number,
  openingH: number
): BoxColliderDef[] {
  const pillarW = (width - openingW) / 2;
  const lintelH = height - openingH;
  return [
    box(`${prefix}-pillar-l`, x - openingW / 2 - pillarW / 2, z, pillarW, depth, height, 'arch'),
    box(`${prefix}-pillar-r`, x + openingW / 2 + pillarW / 2, z, pillarW, depth, height, 'arch'),
    box(`${prefix}-lintel`, x, z, width, depth, lintelH, 'arch', { y: openingH })
  ];
}

interface WallOpening {
  from: number;
  to: number;
  bottom?: number;
  top?: number;
}

/** Wall segments around rectangular door/window openings; openings stay passable. */
function wallWithOpenings(
  id: string,
  x: number,
  z: number,
  along: 'x' | 'z',
  length: number,
  thickness: number,
  height: number,
  tag: MapTag,
  openings: readonly WallOpening[]
): BoxColliderDef[] {
  const out: BoxColliderDef[] = [];
  const sorted = [...openings].sort((a, b) => a.from - b.from);
  const half = length / 2;
  const emit = (name: string, from: number, to: number, bottom: number, top: number) => {
    const segLength = to - from;
    const segHeight = top - bottom;
    if (segLength <= 1e-4 || segHeight <= 1e-4) return;
    const center = (from + to) / 2;
    out.push(
      along === 'x'
        ? box(`${id}-${name}`, x + center, z, segLength, thickness, segHeight, tag, { y: bottom })
        : box(`${id}-${name}`, x, z + center, thickness, segLength, segHeight, tag, { y: bottom })
    );
  };
  let cursor = -half;
  for (const [index, opening] of sorted.entries()) {
    const from = Math.max(-half, Math.min(half, opening.from));
    const to = Math.max(-half, Math.min(half, opening.to));
    const bottom = Math.max(0, opening.bottom ?? 0);
    const top = Math.min(height, opening.top ?? height);
    if (from > cursor + 1e-4) emit(`${index}-solid`, cursor, from, 0, height);
    if (bottom > 1e-4) emit(`${index}-sill`, from, to, 0, bottom);
    if (top < height - 1e-4) emit(`${index}-lintel`, from, to, top, height);
    cursor = Math.max(cursor, to);
  }
  if (cursor < half - 1e-4) emit(`${sorted.length}-solid`, cursor, half, 0, height);
  return out;
}

/** Open-sided roofed shelter: columns plus a roof slab; fully fly-through. */
function openPavilion(
  prefix: string,
  x: number,
  z: number,
  width: number,
  depth: number,
  height: number,
  columnsX = 3,
  columnsZ = 2,
  roofThickness = 0.45
): MapColliderDef[] {
  const out: MapColliderDef[] = [
    box(`${prefix}-roof`, x, z, width, depth, roofThickness, 'roof', { y: height })
  ];
  const xs = Array.from(
    { length: columnsX },
    (_, i) => x - width / 2 + 1.2 + (i * (width - 2.4)) / Math.max(1, columnsX - 1)
  );
  const zs = Array.from(
    { length: columnsZ },
    (_, i) => z - depth / 2 + 1.2 + (i * (depth - 2.4)) / Math.max(1, columnsZ - 1)
  );
  for (const [xi, px] of xs.entries()) {
    for (const [zi, pz] of zs.entries()) {
      out.push(cyl(`${prefix}-col-${xi}-${zi}`, px, pz, 0.38, height, 'column'));
    }
  }
  return out;
}

function containerRows(
  prefix: string,
  xs: number[],
  zs: number[],
  yaw: number,
  colors: string[]
): BoxColliderDef[] {
  const out: BoxColliderDef[] = [];
  let i = 0;
  for (const z of zs) {
    for (const x of xs) {
      out.push(box(`${prefix}-${i}`, x, z, 12, 2.8, 2.6, 'container', { yaw, color: colors[i % colors.length] }));
      i++;
    }
  }
  return out;
}

const foundryColliders: MapColliderDef[] = [
  // West warehouse canyon: open east/west hangars
  ...hangar({ id: 'fy-wh-nw', x: -80, z: -72, width: 36, depth: 30, height: 10, tunnel: 'x', doorWidth: 14, doorHeight: 6.5 }),
  ...hangar({ id: 'fy-wh-w', x: -80, z: -16, width: 36, depth: 44, height: 9, tunnel: 'x', doorWidth: 14, doorHeight: 6 }),
  ...hangar({ id: 'fy-wh-sw', x: -80, z: 52, width: 36, depth: 34, height: 9, tunnel: 'x', doorWidth: 14, doorHeight: 6 }),

  // North open steel shed (roof + columns)
  box('fy-shed-roof', 0, -62, 70, 26, 0.75, 'roof', { y: 8.1 }),
  ...[-34, -11, 11, 34].flatMap((x) =>
    [-74, -50].map((z, j) => cyl(`fy-shed-col-${x}-${j}`, x, z, 0.42, 8.1, 'column'))
  ),

  // North-east pipe rack, close to the yard
  box('fy-pipe-rack-a', 60, -58, 44, 5, 1.1, 'pipe-rack', { y: 4.6 }),
  box('fy-pipe-rack-b', 60, -58, 44, 5, 1.1, 'pipe-rack', { y: 5.7 }),
  ...[42, 60, 80].flatMap((x) =>
    [-59, -57].map((z, j) => cyl(`fy-pipe-col-${x}-${j}`, x, z, 0.32, 5.2, 'pipe-support'))
  ),

  // East container wall with some double stacks
  ...containerRows(
    'fy-east',
    [64, 67.2],
    [-46, -32, -18, 20, 34, 46],
    90,
    ['#bf5a2f', '#2f7584', '#d2a52c', '#3e6d88', '#b44a38', '#5f7f62']
  ),
  box('fy-east-stack-a', 64, -32, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#2f7584' }),
  box('fy-east-stack-b', 67.2, 20, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#bf5a2f' }),
  box('fy-east-stack-c', 64, 46, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#d2a52c' }),

  // South fly-through warehouse bays facing the apron (open north/south)
  ...hangar({ id: 'fy-wh-s', x: 10, z: 76, width: 44, depth: 22, height: 7, tunnel: 'z', doorWidth: 16, doorHeight: 5.5 }),
  ...hangar({ id: 'fy-wh-sw2', x: -52, z: 73, width: 42, depth: 24, height: 8, tunnel: 'z', doorWidth: 16, doorHeight: 6 }),
  ...hangar({ id: 'fy-wh-se', x: 76, z: 72, width: 42, depth: 26, height: 9, tunnel: 'z', doorWidth: 16, doorHeight: 6.5 }),

  // Tall stacks outside the flight cross
  cyl('fy-stack-a', -112, -82, 1.3, 27, 'stack'),
  cyl('fy-stack-b', 110, -88, 1.3, 27, 'stack'),
  cyl('fy-stack-c', -114, 74, 1.3, 27, 'stack'),
  cyl('fy-stack-d', 112, 82, 1.3, 27, 'stack'),

  // Floodlights around the training cross
  ...[
    [-54, -48],
    [54, -48],
    [-54, 48],
    [54, 48],
    [-54, 0],
    [54, 0],
    [24, 54],
    [-24, 54]
  ].map(([x, z], i) => cyl(`fy-light-${i}`, x, z, 0.35, 14, 'floodlight')),

  // Outlying unfinished frame and elevated walkway crossing the rail gap.
  ...abandonedShell('fy-abb', -132, 54, 34, 26, 9),
  ...spanBridge('fy-bridge', 118, 0, 46, 5, 7),
  ...archWay('fy-signature-arch', -140, -50, 26, 8, 20, 16, 14),

  // Outer ring: enclosed hangars, open shells, a covered pavilion and gate arch.
  ...hangar({ id: 'fy-wh-nw2', x: -142, z: 118, width: 34, depth: 24, height: 9, tunnel: 'x', doorWidth: 14, doorHeight: 6 }),
  ...hangar({ id: 'fy-wh-ne2', x: 136, z: -112, width: 36, depth: 28, height: 10, tunnel: 'z', doorWidth: 14, doorHeight: 6 }),
  ...abandonedShell('fy-abb-e2', 148, 82, 28, 22, 8),
  ...openPavilion('fy-shed-sw', -154, -122, 32, 24, 10, 3, 2),
  ...archWay('fy-arch-n', 82, -126, 26, 8, 20, 16, 14),
  ...containerRows('fy-fill-e', [160], [118, 134], 90, ['#bf5a2f', '#2f7584', '#d2a52c'])
];

const harborColliders: MapColliderDef[] = [
  // South fly-through warehouse bays (open north/south)
  ...hangar({ id: 'ht-wh-sw', x: -92, z: 72, width: 52, depth: 24, height: 8, tunnel: 'z', doorWidth: 18, doorHeight: 6 }),
  ...hangar({ id: 'ht-wh-s', x: -30, z: 74, width: 44, depth: 22, height: 7.5, tunnel: 'z', doorWidth: 16, doorHeight: 5.5 }),
  ...hangar({ id: 'ht-wh-se', x: 28, z: 74, width: 48, depth: 24, height: 8.5, tunnel: 'z', doorWidth: 18, doorHeight: 6 }),
  ...hangar({ id: 'ht-wh-far', x: 88, z: 72, width: 44, depth: 24, height: 8, tunnel: 'z', doorWidth: 16, doorHeight: 5.5 }),

  // East container canyon: inner and outer walls, mixed stacking
  ...containerRows(
    'ht-east-in',
    [60, 63.2],
    [-46, -32, -18, -4, 10, 24, 38],
    90,
    ['#2f7a7a', '#a44d2c', '#375d77', '#c08b2e', '#3a6f8f', '#b25138']
  ),
  ...containerRows(
    'ht-east-out',
    [84, 87.2],
    [-46, -32, -18, -4, 10, 24, 38],
    90,
    ['#375d77', '#2f7a7a', '#a44d2c', '#5f7a5f', '#c08b2e', '#3a6f8f']
  ),
  // West container canyon
  ...containerRows(
    'ht-west-in',
    [-60, -63.2],
    [-46, -32, -18, -4, 10, 24, 38],
    90,
    ['#375d77', '#2f7a7a', '#a44d2c', '#c08b2e', '#3a6f8f', '#5f7a5f']
  ),
  ...containerRows(
    'ht-west-out',
    [-84, -87.2],
    [-46, -32, -18, -4, 10, 24, 38],
    90,
    ['#a44d2c', '#375d77', '#2f7a7a', '#b25138', '#c08b2e', '#3a6f8f']
  ),
  // Upper tiers for silhouette variety
  box('ht-stack-a', 60, -32, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#2f7a7a' }),
  box('ht-stack-b', 63.2, 10, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#a44d2c' }),
  box('ht-stack-c', 84, 24, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#375d77' }),
  box('ht-stack-d', -60, -18, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#c08b2e' }),
  box('ht-stack-e', -84, 38, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#2f7a7a' }),
  box('ht-stack-f', 87.2, -18, 12, 2.8, 2.4, 'container', { y: 2.6, yaw: 90, color: '#a44d2c' }),

  // Quay gantry spanning the open quay edge
  box('ht-gantry-leg-a', -24, -51.5, 2.2, 2.2, 14, 'gantry-leg'),
  box('ht-gantry-leg-b', 24, -51.5, 2.2, 2.2, 14, 'gantry-leg'),
  box('ht-gantry-beam', 0, -51.5, 54, 2.4, 1.4, 'gantry-beam', { y: 13.2 }),

  // Cargo ship in the water under the gantry
  box('ht-ship-hull', 8, -72, 44, 14, 4.8, 'ship-hull', { y: -0.4 }),
  box('ht-ship-bridge', 22, -72, 12, 10, 10, 'ship-bridge', { y: 4.4 }),
  box('ht-ship-cont-a', -3, -72.6, 10, 2.4, 2.4, 'container', { y: 4.4, color: '#2f7a7a' }),
  box('ht-ship-cont-b', -3, -69.6, 10, 2.4, 2.4, 'container', { y: 4.4, color: '#a44d2c' }),
  box('ht-ship-cont-c', 9, -72.6, 10, 2.4, 2.4, 'container', { y: 4.4, color: '#375d77' }),

  // Quay bollards
  ...[-120, -100, -80, -40, -20, 0, 20, 40, 80, 100, 120].map((x, i) =>
    cyl(`ht-bollard-${i}`, x, -53.5, 0.3, 1.15, 'bollard')
  ),

  // Yard lamps
  ...[
    [-53, -45],
    [53, -45],
    [-53, 45],
    [53, 45],
    [-53, 0],
    [53, 0]
  ].map(([x, z], i) => cyl(`ht-lamp-${i}`, x, z, 0.28, 11, 'lamppost')),

  // Unfinished transit shed on the west apron and a footbridge over the container gap.
  ...abandonedShell('ht-abb', -145, 18, 36, 28, 10),
  ...spanBridge('ht-bridge', 112, 22, 44, 5, 7),
  cyl('ht-lighthouse', 162, -30, 4.2, 26, 'lighthouse'),

  // Outer-land fly-through blocks and container stacks.
  ...abandonedShell('ht-abb-e2', 148, 108, 30, 22, 9),
  ...hangar({ id: 'ht-wh-nw-far', x: -150, z: 108, width: 36, depth: 26, height: 9, tunnel: 'x', doorWidth: 14, doorHeight: 6 }),
  ...hangar({ id: 'ht-wh-s-far', x: -30, z: 124, width: 30, depth: 20, height: 8, tunnel: 'x', doorWidth: 12, doorHeight: 5.5 }),
  ...openPavilion('ht-shed-sw', -158, -30, 28, 22, 10, 3, 2),
  ...openPavilion('ht-shed-se', 112, 130, 26, 20, 10, 2, 2),
  ...archWay('ht-arch-w', -142, 132, 30, 8, 22, 20, 15),
  ...containerRows('ht-fill-e', [152, 155.2], [32, 46, 60], 90, ['#2f7a7a', '#a44d2c', '#375d77', '#c08b2e'])
];

const metroPlazaColliders: MapColliderDef[] = [
  box('mp-tower-nw', -90, -65, 42, 34, 36, 'city-building'),
  box('mp-tower-ne', 90, -65, 42, 34, 32, 'city-building'),
  box('mp-tower-sw', -90, 62, 42, 38, 30, 'city-building'),
  box('mp-tower-se', 90, 62, 42, 38, 42, 'city-building'),
  box('mp-mid-w', -68, -4, 24, 48, 22, 'city-building'),
  box('mp-mid-e', 68, -4, 24, 48, 24, 'city-building'),
  box('mp-shelter-roof', -30, -12, 12, 4, 0.25, 'gantry-beam', { y: 3.3 }),
  cyl('mp-sc-1', -35, -13.2, 0.18, 3.3, 'column'),
  cyl('mp-sc-2', -35, -10.8, 0.18, 3.3, 'column'),
  cyl('mp-sc-3', -25, -13.2, 0.18, 3.3, 'column'),
  cyl('mp-sc-4', -25, -10.8, 0.18, 3.3, 'column'),
  cyl('mp-fountain', 0, 14, 4, 0.9, 'stack'),
  cyl('mp-lamp-nw', -58, -50, 0.3, 10, 'lamppost'),
  cyl('mp-lamp-ne', 58, -50, 0.3, 10, 'lamppost'),
  cyl('mp-lamp-sw', -58, 50, 0.3, 10, 'lamppost'),
  cyl('mp-lamp-se', 58, 50, 0.3, 10, 'lamppost'),

  // Outer unfinished tower frame and a pedestrian bridge across the north street.
  ...abandonedShell('mp-abb', -132, 20, 32, 24, 12),
  ...spanBridge('mp-bridge', 0, -108, 60, 6, 8),
  ...archWay('mp-signature-arch', 128, 0, 24, 8, 22, 14, 15),

  // Corner blocks and covered pavilions filling the outer blocks.
  ...abandonedShell('mp-abb-ne', 148, -114, 28, 22, 11),
  ...hangar({ id: 'mp-hall-se', x: 150, z: 112, width: 30, depth: 24, height: 10, tunnel: 'z', doorWidth: 12, doorHeight: 6 }),
  ...openPavilion('mp-pav-sw', -150, 112, 30, 24, 11, 3, 2),
  ...hangar({ id: 'mp-hall-nw', x: -150, z: -114, width: 30, depth: 24, height: 11, tunnel: 'x', doorWidth: 12, doorHeight: 6 }),
  ...archWay('mp-arch-n', 0, 132, 32, 8, 24, 20, 16),
  ...abandonedShell('mp-abb-e2', 150, 30, 26, 20, 9)
];

const CEDAR_TREES: [number, number][] = [
  [-85, -65],
  [-55, -72],
  [-20, -78],
  [20, -78],
  [55, -72],
  [85, -55],
  [88, -10],
  [82, 38],
  [68, 68],
  [35, 76],
  [-5, 77],
  [-45, 72],
  [-82, 55],
  [-90, 10],
  [-82, -35],
  [-68, -8]
];

const cedarParkColliders: MapColliderDef[] = [
  box('cp-pavilion-roof', -58, 25, 12, 12, 0.35, 'roof', { y: 4 }),
  cyl('cp-pav-col-1', -63, 20, 0.3, 4, 'column'),
  cyl('cp-pav-col-2', -63, 30, 0.3, 4, 'column'),
  cyl('cp-pav-col-3', -53, 20, 0.3, 4, 'column'),
  cyl('cp-pav-col-4', -53, 30, 0.3, 4, 'column'),
  ...CEDAR_TREES.map(([x, z], i) => cyl(`cp-tree-${i}`, x, z, 0.45, 5, 'tree')),

  // Back-lot unfinished shelter and a footbridge across the pond.
  ...abandonedShell('cp-abb', 128, -92, 28, 24, 7),
  ...spanBridge('cp-pond-bridge', -40, -55, 82, 6, 7, 0.8, 4),
  cyl('cp-windmill', -138, 62, 3.2, 18, 'windmill'),

  // More park shelters and an unfinished pavilion spread through the corners.
  ...openPavilion('cp-pav-se', 142, 108, 26, 22, 8, 3, 2),
  ...abandonedShell('cp-abb-sw', -145, -105, 26, 20, 7),
  ...openPavilion('cp-pav-sw', -145, 100, 24, 20, 7, 2, 2),
  ...archWay('cp-arch-e', 98, -116, 26, 8, 16, 16, 12),
  ...openPavilion('cp-pav-ne', 96, 112, 24, 20, 8, 2, 2)
];

const freightDepotColliders: MapColliderDef[] = [
  ...hangar({ id: 'fd-hangar-a', x: 0, z: -42, width: 54, depth: 56, height: 9, tunnel: 'z', doorWidth: 20, doorHeight: 6.5 }),
  ...hangar({ id: 'fd-hangar-w', x: -82, z: 10, width: 46, depth: 52, height: 8, tunnel: 'z', doorWidth: 16, doorHeight: 6 }),
  ...hangar({ id: 'fd-hangar-e', x: 82, z: 18, width: 46, depth: 50, height: 8, tunnel: 'z', doorWidth: 16, doorHeight: 6 }),
  box('fd-container-1', -112, -80, 10, 4, 2.8, 'container'),
  box('fd-container-2', -100, -80, 10, 4, 2.8, 'container'),
  cyl('fd-lamp-w', -50, 50, 0.3, 10, 'lamppost'),
  cyl('fd-lamp-e', 50, 50, 0.3, 10, 'lamppost'),
  cyl('fd-lamp-nw', -50, -95, 0.3, 10, 'lamppost'),
  cyl('fd-lamp-ne', 50, -95, 0.3, 10, 'lamppost'),

  // Outlying unfinished loading bay and a bridge over the service road.
  ...abandonedShell('fd-abb', 138, 58, 34, 28, 9),
  ...spanBridge('fd-bridge', 0, 78, 50, 5, 7),
  ...archWay('fd-signature-arch', 0, -108, 32, 9, 21, 20, 14),

  // Outer loading bays, sheds, an overhead arch and extra container rows.
  ...hangar({ id: 'fd-hangar-nw2', x: -120, z: -105, width: 32, depth: 26, height: 9, tunnel: 'x', doorWidth: 12, doorHeight: 6 }),
  ...abandonedShell('fd-abb-ne', 120, -105, 30, 24, 9),
  ...openPavilion('fd-pav-sw', -140, 120, 32, 24, 10, 3, 2),
  ...hangar({ id: 'fd-hangar-se2', x: 120, z: 120, width: 32, depth: 24, height: 9, tunnel: 'z', doorWidth: 12, doorHeight: 6 }),
  ...archWay('fd-arch-s', 0, 132, 32, 8, 20, 20, 14),
  ...containerRows('fd-fill-w', [-145], [-20, -6], 90, ['#bf5a2f', '#2f7584', '#d2a52c']),
  ...containerRows('fd-fill-e', [145], [0, 14], 90, ['#3e6d88', '#5f7f62', '#b44a38'])
];

const parkingDeckColliders: MapColliderDef[] = [
  box('pd-deck', 0, -38, 72, 52, 0.45, 'parking-slab', { y: 7 }),
  ...[-24, -12, 12, 24].flatMap((x) =>
    [-56, -40, -24, -12].map((z) => cyl(`pd-col-${x}-${z}`, x, z, 0.35, 7, 'column'))
  ),
  box('pd-canopy', -50, 30, 28, 22, 0.35, 'parking-slab', { y: 3.6 }),
  ...([
    [-62, 20],
    [-62, 40],
    [-38, 20],
    [-38, 40]
  ] as [number, number][]).map(([x, z], i) => cyl(`pd-canopy-col-${i}`, x, z, 0.25, 3.6, 'column')),
  cyl('pd-lamp-nw', -40, -76, 0.3, 10, 'lamppost'),
  cyl('pd-lamp-ne', 40, -76, 0.3, 10, 'lamppost'),
  cyl('pd-lamp-sw', -40, 60, 0.3, 10, 'lamppost'),
  cyl('pd-lamp-se', 40, 60, 0.3, 10, 'lamppost'),

  // Outer unfinished stair core and a crossing bridge over the access lane.
  ...abandonedShell('pd-abb', 102, -58, 30, 24, 8),
  ...spanBridge('pd-bridge', -95, 0, 44, 5, 8),
  cyl('pd-radio-mast', 126, 60, 1.8, 32, 'radio-mast'),

  // Parking-side hangars, pavilion, arch and container stalls.
  ...hangar({ id: 'pd-hangar-nw', x: -110, z: -95, width: 30, depth: 24, height: 10, tunnel: 'x', doorWidth: 12, doorHeight: 6 }),
  ...openPavilion('pd-pav-se', 108, 102, 30, 22, 10, 3, 2),
  ...hangar({ id: 'pd-hangar-e', x: 112, z: -102, width: 30, depth: 22, height: 9, tunnel: 'z', doorWidth: 12, doorHeight: 6 }),
  ...archWay('pd-arch-w', -118, 98, 28, 8, 20, 18, 14),
  ...containerRows('pd-fill-w', [-112], [58, 72], 90, ['#bf5a2f', '#2f7584', '#d2a52c'])
];

const ruinWorksColliders: MapColliderDef[] = [
  ...hangar({ id: 'rw-hall-a', x: -70, z: -25, width: 50, depth: 55, height: 10, tunnel: 'x', doorWidth: 18, doorHeight: 7, roof: false }),
  ...hangar({ id: 'rw-hall-b', x: 72, z: 28, width: 48, depth: 48, height: 9, tunnel: 'x', doorWidth: 16, doorHeight: 6.5, roof: false }),
  box('rw-wall-n1', -15, -78, 40, 2, 8, 'ruin-wall'),
  box('rw-wall-n2', 42, -78, 28, 2, 10, 'ruin-wall'),
  box('rw-wall-s1', -25, 78, 46, 2, 7, 'ruin-wall'),
  box('rw-wall-s2', 55, 78, 30, 2, 9, 'ruin-wall'),
  box('rw-rubble', -42, 15, 8, 8, 2, 'stack'),
  cyl('rw-chimney', 105, -52, 2.2, 20, 'stack'),
  cyl('rw-lamp-w', -50, -90, 0.3, 10, 'lamppost'),
  cyl('rw-lamp-e', 50, -90, 0.3, 10, 'lamppost'),

  // Far ruin shell and a broken-span bridge over the sunken yard.
  ...abandonedShell('rw-abb', -118, 48, 34, 28, 10),
  ...spanBridge('rw-bridge', 88, -72, 46, 5, 7),
  box('rw-church-hall', 132, 110, 26, 16, 14, 'church'),
  box('rw-church-tower', 132, 128, 8, 8, 25, 'church'),

  // Extra open halls, sheds, shells and an outer arch.
  ...hangar({ id: 'rw-hall-nw2', x: -140, z: -100, width: 34, depth: 26, height: 10, tunnel: 'x', doorWidth: 14, doorHeight: 6.5, roof: false }),
  ...abandonedShell('rw-abb-e2', 140, -100, 30, 24, 10),
  ...openPavilion('rw-shed-sw', -150, 105, 30, 24, 11, 3, 2),
  ...openPavilion('rw-shed-s', 55, 116, 32, 22, 10, 3, 2),
  ...hangar({ id: 'rw-hall-n', x: -30, z: -120, width: 30, depth: 22, height: 9, tunnel: 'z', doorWidth: 12, doorHeight: 6, roof: false }),
  ...archWay('rw-arch-w', -155, 0, 28, 8, 22, 18, 15)
];

function steppedPyramid(
  prefix: string,
  x: number,
  z: number,
  sizes: number[],
  stepH: number
): BoxColliderDef[] {
  return sizes.map((size, i) =>
    box(`${prefix}-${i}`, x, z, size, size, stepH, 'pyramid', { y: i * stepH })
  );
}

const ALPINE_TREES: [number, number][] = [
  [-420, -300],
  [-380, -240],
  [-460, -160],
  [-390, -80],
  [-430, 40],
  [-360, 180],
  [-460, 300],
  [-380, 360],
  [420, -320],
  [470, -220],
  [390, -160],
  [450, -40],
  [410, 120],
  [460, 260],
  [380, 340],
  [440, 400],
  [-320, -120],
  [-280, -40],
  [-220, -200],
  [-140, -100],
  [-90, -50],
  [-30, -180],
  [40, -210],
  [120, -120],
  [180, -60],
  [260, -160],
  [340, -60],
  [420, 40],
  [300, 220],
  [200, 320],
  [60, 320],
  [-60, 260],
  [-180, 260],
  [-320, 220],
  [-380, 140],
  [-340, 20],
  [-300, -280],
  [-200, -320],
  [-100, -340],
  [20, -350],
  [140, -360],
  [260, -380],
  [360, -260],
  [220, -240],
  [-240, -160],
  [-160, -160],
  [-80, -140],
  [-40, -230],
  [-160, -60],
  [-240, -100],
  [-360, -220],
  [-340, 100],
  [-260, 100],
  [-200, 200],
  [-100, 180],
  [60, 160],
  [120, 60],
  [80, -40],
  [180, -200],
  [280, -240],
  [360, -180],
  [400, -80],
  [360, 120],
  [220, 160],
  [160, 260],
  [-220, 300],
  [300, -300],
  [-40, -300]
];

const alpineValleyColliders: MapColliderDef[] = [
  box('av-farmhouse', 60, -210, 26, 16, 8, 'village-house'),
  box('av-barn', 110, -210, 30, 18, 10, 'warehouse'),
  cyl('av-silo', 132, -210, 3.5, 14, 'stack'),
  ...hangar({ id: 'av-hangar', x: -80, z: -230, width: 36, depth: 26, height: 9, tunnel: 'z', doorWidth: 18, doorHeight: 6 }),
  box('av-control-tower', -120, -230, 8, 8, 16, 'village-house'),
  box('av-bridge', -150, 80, 10, 70, 2, 'bridge', { y: 6 }),
  cyl('av-bridge-support-a', -150, 50, 1.2, 6, 'column'),
  cyl('av-bridge-support-b', -150, 110, 1.2, 6, 'column'),
  cyl('av-turbine-a', -260, -260, 1.8, 48, 'wind-turbine'),
  cyl('av-turbine-b', -260, 0, 1.8, 48, 'wind-turbine'),
  cyl('av-turbine-c', -260, 220, 1.8, 48, 'wind-turbine'),
  ...ALPINE_TREES.map(([x, z], i) => cyl(`av-tree-${i}`, x, z, 0.5, 6, 'tree')),

  // Outlying unfinished barn frame and a high bridge across the side ravine.
  ...abandonedShell('av-abb', 460, 250, 40, 30, 12),
  ...spanBridge('av-bridge-far', 420, -260, 70, 8, 12, 1, 12),
  box('av-church-hall', 520, -182, 16, 24, 12, 'church', { yaw: 90 }),
  box('av-church-tower', 520, -204, 8, 8, 24, 'church'),

  // Broad valley coverage: outer barns, shells, pavilion, arch and a field hangar.
  ...abandonedShell('av-abb-ne', 600, 400, 46, 32, 13),
  ...hangar({ id: 'av-hangar-ne', x: 620, z: -380, width: 44, depth: 30, height: 12, tunnel: 'x', doorWidth: 18, doorHeight: 8 }),
  ...openPavilion('av-pav-sw', -620, 420, 44, 34, 14, 3, 2),
  ...abandonedShell('av-abb-nw', -620, -380, 40, 30, 12),
  ...hangar({ id: 'av-hangar-e', x: 420, z: 140, width: 38, depth: 28, height: 11, tunnel: 'z', doorWidth: 16, doorHeight: 7 }),
  ...archWay('av-arch-w', -430, 310, 40, 10, 26, 26, 18)
];

const DESERT_SPIRES: [string, number, number, number, number][] = [
  ['dm-spire-a', 360, -220, 8, 38],
  ['dm-spire-b', 380, 220, 10, 42],
  ['dm-spire-c', -420, 320, 12, 44],
  ['dm-spire-d', -360, -340, 9, 36],
  ['dm-spire-e', 420, -120, 7, 30],
  ['dm-spire-f', -150, -200, 7, 28],
  ['dm-spire-g', 160, -160, 7, 30],
  ['dm-spire-h', -120, 120, 5, 22],
  ['dm-spire-i', 120, 140, 6, 25],
  ['dm-spire-j', 340, 260, 9, 36],
  ['dm-spire-k', -420, -180, 8, 32],
  ['dm-spire-l', -320, -100, 7, 28],
  ['dm-spire-m', 480, 100, 8, 30],
  ['dm-spire-n', 30, 280, 5, 22]
];

const desertMesaColliders: MapColliderDef[] = [
  box('dm-mesa-w', -72, -140, 64, 220, 75, 'rock'),
  box('dm-mesa-e', 72, -140, 64, 220, 75, 'rock'),
  box('dm-mesa-roof', 0, -140, 208, 220, 35, 'rock', { y: 70 }),
  ...steppedPyramid('dm-pyramid-a', 220, 60, [60, 44, 28], 12),
  ...steppedPyramid('dm-pyramid-b', -220, 180, [50, 36, 22], 10),
  ...steppedPyramid('dm-pyramid-c', -260, -220, [40, 28, 16], 8),
  ...DESERT_SPIRES.map(([id, x, z, r, h]) => cyl(id, x, z, r, h, 'rock')),
  box('dm-boulder-a', -200, -40, 10, 10, 8, 'rock'),
  box('dm-boulder-b', -230, -80, 8, 8, 6, 'rock'),
  box('dm-boulder-c', 180, 180, 12, 12, 10, 'rock'),
  box('dm-boulder-d', 260, -260, 14, 14, 12, 'rock'),
  box('dm-boulder-e', -320, 300, 16, 16, 14, 'rock'),
  box('dm-boulder-f', 420, 0, 12, 12, 10, 'rock'),
  box('dm-boulder-g', -150, 260, 10, 10, 8, 'rock'),
  box('dm-boulder-h', 360, 320, 12, 12, 10, 'rock'),

  // Abandoned adobe shell and a desert rail bridge over the wash.
  ...abandonedShell('dm-adobe', -380, 60, 38, 28, 9),
  ...spanBridge('dm-bridge', 0, 190, 80, 6, 10, 1, 10),
  ...archWay('dm-signature-arch', 0, 285, 42, 10, 26, 28, 18),

  // Desert outposts, adobe shells, hangars and a sandstone arch.
  ...abandonedShell('dm-abb-se', 620, 420, 44, 30, 12),
  ...hangar({ id: 'dm-hangar-ne', x: 620, z: -400, width: 44, depth: 30, height: 11, tunnel: 'x', doorWidth: 18, doorHeight: 8 }),
  ...openPavilion('dm-pav-sw', -620, -360, 42, 32, 13, 3, 2),
  ...abandonedShell('dm-abb-nw', -640, 430, 40, 28, 11),
  ...hangar({ id: 'dm-hangar-w', x: -560, z: 180, width: 40, depth: 28, height: 10, tunnel: 'z', doorWidth: 16, doorHeight: 7 }),
  ...archWay('dm-arch-e', 520, 80, 40, 10, 26, 26, 18)
];

const VILLAGE_SIDE_HOUSES: [number, number][] = [
  [-260, -180], [-215, -180], [-260, -100], [-215, -100],
  [-260, 100], [-215, 100], [-260, 180], [-215, 180],
  [215, -180], [260, -180], [215, -100], [260, -100],
  [215, 100], [260, 100], [215, 180], [260, 180],
  [-170, -95], [170, -95], [-105, -110], [105, -110],
  [-170, 95], [170, 95], [-105, 110], [105, 110],
  [-45, -130], [45, -130], [-45, 130], [45, 130]
];

const VILLAGE_ROW_HOUSES: [number, number][] = [
  [-140, -215], [-70, -215], [70, -215], [140, -215],
  [-140, 215], [-70, 215], [70, 215], [140, 215]
];

const VILLAGE_TREES: [number, number][] = [
  [-90, -90], [90, -90], [-90, 90], [90, 90],
  [-190, 0], [190, 0], [-150, -170], [150, -170],
  [-150, 170], [150, 170], [0, -190], [0, 190],
  [-60, -50], [60, -50], [-60, 50], [60, 50],
  [-240, -140], [-240, -60], [-240, 60], [-240, 140],
  [-180, -140], [-180, -60], [-180, 60], [-180, 140],
  [240, -140], [240, -60], [240, 60], [240, 140],
  [180, -140], [180, -60], [180, 60], [180, 140],
  [-100, -180], [-35, -180], [35, -180], [100, -180],
  [-100, 180], [-35, 180], [35, 180], [100, 180],
  [-110, -70], [-110, 70], [110, -70], [110, 70],
  [-200, -60], [-200, 60], [200, -60], [200, 60],
  [-160, -30], [-160, 30], [160, -30], [160, 30],
  [-90, -160], [90, -160], [-90, 160], [90, 160],
  [-30, -110], [30, -110], [-30, 110], [30, 110],
  [-250, -40], [-250, 40], [250, -40], [250, 40],
  [-140, -12], [140, -12], [-140, 12], [140, 12],
  [-70, -140], [70, -140], [-70, 140], [70, 140]
];

const VILLAGE_CAR_COLORS = ['#b84a3c', '#3f6fa3', '#d1b24a', '#d7d9d6', '#3f7a58', '#7c8790'];

const villageColliders: MapColliderDef[] = [
  ...VILLAGE_SIDE_HOUSES.map(([x, z], i) => box(`sv-house-${i}`, x, z, 14, 11, 6, 'village-house')),
  ...VILLAGE_ROW_HOUSES.map(([x, z], i) => box(`sv-row-house-${i}`, x, z, 14, 11, 6, 'village-house')),
  box('sv-church', 40, -30, 18, 24, 10, 'village-house'),
  box('sv-church-tower', 40, -44, 6, 6, 18, 'village-house'),
  box('sv-shop', 60, 30, 14, 12, 6, 'village-house'),
  // Road-edge hedges, kept clear of the central cross-road and driveways.
  ...[-8, 8].flatMap((x, side) =>
    [-150, -95, 95, 150].map((z, j) =>
      box(`sv-hedge-${side}-${j}`, x, z, 0.9, 42, 0.8, 'hedge')
    )
  ),
  ...[-5.8, 5.8].flatMap((z, side) =>
    [-180, -110, 110, 180].map((x, j) =>
      box(`sv-hedge-cross-${side}-${j}`, x, z, 46, 0.9, 0.8, 'hedge')
    )
  ),
  // Parked cars in driveways beside the outer and row houses.
  ...([
    [-200, -168],
    [-200, 108],
    [200, -168],
    [200, 108],
    [-125, -200],
    [125, 200],
    [-200, -205],
    [-200, 205],
    [200, -205],
    [200, 205],
    [-130, -195],
    [130, -195],
    [-130, 195],
    [130, 195],
    [-190, -95],
    [190, -95],
    [-85, -130],
    [85, -130],
    [-85, 130],
    [85, 130]
  ] as [number, number][]).map(([x, z], i) =>
    box(`sv-car-${i}`, x, z, 4, 2, 1.5, 'car', { color: VILLAGE_CAR_COLORS[i % VILLAGE_CAR_COLORS.length] })
  ),
  ...VILLAGE_TREES.map(([x, z], i) => cyl(`sv-tree-${i}`, x, z, 0.45, 5, 'tree')),
  ...([-8.4, 8.4] as const).flatMap((x, side) =>
    [-170, -115, -55, 55, 115, 170].map((z, j) =>
      cyl(`sv-lamp-${side}-${j}`, x, z, 0.2, 6, 'lamppost')
    )
  ).slice(0, 10),

  // Outlying unfinished barn frame and a long bridge across the village pond.
  ...abandonedShell('sv-abb', -330, 60, 34, 26, 9),
  ...spanBridge('sv-pond-bridge', -160, -140, 86, 6, 7, 0.8, 4),
  cyl('sv-windmill', 320, -170, 3.4, 20, 'windmill'),

  // Outer farm buildings, open barns, a village green pavilion and arch.
  ...hangar({ id: 'sv-barn-se', x: 340, z: 240, width: 38, depth: 28, height: 10, tunnel: 'x', doorWidth: 16, doorHeight: 7 }),
  ...abandonedShell('sv-abb-sw', -340, 240, 36, 26, 10),
  ...hangar({ id: 'sv-barn-nw', x: -350, z: -230, width: 36, depth: 28, height: 10, tunnel: 'z', doorWidth: 16, doorHeight: 7 }),
  ...abandonedShell('sv-abb-ne', 350, -260, 36, 26, 10),
  ...openPavilion('sv-pav-s', 0, 265, 34, 24, 10, 3, 2),
  ...archWay('sv-arch-ne', 230, -230, 30, 8, 20, 20, 14)
];

const tinyHouseFurniture: [string, number, number, number, number, number][] = [
  ['sofa', -4.5, -4.5, 2.6, 0.9, 0.75],
  ['coffee-table', -3.5, -1.5, 1.2, 0.8, 0.45],
  ['tv-unit', -6.9, -2.5, 0.35, 1.6, 0.6],
  ['kitchen-counter', 4.5, -5.9, 4.2, 0.65, 0.9],
  ['fridge', 6.85, -5.9, 0.7, 0.7, 1.85],
  ['island', 3.5, -2.5, 1.6, 0.8, 0.9],
  ['bed', -4.5, 4.6, 2.2, 1.7, 0.5],
  ['wardrobe', -6.85, 4.8, 0.65, 1.8, 2.1],
  ['desk', -1.5, 5.8, 1.4, 0.6, 0.75],
  ['tub', 5.8, 5.4, 1.6, 0.8, 0.55],
  ['sink', 2, 5.9, 0.9, 0.5, 0.85],
  ['shelf', 6.85, 2.2, 0.3, 1.6, 1.4]
];

const tinyHouseColliders: MapColliderDef[] = [
  // Outer house walls with passable window and exterior-door openings.
  ...wallWithOpenings('th-wall-n', 0, -6.5, 'x', 15, 0.15, 2.7, 'house-wall', [
    { from: -4.48, to: -3.02, bottom: 1.05, top: 2.33 },
    { from: 3.02, to: 4.48, bottom: 1.05, top: 2.33 }
  ]),
  ...wallWithOpenings('th-wall-s', 0, 6.5, 'x', 15, 0.15, 2.7, 'house-wall', [
    { from: -4.48, to: -3.02, bottom: 1.05, top: 2.33 },
    { from: 3.02, to: 4.48, bottom: 1.05, top: 2.33 }
  ]),
  ...wallWithOpenings('th-wall-w', -7.5, 0, 'z', 13, 0.15, 2.7, 'house-wall', [
    { from: -5.85, to: -4.65, bottom: 1.05, top: 2.33 },
    { from: -3.5, to: -2.5, bottom: 0, top: 2.15 }
  ]),
  ...wallWithOpenings('th-wall-e', 7.5, 0, 'z', 13, 0.15, 2.7, 'house-wall', [
    { from: -2.5, to: -1.5, bottom: 0, top: 2.15 },
    { from: 3.55, to: 4.85, bottom: 1.05, top: 2.33 }
  ]),
  box('th-ceiling', 0, 0, 15, 13, 0.12, 'ceiling', { y: 2.7 }),
  box('th-wall-x-a', 0, -4.5, 0.15, 4, 2.7, 'house-wall'),
  box('th-wall-x-b', 0, 1, 0.15, 5, 2.7, 'house-wall'),
  box('th-wall-x-c', 0, 5.5, 0.15, 2, 2.7, 'house-wall'),
  box('th-wall-z-a', -5.5, 1.5, 4, 0.15, 2.7, 'house-wall'),
  box('th-wall-z-b', 0.25, 1.5, 5.5, 0.15, 2.7, 'house-wall'),
  box('th-wall-z-c', 5.75, 1.5, 3.5, 0.15, 2.7, 'house-wall'),
  ...tinyHouseFurniture.map(([name, x, z, w, d, h]) =>
    box(`th-furn-${name}`, x, z, w, d, h, 'furniture')
  )
];

const tinyFlatFurniture: [string, number, number, number, number, number][] = [
  ['sofa', -3.5, -4.2, 2.4, 0.85, 0.7],
  ['tv-unit', -5.85, -2.5, 0.3, 1.4, 0.55],
  ['coffee-table', -1.5, -2.5, 1.1, 0.6, 0.4],
  ['counter', -3.5, 4.7, 3.8, 0.6, 0.9],
  ['fridge', -5.85, 4.7, 0.65, 0.65, 1.8],
  ['island', -1, 3, 1.4, 0.7, 0.9],
  ['bed', 4, 3.2, 1.6, 2, 0.5],
  ['wardrobe', 5.75, 4.5, 0.6, 1.4, 2],
  ['tub', 4.7, -4.2, 1.5, 0.8, 0.5],
  ['sink', 2.2, -4.6, 0.8, 0.5, 0.85]
];

const tinyFlatColliders: MapColliderDef[] = [
  // Outer flat walls with passable window and exterior-door openings.
  ...wallWithOpenings('tf-wall-n', 0, -5, 'x', 12, 0.12, 2.6, 'house-wall', [
    { from: -3.73, to: -2.27, bottom: 1.05, top: 2.33 },
    { from: 2.27, to: 3.73, bottom: 1.05, top: 2.33 }
  ]),
  ...wallWithOpenings('tf-wall-s', 0, 5, 'x', 12, 0.12, 2.6, 'house-wall', [
    { from: -3.73, to: -2.27, bottom: 1.05, top: 2.33 },
    { from: 2.27, to: 3.73, bottom: 1.05, top: 2.33 }
  ]),
  ...wallWithOpenings('tf-wall-w', -6, 0, 'z', 10, 0.12, 2.6, 'house-wall', [
    { from: 0.55, to: 1.85, bottom: 1.05, top: 2.33 },
    { from: 2.3, to: 3.3, bottom: 0, top: 2.15 }
  ]),
  ...wallWithOpenings('tf-wall-e', 6, 0, 'z', 10, 0.12, 2.6, 'house-wall', [
    { from: -3.15, to: -1.85, bottom: 1.05, top: 2.33 },
    { from: 0, to: 1, bottom: 0, top: 2.15 }
  ]),
  box('tf-ceiling', 0, 0, 12, 10, 0.1, 'ceiling', { y: 2.6 }),
  box('tf-wall-x-a', 1.5, -3, 0.12, 4, 2.6, 'house-wall'),
  box('tf-wall-x-b', 1.5, 1.5, 0.12, 3, 2.6, 'house-wall'),
  box('tf-wall-x-c', 1.5, 4.5, 0.12, 1, 2.6, 'house-wall'),
  box('tf-wall-z-a', -4, 0, 4, 0.12, 2.6, 'house-wall'),
  box('tf-wall-z-b', 0.25, 0, 2.5, 0.12, 2.6, 'house-wall'),
  ...tinyFlatFurniture.map(([name, x, z, w, d, h]) =>
    box(`tf-furn-${name}`, x, z, w, d, h, 'furniture')
  )
];

const foundryTerrain = createTerrain('foundry-yard', foundryColliders);
const foundryCollidersLifted = liftColliders(foundryColliders, foundryTerrain);
const harborTerrain = createTerrain('harbor-terminal', harborColliders);
const harborCollidersLifted = liftColliders(harborColliders, harborTerrain);
const metroPlazaTerrain = createTerrain('metro-plaza', metroPlazaColliders);
const metroPlazaCollidersLifted = liftColliders(metroPlazaColliders, metroPlazaTerrain);
const cedarParkTerrain = createTerrain('cedar-park', cedarParkColliders);
const cedarParkCollidersLifted = liftColliders(cedarParkColliders, cedarParkTerrain);
const freightDepotTerrain = createTerrain('freight-depot', freightDepotColliders);
const freightDepotCollidersLifted = liftColliders(freightDepotColliders, freightDepotTerrain);
const parkingDeckTerrain = createTerrain('parking-deck', parkingDeckColliders);
const parkingDeckCollidersLifted = liftColliders(parkingDeckColliders, parkingDeckTerrain);
const ruinWorksTerrain = createTerrain('ruin-works', ruinWorksColliders);
const ruinWorksCollidersLifted = liftColliders(ruinWorksColliders, ruinWorksTerrain);
const alpineValleyTerrain = createTerrain('alpine-valley', alpineValleyColliders);
const alpineValleyCollidersLifted = liftColliders(alpineValleyColliders, alpineValleyTerrain);
const desertMesaTerrain = createTerrain('desert-mesa', desertMesaColliders);
const desertMesaCollidersLifted = liftColliders(desertMesaColliders, desertMesaTerrain);
const villageTerrain = createTerrain('suburb-village', villageColliders);
const villageCollidersLifted = liftColliders(villageColliders, villageTerrain);

function buildPlaneColliders(id: PlaneMapId): MapColliderDef[] {
  const layout = PLANE_LAYOUTS[id];
  const af = layout.airfield;
  const out: MapColliderDef[] = [];
  const apronX = af.x + af.width / 2 + 130;
  for (const [i, dz] of [-320, 0, 320].entries()) {
    out.push(
      ...hangar({
        id: `${id}-hangar-${i}`,
        x: apronX,
        z: af.z + dz,
        width: 72,
        depth: 32,
        height: 13,
        tunnel: 'x',
        doorWidth: 24,
        doorHeight: 8.5
      })
    );
  }
  const terminalX = af.x - af.width / 2 - 96;
  const terminalZ = af.z - af.length / 2 + 190;
  out.push(
    box(
      `${id}-terminal`,
      terminalX,
      terminalZ,
      44,
      28,
      11,
      id === 'canyon-coast' ? 'adobe-house' : 'village-house'
    )
  );
  out.push(box(`${id}-tower`, af.x - af.width / 2 - 72, af.z + af.length / 2 - 250, 17, 17, 34, 'city-building'));

  for (const village of layout.villages) {
    const tag = village.style === 'adobe' ? 'adobe-house' : village.style === 'farm' ? 'barn' : 'village-house';
    for (const [i, h] of villageHouseSpecs(village, id).entries()) {
      out.push(
        box(`${id}-${village.style}-${Math.round(village.x)}-${i}`, h.x, h.z, h.width, h.depth, h.height, tag, {
          yaw: h.yaw
        })
      );
    }
    out.push(
      ...openPavilion(
        `${id}-${village.style}-pavilion-${Math.round(village.x)}`,
        village.x,
        village.z,
        20,
        14,
        8,
        2,
        2
      )
    );
  }

  for (const [i, landmark] of layout.landmarks.entries()) {
    if (landmark.kind === 'turbine') {
      out.push(cyl(`${id}-turbine-${i}`, landmark.x, landmark.z, 4, landmark.height, 'wind-turbine'));
    } else {
      out.push(cyl(`${id}-mast-${i}`, landmark.x, landmark.z, 2.8, landmark.height, 'radio-mast'));
    }
  }

  if (id === 'granite-ridge') {
    let cragSeed = 0x6772;
    const cragRnd = (): number => {
      cragSeed = (Math.imul(cragSeed, 1664525) + 1013904223) >>> 0;
      return cragSeed / 4294967296;
    };
    let placed = 0;
    let tries = 0;
    while (placed < 12 && tries < 600) {
      tries++;
      const cx = -1700 + cragRnd() * 3600;
      const cz = -2700 + cragRnd() * 3200;
      const wdx = (cx + 420) / 300;
      const wdz = (cz - 520) / 220;
      if (wdx * wdx + wdz * wdz <= 1) continue;
      if (layout.villages.some((v) => Math.hypot(cx - v.x, cz - v.z) <= v.radius + 90)) {
        continue;
      }
      const radius = 8 + cragRnd() * 9;
      const height = 35 + cragRnd() * 75;
      out.push(cyl(`granite-crag-${placed}`, cx, cz, radius, height, 'rock'));
      placed++;
    }
    out.push(
      box('granite-hotel', 360, 3080, 24, 14, 9, 'chalet'),
      box('granite-hut-1', -1350, 300, 7, 6, 4, 'chalet'),
      box('granite-hut-2', 450, 1400, 7, 6, 4, 'chalet'),
      box('granite-hut-3', -250, -2200, 6, 5, 4, 'chalet'),
      box('granite-cable-base', 0, 3300, 10, 8, 5, 'chalet'),
      box('granite-cable-top', -250, -1250, 10, 8, 5, 'chalet'),
      cyl('granite-windsock-pole', 120, 3600, 0.22, 8, 'column'),
      cyl('granite-radio-mast', -300, 3000, 0.8, 45, 'radio-mast')
    );
    for (let k = 1; k <= 6; k++) {
      const f = k / 7;
      out.push(
        cyl(
          `granite-pylon-${k}`,
          -250 * f,
          3300 + (-1250 - 3300) * f,
          0.8,
          28,
          'pylon'
        )
      );
    }
    const carColors = ['#b84a3c', '#3f6fa3', '#d1b24a', '#5c6a70', '#d7d9d6', '#3f7a58'];
    const carOffsets: [number, number][] = [
      [-24, 12],
      [24, 12],
      [-24, -12],
      [24, -12],
      [-36, 0],
      [36, 0]
    ];
    carOffsets.forEach(([dx, dz], i) => {
      out.push(
        box(`granite-car-${i}`, 240 + dx, 3150 + dz, 4, 2, 1.5, 'car', {
          yaw: i % 2 === 0 ? 0 : 90,
          color: carColors[i]
        })
      );
    });
  }
  if (id === 'alpine-fjord') {
    out.push(
      box('alpine-fjord-bridge', -1263, 0, 760, 12, 1.4, 'bridge', { y: 38 }),
      box('alpine-fjord-bridge-rail-a', -1263, -5.8, 760, 0.5, 1.2, 'bridge', { y: 39.4 }),
      box('alpine-fjord-bridge-rail-b', -1263, 5.8, 760, 0.5, 1.2, 'bridge', { y: 39.4 })
    );
  } else if (id === 'canyon-coast') {
    out.push(
      box('canyon-coast-bridge', -1080, 0, 400, 14, 1.5, 'bridge', { y: 26 }),
      box('canyon-coast-bridge-rail-a', -1080, -6.8, 400, 0.6, 1.2, 'bridge', { y: 27.5 }),
      box('canyon-coast-bridge-rail-b', -1080, 6.8, 400, 0.6, 1.2, 'bridge', { y: 27.5 })
    );
  } else if (id === 'riverlands') {
    out.push(
      box('riverlands-bridge', -920, 500, 380, 12, 1.4, 'bridge', { y: 15 }),
      box('riverlands-bridge-rail-a', -920, 494.2, 380, 0.5, 1.2, 'bridge', { y: 16.4 }),
      box('riverlands-bridge-rail-b', -920, 505.8, 380, 0.5, 1.2, 'bridge', { y: 16.4 })
    );
  }
  return out;
}

const planeColliders: Record<PlaneMapId, MapColliderDef[]> = {
  'alpine-fjord': buildPlaneColliders('alpine-fjord'),
  'canyon-coast': buildPlaneColliders('canyon-coast'),
  riverlands: buildPlaneColliders('riverlands'),
  'granite-ridge': buildPlaneColliders('granite-ridge')
};
const planeTerrain: Record<PlaneMapId, TerrainSampler | null> = {
  'alpine-fjord': createTerrain('alpine-fjord', planeColliders['alpine-fjord']),
  'canyon-coast': createTerrain('canyon-coast', planeColliders['canyon-coast']),
  riverlands: createTerrain('riverlands', planeColliders.riverlands),
  'granite-ridge': createTerrain('granite-ridge', planeColliders['granite-ridge'])
};
const planeCollidersLifted: Record<PlaneMapId, MapColliderDef[]> = {
  'alpine-fjord': liftColliders(planeColliders['alpine-fjord'], planeTerrain['alpine-fjord']),
  'canyon-coast': liftColliders(planeColliders['canyon-coast'], planeTerrain['canyon-coast']),
  riverlands: liftColliders(planeColliders.riverlands, planeTerrain.riverlands),
  'granite-ridge': liftColliders(planeColliders['granite-ridge'], planeTerrain['granite-ridge'])
};
void PLANE_MAP_IDS;

export const MAP_DEFS: Record<MapId, MapDef> = {
  'foundry-yard': {
    id: 'foundry-yard',
    name: 'Foundry Yard',
    bounds: MAP_BOUNDS['foundry-yard'],
    spawn: { x: 0, z: 0, yaw: 0 },
    apron: { minX: -20, maxX: 20, minZ: 10, maxZ: 50 },
    colliders: foundryCollidersLifted,
    terrain: foundryTerrain,
    render: {
      groundStyle: 'industrial',
      skyTop: '#7d95a5',
      skyUpper: '#b8c8d1',
      skyHorizon: '#e3e9ea',
      skyLower: '#8f9998',
      background: '#b7c4cc',
      fogColor: '#bcc8cf',
      fogNear: 130,
      fogFar: 470,
      hemiSky: '#eef5f9',
      hemiGround: '#898a80',
      ambient: 1.75,
      sunColor: '#fff8e8',
      sunIntensity: 1.9,
      sunPos: [55, 90, 45],
      fenceColor: '#596063',
      cloudiness: 0.4,
      sunDisc: true,
      decor: 'industrial'
    }
  },
  'harbor-terminal': {
    id: 'harbor-terminal',
    name: 'Harbor Terminal',
    bounds: MAP_BOUNDS['harbor-terminal'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: harborCollidersLifted,
    terrain: harborTerrain,
    render: {
      groundStyle: 'harbor',
      skyTop: '#0d2233',
      skyUpper: '#38637c',
      skyHorizon: '#e59a63',
      skyLower: '#163543',
      background: '#294b60',
      fogColor: '#37596b',
      fogNear: 95,
      fogFar: 390,
      hemiSky: '#8eb8ce',
      hemiGround: '#33474f',
      ambient: 1.25,
      sunColor: '#ffc08c',
      sunIntensity: 1.4,
      sunPos: [-70, 55, 30],
      fenceColor: '#9fae9f',
      cloudiness: 0.25,
      sunDisc: true,
      water: { kind: 'harbor', edgeZ: -55 },
      pointLights: [
        { x: -53, y: 9.5, z: 0, color: '#ffab5e', intensity: 65, distance: 62 },
        { x: 53, y: 9.5, z: 0, color: '#ff9f52', intensity: 65, distance: 62 },
        { x: -53, y: 9.5, z: -45, color: '#ffb36e', intensity: 58, distance: 62 },
        { x: 53, y: 9.5, z: 45, color: '#ffa45e', intensity: 58, distance: 62 },
        { x: 0, y: 12, z: -51, color: '#ffd29a', intensity: 55, distance: 62 }
      ],
      decor: 'harbor'
    }
  },
  'metro-plaza': {
    id: 'metro-plaza',
    name: 'Metro Plaza',
    bounds: MAP_BOUNDS['metro-plaza'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: metroPlazaCollidersLifted,
    terrain: metroPlazaTerrain,
    render: {
      groundStyle: 'city',
      skyTop: '#294b6b',
      skyUpper: '#5f7f99',
      skyHorizon: '#e3c9a8',
      skyLower: '#8e8a80',
      background: '#6f8597',
      fogColor: '#9fb0bd',
      fogNear: 120,
      fogFar: 430,
      hemiSky: '#d7e5f0',
      hemiGround: '#4d5055',
      ambient: 1.45,
      sunColor: '#ffe3ba',
      sunIntensity: 1.8,
      sunPos: [70, 85, 35],
      fenceColor: '#3d4650',
      cloudiness: 0.32,
      sunDisc: true,
      decor: 'city'
    }
  },
  'cedar-park': {
    id: 'cedar-park',
    name: 'Cedar Park',
    bounds: MAP_BOUNDS['cedar-park'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: cedarParkCollidersLifted,
    terrain: cedarParkTerrain,
    render: {
      groundStyle: 'park',
      skyTop: '#3e6f9e',
      skyUpper: '#83a9c6',
      skyHorizon: '#f1c27d',
      skyLower: '#7d8e62',
      background: '#7397b2',
      fogColor: '#cbd3bd',
      fogNear: 130,
      fogFar: 430,
      hemiSky: '#dbe7cd',
      hemiGround: '#4d5a3c',
      ambient: 1.35,
      sunColor: '#ffd9a0',
      sunIntensity: 1.75,
      sunPos: [-60, 80, 40],
      fenceColor: '#5d6c4c',
      cloudiness: 0.48,
      sunDisc: true,
      water: { kind: 'pond', x: -40, z: -55, width: 32, depth: 24 },
      paths: [
        { x: 20, z: 0, width: 5, depth: 120, yaw: 0, color: '#c9b48a' },
        { x: 0, z: 5, width: 110, depth: 4, yaw: 0, color: '#c9b48a' }
      ],
      decor: 'park'
    }
  },
  'freight-depot': {
    id: 'freight-depot',
    name: 'Freight Depot',
    bounds: MAP_BOUNDS['freight-depot'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: freightDepotCollidersLifted,
    terrain: freightDepotTerrain,
    render: {
      groundStyle: 'warehouse',
      skyTop: '#465763',
      skyUpper: '#7b8e98',
      skyHorizon: '#c6d0d1',
      skyLower: '#737c7a',
      background: '#727f85',
      fogColor: '#949fa1',
      fogNear: 95,
      fogFar: 340,
      hemiSky: '#e7ece8',
      hemiGround: '#6d7069',
      ambient: 1.55,
      sunColor: '#fff4dd',
      sunIntensity: 1.6,
      sunPos: [40, 70, 20],
      fenceColor: '#4f585b',
      cloudiness: 0.34,
      sunDisc: true,
      decor: 'warehouse'
    }
  },
  'parking-deck': {
    id: 'parking-deck',
    name: 'Parking Deck',
    bounds: MAP_BOUNDS['parking-deck'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: parkingDeckCollidersLifted,
    terrain: parkingDeckTerrain,
    render: {
      groundStyle: 'parking',
      skyTop: '#1c2433',
      skyUpper: '#39485f',
      skyHorizon: '#f0a06a',
      skyLower: '#343b45',
      background: '#303c4c',
      fogColor: '#4b5667',
      fogNear: 85,
      fogFar: 300,
      hemiSky: '#a9bcd2',
      hemiGround: '#212832',
      ambient: 1.25,
      sunColor: '#ffc38a',
      sunIntensity: 1.35,
      sunPos: [-65, 50, 25],
      fenceColor: '#7a8491',
      cloudiness: 0.2,
      sunDisc: true,
      pointLights: [
        { x: -18, y: 6, z: -50, color: '#eaf2ff', intensity: 45, distance: 32 },
        { x: 18, y: 6, z: -50, color: '#eaf2ff', intensity: 45, distance: 32 },
        { x: -18, y: 6, z: -26, color: '#eaf2ff', intensity: 45, distance: 32 },
        { x: 18, y: 6, z: -26, color: '#eaf2ff', intensity: 45, distance: 32 },
        { x: -50, y: 3.1, z: 30, color: '#ffe3b0', intensity: 30, distance: 25 }
      ],
      decor: 'parking'
    }
  },
  'ruin-works': {
    id: 'ruin-works',
    name: 'Ruin Works',
    bounds: MAP_BOUNDS['ruin-works'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: ruinWorksCollidersLifted,
    terrain: ruinWorksTerrain,
    render: {
      groundStyle: 'ruins',
      skyTop: '#5b6972',
      skyUpper: '#96a4a5',
      skyHorizon: '#dacdb4',
      skyLower: '#777a66',
      background: '#85918e',
      fogColor: '#adafa0',
      fogNear: 100,
      fogFar: 360,
      hemiSky: '#e6ebdf',
      hemiGround: '#5a5846',
      ambient: 1.4,
      sunColor: '#ffe9c7',
      sunIntensity: 1.5,
      sunPos: [50, 75, -30],
      fenceColor: '#736a59',
      cloudiness: 0.28,
      sunDisc: true,
      decor: 'ruins'
    }
  },
  'alpine-valley': {
    id: 'alpine-valley',
    name: 'Alpine Valley',
    bounds: MAP_BOUNDS['alpine-valley'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: alpineValleyCollidersLifted,
    terrain: alpineValleyTerrain,
    render: {
      groundStyle: 'farm',
      skyTop: '#4a7fb1',
      skyUpper: '#8fb6d6',
      skyHorizon: '#f4d8a8',
      skyLower: '#7d9360',
      background: '#7fa3bd',
      fogColor: '#c8d6cf',
      fogNear: 180,
      fogFar: 1500,
      hemiSky: '#e4eef3',
      hemiGround: '#53663f',
      ambient: 1.45,
      sunColor: '#ffe2ad',
      sunIntensity: 1.8,
      sunPos: [180, 260, 120],
      fenceColor: '#66735a',
      cloudiness: 0.5,
      sunDisc: true,
      water: { kind: 'pond', x: -260, z: 150, width: 240, depth: 150 },
      paths: [
        { x: 0, z: -40, width: 26, depth: 260, yaw: 0, color: '#3d4245' },
        { x: 30, z: -40, width: 8, depth: 200, yaw: 0, color: '#51575a' },
        { x: -150, z: 80, width: 6, depth: 420, yaw: 0, color: '#b9a27a' }
      ],
      overviewCamera: { position: [0, 380, 620], target: [0, 25, -40] },
      decor: 'airfield'
    }
  },
  'desert-mesa': {
    id: 'desert-mesa',
    name: 'Red Mesa',
    bounds: MAP_BOUNDS['desert-mesa'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: desertMesaCollidersLifted,
    terrain: desertMesaTerrain,
    render: {
      groundStyle: 'desert',
      skyTop: '#2f648c',
      skyUpper: '#7fa7c7',
      skyHorizon: '#f3c59a',
      skyLower: '#b07a52',
      background: '#c48a5c',
      fogColor: '#d9b38c',
      fogNear: 160,
      fogFar: 1300,
      hemiSky: '#f1e3cf',
      hemiGround: '#6b4f38',
      ambient: 1.4,
      sunColor: '#ffd9a0',
      sunIntensity: 1.9,
      sunPos: [-180, 240, 100],
      fenceColor: '#8c6c52',
      cloudiness: 0.25,
      sunDisc: true,
      paths: [
        { x: 0, z: -140, width: 30, depth: 300, yaw: 0, color: '#4b4038' },
        { x: 220, z: 40, width: 8, depth: 360, yaw: 0, color: '#8c7458' }
      ],
      overviewCamera: { position: [0, 380, 600], target: [0, 25, -40] },
      decor: 'desert'
    }
  },
  'suburb-village': {
    id: 'suburb-village',
    name: 'Maple Village',
    bounds: MAP_BOUNDS['suburb-village'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: villageCollidersLifted,
    terrain: villageTerrain,
    render: {
      groundStyle: 'suburb',
      skyTop: '#5587b5',
      skyUpper: '#9bbdd8',
      skyHorizon: '#f0d5a6',
      skyLower: '#7b8f67',
      background: '#86a8c0',
      fogColor: '#cbd5cd',
      fogNear: 140,
      fogFar: 800,
      hemiSky: '#e7efe7',
      hemiGround: '#586346',
      ambient: 1.45,
      sunColor: '#ffe1b0',
      sunIntensity: 1.7,
      sunPos: [120, 180, 80],
      fenceColor: '#5f6a56',
      cloudiness: 0.45,
      sunDisc: true,
      water: { kind: 'pond', x: -160, z: -140, width: 84, depth: 56 },
      paths: [
        { x: 0, z: 0, width: 12, depth: 420, yaw: 0, color: '#3f4448' },
        { x: 0, z: 0, width: 420, depth: 10, yaw: 0, color: '#3f4448' },
        { x: 9, z: 0, width: 2, depth: 420, yaw: 0, color: '#a9aaa2' },
        { x: 0, z: 7, width: 420, depth: 2, yaw: 0, color: '#a9aaa2' }
      ],
      pointLights: [
        { x: -90, y: 5, z: -70, color: '#ffd6a0', intensity: 55, distance: 70 },
        { x: 90, y: 5, z: -70, color: '#ffd6a0', intensity: 55, distance: 70 },
        { x: -90, y: 5, z: 70, color: '#ffd6a0', intensity: 55, distance: 70 },
        { x: 90, y: 5, z: 70, color: '#ffd6a0', intensity: 55, distance: 70 }
      ],
      overviewCamera: { position: [0, 280, 430], target: [0, 10, 0] },
      decor: 'village'
    }
  },
  'tiny-house': {
    id: 'tiny-house',
    name: 'Tiny House',
    bounds: MAP_BOUNDS['tiny-house'],
    spawn: { x: -3, z: -2.6, yaw: 0 },
    colliders: tinyHouseColliders,
    render: {
      groundStyle: 'wood',
      indoor: true,
      fence: false,
      skyTop: '#9aa7ad',
      skyUpper: '#c4cdd0',
      skyHorizon: '#e8e4da',
      skyLower: '#a79c8c',
      background: '#b9c2c4',
      fogColor: '#d5d8d2',
      fogNear: 6,
      fogFar: 35,
      hemiSky: '#fff3dd',
      hemiGround: '#6f6250',
      ambient: 1.5,
      sunColor: '#ffe9c7',
      sunIntensity: 1.2,
      sunPos: [8, 12, 6],
      fenceColor: '#000000',
      pointLights: [
        { x: -3.75, y: 2.45, z: -2.5, color: '#ffe8c4', intensity: 8, distance: 10 },
        { x: 3.75, y: 2.45, z: -2.5, color: '#ffe8c4', intensity: 8, distance: 10 },
        { x: -3.5, y: 2.45, z: 4, color: '#ffe8c4', intensity: 8, distance: 10 },
        { x: 3.5, y: 2.45, z: 4, color: '#ffe8c4', intensity: 8, distance: 10 }
      ],
      overviewCamera: { position: [0, 14, 11], target: [0, 0.5, 0] },
      decor: 'indoor'
    }
  },
  'tiny-flat': {
    id: 'tiny-flat',
    name: 'Tiny Flat',
    bounds: MAP_BOUNDS['tiny-flat'],
    spawn: { x: -2, z: -2, yaw: 0 },
    colliders: tinyFlatColliders,
    render: {
      groundStyle: 'carpet',
      indoor: true,
      fence: false,
      skyTop: '#a4aeb4',
      skyUpper: '#c9d1d3',
      skyHorizon: '#e9e3d8',
      skyLower: '#9f958a',
      background: '#bcc4c6',
      fogColor: '#d8dad5',
      fogNear: 5,
      fogFar: 28,
      hemiSky: '#fff1dc',
      hemiGround: '#6b6153',
      ambient: 1.5,
      sunColor: '#ffe6c4',
      sunIntensity: 1.1,
      sunPos: [7, 10, 5],
      fenceColor: '#000000',
      pointLights: [
        { x: -3, y: 2.35, z: -2.5, color: '#ffe8c4', intensity: 7, distance: 8 },
        { x: 3.8, y: 2.35, z: -2.5, color: '#ffe8c4', intensity: 7, distance: 8 },
        { x: -3, y: 2.35, z: 2.5, color: '#ffe8c4', intensity: 7, distance: 8 },
        { x: 3.8, y: 2.35, z: 2.5, color: '#ffe8c4', intensity: 7, distance: 8 }
      ],
      overviewCamera: { position: [0, 11, 9], target: [0, 0.4, 0] },
      decor: 'indoor'
    }
  }
  ,
  'alpine-fjord': {
    id: 'alpine-fjord',
    name: 'Alpine Fjord',
    bounds: MAP_BOUNDS['alpine-fjord'],
    spawn: { x: 0, z: 660, yaw: 0 },
    colliders: planeCollidersLifted['alpine-fjord'],
    terrain: planeTerrain['alpine-fjord'],
    planeOnly: true,
    render: {
      groundStyle: 'alpine',
      skyTop: '#3568a0',
      skyUpper: '#7ea7ca',
      skyHorizon: '#e8dcc6',
      skyLower: '#8d9d8a',
      background: '#7fa3bd',
      fogColor: '#c3d2d6',
      fogNear: 420,
      fogFar: 10500,
      hemiSky: '#e2eef5',
      hemiGround: '#4f6040',
      ambient: 1.5,
      sunColor: '#ffe6bf',
      sunIntensity: 1.9,
      sunPos: [900, 1600, 700],
      fenceColor: '#66735a',
      fence: false,
      decor: 'alpine-fjord',
      cameraNear: 0.3,
      cameraFar: 18000,
      skyRadius: 11500,
      shadowFollow: true,
      cloudiness: 0.65,
      sunDisc: true,
      overviewCamera: { position: [1800, 1100, 2200], target: [0, 30, 0] }
    }
  },
  'canyon-coast': {
    id: 'canyon-coast',
    name: 'Canyon Coast',
    bounds: MAP_BOUNDS['canyon-coast'],
    spawn: { x: 0, z: 710, yaw: 0 },
    colliders: planeCollidersLifted['canyon-coast'],
    terrain: planeTerrain['canyon-coast'],
    planeOnly: true,
    render: {
      groundStyle: 'canyon',
      skyTop: '#3d5f8a',
      skyUpper: '#8fa8c4',
      skyHorizon: '#f6c58f',
      skyLower: '#9b7255',
      background: '#b58a66',
      fogColor: '#dcb892',
      fogNear: 380,
      fogFar: 10000,
      hemiSky: '#f1e3cf',
      hemiGround: '#6b4c38',
      ambient: 1.45,
      sunColor: '#ffd9a6',
      sunIntensity: 1.95,
      sunPos: [-1000, 1300, 600],
      fenceColor: '#8c6c52',
      fence: false,
      decor: 'canyon-coast',
      cameraNear: 0.3,
      cameraFar: 17000,
      skyRadius: 11500,
      shadowFollow: true,
      cloudiness: 0.3,
      sunDisc: true,
      overviewCamera: { position: [1800, 950, 2200], target: [0, 35, 0] }
    }
  },
  riverlands: {
    id: 'riverlands',
    name: 'Riverlands',
    bounds: MAP_BOUNDS.riverlands,
    spawn: { x: 0, z: 660, yaw: 0 },
    colliders: planeCollidersLifted.riverlands,
    terrain: planeTerrain.riverlands,
    planeOnly: true,
    render: {
      groundStyle: 'riverlands',
      skyTop: '#4c86bd',
      skyUpper: '#95bddb',
      skyHorizon: '#e9e0c8',
      skyLower: '#8fa36d',
      background: '#7fa3bd',
      fogColor: '#cad7cc',
      fogNear: 450,
      fogFar: 10500,
      hemiSky: '#e8f1ed',
      hemiGround: '#566447',
      ambient: 1.5,
      sunColor: '#ffe8c0',
      sunIntensity: 1.85,
      sunPos: [700, 1400, 900],
      fenceColor: '#5f6a56',
      fence: false,
      decor: 'riverlands',
      cameraNear: 0.3,
      cameraFar: 17000,
      skyRadius: 11500,
      shadowFollow: true,
      cloudiness: 0.45,
      sunDisc: true,
      overviewCamera: { position: [1700, 900, 2000], target: [0, 20, 0] }
    }
  },
  'granite-ridge': {
    id: 'granite-ridge',
    name: 'Granite Ridge',
    bounds: MAP_BOUNDS['granite-ridge'],
    spawn: { x: 0, z: 3600, yaw: 0 },
    colliders: planeCollidersLifted['granite-ridge'],
    terrain: planeTerrain['granite-ridge'],
    planeOnly: true,
    render: {
      groundStyle: 'alpine',
      skyTop: '#315f96',
      skyUpper: '#7aa3c4',
      skyHorizon: '#e9dcc7',
      skyLower: '#8a9a8b',
      background: '#7da1bb',
      fogColor: '#c6d3d6',
      fogNear: 450,
      fogFar: 11000,
      hemiSky: '#e6f0f5',
      hemiGround: '#4e5d44',
      ambient: 1.5,
      sunColor: '#ffe7c4',
      sunIntensity: 1.9,
      sunPos: [1100, 1700, 800],
      fenceColor: '#68735d',
      fence: false,
      decor: 'granite-ridge',
      cameraNear: 0.3,
      cameraFar: 19000,
      skyRadius: 12000,
      shadowFollow: true,
      cloudiness: 0.55,
      sunDisc: true,
      cableLines: [{ from: [0, 3300], to: [-250, -1250], towerCount: 6, heightM: 28 }],
      paths: [
        { x: 0, z: 3150, width: 10, depth: 520, yaw: 0, color: '#8f7f64' },
        { x: -140, z: 2770, width: 9, depth: 260, yaw: 35, color: '#8f7f64' },
        { x: -370, z: 2450, width: 9, depth: 290, yaw: 55, color: '#8f7f64' },
        { x: -640, z: 2170, width: 9, depth: 290, yaw: 35, color: '#8f7f64' },
        { x: -820, z: 1890, width: 9, depth: 250, yaw: -25, color: '#8f7f64' },
        { x: -760, z: 1550, width: 9, depth: 260, yaw: -50, color: '#8f7f64' },
        { x: -980, z: 1260, width: 9, depth: 300, yaw: 40, color: '#8f7f64' },
        { x: -1180, z: 980, width: 8, depth: 250, yaw: 45, color: '#8f7f64' },
        { x: -1420, z: 900, width: 7, depth: 200, yaw: 20, color: '#8f7f64' }
      ],
      overviewCamera: { position: [2400, 1700, 3200], target: [0, 500, -600] }
    }
  }
};

export function getMapDef(id: MapId): MapDef {
  return MAP_DEFS[id];
}

export function colliderFootprintDistance(
  a: { x: number; z: number },
  b: { x: number; z: number },
  c: MapColliderDef
): number {
  // Distance between segment ab and the horizontal footprint of a collider.
  if (c.kind === 'cylinder') {
    return distancePointSegment(c.x, c.z, a.x, a.z, b.x, b.z) - c.radius;
  }
  // Sample segment densely and transform into the rotated box's local frame.
  const halfW = c.width / 2;
  const halfD = c.depth / 2;
  const ang = (-c.yaw * Math.PI) / 180;
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);
  let best = Number.POSITIVE_INFINITY;
  const steps = 96;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const px = a.x + (b.x - a.x) * t - c.x;
    const pz = a.z + (b.z - a.z) * t - c.z;
    const lx = px * cos - pz * sin;
    const lz = px * sin + pz * cos;
    const dx = Math.max(Math.abs(lx) - halfW, 0);
    const dz = Math.max(Math.abs(lz) - halfD, 0);
    const dist = Math.hypot(dx, dz);
    if (dist < best) best = dist;
  }
  return best;
}

export function distancePointSegment(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = bx - ax;
  const dz = bz - az;
  const len2 = dx * dx + dz * dz;
  if (len2 === 0) return Math.hypot(px - ax, pz - az);
  let t = ((px - ax) * dx + (pz - az) * dz) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}
