import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapId, EditorObject, GateObject, TrackDef } from '../data/schemas';
import type { RingDef } from '../content/lessons';
import { getMapDef, type MapColliderDef, type MapDef, type MapRenderSpec } from '../content/maps';
import { GATE_APERTURE, GATE_OUTER } from '../data/constants';
import type { DroneSpec } from '../content/drones';
import type { DroneState } from '../sim/flight';

// ---------------------------------------------------------------------------
// Procedural textures (original, canvas-only, no network assets)
// ---------------------------------------------------------------------------

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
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

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

type GroundStyle = MapRenderSpec['groundStyle'];

const GROUND_SEEDS: Record<MapId, number> = {
  'foundry-yard': 0x51a7,
  'harbor-terminal': 0x9b42,
  'metro-plaza': 0x1c17,
  'cedar-park': 0x2b21,
  'freight-depot': 0x3c31,
  'parking-deck': 0x4d41,
  'ruin-works': 0x5e51
};

const GROUND_BASE: Record<GroundStyle, { base: [number, number, number]; noise: number }> = {
  industrial: { base: [116, 121, 119], noise: 22 },
  harbor: { base: [82, 104, 114], noise: 24 },
  city: { base: [52, 54, 58], noise: 16 },
  park: { base: [78, 98, 62], noise: 30 },
  warehouse: { base: [122, 124, 120], noise: 12 },
  parking: { base: [48, 50, 54], noise: 14 },
  ruins: { base: [100, 94, 78], noise: 28 }
};

