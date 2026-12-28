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
  | 'pylon'
  | 'crate'
  | 'barrel'
  | 'fence'
  | 'sign'
  | 'watchtower'
  | 'water-tower'
  | 'cable'
  | 'silo';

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

export function box(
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

export function cyl(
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

export interface HangarSpec {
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
export function hangar(spec: HangarSpec): BoxColliderDef[] {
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
export function abandonedShell(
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
export function spanBridge(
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

export function archWay(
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

export interface WallOpening {
  from: number;
  to: number;
  bottom?: number;
  top?: number;
}

/** Wall segments around rectangular door/window openings; openings stay passable. */
export function wallWithOpenings(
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
export function openPavilion(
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

// ---------------------------------------------------------------------------
// Building and prop archetypes
// ---------------------------------------------------------------------------

function scaled(scale: number): number {
  return Number.isFinite(scale) && scale > 0 ? scale : 1;
}

function localOffset(
  x: number,
  z: number,
  yawDeg: number,
  lx: number,
  lz: number
): { x: number; z: number } {
  const a = (-yawDeg * Math.PI) / 180;
  return {
    x: x + lx * Math.cos(a) + lz * Math.sin(a),
    z: z - lx * Math.sin(a) + lz * Math.cos(a)
  };
}

export function house(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 12 * s, 9 * s, 6 * s, 'village-house', { yaw: yawDeg })];
}

export function chalet(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 13 * s, 10 * s, 8 * s, 'chalet', { yaw: yawDeg })];
}

export function adobe(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 12 * s, 10 * s, 5 * s, 'adobe-house', { yaw: yawDeg })];
}

export function barn(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 18 * s, 12 * s, 8 * s, 'barn', { yaw: yawDeg })];
}

export function warehouse(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 28 * s, 20 * s, 9 * s, 'warehouse', { yaw: yawDeg })];
}

export function shed(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 12 * s, 9 * s, 5 * s, 'warehouse', { yaw: yawDeg })];
}

export function pavilion(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return openPavilion(prefix, x, z, 16 * s, 12 * s, 6 * s, 3, 2, 0.45 * s).map((c) =>
    c.kind === 'box' ? { ...c, yaw: c.yaw + yawDeg } : c
  );
}

export function cityBlock(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 24 * s, 20 * s, 28 * s, 'city-building', { yaw: yawDeg })];
}

export function ruinShell(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return abandonedShell(prefix, x, z, 20 * s, 16 * s, 8 * s);
}

export function silo(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [cyl(`${prefix}-body`, x, z, 2.4 * s, 11 * s, 'silo')];
}

export function waterTower(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  const out: MapColliderDef[] = [];
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1]
  ];
  corners.forEach(([sx, sz], i) => {
    const p = localOffset(x, z, yawDeg, sx * 1.4 * s, sz * 1.4 * s);
    out.push(box(`${prefix}-leg-${i}`, p.x, p.z, 0.4 * s, 0.4 * s, 11 * s, 'water-tower', { yaw: yawDeg }));
  });
  const tank = cyl(`${prefix}-tank`, x, z, 2.4 * s, 3 * s, 'water-tower');
  tank.y = 11 * s;
  out.push(tank);
  return out;
}

export function watchtower(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  const out: MapColliderDef[] = [];
  const corners: [number, number][] = [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1]
  ];
  corners.forEach(([sx, sz], i) => {
    const p = localOffset(x, z, yawDeg, sx * 2.75 * s, sz * 2.75 * s);
    out.push(
      box(`${prefix}-leg-${i}`, p.x, p.z, 0.45 * s, 0.45 * s, 11 * s, 'watchtower', { yaw: yawDeg })
    );
  });
  out.push(box(`${prefix}-cabin`, x, z, 6 * s, 6 * s, 2.6 * s, 'watchtower', { y: 11 * s, yaw: yawDeg }));
  out.push(box(`${prefix}-roof`, x, z, 6 * s, 6 * s, 0.4 * s, 'watchtower', { y: 13.6 * s, yaw: yawDeg }));
  return out;
}

export function crane(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  const out: MapColliderDef[] = [];
  for (const side of [-1, 1]) {
    const p = localOffset(x, z, yawDeg, side * 11.2 * s, 0);
    out.push(
      box(`${prefix}-leg-${side}`, p.x, p.z, 1.6 * s, 1.6 * s, 20.4 * s, 'crane', { yaw: yawDeg })
    );
  }
  out.push(box(`${prefix}-beam`, x, z, 24 * s, 2 * s, 1.6 * s, 'crane', { y: 20.4 * s, yaw: yawDeg }));
  return out;
}

export function pylon(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [cyl(`${prefix}-body`, x, z, 0.8 * s, 28 * s, 'pylon')];
}

export function fenceRun(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-seg`, x, z, 3 * s, 0.12 * s, 0.9 * s, 'fence', { yaw: yawDeg })];
}

export function crate(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-box`, x, z, 1.2 * s, 1.2 * s, 1.2 * s, 'crate', { yaw: yawDeg })];
}

export function barrel(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [cyl(`${prefix}-body`, x, z, 0.38 * s, 1.1 * s, 'barrel')];
}

export function car(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 4 * s, 2 * s, 1.5 * s, 'car', { yaw: yawDeg })];
}

export function tree(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [cyl(`${prefix}-trunk`, x, z, 0.45 * s, 6 * s, 'tree')];
}

export function rock(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  let h = 2166136261;
  for (let i = 0; i < prefix.length; i++) {
    h ^= prefix.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const radius = (1.4 + ((h >>> 0) % 121) / 100) * s;
  return [cyl(`${prefix}-body`, x, z, radius, radius * 1.4, 'rock')];
}

export function pole(prefix: string, x: number, z: number, _yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [cyl(`${prefix}-body`, x, z, 0.22 * s, 6 * s, 'lamppost')];
}

export function sign(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-board`, x, z, 2 * s, 0.15 * s, 1.2 * s, 'sign', { yaw: yawDeg })];
}

export function hedge(prefix: string, x: number, z: number, yawDeg = 0, scale = 1): MapColliderDef[] {
  const s = scaled(scale);
  return [box(`${prefix}-body`, x, z, 3 * s, 1 * s, 0.9 * s, 'hedge', { yaw: yawDeg })];
}
