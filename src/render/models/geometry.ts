import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function rotationIfNeeded(geo: THREE.BufferGeometry, rx: number, ry: number, rz: number): THREE.BufferGeometry {
  if (rx !== 0) geo.rotateX(rx);
  if (ry !== 0) geo.rotateY(ry);
  if (rz !== 0) geo.rotateZ(rz);
  return geo;
}

export function boxGeometry(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  rotationIfNeeded(g, rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

export function cylinderGeometry(
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, height, segments);
  rotationIfNeeded(g, rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

export function sphereGeometry(
  radius: number,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  widthSegments = 10,
  heightSegments = 8
): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(radius, widthSegments, heightSegments);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  return g;
}

export function torusGeometry(
  radius: number,
  tube: number,
  radialSegments: number,
  tubularSegments: number,
  x: number,
  y: number,
  z: number
): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

export function capsuleGeometry(
  radius: number,
  length: number,
  segments: number,
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0
): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(radius, length, Math.max(2, Math.floor(segments / 3)), segments);
  rotationIfNeeded(g, rx, ry, rz);
  g.translate(x, y, z);
  return g;
}

/** Merge and dispose a list of geometries. Returns null when the list is empty. */
export function mergeAndDispose(geoms: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (geoms.length === 0) return null;
  const merged = mergeGeometries(geoms, false);
  for (const g of geoms) g.dispose();
  return merged;
}

export interface PropGeometryOptions {
  /** 'y' spins in the XZ plane (multirotor); 'z' spins in the XY plane (wing). */
  axis?: 'y' | 'z';
  pitch?: number;
  hubOnly?: boolean;
}

export function buildPropGeometry(
  radius: number,
  blades: number,
  options: PropGeometryOptions = {}
): THREE.BufferGeometry {
  const axis = options.axis ?? 'y';
  const pitch = options.pitch ?? 0.28;
  const parts: THREE.BufferGeometry[] = [];
  const hubH = radius * 0.16;
  if (axis === 'y') {
    parts.push(new THREE.CylinderGeometry(radius * 0.13, radius * 0.15, hubH, 8));
  } else {
    const hub = new THREE.CylinderGeometry(radius * 0.13, radius * 0.15, hubH, 8);
    hub.rotateX(Math.PI / 2);
    parts.push(hub);
  }
  if (!options.hubOnly) {
    for (let i = 0; i < blades; i++) {
      const blade = new THREE.SphereGeometry(0.5, 8, 4);
      blade.scale(radius * 0.95, radius * 0.05, radius * 0.24);
      blade.translate(radius * 0.55, 0, 0);
      blade.rotateX(pitch);
      blade.rotateY((i * Math.PI * 2) / blades);
      if (axis === 'z') {
        // Build in XZ first, then rotate the blade into the XY prop disc.
        blade.rotateX(Math.PI / 2);
      }
      parts.push(blade);
    }
  }
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

export interface AirfoilLoftOptions {
  /** Full span when spanStart/spanEnd are omitted. */
  span?: number;
  spanStart?: number;
  spanEnd?: number;
  rootChord: number;
  tipChord: number;
  sweep: number;
  dihedral: number;
  thicknessRoot: number;
  thicknessTip: number;
  washoutDeg?: number;
  camber?: number;
  yOffset?: number;
  zOffset?: number;
  spanSegments?: number;
  aroundSegments?: number;
}

/**
 * Closed NACA-style wing loft. X is span, Y is up, -Z is forward.
 * UV.x runs root-to-tip, UV.y runs around the chord section.
 */
export function buildAirfoilLoft(options: AirfoilLoftOptions): THREE.BufferGeometry {
  const {
    rootChord,
    tipChord,
    sweep,
    dihedral,
    thicknessRoot,
    thicknessTip,
    washoutDeg = 0,
    camber = 0.015,
    yOffset = 0,
    zOffset = 0
  } = options;
  const spanStart = options.spanStart ?? -(options.span ?? 1) / 2;
  const spanEnd = options.spanEnd ?? (options.span ?? 1) / 2;
  const spanLength = spanEnd - spanStart;
  const spanSegments = Math.max(2, options.spanSegments ?? 8);
  const aroundSegments = Math.max(8, options.aroundSegments ?? 14);
  const halfAround = Math.round(aroundSegments / 2);
  const ringCount = spanSegments + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const sectionPoint = (u: number, upper: boolean, chord: number, thicknessRatio: number) => {
    const yt =
      5 *
      thicknessRatio *
      chord *
      (0.2969 * Math.sqrt(Math.max(0, u)) -
        0.126 * u -
        0.3516 * u * u +
        0.2843 * u * u * u -
        0.1015 * u * u * u * u);
    const camberLine = camber * chord * Math.sin(Math.PI * u);
    return upper ? camberLine + yt : camberLine - yt;
  };

  for (let si = 0; si < ringCount; si++) {
    const f = si / spanSegments;
    const x = spanStart + spanLength * f;
    const t = spanStart < 0 ? Math.abs(x) / (spanLength / 2) : f;
    const chord = rootChord + (tipChord - rootChord) * t;
    const thickness = thicknessRoot + (thicknessTip - thicknessRoot) * t;
    const twist = (washoutDeg * Math.PI * t) / 180;
    const cosT = Math.cos(twist);
    const sinT = Math.sin(twist);
    const centerY = yOffset + dihedral * t;
    const centerZ = zOffset + sweep * t;
    for (let k = 0; k < aroundSegments; k++) {
      const upper = k <= halfAround;
      const ku = upper ? k : aroundSegments - k;
      const u = 0.5 * (1 - Math.cos((Math.PI * ku) / halfAround));
      const yLocal = sectionPoint(u, upper, chord, thickness);
      const zLocal = -chord * 0.55 + u * chord;
      const yTwisted = yLocal * cosT - zLocal * sinT;
      const zTwisted = yLocal * sinT + zLocal * cosT;
      positions.push(x, centerY + yTwisted, centerZ + zTwisted);
      uvs.push(t, u);
    }
  }

  for (let si = 0; si < spanSegments; si++) {
    const baseA = si * aroundSegments;
    const baseB = (si + 1) * aroundSegments;
    for (let k = 0; k < aroundSegments; k++) {
      const kn = (k + 1) % aroundSegments;
      const a = baseA + k;
      const b = baseB + k;
      const c = baseB + kn;
      const d = baseA + kn;
      indices.push(a, b, d, b, c, d);
    }
  }

  // Root and tip caps.
  for (const end of [0, spanSegments]) {
    const f = end / spanSegments;
    const x = spanStart + spanLength * f;
    const t = spanStart < 0 ? Math.abs(x) / (spanLength / 2) : f;
    const chord = rootChord + (tipChord - rootChord) * t;
    const centerIndex = positions.length / 3;
    positions.push(x, yOffset + dihedral * t, zOffset + sweep * t);
    uvs.push(t, 0.5);
    const base = end * aroundSegments;
    for (let k = 0; k < aroundSegments; k++) {
      const kn = (k + 1) % aroundSegments;
      if (end === 0) indices.push(centerIndex, base + kn, base + k);
      else indices.push(centerIndex, base + k, base + kn);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export interface FuselageSection {
  z: number;
  width: number;
  height: number;
  y?: number;
}

/** Closed lofted fuselage along Z (nose toward -Z). */
export function buildFuselageLoft(
  sections: FuselageSection[],
  radialSegments = 12
): THREE.BufferGeometry {
  const seg = Math.max(6, radialSegments);
  const ringCount = sections.length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < ringCount; i++) {
    const s = sections[i];
    const cy = s.y ?? 0;
    for (let k = 0; k < seg; k++) {
      const angle = (k / seg) * Math.PI * 2;
      positions.push(Math.cos(angle) * s.width * 0.5, cy + Math.sin(angle) * s.height * 0.5, s.z);
      uvs.push(k / seg, i / Math.max(1, ringCount - 1));
    }
  }
  for (let i = 0; i < ringCount - 1; i++) {
    const baseA = i * seg;
    const baseB = (i + 1) * seg;
    for (let k = 0; k < seg; k++) {
      const kn = (k + 1) % seg;
      const a = baseA + k;
      const b = baseB + k;
      const c = baseB + kn;
      const d = baseA + kn;
      indices.push(a, b, d, b, c, d);
    }
  }
  const first = sections[0];
  const last = sections[ringCount - 1];
  const noseCenter = positions.length / 3;
  positions.push(0, first.y ?? 0, first.z);
  uvs.push(0.5, 0);
  const tailCenterIdx = positions.length / 3;
  positions.push(0, last.y ?? 0, last.z);
  uvs.push(0.5, 1);
  const tailStart = (ringCount - 1) * seg;
  for (let k = 0; k < seg; k++) {
    const kn = (k + 1) % seg;
    indices.push(noseCenter, k, kn);
    indices.push(tailCenterIdx, tailStart + kn, tailStart + k);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function makeHalfFuselageSections(
  length: number,
  radiusX: number,
  radiusY: number,
  centerY = 0
): FuselageSection[] {
  return [
    { z: -length / 2, width: radiusX * 0.15, height: radiusY * 0.2, y: centerY },
    { z: -length * 0.4, width: radiusX * 0.75, height: radiusY * 0.78, y: centerY },
    { z: -length * 0.18, width: radiusX * 1.35, height: radiusY * 1.25, y: centerY },
    { z: length * 0.16, width: radiusX * 1.25, height: radiusY * 1.05, y: centerY },
    { z: length * 0.42, width: radiusX * 0.62, height: radiusY * 0.55, y: centerY },
    { z: length * 0.5, width: radiusX * 0.18, height: radiusY * 0.2, y: centerY }
  ];
}