function makeGroundCanvas(style: GroundStyle, seed: number): HTMLCanvasElement {
  const size = 512;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(seed);
  const { base, noise } = GROUND_BASE[style];
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const coarse = Math.sin((x / size) * Math.PI * 6) * Math.cos((y / size) * Math.PI * 4) * 3;
      const n = (rnd() - 0.5) * noise + coarse;
      img.data[i] = Math.max(0, Math.min(255, base[0] + n));
      img.data[i + 1] = Math.max(0, Math.min(255, base[1] + n));
      img.data[i + 2] = Math.max(0, Math.min(255, base[2] + n + (style === 'harbor' ? 3 : 0)));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Slab joints / expansion seams on paved surfaces.
  if (style === 'industrial' || style === 'harbor' || style === 'warehouse' || style === 'parking') {
    ctx.strokeStyle = style === 'harbor' ? 'rgba(20,30,36,0.55)' : 'rgba(54,58,58,0.45)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= size; p += 128) {
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
  }

  if (style === 'industrial' || style === 'harbor' || style === 'ruins' || style === 'parking') {
    const crackCount = style === 'harbor' ? 26 : style === 'ruins' ? 34 : 18;
    for (let k = 0; k < crackCount; k++) {
      const x = rnd() * size;
      const y = rnd() * size;
      ctx.strokeStyle =
        style === 'harbor'
          ? 'rgba(18,26,30,0.45)'
          : style === 'ruins'
            ? 'rgba(46,40,30,0.5)'
            : 'rgba(60,62,60,0.35)';
      ctx.lineWidth = 1 + rnd() * 1.5;
      ctx.beginPath();
      ctx.moveTo(x, y);
      let px = x;
      let py = y;
      for (let s = 0; s < 4; s++) {
        px += (rnd() - 0.5) * 30;
        py += (rnd() - 0.5) * 30;
        ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
  }

  if (style === 'harbor') {
    // Harbor puddles: soft cool reflections.
    for (let p = 0; p < 18; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const rx = 12 + rnd() * 46;
      const ry = 6 + rnd() * 18;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, rx);
      grad.addColorStop(0, 'rgba(118,151,161,0.28)');
      grad.addColorStop(1, 'rgba(118,151,161,0)');
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  if (style === 'industrial') {
    // Small oil / rust stains for the foundry.
    for (let p = 0; p < 14; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 8 + rnd() * 24;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(92,66,48,0.18)');
      grad.addColorStop(1, 'rgba(92,66,48,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (style === 'city') {
    // Dark asphalt with diagonal lane markings and crosswalk stripes.
    ctx.strokeStyle = 'rgba(214,196,120,0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([28, 20]);
    for (const offset of [-size / 2, 0, size / 2]) {
      ctx.beginPath();
      ctx.moveTo(offset, 0);
      ctx.lineTo(offset + size / 2, size);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(224,224,214,0.5)';
    for (let i = 0; i < 7; i++) {
      ctx.fillRect(330 + i * 22, 430, 12, 62);
    }
  }

  if (style === 'park') {
    // Grass mottling and soft dirt patches.
    for (let p = 0; p < 42; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 14 + rnd() * 44;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(56,82,42,0.22)' : 'rgba(112,134,72,0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let p = 0; p < 12; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 10 + rnd() * 26;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(122,98,62,0.42)');
      grad.addColorStop(1, 'rgba(122,98,62,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (style === 'warehouse') {
    // Concrete joints with yellow aisle marks.
    ctx.strokeStyle = 'rgba(222,180,52,0.72)';
    ctx.lineWidth = 5;
    for (const x of [size * 0.22, size * 0.78]) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, size);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(222,180,52,0.4)';
    ctx.lineWidth = 2;
    ctx.setLineDash([14, 12]);
    ctx.beginPath();
    ctx.moveTo(size * 0.5, 0);
    ctx.lineTo(size * 0.5, size);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (style === 'parking') {
    // White stall stripes and oil spots.
    ctx.fillStyle = 'rgba(232,234,228,0.62)';
    for (const rowY of [70, 330]) {
      ctx.fillRect(0, rowY, size, 4);
      ctx.fillRect(0, rowY + 108, size, 4);
      for (let x = 0; x <= size; x += 64) {
        ctx.fillRect(x, rowY, 4, 108);
      }
    }
    for (let p = 0; p < 14; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 8 + rnd() * 22;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(12,16,20,0.4)');
      grad.addColorStop(1, 'rgba(12,16,20,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (style === 'ruins') {
    // Gravel scuffs and weed patches.
    for (let p = 0; p < 46; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 2 + rnd() * 5;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(74,68,54,0.55)' : 'rgba(138,130,108,0.45)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let p = 0; p < 16; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 10 + rnd() * 26;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(72,96,48,0.42)');
      grad.addColorStop(1, 'rgba(72,96,48,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return canvas;
}

function makeApronCanvas(): HTMLCanvasElement {
  const size = 512;
  const c = makeCanvas(size, size);
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(0xa970);
  const img = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const n = (rnd() - 0.5) * 20;
    img.data[i * 4] = 157 + n;
    img.data[i * 4 + 1] = 160 + n;
    img.data[i * 4 + 2] = 155 + n;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.strokeStyle = 'rgba(70,74,72,0.5)';
  ctx.lineWidth = 2;
  for (let p = 0; p <= size; p += 128) {
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }
  // Safety border and apron bay lines.
  ctx.strokeStyle = 'rgba(218,166,42,0.7)';
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 10, size - 20, size - 20);
  return c;
}

function makeCorrugatedCanvas(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const [r, g, b] = hexToRgb(color);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);
  // Corrugated vertical ridges.
  for (let x = 0; x < 256; x += 8) {
    const shade = Math.sin((x / 8) * Math.PI) * 18;
    ctx.fillStyle = shade > 0 ? `rgba(255,255,255,${shade / 100})` : `rgba(0,0,0,${-shade / 130})`;
    ctx.fillRect(x, 10, 4, 236);
  }
  // Frame bands top/bottom.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(0, 0, 256, 10);
  ctx.fillRect(0, 246, 256, 10);
  // Rust and grime.
  const rnd = mulberry32(seed);
  for (let i = 0; i < 34; i++) {
    const x = rnd() * 256;
    const y = rnd() * 160;
    const h = 20 + rnd() * 80;
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(85,45,24,0.25)');
    grad.addColorStop(1, 'rgba(85,45,24,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, 2 + rnd() * 5, h);
  }
  return c;
}

function makeWallCanvas(color: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const [r, g, b] = hexToRgb(color);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(seed);
  // Ribbed cladding.
  for (let x = 0; x < 256; x += 16) {
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.fillRect(x, 0, 2, 256);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(x + 3, 0, 4, 256);
  }
  // Dirt streaks below roof edge.
  for (let i = 0; i < 30; i++) {
    const x = rnd() * 256;
    const h = 30 + rnd() * 120;
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(32,36,34,0.28)');
    grad.addColorStop(1, 'rgba(32,36,34,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, 2 + rnd() * 4, h);
  }
  // Concrete base band.
  ctx.fillStyle = 'rgba(75,78,76,0.6)';
  ctx.fillRect(0, 226, 256, 30);
  return c;
}

function makeCityWallCanvas(seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(seed);
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const n = (rnd() - 0.5) * 16;
    img.data[i * 4] = 40 + n;
    img.data[i * 4 + 1] = 47 + n;
    img.data[i * 4 + 2] = 56 + n;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Window grid: mostly dark glass with scattered blue and amber lit rooms.
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 6; col++) {
      const x = 10 + col * 41;
      const y = 12 + row * 30;
      const lit = rnd();
      if (lit > 0.72) ctx.fillStyle = 'rgba(246,196,112,0.75)';
      else if (lit > 0.45) ctx.fillStyle = 'rgba(126,178,214,0.65)';
      else ctx.fillStyle = 'rgba(18,24,32,0.85)';
      ctx.fillRect(x, y, 28, 18);
      ctx.strokeStyle = 'rgba(14,18,24,0.8)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 28, 18);
    }
  }
  // Vertical concrete piers and floor bands.
  ctx.fillStyle = 'rgba(24,29,36,0.55)';
  for (let col = 0; col <= 6; col++) ctx.fillRect(2 + col * 41, 0, 4, 256);
  for (let row = 0; row <= 8; row++) ctx.fillRect(0, 2 + row * 30, 256, 3);
  return c;
}

function makeRuinWallCanvas(seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(seed);
  const img = ctx.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i++) {
    const n = (rnd() - 0.5) * 22;
    img.data[i * 4] = 109 + n;
    img.data[i * 4 + 1] = 101 + n;
    img.data[i * 4 + 2] = 85 + n;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  // Exposed brick courses.
  ctx.strokeStyle = 'rgba(54,46,36,0.65)';
  ctx.lineWidth = 2;
  for (let row = 0; row <= 16; row++) {
    const y = row * 16;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
    const offset = row % 2 === 0 ? 0 : 18;
    for (let x = offset; x < 256; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x, y + 16);
      ctx.stroke();
    }
  }
  // Weathering streaks and missing plaster patches.
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 256;
    const y = rnd() * 180;
    const h = 20 + rnd() * 80;
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(42,38,30,0.38)');
    grad.addColorStop(1, 'rgba(42,38,30,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, 2 + rnd() * 6, h);
  }
  for (let i = 0; i < 10; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    ctx.fillStyle = 'rgba(138,128,104,0.35)';
    ctx.fillRect(x, y, 12 + rnd() * 26, 8 + rnd() * 18);
  }
  return c;
}

function makeLabelTexture(text: string): HTMLCanvasElement {
  const c = makeCanvas(128, 128);
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = 'rgba(10,13,16,0.82)';
  const r = 18;
  ctx.beginPath();
  ctx.moveTo(16 + r, 22);
  ctx.lineTo(112 - r, 22);
  ctx.quadraticCurveTo(112, 22, 112, 22 + r);
  ctx.lineTo(112, 106 - r);
  ctx.quadraticCurveTo(112, 106, 112 - r, 106);
  ctx.lineTo(16 + r, 106);
  ctx.quadraticCurveTo(16, 106, 16, 106 - r);
  ctx.lineTo(16, 22 + r);
  ctx.quadraticCurveTo(16, 22, 16 + r, 22);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 62px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 64, 68);
  return c;
}

function canvasTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------
// Map visual
// ---------------------------------------------------------------------------

interface MaterialSpec {
  color?: string;
  map?: THREE.Texture;
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
}

function materialForTag(tag: string, color: string | undefined, textureCache: Map<string, THREE.Texture>, disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[]): THREE.MeshStandardMaterial {
  let spec: MaterialSpec;
  const cacheKey = `${tag}|${color ?? ''}`;
  const getTexture = (kind: string, base: string, seed: number) => {
    const key = `${kind}|${base}`;
    let tex = textureCache.get(key);
    if (!tex) {
      const canvas =
        kind === 'wall'
          ? makeWallCanvas(base, seed)
          : kind === 'city'
            ? makeCityWallCanvas(seed)
            : kind === 'ruin'
              ? makeRuinWallCanvas(seed)
              : makeCorrugatedCanvas(base, seed);
      tex = canvasTexture(canvas, 1, 1);
      textureCache.set(key, tex);
      disposables.push(tex);
    }
    return tex;
  };
  switch (tag) {
    case 'warehouse':
      spec = { color: '#ffffff', map: getTexture('wall', '#78807d', 0x1122), roughness: 0.86, metalness: 0.12 };
      break;
    case 'hangar-frame':
      spec = { color: '#e3a12d', roughness: 0.55, metalness: 0.35 };
      break;
    case 'container':
      spec = { color: '#ffffff', map: getTexture('cont', color ?? '#3f6f7b', 0x2211), roughness: 0.6, metalness: 0.3 };
      break;
    case 'roof':
      spec = { color: '#4a5559', roughness: 0.6, metalness: 0.45, transparent: true, opacity: 0.93 };
      break;
    case 'pipe-rack':
      spec = { color: '#8a5237', roughness: 0.65, metalness: 0.45 };
      break;
    case 'column':
    case 'pipe-support':
    case 'gantry-leg':
      spec = { color: '#4a5358', roughness: 0.6, metalness: 0.5 };
      break;
    case 'gantry-beam':
      spec = { color: '#d18a25', roughness: 0.55, metalness: 0.35 };
      break;
    case 'bollard':
      spec = { color: '#c8a333', roughness: 0.55, metalness: 0.3 };
      break;
    case 'floodlight':
    case 'lamppost':
      spec = { color: '#5b666b', roughness: 0.5, metalness: 0.55 };
      break;
    case 'stack':
      spec = { color: '#767b79', roughness: 0.9, metalness: 0.05 };
      break;
    case 'ship-hull':
      spec = { color: '#40332f', roughness: 0.65, metalness: 0.35 };
      break;
    case 'ship-bridge':
      spec = { color: '#c4c8c5', roughness: 0.75, metalness: 0.12 };
      break;
    case 'city-building':
      spec = { color: '#ffffff', map: getTexture('city', '#2c333c', 0x51c1), roughness: 0.78, metalness: 0.16 };
      break;
    case 'tree':
      spec = { color: '#5c4a32', roughness: 0.9, metalness: 0.02 };
      break;
    case 'parking-slab':
      spec = { color: '#6d7175', roughness: 0.85, metalness: 0.08 };
      break;
    case 'ruin-wall':
      spec = { color: '#ffffff', map: getTexture('ruin', '#6d6555', 0x7a31), roughness: 0.92, metalness: 0.04 };
      break;
    default:
      spec = { color: color ?? '#7d878b', roughness: 0.75, metalness: 0.2 };
  }
  // Reuse materials by tag/color/opacity signature.
  const materialKey = `${cacheKey}|${spec.roughness}|${spec.metalness}|${spec.opacity ?? 1}`;
  const matCache = textureCache as unknown as Map<string, unknown>;
  let mat = matCache.get(materialKey) as THREE.MeshStandardMaterial | undefined;
  if (!mat || !(mat instanceof THREE.MeshStandardMaterial)) {
    mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.color ?? '#70797c'),
      map: spec.map ?? null,
      roughness: spec.roughness ?? 0.75,
      metalness: spec.metalness ?? 0.2,
      emissive: new THREE.Color(spec.emissive ?? '#000000'),
      emissiveIntensity: spec.emissiveIntensity ?? 0,
      transparent: spec.transparent ?? false,
      opacity: spec.opacity ?? 1
    });
    matCache.set(materialKey, mat);
    disposables.push(mat);
  }
  return mat;
}

function mergeBoxGroup(
  colliders: MapColliderDef[],
  disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[],
  textureCache: Map<string, THREE.Texture>,
  castShadow: boolean
): THREE.Group {
  const group = new THREE.Group();
  // Group by key: box colliders + cylinder colliders separately.
  const boxGroups = new Map<string, { tag: string; color?: string; geoms: THREE.BufferGeometry[] }>();
  const cylGroups = new Map<string, { tag: string; color?: string; geoms: THREE.BufferGeometry[] }>();
  let colIndex = 0;
  for (const col of colliders) {
    colIndex++;
    if (col.kind === 'box') {
      const key = `${col.tag}|${col.color ?? ''}`;
      let entry = boxGroups.get(key);
      if (!entry) {
        entry = { tag: col.tag, color: col.color, geoms: [] };
        boxGroups.set(key, entry);
      }
      const g = new THREE.BoxGeometry(col.width, col.height, col.depth);
      const yawRad = (-col.yaw * Math.PI) / 180;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(col.x, col.y + col.height / 2, col.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad),
        new THREE.Vector3(1, 1, 1)
      );
      g.applyMatrix4(m);
      entry.geoms.push(g);
      void colIndex;
    } else {
      const key = `${col.tag}|${col.color ?? ''}`;
      let entry = cylGroups.get(key);
      if (!entry) {
        entry = { tag: col.tag, color: col.color, geoms: [] };
        cylGroups.set(key, entry);
      }
      const segs = col.tag === 'bollard' ? 10 : 8;
      const g = new THREE.CylinderGeometry(col.radius, col.radius * 1.04, col.height, segs, 1);
      g.translate(col.x, col.y + col.height / 2, col.z);
      entry.geoms.push(g);
    }
  }
  for (const entry of boxGroups.values()) {
    const merged = mergeGeometries(entry.geoms, false);
    for (const g of entry.geoms) g.dispose();
    if (!merged) continue;
    const mat = materialForTag(entry.tag, entry.color, textureCache, disposables);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    disposables.push(merged);
    group.add(mesh);
  }
  for (const entry of cylGroups.values()) {
    const merged = mergeGeometries(entry.geoms, false);
    for (const g of entry.geoms) g.dispose();
    if (!merged) continue;
    const mat = materialForTag(entry.tag, entry.color, textureCache, disposables);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    disposables.push(merged);
    group.add(mesh);
  }
  return group;
}

export class MapVisual {
  readonly mapId: MapId;
  readonly map: MapDef;
  readonly group = new THREE.Group();
  readonly hemisphere: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  private pointLights: THREE.PointLight[] = [];
  private disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[] = [];
  private textureCache = new Map<string, THREE.Texture>();
  private scene: THREE.Scene;
  private shadowSize: number;
  private shadowsEnabled: boolean;

  constructor(scene: THREE.Scene, mapId: MapId, opts: { shadows: boolean; shadowMapSize: number }) {
    this.scene = scene;
    this.mapId = mapId;
    this.map = getMapDef(mapId);
    this.shadowsEnabled = opts.shadows;
    this.shadowSize = opts.shadowMapSize;
    const render = this.map.render;
    scene.background = new THREE.Color(render.background);
    scene.fog = new THREE.Fog(render.fogColor, render.fogNear, render.fogFar);
    this.group.name = `map-${mapId}`;
    scene.add(this.group);

    this.hemisphere = new THREE.HemisphereLight(render.hemiSky, render.hemiGround, render.ambient);
    this.group.add(this.hemisphere);

    this.sun = new THREE.DirectionalLight(render.sunColor, render.sunIntensity);
    this.sun.position.set(render.sunPos[0], render.sunPos[1], render.sunPos[2]);
    this.sun.castShadow = opts.shadows;
    this.sun.shadow.mapSize.set(opts.shadowMapSize, opts.shadowMapSize);
    this.sun.shadow.camera.left = -110;
    this.sun.shadow.camera.right = 110;
    this.sun.shadow.camera.top = 110;
    this.sun.shadow.camera.bottom = -110;
    this.sun.shadow.camera.near = 10;
    this.sun.shadow.camera.far = 260;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.group.add(this.sun);
    this.group.add(this.sun.target);
    this.sun.target.position.set(0, 0, 0);

    this.buildSky();
    this.buildGround();
    this.buildApron();
    this.buildPad(this.map.spawn.x, this.map.spawn.z);
    this.buildWaterAndQuay();
    this.buildThemeFeatures();
    this.buildFence();
    this.buildColliderVisuals();
    this.buildDecor();
    this.buildPointLights();
  }

  private buildSky(): void {
    const render = this.map.render;
    const geo = this.track(new THREE.SphereGeometry(560, 24, 16));
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(render.skyTop);
    const upper = new THREE.Color(render.skyUpper);
    const horizon = new THREE.Color(render.skyHorizon);
    const lower = new THREE.Color(render.skyLower);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 560;
      if (h <= 0) {
        tmp.copy(horizon).lerp(lower, Math.min(1, -h * 4));
      } else {
        tmp.copy(horizon).lerp(upper, Math.min(1, h / 0.22));
        tmp.lerp(zenith, Math.min(1, Math.max(0, (h - 0.18) / 0.6)));
      }
      colors[i * 3] = tmp.r;
      colors[i * 3 + 1] = tmp.g;
      colors[i * 3 + 2] = tmp.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = this.track(
      new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false })
    );
    const sky = new THREE.Mesh(geo, mat);
    sky.frustumCulled = false;
    sky.renderOrder = -10;
    this.group.add(sky);
  }

  private track<T extends THREE.Texture | THREE.Material | THREE.BufferGeometry>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildGround(): void {
    const bounds = this.map.bounds;
    const render = this.map.render;
    const harborEdge = render.water?.kind === 'harbor' ? render.water.edgeZ : null;
    const tex = this.track(
      canvasTexture(makeGroundCanvas(render.groundStyle, GROUND_SEEDS[this.mapId]), 16, 14)
    );
    const mat = this.track(
      new THREE.MeshStandardMaterial({
        map: tex,
        color: render.groundStyle === 'harbor' ? '#d3e1e6' : '#ffffff',
        roughness: render.groundStyle === 'harbor' ? 0.38 : render.groundStyle === 'park' ? 0.95 : 0.9,
        metalness: render.groundStyle === 'harbor' ? 0.14 : 0.03
      })
    );
    let width: number;
    let depth: number;
    let centerZ: number;
    if (harborEdge !== null) {
      width = (bounds.x + 30) * 2;
      depth = bounds.z + 25 - harborEdge;
      centerZ = (harborEdge + bounds.z + 25) / 2;
    } else {
      width = (bounds.x + 25) * 2;
      depth = (bounds.z + 25) * 2;
      centerZ = 0;
    }
    const geo = this.track(new THREE.PlaneGeometry(width, depth));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, -0.02, centerZ);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    tex.repeat.set(width / 18, depth / 18);
  }

  private buildApron(): void {
    const apron = this.map.apron;
    if (!apron) return;
    const tex = this.track(canvasTexture(makeApronCanvas(), 10, 10));
    const mat = this.track(
      new THREE.MeshStandardMaterial({ map: tex, color: '#ffffff', roughness: 0.88, metalness: 0.02 })
    );
    const w = apron.maxX - apron.minX;
    const d = apron.maxZ - apron.minZ;
    const geo = this.track(new THREE.PlaneGeometry(w, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set((apron.minX + apron.maxX) / 2, 0.015, (apron.minZ + apron.maxZ) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildPad(x: number, z: number): THREE.Group {
    const pad = new THREE.Group();
    pad.position.set(x, 0.03, z);
    const discGeo = this.track(new THREE.CircleGeometry(1.35, 32));
    const discMat = this.track(new THREE.MeshStandardMaterial({ color: '#30383d', roughness: 0.8, metalness: 0.2 }));
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.receiveShadow = true;
    pad.add(disc);
    const ringGeo = this.track(new THREE.RingGeometry(1.15, 1.35, 36));
    const ringMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f08a24',
        roughness: 0.5,
        metalness: 0.25,
        emissive: '#bc5d10',
        emissiveIntensity: 0.35
      })
    );
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    pad.add(ring);
    // Simple orientation bar pointing north (-Z).
    const barGeo = this.track(new THREE.BoxGeometry(0.12, 0.015, 0.9));
    const barMat = this.track(new THREE.MeshStandardMaterial({ color: '#dbe6e8', roughness: 0.6 }));
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set(0, 0.01, -0.25);
    pad.add(bar);
    this.group.add(pad);
    return pad;
  }

  private buildWaterAndQuay(): void {
    const waterSpec = this.map.render.water;
    if (!waterSpec || waterSpec.kind !== 'harbor') return;
    const quayEdge = waterSpec.edgeZ;
    const bounds = this.map.bounds;
    const waterW = (bounds.x + 60) * 2;
    const waterD = 80;
    const waterGeo = this.track(new THREE.PlaneGeometry(waterW, waterD, 1, 1));
    const waterMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#1d4c5c',
        roughness: 0.2,
        metalness: 0.32,
        emissive: '#0a2530',
        emissiveIntensity: 0.55
      })
    );
    const water = new THREE.Mesh(waterGeo, waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.34, quayEdge - waterD / 2);
    this.group.add(water);
    // Quay wall face.
    const wallGeo = this.track(new THREE.BoxGeometry((bounds.x + 30) * 2, 0.55, 0.5));
    const wallMat = this.track(new THREE.MeshStandardMaterial({ color: '#38454b', roughness: 0.85, metalness: 0.1 }));
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, -0.27, quayEdge - 0.22);
    wall.receiveShadow = true;
    this.group.add(wall);
    // Water ripples: thin emissive strips for a dusk glint.
    const glintMat = this.track(
      new THREE.MeshBasicMaterial({ color: '#7fb8c7', transparent: true, opacity: 0.34 })
    );
    for (let i = 0; i < 9; i++) {
      const w = 18 + (i % 4) * 14;
      const g = this.track(new THREE.PlaneGeometry(w, 0.25));
      const m = new THREE.Mesh(g, glintMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(-110 + i * 26, -0.32, quayEdge - 8 - (i % 5) * 8);
      this.group.add(m);
    }
  }

  private buildThemeFeatures(): void {
    const render = this.map.render;
    if (render.water?.kind === 'pond') {
      const { x, z, width, depth } = render.water;
      const pondGeo = this.track(new THREE.PlaneGeometry(width, depth));
      const pondMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#315d66',
          roughness: 0.25,
          metalness: 0.15,
          emissive: '#08242b',
          emissiveIntensity: 0.22
        })
      );
      const pond = new THREE.Mesh(pondGeo, pondMat);
      pond.rotation.x = -Math.PI / 2;
      pond.position.set(x, -0.05, z);
      this.group.add(pond);
      const hw = width / 2 + 0.8;
      const hd = depth / 2 + 0.8;
      const rimGeo = this.track(new THREE.BufferGeometry());
      rimGeo.setAttribute(
        'position',
        new THREE.Float32BufferAttribute(
          [
            x - hw, -0.035, z - hd, x + hw, -0.035, z - hd,
            x + hw, -0.035, z - hd, x + hw, -0.035, z + hd,
            x + hw, -0.035, z + hd, x - hw, -0.035, z + hd,
            x - hw, -0.035, z + hd, x - hw, -0.035, z - hd
          ],
          3
        )
      );
      const rimMat = this.track(new THREE.LineBasicMaterial({ color: '#9bb0ab' }));
      this.group.add(new THREE.LineSegments(rimGeo, rimMat));
    }
    if (render.paths) {
      for (const path of render.paths) {
        const geo = this.track(new THREE.PlaneGeometry(path.width, path.depth));
        geo.rotateX(-Math.PI / 2);
        geo.rotateY((path.yaw * Math.PI) / 180);
        const mat = this.track(
          new THREE.MeshStandardMaterial({ color: path.color, roughness: 0.92, metalness: 0.02 })
        );
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(path.x, 0.012, path.z);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  private buildFence(): void {
    const bounds = this.map.bounds;
    const render = this.map.render;
    const harbor = render.water?.kind === 'harbor';
    const points: number[] = [];
    const addLine = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
      points.push(x1, y1, z1, x2, y2, z2);
    };
    const addFenceRun = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      const posts = Math.max(1, Math.round(len / 10));
      for (const h of [0.55, 1.15]) addLine(ax, h, az, bx, h, bz);
      for (let i = 0; i <= posts; i++) {
        const t = i / posts;
        const x = ax + (bx - ax) * t;
        const z = az + (bz - az) * t;
        addLine(x, 0, z, x, 1.35, z);
      }
    };
    if (!harbor) addFenceRun(-bounds.x, -bounds.z, bounds.x, -bounds.z);
    addFenceRun(-bounds.x, bounds.z, -bounds.x, -bounds.z);
    addFenceRun(bounds.x, -bounds.z, bounds.x, bounds.z);
    addFenceRun(-bounds.x, bounds.z, bounds.x, bounds.z);
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const mat = this.track(new THREE.LineBasicMaterial({ color: render.fenceColor }));
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = 'bounds-fence';
    this.group.add(lines);
  }

  private buildColliderVisuals(): void {
    const visual = mergeBoxGroup(this.map.colliders, this.disposables, this.textureCache, this.shadowsEnabled);
    this.group.add(visual);
  }

  private buildDecor(): void {
    // Extra non-colliding visual steelwork for industrial readability.
    const extraGeoms: THREE.BufferGeometry[] = [];
    const roofCols = this.map.colliders.filter((c) => c.kind === 'box' && c.tag === 'roof');
    for (const roof of roofCols) {
      if (roof.kind !== 'box') continue;
      // Under-roof trusses.
      for (let i = -2; i <= 2; i++) {
        const g = new THREE.BoxGeometry(0.3, 0.32, roof.depth - 1.5);
        g.translate(roof.x + (i * roof.width) / 5.2, roof.y - 0.25, roof.z);
        extraGeoms.push(g);
      }
      for (const zf of [-1, 1]) {
        const g = new THREE.BoxGeometry(roof.width - 1, 0.25, 0.25);
        g.translate(roof.x, roof.y - 0.15, roof.z + zf * (roof.depth / 2 - 1.2));
        extraGeoms.push(g);
      }
    }
    // Pipe-rack extra pipes.
    const pipeCols = this.map.colliders.filter((c) => c.kind === 'box' && c.tag === 'pipe-rack');
    for (const rack of pipeCols) {
      if (rack.kind !== 'box') continue;
      for (let i = -1; i <= 1; i++) {
        const g = new THREE.CylinderGeometry(0.32, 0.32, rack.width - 4, 10, 1);
        g.rotateZ(Math.PI / 2);
        g.translate(rack.x, rack.y + rack.height + 0.35, rack.z + i * 1.4);
        extraGeoms.push(g);
      }
    }
    if (extraGeoms.length) {
      const merged = mergeGeometries(extraGeoms, false);
      for (const g of extraGeoms) g.dispose();
      if (merged) {
        const mat = this.track(
          new THREE.MeshStandardMaterial({ color: '#6e4a35', roughness: 0.62, metalness: 0.5 })
        );
        const mesh = new THREE.Mesh(this.track(merged), mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
    const treeCols = this.map.colliders.filter((c) => c.kind === 'cylinder' && c.tag === 'tree');
    if (treeCols.length > 0) {
      const crownGeoms: THREE.BufferGeometry[] = [];
      for (const tree of treeCols) {
        if (tree.kind !== 'cylinder') continue;
        const g = new THREE.SphereGeometry(1.8, 10, 7);
        g.translate(tree.x, tree.y + tree.height, tree.z);
        crownGeoms.push(g);
      }
      const mergedCrowns = mergeGeometries(crownGeoms, false);
      for (const g of crownGeoms) g.dispose();
      if (mergedCrowns) {
        const mat = this.track(
          new THREE.MeshStandardMaterial({ color: '#4f7a45', roughness: 0.92, metalness: 0.02 })
        );
        const mesh = new THREE.Mesh(this.track(mergedCrowns), mat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
    // Lamp heads, floodlight fixtures and ceiling light strips (emissive, no collider).
    const lampGeoms: THREE.BufferGeometry[] = [];
    for (const col of this.map.colliders) {
      if (col.tag !== 'floodlight' && col.tag !== 'lamppost') continue;
      if (col.kind === 'cylinder') {
        const g = new THREE.BoxGeometry(col.tag === 'floodlight' ? 0.95 : 0.55, 0.22, col.tag === 'floodlight' ? 0.45 : 0.34);
        g.rotateY(col.tag === 'floodlight' ? 0.5 : 0);
        g.translate(col.x, col.height - 0.12, col.z);
        lampGeoms.push(g);
      }
    }
    const ceilingCols = this.map.colliders.filter(
      (c) => c.kind === 'box' && (c.tag === 'roof' || c.tag === 'parking-slab')
    );
    for (const roof of ceilingCols) {
      if (roof.kind !== 'box') continue;
      const cols = Math.max(2, Math.min(5, Math.round(roof.width / 14)));
      const rows = roof.depth >= 24 ? 2 : 1;
      const stripLength = Math.min(4.5, roof.width / (cols * 1.8));
      for (let ix = 0; ix < cols; ix++) {
        const px = roof.x - roof.width / 2 + ((ix + 0.5) * roof.width) / cols;
        for (let iz = 0; iz < rows; iz++) {
          const pz = rows === 1 ? roof.z : roof.z - roof.depth / 4 + iz * (roof.depth / 2);
          const g = new THREE.BoxGeometry(stripLength, 0.07, 0.32);
          g.translate(px, roof.y - 0.58, pz);
          lampGeoms.push(g);
        }
      }
    }
    if (lampGeoms.length) {
      const merged = mergeGeometries(lampGeoms, false);
      for (const g of lampGeoms) g.dispose();
      if (merged) {
        const isHarbor = this.mapId === 'harbor-terminal';
        const mat = this.track(
          new THREE.MeshStandardMaterial({
            color: isHarbor ? '#ffbe76' : '#fff3cf',
            emissive: isHarbor ? '#ff9d4b' : '#fff0c2',
            emissiveIntensity: isHarbor ? 2.1 : 1.2,
            roughness: 0.4
          })
        );
        this.group.add(new THREE.Mesh(this.track(merged), mat));
      }
    }
  }

  private buildPointLights(): void {
    const lights = this.map.render.pointLights;
    if (!lights) return;
    for (const spot of lights) {
      const light = new THREE.PointLight(spot.color, spot.intensity, spot.distance, 2);
      light.position.set(spot.x, spot.y, spot.z);
      this.pointLights.push(light);
      this.group.add(light);
    }
  }

  setShadows(enabled: boolean, shadowMapSize: number): void {
    this.shadowsEnabled = enabled;
    this.shadowSize = shadowMapSize;
    this.sun.castShadow = enabled;
    if (this.sun.shadow.mapSize.x !== shadowMapSize) {
      this.sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      if (this.sun.shadow.map) {
        this.sun.shadow.map.dispose();
        this.sun.shadow.map = null as never;
      }
    }
    this.sun.shadow.needsUpdate = true;
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const point of this.pointLights) {
      this.group.remove(point);
    }
    for (const d of this.disposables) {
      if (d instanceof THREE.BufferGeometry) d.dispose();
      else if (d instanceof THREE.Material) d.dispose();
      else d.dispose();
    }
    this.disposables = [];
    this.textureCache.clear();
  }
}

// ---------------------------------------------------------------------------
// Track / school object visuals
// ---------------------------------------------------------------------------

const GATE_STATE_COLORS = {
  pending: new THREE.Color('#9fb7c2'),
  next: new THREE.Color('#ff7b1c'),
  passed: new THREE.Color('#34d399')
};

function buildGateFrameGeometry(): THREE.BufferGeometry {
  const side = (GATE_OUTER.width - GATE_APERTURE.width) / 2;
  const cap = (GATE_OUTER.height - GATE_APERTURE.height) / 2;
  const depth = GATE_OUTER.depth;
  const centerY = GATE_OUTER.height / 2;
  const parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, x: number, y: number) => {
    const g = new THREE.BoxGeometry(w, h, depth);
    g.translate(x, y, 0);
    parts.push(g);
  };
  add(side, GATE_OUTER.height, -(GATE_APERTURE.width / 2 + side / 2), centerY);
  add(side, GATE_OUTER.height, GATE_APERTURE.width / 2 + side / 2, centerY);
  add(GATE_APERTURE.width, cap, 0, GATE_APERTURE.height / 2 + cap / 2);
  add(GATE_APERTURE.width, cap, 0, GATE_APERTURE.height / 2 - cap / 2);
  const merged = mergeGeometries(parts, false)!;
  for (const g of parts) g.dispose();
  return merged;
}

interface GateEntry {
  gate: GateObject;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  sprite: THREE.Sprite | null;
  number: number | null;
}

export interface GateStateInfo {
  routeIds: readonly string[];
  nextIndex: number;
  finished: boolean;
}

export class TrackVisuals {
  readonly group = new THREE.Group();
  private disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[] = [];
  private gateEntries: GateEntry[] = [];
  private gateFrameGeometry: THREE.BufferGeometry | null = null;
  private gateLabelTextures: THREE.CanvasTexture[] = [];
  private textureCache = new Map<string, THREE.Texture>();
  private currentNextId: string | null = null;

  constructor(objects: readonly EditorObject[], routeGateIds: readonly string[], shadows: boolean) {
    const routeIndex = new Map<string, number>();
    routeGateIds.forEach((id, i) => routeIndex.set(id, i + 1));
    const boxGroups = new Map<string, { color: string; geoms: THREE.BufferGeometry[] }>();
    const pillarGroups = new Map<string, { color: string; geoms: THREE.BufferGeometry[] }>();
    const colorPalette = ['#b4532a', '#356f7c', '#c39a2c', '#4d6178', '#6f7e5e'];
    let colorCounter = 0;

    for (const obj of objects) {
      if (obj.type === 'box') {
        const color = colorPalette[colorCounter++ % colorPalette.length];
        let entry = boxGroups.get(color);
        if (!entry) {
          entry = { color, geoms: [] };
          boxGroups.set(color, entry);
        }
        const g = new THREE.BoxGeometry(obj.width, obj.height, obj.depth);
        const m = new THREE.Matrix4().compose(
          new THREE.Vector3(obj.x, obj.height / 2, obj.z),
          new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-obj.yaw * Math.PI) / 180),
          new THREE.Vector3(1, 1, 1)
        );
        g.applyMatrix4(m);
        entry.geoms.push(g);
      } else if (obj.type === 'pillar') {
        const color = '#8d9694';
        let entry = pillarGroups.get(color);
        if (!entry) {
          entry = { color, geoms: [] };
          pillarGroups.set(color, entry);
        }
        const g = new THREE.CylinderGeometry(obj.radius, obj.radius, obj.height, 12);
        g.translate(obj.x, obj.height / 2, obj.z);
        entry.geoms.push(g);
      } else {
        this.addGate(obj, routeIndex.get(obj.id) ?? null, shadows);
      }
    }

    for (const entry of boxGroups.values()) {
      const merged = mergeGeometries(entry.geoms, false);
      for (const g of entry.geoms) g.dispose();
      if (!merged) continue;
      this.disposables.push(merged);
      const tex = canvasTexture(makeCorrugatedCanvas(entry.color, 0x33 + colorCounter++), 1, 1);
      this.disposables.push(tex);
      const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', map: tex, roughness: 0.6, metalness: 0.28 });
      this.disposables.push(mat);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    for (const entry of pillarGroups.values()) {
      const merged = mergeGeometries(entry.geoms, false);
      for (const g of entry.geoms) g.dispose();
      if (!merged) continue;
      this.disposables.push(merged);
      const mat = new THREE.MeshStandardMaterial({ color: entry.color, roughness: 0.8, metalness: 0.1 });
      this.disposables.push(mat);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private addGate(gate: GateObject, number: number | null, shadows: boolean): void {
    if (!this.gateFrameGeometry) {
      this.gateFrameGeometry = buildGateFrameGeometry();
      this.disposables.push(this.gateFrameGeometry);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: GATE_STATE_COLORS.pending.clone(),
      emissive: GATE_STATE_COLORS.pending.clone(),
      emissiveIntensity: 0.12,
      roughness: 0.42,
      metalness: 0.3
    });
    this.disposables.push(mat);
    const mesh = new THREE.Mesh(this.gateFrameGeometry, mat);
    mesh.position.set(gate.x, gate.y, gate.z);
    mesh.rotation.y = (-gate.yaw * Math.PI) / 180;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    let sprite: THREE.Sprite | null = null;
    if (number !== null) {
      const canvas = makeLabelTexture(String(number));
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.gateLabelTextures.push(tex);
      this.disposables.push(tex);
      const smat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        color: GATE_STATE_COLORS.pending.clone()
      });
      this.disposables.push(smat);
      sprite = new THREE.Sprite(smat);
      sprite.position.set(gate.x, gate.y + GATE_OUTER.height + 0.55, gate.z);
      sprite.scale.set(1.25, 0.9, 1);
      this.group.add(sprite);
    }
    this.gateEntries.push({ gate, mesh, material: mat, sprite, number });
  }

  updateGateStates(info: GateStateInfo): void {
    const indexById = new Map<string, number>();
    info.routeIds.forEach((id, i) => indexById.set(id, i));
    let nextId: string | null = null;
    for (const entry of this.gateEntries) {
      const idx = indexById.get(entry.gate.id);
      let state: keyof typeof GATE_STATE_COLORS;
      if (idx === undefined) {
        state = 'pending';
      } else if (info.finished) {
        state = 'passed';
      } else if (idx < info.nextIndex) {
        state = 'passed';
      } else if (idx === info.nextIndex) {
        state = 'next';
        nextId = entry.gate.id;
      } else {
        state = 'pending';
      }
      const color = GATE_STATE_COLORS[state];
      entry.material.color.copy(color);
      entry.material.emissive.copy(color);
      entry.material.emissiveIntensity = state === 'next' ? 0.85 : state === 'passed' ? 0.3 : 0.1;
      if (entry.sprite) {
        (entry.sprite.material as THREE.SpriteMaterial).color.copy(color);
        const scale = state === 'next' ? 1.45 : 1.2;
        entry.sprite.scale.set(scale, scale * 0.72, 1);
      }
    }
    this.currentNextId = nextId;
  }

  tick(timeSec: number): void {
    for (const entry of this.gateEntries) {
      if (entry.gate.id !== this.currentNextId) continue;
      entry.material.emissiveIntensity = 0.65 + 0.35 * Math.sin(timeSec * 6);
    }
  }

  dispose(): void {
    for (const d of this.disposables) {
      if (d instanceof THREE.BufferGeometry) d.dispose();
      else if (d instanceof THREE.Material) d.dispose();
      else d.dispose();
    }
    this.disposables = [];
    this.gateEntries = [];
    this.gateLabelTextures = [];
    this.textureCache.clear();
  }
}

// ---------------------------------------------------------------------------
// Drone visual
// ---------------------------------------------------------------------------

export class DroneVisual {
  readonly group = new THREE.Group();
  private props: THREE.Mesh[] = [];
  private disposables: (THREE.Material | THREE.BufferGeometry)[] = [];

  constructor(spec: DroneSpec) {
    this.group.scale.setScalar(spec.wheelbaseMm / 230);
    const carbon = new THREE.MeshStandardMaterial({ color: '#1b1e22', roughness: 0.5, metalness: 0.45 });
    const orange = new THREE.MeshStandardMaterial({
      color: '#ff6a1a',
      roughness: 0.45,
      metalness: 0.35,
      emissive: '#7a2a00',
      emissiveIntensity: 0.25
    });
    const metal = new THREE.MeshStandardMaterial({ color: '#7e878c', roughness: 0.35, metalness: 0.75 });
    const propMat = new THREE.MeshStandardMaterial({ color: '#272b2f', roughness: 0.55, metalness: 0.2 });
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#3cd3f5',
      roughness: 0.2,
      metalness: 0.4,
      emissive: '#1688a3',
      emissiveIntensity: 0.7
    });
    const batteryMat = new THREE.MeshStandardMaterial({ color: '#333b42', roughness: 0.6, metalness: 0.3 });
    this.disposables.push(carbon, orange, metal, propMat, lensMat, batteryMat);

    // Carbon frame plates.
    const plateGeo = new THREE.BoxGeometry(0.115, 0.012, 0.2);
    const lower = new THREE.Mesh(plateGeo, carbon);
    lower.position.y = 0.018;
    lower.castShadow = true;
    this.group.add(lower);
    const topGeo = new THREE.BoxGeometry(0.09, 0.01, 0.13);
    const top = new THREE.Mesh(topGeo, carbon);
    top.position.y = 0.04;
    top.castShadow = true;
    this.group.add(top);

    // Arms to motors.
    const armGeo = new THREE.BoxGeometry(0.022, 0.009, 0.175);
    const arms: [number, number, number][] = [
      [0.0575, 0.0575, Math.PI / 4],
      [-0.0575, 0.0575, -Math.PI / 4],
      [0.0575, -0.0575, -Math.PI / 4],
      [-0.0575, -0.0575, Math.PI / 4]
    ];
    for (const [x, z, rot] of arms) {
      const arm = new THREE.Mesh(armGeo, carbon);
      arm.position.set(x, 0.026, z);
      arm.rotation.y = rot;
      arm.castShadow = true;
      this.group.add(arm);
    }

    // Motors and propellers.
    const motorGeo = new THREE.CylinderGeometry(0.019, 0.017, 0.032, 12);
    const bellGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.008, 12);
    const bladeGeo = new THREE.BoxGeometry(0.135, 0.0025, 0.014);
    const motorPositions: [number, number][] = [
      [-0.115, -0.115],
      [0.115, -0.115],
      [-0.115, 0.115],
      [0.115, 0.115]
    ];
    for (const [x, z] of motorPositions) {
      const motor = new THREE.Mesh(motorGeo, metal);
      motor.position.set(x, 0.037, z);
      motor.castShadow = true;
      this.group.add(motor);
      const bell = new THREE.Mesh(bellGeo, orange);
      bell.position.set(x, 0.055, z);
      this.group.add(bell);
      const prop = new THREE.Mesh(bladeGeo, propMat);
      prop.position.set(x, 0.062, z);
      this.group.add(prop);
      this.props.push(prop);
    }

    // FPV camera pod + lens.
    const camGeo = new THREE.BoxGeometry(0.042, 0.038, 0.05);
    const cam = new THREE.Mesh(camGeo, carbon);
    cam.position.set(0, 0.052, -0.082);
    cam.rotation.x = -0.25;
    cam.castShadow = true;
    this.group.add(cam);
    const lensGeo = new THREE.SphereGeometry(0.015, 12, 8);
    const lens = new THREE.Mesh(lensGeo, lensMat);
    lens.position.set(0, 0.058, -0.112);
    this.group.add(lens);

    // Battery pack and antenna.
    const batt = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.035, 0.105), batteryMat);
    batt.position.set(0, 0.067, 0.02);
    batt.castShadow = true;
    this.group.add(batt);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.115, 6), carbon);
    antenna.position.set(0.035, 0.095, 0.07);
    antenna.rotation.x = 0.5;
    antenna.rotation.z = -0.25;
    this.group.add(antenna);
    // Safety-orange tail marker.
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.02), orange);
    tail.position.set(0, 0.088, 0.08);
    this.group.add(tail);
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) obj.receiveShadow = false;
    });
  }

  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position);
    this.group.quaternion.copy(quaternion);
  }

  spin(dt: number, motors: readonly number[]): void {
    for (let i = 0; i < this.props.length; i++) {
      const speed = motors[i] ?? 0;
      if (speed > 0.001) this.props[i].rotation.y += (speed * 90 + 1.5) * dt;
    }
  }

  setFromState(state: DroneState): void {
    this.group.position.set(state.position.x, state.position.y, state.position.z);
    this.group.quaternion.set(
      state.quaternion.x,
      state.quaternion.y,
      state.quaternion.z,
      state.quaternion.w
    );
  }

  dispose(): void {
    for (const m of this.disposables) m.dispose();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry) obj.geometry.dispose();
    });
  }
}

