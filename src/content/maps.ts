import type { MapId } from '../data/schemas';
import { MAP_BOUNDS } from '../data/constants';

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
  | 'ruin-wall';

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
  groundStyle: 'industrial' | 'harbor' | 'city' | 'park' | 'warehouse' | 'parking' | 'ruins';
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
  pointLights?: { x: number; y: number; z: number; color: string; intensity: number; distance: number }[];
  decor: 'industrial' | 'harbor' | 'city' | 'park' | 'warehouse' | 'parking' | 'ruins';
}

export interface MapDef {
  id: MapId;
  name: string;
  bounds: { x: number; z: number };
  spawn: { x: number; z: number; yaw: number };
  apron?: { minX: number; maxX: number; minZ: number; maxZ: number };
  colliders: MapColliderDef[];
  render: MapRenderSpec;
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
  ].map(([x, z], i) => cyl(`fy-light-${i}`, x, z, 0.35, 14, 'floodlight'))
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
  ].map(([x, z], i) => cyl(`ht-lamp-${i}`, x, z, 0.28, 11, 'lamppost'))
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
  cyl('mp-lamp-se', 58, 50, 0.3, 10, 'lamppost')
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
  ...CEDAR_TREES.map(([x, z], i) => cyl(`cp-tree-${i}`, x, z, 0.45, 5, 'tree'))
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
  cyl('fd-lamp-ne', 50, -95, 0.3, 10, 'lamppost')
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
  cyl('pd-lamp-se', 40, 60, 0.3, 10, 'lamppost')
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
  cyl('rw-lamp-e', 50, -90, 0.3, 10, 'lamppost')
];

export const MAP_DEFS: Record<MapId, MapDef> = {
  'foundry-yard': {
    id: 'foundry-yard',
    name: 'Foundry Yard',
    bounds: MAP_BOUNDS['foundry-yard'],
    spawn: { x: 0, z: 0, yaw: 0 },
    apron: { minX: -20, maxX: 20, minZ: 10, maxZ: 50 },
    colliders: foundryColliders,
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
      decor: 'industrial'
    }
  },
  'harbor-terminal': {
    id: 'harbor-terminal',
    name: 'Harbor Terminal',
    bounds: MAP_BOUNDS['harbor-terminal'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: harborColliders,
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
    colliders: metroPlazaColliders,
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
      decor: 'city'
    }
  },
  'cedar-park': {
    id: 'cedar-park',
    name: 'Cedar Park',
    bounds: MAP_BOUNDS['cedar-park'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: cedarParkColliders,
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
      water: { kind: 'pond', x: -40, z: -55, width: 28, depth: 20 },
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
    colliders: freightDepotColliders,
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
      decor: 'warehouse'
    }
  },
  'parking-deck': {
    id: 'parking-deck',
    name: 'Parking Deck',
    bounds: MAP_BOUNDS['parking-deck'],
    spawn: { x: 0, z: 0, yaw: 0 },
    colliders: parkingDeckColliders,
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
    colliders: ruinWorksColliders,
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
      decor: 'ruins'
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
