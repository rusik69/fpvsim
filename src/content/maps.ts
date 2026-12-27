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
  | 'ship-bridge';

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

export interface MapDef {
  id: MapId;
  name: string;
  bounds: { x: number; z: number };
  spawn: { x: number; z: number; yaw: number };
  apron?: { minX: number; maxX: number; minZ: number; maxZ: number };
  quayEdgeZ?: number;
  colliders: MapColliderDef[];
  palette: {
    sky: string;
    fog: string;
    ground: string;
    ambient: number;
    sun: number;
  };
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
}

/** Hollow, open-ended warehouse shell: walls + roof + doorway frames, with empty interior. */
function hangar(spec: HangarSpec): BoxColliderDef[] {
  const { id, x, z, width, depth, height, tunnel, doorWidth, doorHeight } = spec;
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
  out.push(box(`${id}-roof`, x, z, width, depth, roofT, 'roof', { y: height }));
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

export const MAP_DEFS: Record<MapId, MapDef> = {
  'foundry-yard': {
    id: 'foundry-yard',
    name: 'Foundry Yard',
    bounds: MAP_BOUNDS['foundry-yard'],
    spawn: { x: 0, z: 0, yaw: 0 },
    apron: { minX: -20, maxX: 20, minZ: 10, maxZ: 50 },
    colliders: foundryColliders,
    palette: {
      sky: '#b7c4cc',
      fog: '#bcc8cf',
      ground: '#8a908f',
      ambient: 1.75,
      sun: 1.9
    }
  },
  'harbor-terminal': {
    id: 'harbor-terminal',
    name: 'Harbor Terminal',
    bounds: MAP_BOUNDS['harbor-terminal'],
    spawn: { x: 0, z: 0, yaw: 0 },
    quayEdgeZ: -55,
    colliders: harborColliders,
    palette: {
      sky: '#294b60',
      fog: '#37596b',
      ground: '#5e7881',
      ambient: 1.25,
      sun: 1.4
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