// ---------------------------------------------------------------------------
// Training pad helper for custom starts
// ---------------------------------------------------------------------------

export function makePadMesh(): THREE.Mesh {
  const geo = new THREE.RingGeometry(1.15, 1.35, 36);
  const mat = new THREE.MeshBasicMaterial({ color: '#f08a24', side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.03;
  return mesh;
}

export { GATE_STATE_COLORS };


// ---------------------------------------------------------------------------
// School precision rings
// ---------------------------------------------------------------------------

interface RingEntry {
  def: RingDef;
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  sprite: THREE.Sprite | null;
  number: number;
}

export class RingVisuals {
  readonly group = new THREE.Group();
  private entries: RingEntry[] = [];
  private disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[] = [];
  private currentIndex = -1;

  constructor(rings: readonly RingDef[]) {
    const geo = new THREE.TorusGeometry(0.9, 0.05, 10, 40);
    this.disposables.push(geo);
    rings.forEach((ring, i) => {
      const material = new THREE.MeshStandardMaterial({
        color: GATE_STATE_COLORS.pending.clone(),
        emissive: GATE_STATE_COLORS.pending.clone(),
        emissiveIntensity: 0.25,
        roughness: 0.4,
        metalness: 0.35
      });
      this.disposables.push(material);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(ring.x, ring.y, ring.z);
      // Torus hole axis is local +Z; align it with the ring's approach forward vector.
      mesh.rotation.y = Math.PI - (ring.yaw * Math.PI) / 180;
      mesh.castShadow = true;
      this.group.add(mesh);

      const canvas = makeLabelTexture(String(i + 1));
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.disposables.push(tex);
      const smat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        color: GATE_STATE_COLORS.pending.clone()
      });
      this.disposables.push(smat);
      const sprite = new THREE.Sprite(smat);
      sprite.position.set(ring.x, ring.y + ring.radius + 0.45, ring.z);
      sprite.scale.set(1.25, 0.9, 1);
      this.group.add(sprite);
      this.entries.push({ def: ring, mesh, material, sprite, number: i + 1 });
    });
  }

  updateStates(passed: readonly boolean[], currentIndex: number, completed: boolean): void {
    this.currentIndex = currentIndex;
    this.entries.forEach((entry, i) => {
      const isPassed = completed || passed[i] === true;
      const isCurrent = !isPassed && i === currentIndex;
      const color = isPassed
        ? GATE_STATE_COLORS.passed
        : isCurrent
          ? GATE_STATE_COLORS.next
          : GATE_STATE_COLORS.pending;
      entry.material.color.copy(color);
      entry.material.emissive.copy(color);
      entry.material.emissiveIntensity = isCurrent ? 0.9 : isPassed ? 0.35 : 0.22;
      if (entry.sprite) {
        const sm = entry.sprite.material as THREE.SpriteMaterial;
        sm.color.copy(color);
        const scale = isCurrent ? 1.5 : 1.2;
        entry.sprite.scale.set(scale, scale * 0.72, 1);
      }
    });
  }

  tick(timeSec: number): void {
    this.entries.forEach((entry, i) => {
      if (i !== this.currentIndex) return;
      entry.material.emissiveIntensity = 0.65 + 0.35 * Math.sin(timeSec * 6);
    });
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.entries = [];
  }
}
