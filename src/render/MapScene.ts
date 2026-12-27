import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapId, EditorObject, GateObject, TrackDef } from '../data/schemas';
import type { RingDef } from '../content/lessons';
import { getMapDef, type MapColliderDef, type MapDef, type MapRenderSpec } from '../content/maps';
import { GATE_OUTER } from '../data/constants';
import { gateFrameBoxes, gateScale } from '../content/gates';
import type { TerrainSampler, TerrainSurface } from '../sim/terrain';
import { TERRAIN_RECIPES } from '../content/terrain';
import { PLANE_LAYOUTS, type PlaneMapId } from '../content/planeLayouts';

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
  'ruin-works': 0x5e51,
  'alpine-valley': 0x6f71,
  'desert-mesa': 0x7e81,
  'suburb-village': 0x8d91,
  'tiny-house': 0x9ca1,
  'tiny-flat': 0xabb1,
  'alpine-fjord': 0xacf1,
  'canyon-coast': 0xbd12,
  'riverlands': 0xce23
};

const SURFACE_COLORS: Record<TerrainSurface, string> = {
  grass: '#5b7b48',
  forest: '#3d5c38',
  rock: '#7c766b',
  snow: '#e4ebee',
  sand: '#c6a772',
  'red-rock': '#9f5b3e',
  canyon: '#b16d45',
  farm: '#7f8f4d',
  asphalt: '#6d7270',
  urban: '#686d70',
  dirt: '#8d7659',
  water: '#2a5663',
  indoor: '#777772'
};

const GROUND_BASE: Record<GroundStyle, { base: [number, number, number]; noise: number }> = {
  industrial: { base: [116, 121, 119], noise: 22 },
  harbor: { base: [82, 104, 114], noise: 24 },
  city: { base: [52, 54, 58], noise: 16 },
  park: { base: [78, 98, 62], noise: 30 },
  warehouse: { base: [122, 124, 120], noise: 12 },
  parking: { base: [48, 50, 54], noise: 14 },
  ruins: { base: [100, 94, 78], noise: 28 },
  suburb: { base: [86, 118, 70], noise: 26 },
  desert: { base: [188, 144, 98], noise: 22 },
  farm: { base: [102, 126, 72], noise: 24 },
  wood: { base: [132, 94, 58], noise: 14 },
  carpet: { base: [122, 112, 100], noise: 16 },
  canyon: { base: [164, 108, 70], noise: 24 },
  alpine: { base: [118, 136, 98], noise: 26 },
  riverlands: { base: [94, 126, 70], noise: 24 }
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

  if (style === 'suburb') {
    for (let p = 0; p < 56; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 10 + rnd() * 34;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(60,92,46,0.20)' : 'rgba(122,148,84,0.18)';
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.5), rnd() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let p = 0; p < 12; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 12 + rnd() * 26;
      const grad = ctx.createRadialGradient(x, y, 1, x, y, r);
      grad.addColorStop(0, 'rgba(120,102,68,0.32)');
      grad.addColorStop(1, 'rgba(120,102,68,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (style === 'desert') {
    for (let y = 0; y < size; y += 18) {
      const w = 60 + rnd() * 200;
      ctx.fillStyle = y % 36 === 0 ? 'rgba(126,82,48,0.30)' : 'rgba(214,170,118,0.24)';
      ctx.fillRect(rnd() * (size - w), y, w, 4 + rnd() * 4);
    }
    ctx.strokeStyle = 'rgba(138,88,52,0.28)';
    ctx.lineWidth = 2;
    for (let p = 0; p < 18; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + 30, y - 12 - rnd() * 10, x + 70, y + rnd() * 12);
      ctx.stroke();
    }
    for (let p = 0; p < 34; p++) {
      const x = rnd() * size;
      const y = rnd() * size;
      const r = 3 + rnd() * 12;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(152,104,66,0.4)' : 'rgba(218,178,126,0.35)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  if (style === 'farm') {
    for (let gx = 0; gx < 4; gx++) {
      for (let gy = 0; gy < 3; gy++) {
        const x = (gx * size) / 4;
        const y = (gy * size) / 3;
        const tone = (gx + gy) % 3;
        ctx.fillStyle =
          tone === 0
            ? 'rgba(116,142,70,0.52)'
            : tone === 1
              ? 'rgba(176,154,78,0.50)'
              : 'rgba(64,96,50,0.48)';
        ctx.fillRect(x + 2, y + 2, size / 4 - 4, size / 3 - 4);
        ctx.strokeStyle = 'rgba(42,64,34,0.42)';
        ctx.lineWidth = 3;
        for (let row = y + 10; row < y + size / 3 - 6; row += 11) {
          ctx.beginPath();
          ctx.moveTo(x + 6, row);
          ctx.lineTo(x + size / 4 - 6, row);
          ctx.stroke();
        }
      }
    }
  }

  if (style === 'wood') {
    for (let y = 0; y < size; y += 42) {
      ctx.fillStyle = 'rgba(62,38,20,0.45)';
      ctx.fillRect(0, y, size, 3);
      ctx.fillStyle = 'rgba(226,190,142,0.12)';
      ctx.fillRect(0, y + 4, size, 2);
      const offset = (y / 42) % 2 === 0 ? 0 : 64;
      for (let x = offset; x < size; x += 128) {
        ctx.fillStyle = 'rgba(62,38,20,0.38)';
        ctx.fillRect(x, y, 2, 42);
      }
    }
    ctx.strokeStyle = 'rgba(86,56,30,0.22)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 44; i++) {
      const y = rnd() * size;
      const x = rnd() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.bezierCurveTo(x + 30, y + rnd() * 4, x + 60, y - rnd() * 4, x + 90, y);
      ctx.stroke();
    }
  }

  if (style === 'carpet') {
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const n = rnd();
        ctx.fillStyle = n > 0.5 ? 'rgba(255,248,235,0.035)' : 'rgba(20,16,12,0.05)';
        ctx.fillRect(x, y, 3, 3);
      }
    }
    ctx.fillStyle = 'rgba(92,78,62,0.18)';
    ctx.fillRect(0, 0, size / 2, size / 2);
    ctx.strokeStyle = 'rgba(60,48,36,0.35)';
    ctx.lineWidth = 4;
    ctx.strokeRect(20, 20, size - 40, size - 40);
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

function makeSidingCanvas(base: string, seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const [r, g, b] = hexToRgb(base);
  ctx.fillStyle = `rgb(${r},${g},${b})`;
  ctx.fillRect(0, 0, 256, 256);
  const rnd = mulberry32(seed);
  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = 'rgba(40,32,24,0.28)';
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, y + 2, 256, 2);
  }
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 256;
    const y = rnd() * 120;
    const h = 20 + rnd() * 110;
    const grad = ctx.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, 'rgba(70,54,38,0.22)');
    grad.addColorStop(1, 'rgba(70,54,38,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, 2 + rnd() * 3, h);
  }
  return c;
}

function makeShingleCanvas(seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(seed);
  ctx.fillStyle = '#5f4334';
  ctx.fillRect(0, 0, 256, 256);
  for (let row = 0; row < 16; row++) {
    const y = row * 16;
    const offset = row % 2 === 0 ? 0 : 16;
    for (let x = -offset; x < 256; x += 32) {
      const shade = 70 + Math.floor(rnd() * 42);
      ctx.fillStyle = `rgb(${shade + 32},${shade + 4},${shade - 10})`;
      ctx.fillRect(x + 1, y + 1, 30, 14);
      ctx.strokeStyle = 'rgba(28,18,12,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 1, y + 1, 30, 14);
    }
  }
  return c;
}

function makeRockCanvas(seed: number): HTMLCanvasElement {
  const c = makeCanvas(256, 256);
  const ctx = c.getContext('2d')!;
  const rnd = mulberry32(seed);
  const img = ctx.createImageData(256, 256);
  for (let y = 0; y < 256; y++) {
    for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4;
      const blotch =
        Math.sin(x / 21 + Math.sin(y / 17) * 2.2) * 9 +
        Math.sin(y / 13 + Math.cos(x / 27) * 1.8) * 7;
      const n = (rnd() - 0.5) * 20 + blotch;
      img.data[i] = Math.max(0, Math.min(255, 156 + n));
      img.data[i + 1] = Math.max(0, Math.min(255, 102 + n * 0.78));
      img.data[i + 2] = Math.max(0, Math.min(255, 72 + n * 0.58));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Angular fractures and shadowed crevices.
  for (let p = 0; p < 16; p++) {
    let x = rnd() * 256;
    let y = rnd() * 256;
    ctx.strokeStyle = p % 3 === 0 ? 'rgba(226,186,146,0.28)' : 'rgba(72,42,28,0.38)';
    ctx.lineWidth = 1 + rnd() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segments = 3 + Math.floor(rnd() * 3);
    for (let s = 0; s < segments; s++) {
      x += (rnd() - 0.5) * 46;
      y += (rnd() - 0.5) * 46;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // Mineral speckles.
  for (let p = 0; p < 120; p++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(236,204,168,0.35)' : 'rgba(86,52,34,0.32)';
    ctx.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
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
              : kind === 'siding'
                ? makeSidingCanvas(base, seed)
                : kind === 'shingle'
                  ? makeShingleCanvas(seed)
                  : kind === 'rock'
                    ? makeRockCanvas(seed)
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
    case 'village-house':
      spec = { color: '#ffffff', map: getTexture('siding', '#d9c9a8', 0x31a1), roughness: 0.88, metalness: 0.04 };
      break;
    case 'adobe-house':
      spec = { color: '#d5a271', roughness: 0.93, metalness: 0.02 };
      break;
    case 'barn':
      spec = { color: '#ffffff', map: getTexture('siding', '#8a3c2e', 0x41b3), roughness: 0.88, metalness: 0.04 };
      break;
    case 'radio-mast':
      spec = { color: '#b54a3e', roughness: 0.55, metalness: 0.45 };
      break;
    case 'church':
      spec = { color: '#e7dfcf', roughness: 0.9, metalness: 0.02 };
      break;
    case 'lighthouse':
      spec = { color: '#e9e7df', roughness: 0.75, metalness: 0.08 };
      break;
    case 'windmill':
      spec = { color: '#c7b89a', roughness: 0.85, metalness: 0.08 };
      break;
    case 'arch':
      spec = { color: '#ffffff', map: getTexture('rock', '#9a6a4c', 0x51c3), roughness: 0.95, metalness: 0.02 };
      break;
    case 'roof-pitched':
      spec = { color: '#ffffff', map: getTexture('shingle', '#5f4334', 0x41b2), roughness: 0.92, metalness: 0.04 };
      break;
    case 'house-wall':
      spec = { color: '#e7dfd0', roughness: 0.93, metalness: 0.02 };
      break;
    case 'furniture':
      spec = { color: color ?? '#775b43', roughness: 0.8, metalness: 0.08 };
      break;
    case 'ceiling':
      spec = { color: '#f0eadc', roughness: 0.95, metalness: 0.02 };
      break;
    case 'rock':
      spec = { color: '#ffffff', map: getTexture('rock', '#9a6a4c', 0x51c3), roughness: 0.95, metalness: 0.02 };
      break;
    case 'pyramid':
      spec = { color: '#f0d2aa', map: getTexture('rock', '#9a6a4c', 0x51c3), roughness: 0.95, metalness: 0.02 };
      break;
    case 'wind-turbine':
      spec = { color: '#e2e7e9', roughness: 0.5, metalness: 0.35 };
      break;
    case 'bridge':
      spec = { color: '#8c8378', roughness: 0.85, metalness: 0.1 };
      break;
    case 'car':
      spec = { color: color ?? '#b84a3c', roughness: 0.42, metalness: 0.45 };
      break;
    case 'hedge':
      spec = { color: '#3f6b3c', roughness: 0.95, metalness: 0.02 };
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

function gableRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-width / 2, 0);
  shape.lineTo(width / 2, 0);
  shape.lineTo(0, rise);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  geo.translate(0, 0, -depth / 2);
  return geo;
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
  private skyRadius = 560;
  private skyMesh: THREE.Mesh | null = null;
  private cloudMesh: THREE.Mesh | null = null;
  private sunDisc: THREE.Mesh | null = null;
  private sunDirection = new THREE.Vector3(0, 1, 0);
  private ceilingGroup: THREE.Group | null = null;
  private windRotors: { group: THREE.Group; phase: number; speed: number }[] = [];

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
    const extent =
      this.map.bounds.x <= 140
        ? 110
        : Math.min(420, Math.max(this.map.bounds.x, this.map.bounds.z) * 0.55);
    this.sun.shadow.camera.left = -extent;
    this.sun.shadow.camera.right = extent;
    this.sun.shadow.camera.top = extent;
    this.sun.shadow.camera.bottom = -extent;
    this.sun.shadow.camera.near = 10;
    const sunDistance = Math.hypot(render.sunPos[0], render.sunPos[1], render.sunPos[2]);
    this.sun.shadow.camera.far = render.shadowFollow ? sunDistance + extent * 2 : extent * 3;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.035;
    this.skyRadius = Math.max(560, render.skyRadius ?? render.fogFar * 1.8);
    this.group.add(this.sun);
    this.group.add(this.sun.target);
    this.sun.target.position.set(0, 0, 0);

    this.buildSky();
    if (render.sunDisc) {
      this.sunDirection.set(render.sunPos[0], render.sunPos[1], render.sunPos[2]).normalize();
    }
    this.buildGround();
    if (this.map.planeOnly) {
      this.buildPlaneWater();
      this.buildPlaneAirfield();
    }
    this.buildApron();
    this.buildPad(this.map.spawn.x, this.map.spawn.z);
    this.buildWaterAndQuay();
    this.buildThemeFeatures();
    this.buildClouds();
    this.buildFence();
    this.buildColliderVisuals();
    this.buildDecor();
    this.buildPointLights();
  }

  private buildPlaneTerrain(terrain: TerrainSampler): void {
    const bounds = this.map.bounds;
    const margin = 350;
    const totalW = (bounds.x + margin) * 2;
    const totalD = (bounds.z + margin) * 2;
    const chunks = 6;
    const cells = 12;
    const chunkW = totalW / chunks;
    const chunkD = totalD / chunks;
    const mat = this.track(
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.02 })
    );
    const color = new THREE.Color();
    for (let ix = 0; ix < chunks; ix++) {
      for (let iz = 0; iz < chunks; iz++) {
        const cx = -totalW / 2 + (ix + 0.5) * chunkW;
        const cz = -totalD / 2 + (iz + 0.5) * chunkD;
        const geo = this.track(new THREE.PlaneGeometry(chunkW, chunkD, cells, cells));
        geo.rotateX(-Math.PI / 2);
        geo.translate(cx, 0, cz);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          const surface = terrain.surfaceAt(x, z);
          const y = terrain.heightAt(x, z);
          pos.setY(i, y - 0.05);
          color.set(SURFACE_COLORS[surface]);
          const shade = 0.92 + 0.08 * Math.sin(x * 0.0041 + z * 0.0033) + 0.03 * Math.sin(z * 0.013);
          colors[i * 3] = color.r * shade;
          colors[i * 3 + 1] = color.g * shade;
          colors[i * 3 + 2] = color.b * shade;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mat);
        this.group.add(mesh);
      }
    }
  }

  private buildPlaneWater(): void {
    const recipe = TERRAIN_RECIPES[this.mapId];
    if (!recipe?.waters?.length) return;
    const waterMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#2d6274',
        roughness: 0.22,
        metalness: 0.28,
        emissive: '#0a2530',
        emissiveIntensity: 0.32,
        side: THREE.DoubleSide
      })
    );
    for (const water of recipe.waters) {
      if (water.kind === 'ellipse') {
        const geo = this.track(new THREE.CircleGeometry(1, 64));
        geo.rotateX(-Math.PI / 2);
        geo.scale(water.rx, 1, water.rz);
        const mesh = new THREE.Mesh(geo, waterMat);
        mesh.position.set(water.x, water.level - 0.05, water.z);
        this.group.add(mesh);
      } else if (water.kind === 'polyline') {
        const pts = water.points;
        const positions: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const prev = pts[Math.max(0, i - 1)];
          const next = pts[Math.min(pts.length - 1, i + 1)];
          let tx = next[0] - prev[0];
          let tz = next[1] - prev[1];
          const len = Math.hypot(tx, tz) || 1;
          tx /= len;
          tz /= len;
          const px = -tz;
          const pz = tx;
          const half = p[3] / 2;
          positions.push(p[0] + px * half, p[2] - 0.05, p[1] + pz * half);
          positions.push(p[0] - px * half, p[2] - 0.05, p[1] - pz * half);
        }
        for (let i = 0; i < pts.length - 1; i++) {
          const o = i * 2;
          indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
        }
        const geo = this.track(new THREE.BufferGeometry());
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeVertexNormals();
        this.group.add(new THREE.Mesh(geo, waterMat));
      }
    }
  }

  private buildPlaneAirfield(): void {
    const mapId = this.mapId as PlaneMapId;
    const layout = PLANE_LAYOUTS[mapId];
    if (!layout) return;
    const terrain = this.map.terrain;
    const af = layout.airfield;
    const base = terrain ? terrain.heightAt(af.x, af.z) : af.elevation;
    const group = new THREE.Group();
    group.position.set(af.x, base, af.z);
    group.rotation.y = (-af.yaw * Math.PI) / 180;
    const asphalt = this.track(
      new THREE.MeshStandardMaterial({ color: '#30363a', roughness: 0.94, metalness: 0.02 })
    );
    const apronMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#4a5052', roughness: 0.92, metalness: 0.02 })
    );
    const runway = this.track(new THREE.PlaneGeometry(af.width, af.length));
    runway.rotateX(-Math.PI / 2);
    const runwayMesh = new THREE.Mesh(runway, asphalt);
    runwayMesh.position.y = 0.18;
    runwayMesh.receiveShadow = true;
    group.add(runwayMesh);
    const apronW = 220;
    const apronD = af.length * 0.56;
    const apron = this.track(new THREE.PlaneGeometry(apronW, apronD));
    apron.rotateX(-Math.PI / 2);
    const apronMesh = new THREE.Mesh(apron, apronMat);
    apronMesh.position.set(af.width / 2 + apronW / 2, 0.13, 0);
    apronMesh.receiveShadow = true;
    group.add(apronMesh);

    const marks: THREE.BufferGeometry[] = [];
    const addMark = (x: number, z: number, w: number, d: number) => {
      const g = new THREE.BoxGeometry(w, 0.06, d);
      g.translate(x, 0.25, z);
      marks.push(g);
    };
    for (let z = -af.length / 2 + 110; z <= af.length / 2 - 110; z += 76) {
      addMark(0, z, 1.3, 28);
    }
    for (const end of [-1, 1]) {
      const zEdge = end * (af.length / 2 - 52);
      for (const side of [-1, 1]) addMark(side * (af.width / 2 - 17), zEdge, 4.4, 24);
      for (const side of [-1, 1]) addMark(side * (af.width / 2 - 2.4), end * 0, 0.8, af.length - 100);
    }
    for (const z of [-240, 0, 240]) addMark(af.width / 2 + 46, z, 1.1, 90);
    const merged = mergeGeometries(marks, false);
    for (const g of marks) g.dispose();
    if (merged) {
      const markMat = this.track(
        new THREE.MeshStandardMaterial({
          color: '#ebe7da',
          roughness: 0.75,
          metalness: 0.02,
          emissive: '#3a3a34',
          emissiveIntensity: 0.25
        })
      );
      group.add(new THREE.Mesh(this.track(merged), markMat));
    }
    this.group.add(group);
  }

  private buildClouds(): void {
    const cloudiness = this.map.render.cloudiness ?? 0;
    if (cloudiness <= 0) return;
    const bounds = this.map.bounds;
    const plane = this.map.planeOnly === true;
    const rnd = mulberry32(0x7a31 ^ (bounds.x * 73856093));
    const geoms: THREE.BufferGeometry[] = [];
    const cloudCount = plane ? Math.round(16 + cloudiness * 24) : Math.round(8 + cloudiness * 18);
    const baseRadius = plane ? 180 : Math.max(16, bounds.x * 0.11);
    const baseY = plane ? 1150 : Math.max(140, Math.max(bounds.x, bounds.z) * 0.62);
    for (let i = 0; i < cloudCount; i++) {
      const cx = (rnd() * 2 - 1) * bounds.x * 1.05;
      const cz = (rnd() * 2 - 1) * bounds.z * 1.05;
      const cy = baseY + rnd() * (plane ? 1350 : baseY * 0.6);
      const puffs = 3 + Math.floor(rnd() * 3);
      for (let p = 0; p < puffs; p++) {
        const radius = baseRadius * (1 + rnd() * (plane ? 1.55 : 0.9));
        const g = new THREE.IcosahedronGeometry(1, 1);
        g.scale(radius * (1.1 + rnd() * 0.5), radius * (0.28 + rnd() * 0.16), radius * (0.8 + rnd() * 0.4));
        g.translate(
          cx + (rnd() - 0.5) * radius * 3.2,
          cy + (rnd() - 0.5) * radius * 0.35,
          cz + (rnd() - 0.5) * radius * 2.2
        );
        geoms.push(g);
      }
    }
    const merged = mergeGeometries(geoms, false);
    for (const g of geoms) g.dispose();
    if (!merged) return;
    const mat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ffffff',
        roughness: 1,
        metalness: 0,
        transparent: true,
        opacity: 0.68,
        depthWrite: false
      })
    );
    const clouds = new THREE.Mesh(this.track(merged), mat);
    clouds.renderOrder = 1;
    this.cloudMesh = clouds;
    this.group.add(clouds);
  }

  private buildSky(): void {
    const render = this.map.render;
    const radius = this.skyRadius;
    const geo = this.track(new THREE.SphereGeometry(radius, 32, 20));
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(render.skyTop);
    const upper = new THREE.Color(render.skyUpper);
    const horizon = new THREE.Color(render.skyHorizon);
    const lower = new THREE.Color(render.skyLower);
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / radius;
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
    this.skyMesh = sky;
    this.group.add(sky);
    if (render.sunDisc) {
      const discRadius = radius * (this.map.planeOnly ? 0.03 : 0.042);
      const discGeo = this.track(new THREE.CircleGeometry(discRadius, 40));
      const discMat = this.track(
        new THREE.MeshBasicMaterial({
          color: render.sunColor,
          fog: false,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.96
        })
      );
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.frustumCulled = false;
      disc.renderOrder = -9;
      this.sunDisc = disc;
      this.group.add(disc);
    }
  }

  private track<T extends THREE.Texture | THREE.Material | THREE.BufferGeometry>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildGround(): void {
    const bounds = this.map.bounds;
    const render = this.map.render;
    const terrain = this.map.terrain;
    if (terrain && this.map.planeOnly) {
      this.buildPlaneTerrain(terrain);
      return;
    }
    if (terrain) {
      const margin = Math.max(25, Math.max(bounds.x, bounds.z) * 0.15);
      const width = (bounds.x + margin) * 2;
      const depth = (bounds.z + margin) * 2;
      const segX = Math.min(200, Math.max(48, Math.ceil(width / 6)));
      const segZ = Math.min(160, Math.max(42, Math.ceil(depth / 6)));
      const geo = this.track(new THREE.PlaneGeometry(width, depth, segX, segZ));
      geo.rotateX(-Math.PI / 2);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const colors = new Float32Array(pos.count * 3);
      const color = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const surface = terrain.surfaceAt(x, z);
        const water = terrain.waterAt(x, z);
        let y = terrain.heightAt(x, z);
        if (water !== null) y = Math.min(y, water - 0.7);
        pos.setY(i, y - 0.03);
        color.set(SURFACE_COLORS[surface]);
        const shade = 0.9 + 0.1 * Math.sin(x * 0.061 + z * 0.043) + 0.04 * Math.sin(z * 0.17);
        colors[i * 3] = color.r * shade;
        colors[i * 3 + 1] = color.g * shade;
        colors[i * 3 + 2] = color.b * shade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = this.track(
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.94, metalness: 0.02 })
      );
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return;
    }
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
      const margin = render.indoor ? 1.5 : Math.max(25, Math.max(bounds.x, bounds.z) * 0.15);
      width = (bounds.x + margin) * 2;
      depth = (bounds.z + margin) * 2;
      centerZ = 0;
    }
    const geo = this.track(new THREE.PlaneGeometry(width, depth));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, -0.02, centerZ);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    const tileMeters =
      render.groundStyle === 'farm'
        ? 260
        : render.groundStyle === 'desert'
          ? 190
          : render.groundStyle === 'suburb'
            ? 80
            : render.groundStyle === 'wood' || render.groundStyle === 'carpet'
              ? 3.2
              : 18;
    tex.repeat.set(width / tileMeters, depth / tileMeters);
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
    const apronGround = this.map.terrain
      ? this.map.terrain.heightAt((apron.minX + apron.maxX) / 2, (apron.minZ + apron.maxZ) / 2)
      : 0;
    mesh.position.set((apron.minX + apron.maxX) / 2, apronGround + 0.015, (apron.minZ + apron.maxZ) / 2);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildPad(x: number, z: number): THREE.Group {
    const pad = new THREE.Group();
    const base = this.map.terrain ? this.map.terrain.heightAt(x, z) : 0;
    pad.position.set(x, base + 0.03, z);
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
    const waterD = bounds.z + 80;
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
    const terrain = this.map.terrain ?? null;
    if (render.water?.kind === 'pond') {
      const { x, z, width, depth } = render.water;
      const level = terrain ? terrain.waterAt(x, z) ?? -0.05 : -0.05;
      const pondGeo = this.track(new THREE.CircleGeometry(1, 48));
      pondGeo.rotateX(-Math.PI / 2);
      pondGeo.scale(width / 2, 1, depth / 2);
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
      pond.position.set(x, level - 0.02, z);
      this.group.add(pond);
      const rimPoints: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        const px = x + Math.cos(angle) * (width / 2 + 0.4);
        const pz = z + Math.sin(angle) * (depth / 2 + 0.4);
        const py = (terrain ? terrain.heightAt(px, pz) : 0) + 0.03;
        rimPoints.push(new THREE.Vector3(px, py, pz));
      }
      const rimGeo = this.track(new THREE.BufferGeometry().setFromPoints(rimPoints));
      const rimMat = this.track(new THREE.LineBasicMaterial({ color: '#9bb0ab' }));
      this.group.add(new THREE.Line(rimGeo, rimMat));
    }
    if (render.paths) {
      for (const path of render.paths) {
        if (terrain) {
          const along = Math.max(2, Math.ceil(path.depth / 8));
          const positions: number[] = [];
          const indices: number[] = [];
          const angle = (path.yaw * Math.PI) / 180;
          const cos = Math.cos(angle);
          const sin = Math.sin(angle);
          for (let i = 0; i <= along; i++) {
            const lz = -path.depth / 2 + (path.depth * i) / along;
            for (const side of [-1, 1]) {
              const lx = (side * path.width) / 2;
              const wx = path.x + lx * cos + lz * sin;
              const wz = path.z - lx * sin + lz * cos;
              positions.push(wx, terrain.heightAt(wx, wz) + 0.06, wz);
            }
          }
          for (let i = 0; i < along; i++) {
            const o = i * 2;
            indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
          }
          const geo = this.track(new THREE.BufferGeometry());
          geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
          geo.setIndex(indices);
          geo.computeVertexNormals();
          const mat = this.track(
            new THREE.MeshStandardMaterial({
              color: path.color,
              roughness: 0.92,
              metalness: 0.02,
              side: THREE.DoubleSide
            })
          );
          const mesh = new THREE.Mesh(geo, mat);
          mesh.receiveShadow = true;
          this.group.add(mesh);
          continue;
        }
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
    if (this.map.render.fence === false) return;
    const bounds = this.map.bounds;
    const render = this.map.render;
    const harbor = render.water?.kind === 'harbor';
    const points: number[] = [];
    const addLine = (x1: number, y1: number, z1: number, x2: number, y2: number, z2: number) => {
      points.push(x1, y1, z1, x2, y2, z2);
    };
    const terrain = this.map.terrain ?? null;
    const addFenceRun = (ax: number, az: number, bx: number, bz: number) => {
      const len = Math.hypot(bx - ax, bz - az);
      const posts = Math.max(1, Math.round(len / (terrain ? 7 : 10)));
      for (let i = 0; i < posts; i++) {
        const t0 = i / posts;
        const t1 = (i + 1) / posts;
        const x0 = ax + (bx - ax) * t0;
        const z0 = az + (bz - az) * t0;
        const x1 = ax + (bx - ax) * t1;
        const z1 = az + (bz - az) * t1;
        const g0 = terrain ? terrain.heightAt(x0, z0) : 0;
        const g1 = terrain ? terrain.heightAt(x1, z1) : 0;
        for (const h of [0.55, 1.15]) addLine(x0, g0 + h, z0, x1, g1 + h, z1);
        addLine(x0, g0, z0, x0, g0 + 1.35, z0);
      }
      const gx = terrain ? terrain.heightAt(bx, bz) : 0;
      addLine(bx, gx, bz, bx, gx + 1.35, bz);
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
    const nonCeiling = this.map.colliders.filter((c) => c.tag !== 'ceiling');
    const visual = mergeBoxGroup(nonCeiling, this.disposables, this.textureCache, this.shadowsEnabled);
    this.group.add(visual);
    const ceilings = this.map.colliders.filter((c) => c.tag === 'ceiling');
    if (ceilings.length > 0) {
      this.ceilingGroup = mergeBoxGroup(ceilings, this.disposables, this.textureCache, this.shadowsEnabled);
      this.group.add(this.ceilingGroup);
    }
  }

  /** Keep the sky dome centred on the viewpoint so it never clips at the far plane. */
  setViewpoint(x: number, y: number, z: number): void {
    if (this.skyMesh) this.skyMesh.position.set(x, y, z);
    if (this.sunDisc) {
      this.sunDisc.position.set(
        x + this.sunDirection.x * this.skyRadius * 0.92,
        y + this.sunDirection.y * this.skyRadius * 0.92,
        z + this.sunDirection.z * this.skyRadius * 0.92
      );
      this.sunDisc.lookAt(x, y, z);
    }
  }

  setShadowFocus(x: number, y: number, z: number): void {
    if (!this.map.render.shadowFollow) return;
    const [sx, sy, sz] = this.map.render.sunPos;
    this.sun.position.set(x + sx, y + sy, z + sz);
    this.sun.target.position.set(x, y, z);
    this.sun.target.updateMatrixWorld();
  }

  setCameraMode(mode: string): void {
    if (!this.ceilingGroup) return;
    this.ceilingGroup.visible = !(this.map.render.indoor && mode === 'overview');
  }

  tick(timeSec: number): void {
    for (const rotor of this.windRotors) {
      rotor.group.rotation.z = rotor.phase + timeSec * rotor.speed;
    }
    if (this.cloudMesh) {
      this.cloudMesh.position.x = Math.sin(timeSec * 0.012) * 140;
    }
  }

  private buildDecor(): void {
    const extraBuckets = new Map<
      string,
      { tag: string; color?: string; geoms: THREE.BufferGeometry[] }
    >();
    const crownGeoms: THREE.BufferGeometry[] = [];
    const lampGeoms: THREE.BufferGeometry[] = [];
    const terrain = this.map.terrain ?? null;
    let groundDecor = false;
    const groundOffset = (x: number, z: number) =>
      groundDecor && terrain ? terrain.heightAt(x, z) : 0;
    const bucketFor = (tag: string, color?: string) => {
      const key = `${tag}|${color ?? ''}`;
      let entry = extraBuckets.get(key);
      if (!entry) {
        entry = { tag, color, geoms: [] };
        extraBuckets.set(key, entry);
      }
      return entry;
    };
    const addBoxTo = (
      tag: string,
      color: string | undefined,
      x: number,
      yBottom: number,
      z: number,
      w: number,
      h: number,
      d: number,
      rotY = 0
    ) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (rotY !== 0) g.rotateY(rotY);
      g.translate(x, yBottom + groundOffset(x, z) + h / 2, z);
      bucketFor(tag, color).geoms.push(g);
    };
    const addCylTo = (
      tag: string,
      color: string | undefined,
      x: number,
      yBottom: number,
      z: number,
      radius: number,
      height: number,
      segs = 8
    ) => {
      const g = new THREE.CylinderGeometry(radius, radius * 1.04, height, segs, 1);
      g.translate(x, yBottom + groundOffset(x, z) + height / 2, z);
      bucketFor(tag, color).geoms.push(g);
    };
    const addConeTo = (
      tag: string,
      color: string | undefined,
      x: number,
      z: number,
      radius: number,
      height: number,
      segs = 7
    ) => {
      const g = new THREE.ConeGeometry(radius, height, segs);
      g.translate(x, groundOffset(x, z) + height / 2, z);
      bucketFor(tag, color).geoms.push(g);
    };
    const addCrownAt = (x: number, y: number, z: number, radius: number, squash = 1) => {
      const g = new THREE.IcosahedronGeometry(radius, 1);
      g.scale(1, squash, 1);
      g.translate(x, y + groundOffset(x, z), z);
      crownGeoms.push(g);
    };
    const localPoint = (col: { x: number; z: number; yaw: number }, lx: number, lz: number) => {
      const a = (-col.yaw * Math.PI) / 180;
      return {
        x: col.x + lx * Math.cos(a) + lz * Math.sin(a),
        z: col.z - lx * Math.sin(a) + lz * Math.cos(a)
      };
    };
    // Under-roof trusses and pipe-rack extras.
    for (const roof of this.map.colliders) {
      if (roof.kind !== 'box' || roof.tag !== 'roof') continue;
      for (let i = -2; i <= 2; i++) {
        addBoxTo(
          'pipe-rack',
          undefined,
          roof.x + (i * roof.width) / 5.2,
          roof.y - 0.55,
          roof.z,
          0.3,
          0.32,
          roof.depth - 1.5
        );
      }
      for (const zf of [-1, 1]) {
        addBoxTo(
          'pipe-rack',
          undefined,
          roof.x,
          roof.y - 0.35,
          roof.z + zf * (roof.depth / 2 - 1.2),
          roof.width - 1,
          0.25,
          0.25
        );
      }
    }
    for (const rack of this.map.colliders) {
      if (rack.kind !== 'box' || rack.tag !== 'pipe-rack') continue;
      for (let i = -1; i <= 1; i++) {
        const g = new THREE.CylinderGeometry(0.32, 0.32, rack.width - 4, 10, 1);
        g.rotateZ(Math.PI / 2);
        g.translate(rack.x, rack.y + rack.height + 0.35, rack.z + i * 1.4);
        bucketFor('pipe-rack').geoms.push(g);
      }
    }

    // Tree colliders: multi-lobed crowns over their trunk colliders.
    for (const tree of this.map.colliders) {
      if (tree.kind !== 'cylinder' || tree.tag !== 'tree') continue;
      const crownR = Math.max(1.35, tree.height * 0.36);
      addCrownAt(tree.x, tree.y + tree.height, tree.z, crownR, 0.92);
      addCrownAt(tree.x - crownR * 0.55, tree.y + tree.height * 0.8, tree.z + crownR * 0.25, crownR * 0.66, 0.9);
      addCrownAt(tree.x + crownR * 0.5, tree.y + tree.height * 0.86, tree.z - crownR * 0.3, crownR * 0.6, 0.9);
      addCrownAt(tree.x + crownR * 0.1, tree.y + tree.height * 1.2, tree.z + crownR * 0.1, crownR * 0.52, 0.95);
    }

    // Village, barn and adobe houses: roofs, rotated windows and doors.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || (col.tag !== 'village-house' && col.tag !== 'barn')) continue;
      const rot = (-col.yaw * Math.PI) / 180;
      const rise = Math.min(4.6, Math.max(1.1, Math.min(col.width, col.depth) * 0.28));
      const roof = gableRoofGeometry(col.width + 1.2, col.depth + 1.2, rise);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(col.x, col.y + col.height, col.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
        new THREE.Vector3(1, 1, 1)
      );
      roof.applyMatrix4(m);
      bucketFor('roof-pitched').geoms.push(roof);

      if (col.height >= 4) {
        const rows = col.height >= 8 ? 2 : 1;
        const colsX = Math.max(2, Math.floor(col.width / 4.2));
        const colsZ = Math.max(1, Math.floor(col.depth / 5));
        for (let row = 0; row < rows; row++) {
          const winBottom = col.y + 1.25 + row * (col.height / rows) * 0.52;
          for (let cx = 0; cx < colsX; cx++) {
            const lx = -col.width / 2 + ((cx + 0.5) * col.width) / colsX;
            for (const face of [-1, 1]) {
              const pt = localPoint(col, lx, face * (col.depth / 2 + 0.03));
              addBoxTo('glass', undefined, pt.x, winBottom, pt.z, 1.15, 1.35, 0.12, rot);
            }
          }
          for (let cz = 0; cz < colsZ; cz++) {
            const lz = -col.depth / 2 + ((cz + 0.5) * col.depth) / colsZ;
            for (const face of [-1, 1]) {
              const pt = localPoint(col, face * (col.width / 2 + 0.03), lz);
              addBoxTo('glass', undefined, pt.x, winBottom, pt.z, 0.12, 1.35, 1.15, rot);
            }
          }
        }
        const door = localPoint(col, col.width * 0.2, col.depth / 2 + 0.04);
        addBoxTo('furniture', '#4a3526', door.x, col.y, door.z, 1.35, 2.25, 0.16, rot);
      }
      if (col.height <= 12 && col.width >= 8) {
        const stack = localPoint(col, col.width * 0.28, 0);
        addBoxTo('village-house', undefined, stack.x, col.y + col.height + rise * 0.5, stack.z, 1.1, Math.max(1.1, rise * 0.7), 1.1, rot);
      }
    }

    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'adobe-house') continue;
      const rot = (-col.yaw * Math.PI) / 180;
      addBoxTo('adobe-house', undefined, col.x, col.y + col.height, col.z, col.width + 1.1, 0.45, col.depth + 1.1, rot);
      addBoxTo('adobe-house', undefined, col.x, col.y + col.height + 0.45, col.z, col.width * 0.45, 0.5, col.depth * 0.45, rot);
      if (col.height >= 4) {
        for (const face of [-1, 1]) {
          const pt = localPoint(col, col.width * 0.18, face * (col.depth / 2 + 0.03));
          addBoxTo('glass', undefined, pt.x, col.y + 1.4, pt.z, 0.9, 1.2, 0.12, rot);
        }
        const door = localPoint(col, -col.width * 0.2, col.depth / 2 + 0.04);
        addBoxTo('furniture', '#4a3526', door.x, col.y, door.z, 1.25, 2.1, 0.16, rot);
      }
    }

    // Signature landmark dressing: lighthouse bands, windmill sails and church roofs.
    for (const col of this.map.colliders) {
      if (col.kind === 'cylinder' && col.tag === 'lighthouse') {
        for (const f of [0.28, 0.62]) {
          addCylTo('furniture', '#a63a32', col.x, col.y + col.height * f, col.z, col.radius * 1.02, col.height * 0.13, 12);
        }
        addCylTo('glass', undefined, col.x, col.y + col.height - 2.4, col.z, col.radius * 0.82, 2.2, 12);
        addCylTo('lighthouse', undefined, col.x, col.y + col.height, col.z, col.radius * 1.02, 1.2, 12);
        addCylTo('furniture', '#3d464b', col.x, col.y + col.height + 1.2, col.z, col.radius * 0.55, 1.1, 10);
      }
    }
    const sailMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#e4d7b8', roughness: 0.82, metalness: 0.05 })
    );
    const sailHubGeo = this.track(new THREE.CylinderGeometry(1, 1, 1.4, 10));
    sailHubGeo.rotateX(Math.PI / 2);
    for (const col of this.map.colliders) {
      if (col.kind !== 'cylinder' || col.tag !== 'windmill') continue;
      addCylTo('furniture', '#594331', col.x, col.y + col.height - 0.6, col.z, col.radius * 1.12, 0.75, 12);
      const sails = new THREE.Group();
      sails.position.set(col.x, col.y + col.height + 0.35, col.z + col.radius + 0.4);
      const hub = new THREE.Mesh(sailHubGeo, sailMat);
      hub.scale.set(col.radius * 0.42, col.radius * 0.42, col.radius * 0.42);
      sails.add(hub);
      const bladeLen = col.height * 0.44;
      const bladeGeo = this.track(new THREE.BoxGeometry(col.radius * 0.34, bladeLen, 0.3));
      bladeGeo.translate(0, bladeLen * 0.55, 0);
      for (let k = 0; k < 4; k++) {
        const blade = new THREE.Mesh(bladeGeo, sailMat);
        blade.rotation.z = (k * Math.PI) / 2;
        sails.add(blade);
      }
      this.group.add(sails);
      this.windRotors.push({ group: sails, phase: col.x * 0.11 + col.z * 0.09, speed: 0.7 });
    }
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'church') continue;
      const rise = Math.min(5.5, Math.max(1.8, Math.min(col.width, col.depth) * 0.34));
      const roof = gableRoofGeometry(col.width + 1.4, col.depth + 1.4, rise);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(col.x, col.y + col.height, col.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (-col.yaw * Math.PI) / 180),
        new THREE.Vector3(1, 1, 1)
      );
      roof.applyMatrix4(m);
      bucketFor('roof-pitched').geoms.push(roof);
    }

    // Cars: cabin glazing and roof cap.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'car') continue;
      addBoxTo('glass', undefined, col.x, col.y + col.height - 0.12, col.z, col.width * 0.56, 0.42, col.depth * 0.82);
      addBoxTo('car', col.color, col.x, col.y + col.height + 0.3, col.z, col.width * 0.62, 0.12, col.depth * 0.88);
    }

    // Wind turbines: nacelle and spinning three-blade rotor.
    const turbineMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#e8edef', roughness: 0.45, metalness: 0.35 })
    );
    const hubGeo = this.track(new THREE.CylinderGeometry(1.15, 1.15, 1.9, 12));
    hubGeo.rotateX(Math.PI / 2);
    const bladeGeo = this.track(new THREE.BoxGeometry(0.85, 12, 0.4));
    bladeGeo.translate(0, 6.2, 0);
    for (const col of this.map.colliders) {
      if (col.kind !== 'cylinder' || col.tag !== 'wind-turbine') continue;
      addBoxTo('wind-turbine', undefined, col.x, col.y + col.height - 0.4, col.z, 3.2, 1.7, 2.4);
      const rotor = new THREE.Group();
      rotor.position.set(col.x, col.y + col.height + 0.5, col.z + 1.45);
      rotor.add(new THREE.Mesh(hubGeo, turbineMat));
      for (let k = 0; k < 3; k++) {
        const blade = new THREE.Mesh(bladeGeo, turbineMat);
        blade.rotation.z = (k * Math.PI * 2) / 3;
        rotor.add(blade);
      }
      this.group.add(rotor);
      this.windRotors.push({ group: rotor, phase: col.x * 0.13 + col.z * 0.07, speed: 1.15 });
    }

    // Lamp heads, floodlight fixtures, mast beacons and ceiling light strips (emissive, no collider).
    for (const col of this.map.colliders) {
      if (col.kind === 'cylinder' && col.tag === 'radio-mast') {
        const g = new THREE.BoxGeometry(2.2, 1.4, 2.2);
        g.translate(col.x, col.y + col.height + 0.6, col.z);
        lampGeoms.push(g);
        continue;
      }
      if (col.kind === 'cylinder' && col.tag === 'lighthouse') {
        const g = new THREE.BoxGeometry(col.radius * 1.2, 1.4, col.radius * 1.2);
        g.translate(col.x, col.y + col.height - 0.8, col.z);
        lampGeoms.push(g);
        continue;
      }
      if (col.tag !== 'floodlight' && col.tag !== 'lamppost') continue;
      if (col.kind === 'cylinder') {
        const g = new THREE.BoxGeometry(
          col.tag === 'floodlight' ? 0.95 : 0.55,
          0.22,
          col.tag === 'floodlight' ? 0.45 : 0.34
        );
        g.rotateY(col.tag === 'floodlight' ? 0.5 : 0);
        g.translate(col.x, col.height - 0.12, col.z);
        lampGeoms.push(g);
        // Lamp arm toward the nearby road for lampposts.
        if (col.tag === 'lamppost' && col.height >= 4) {
          addBoxTo('lamppost', undefined, col.x, col.height - 0.5, col.z, 0.62, 0.12, 0.12);
        }
      }
    }
    for (const roof of this.map.colliders) {
      if (roof.kind !== 'box' || (roof.tag !== 'roof' && roof.tag !== 'parking-slab' && roof.tag !== 'ceiling')) continue;
      if (roof.tag === 'ceiling') {
        addBoxTo('ceiling', undefined, roof.x, roof.y - 0.16, roof.z, Math.min(1.8, roof.width * 0.35), 0.08, 0.32);
        continue;
      }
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

    // Backdrop environment and inner edge dressing (visual only, outside/beyond race lines).
    const bounds = this.map.bounds;
    const bx = bounds.x;
    const bz = bounds.z;
    const decor = this.map.render.decor;
    const rnd = mulberry32((0x9e3779b1 ^ (bx * 73856093) ^ (bz * 19349663)) >>> 0);
    const structuralTags: Record<string, true> = {
      warehouse: true,
      'hangar-frame': true,
      container: true,
      roof: true,
      'ruin-wall': true,
      'city-building': true,
      'village-house': true,
      'adobe-house': true,
      barn: true,
      church: true,
      lighthouse: true,
      windmill: true,
      arch: true,
      bridge: true,
      'ship-hull': true,
      'ship-bridge': true,
      'parking-slab': true,
      pyramid: true,
      'radio-mast': true,
      stack: true,
      'wind-turbine': true
    };
    const clearOfStructures = (x: number, z: number, pad = 12): boolean => {
      for (const col of this.map.colliders) {
        if (!structuralTags[col.tag]) continue;
        if (col.kind === 'cylinder') {
          if (Math.hypot(x - col.x, z - col.z) < col.radius + pad) return false;
          continue;
        }
        const dx = x - col.x;
        const dz = z - col.z;
        const a = (-col.yaw * Math.PI) / 180;
        const lx = dx * Math.cos(a) - dz * Math.sin(a);
        const lz = dx * Math.sin(a) + dz * Math.cos(a);
        if (Math.abs(lx) < col.width / 2 + pad && Math.abs(lz) < col.depth / 2 + pad) return false;
      }
      return true;
    };
    const scatter = (
      count: number,
      _minOff: number,
      _maxOff: number,
      cb: (x: number, z: number, i: number) => void
    ) => {
      groundDecor = true;
      const safeCb = (x: number, z: number, i: number) => {
        if (clearOfStructures(x, z)) cb(x, z, i);
      };
      for (let i = 0; i < count; i++) {
        const side = i % 4;
        const depthBand = 0.66 + rnd() * 0.22;
        const along = (rnd() * 2 - 1) * 0.9;
        if (side === 0 || side === 1) {
          const x = (side === 0 ? -1 : 1) * bx * depthBand;
          let z = along * bz;
          // Keep harbor backdrop out of the open water.
          if (this.mapId === 'harbor-terminal' && z < -40) z = 25 + rnd() * 95;
          safeCb(x, z, i);
        } else if (side === 2) {
          safeCb(along * bx, -bz * depthBand, i);
        } else {
          safeCb(along * bx, bz * depthBand, i);
        }
      }
      groundDecor = false;
    };
    const addOuterTree = (x: number, z: number, h: number) => {
      addCylTo('tree', undefined, x, 0, z, 0.28 + h * 0.03, h * 0.48, 6);
      addCrownAt(x, h * 0.74, z, h * 0.35, 1.02);
      addCrownAt(x - h * 0.18, h * 0.58, z + h * 0.1, h * 0.25, 0.95);
      addCrownAt(x + h * 0.2, h * 0.62, z - h * 0.12, h * 0.23, 0.95);
    };

    if (!this.map.render.indoor) {
      if (decor === 'city' || decor === 'parking') {
        scatter(34, 26, 150, (x, z, i) => {
          const w = 15 + rnd() * 15;
          const d = 15 + rnd() * 14;
          const h = 18 + rnd() * 48;
          addBoxTo('city-building', undefined, x, 0, z, w, h, d);
          if (i % 3 === 0) addBoxTo('column', undefined, x, h, z, 1.2, 5 + rnd() * 8, 1.2);
        });
        scatter(10, 18, 70, (x, z) => addOuterTree(x, z, 5 + rnd() * 4));
        for (let i = 0; i < 10; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 18 - rnd() * 14);
          const z = (rnd() * 2 - 1) * (bz - 18);
          addBoxTo('hedge', undefined, x, 0, z, 2.2, 0.9, 2.2);
          addBoxTo('column', undefined, x, 0.9, z, 0.7, 1.6, 0.7);
        }
      } else if (decor === 'warehouse' || decor === 'industrial') {
        const containerColors = ['#b4532a', '#356f7c', '#c39a2c', '#3e6d88', '#5f7f62'];
        scatter(18, 24, 140, (x, z, i) => {
          if (i % 3 === 0) {
            addBoxTo('warehouse', undefined, x, 0, z, 26 + rnd() * 22, 8 + rnd() * 8, 20 + rnd() * 16);
          } else if (i % 3 === 1) {
            for (let k = 0; k < 3; k++) {
              addBoxTo(
                'container',
                containerColors[(i + k) % containerColors.length],
                x + (k - 1) * 13,
                0,
                z,
                12,
                2.6,
                2.8
              );
            }
          } else {
            addCylTo('stack', undefined, x, 0, z, 1.3 + rnd(), 20 + rnd() * 16, 10);
          }
        });
        scatter(14, 18, 70, (x, z) => addOuterTree(x, z, 5 + rnd() * 4));
        for (let i = 0; i < 10; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 14 - rnd() * 18);
          const z = (rnd() * 2 - 1) * (bz - 14);
          addBoxTo('container', containerColors[i % containerColors.length], x, 0, z, 4 + rnd() * 4, 1.6 + rnd() * 1.6, 2 + rnd() * 2);
        }
      } else if (decor === 'harbor') {
        for (let i = 0; i < 18; i++) {
          const x = -bx - 60 + (i / 17) * (bx + 60) * 2;
          const z = -bz - 45 - rnd() * 90;
          if (i % 3 === 0) addBoxTo('warehouse', undefined, x, 0, z, 24 + rnd() * 18, 10 + rnd() * 10, 18);
          else if (i % 3 === 1) addBoxTo('city-building', undefined, x, 0, z, 18 + rnd() * 14, 20 + rnd() * 38, 16);
          else addCylTo('stack', undefined, x, 0, z, 1.5, 25 + rnd() * 18, 10);
        }
        scatter(16, 24, 100, (x, z, i) => {
          if (i % 2 === 0) {
            for (let k = 0; k < 3; k++) {
              addBoxTo('container', k % 2 === 0 ? '#356f7c' : '#b4532a', x + (k - 1) * 13, 0, z, 12, 2.6, 2.8);
            }
          } else {
            addBoxTo('warehouse', undefined, x, 0, z, 30, 9, 22);
          }
        });
      } else if (decor === 'park') {
        scatter(58, 14, 120, (x, z) => addOuterTree(x, z, 6 + rnd() * 6));
        scatter(9, 110, 260, (x, z) => addConeTo('backdrop-hill', '#55744a', x, z, 45 + rnd() * 40, 16 + rnd() * 18));
        for (let i = 0; i < 10; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 14 - rnd() * 12);
          const z = (rnd() * 2 - 1) * (bz - 14);
          addBoxTo('furniture', '#6b5a3f', x, 0, z, 2.2, 0.45, 0.7);
          addBoxTo('column', undefined, x - 0.8, 0, z, 0.18, 0.45, 0.5);
          addBoxTo('column', undefined, x + 0.8, 0, z, 0.18, 0.45, 0.5);
        }
      } else if (decor === 'ruins') {
        scatter(18, 20, 120, (x, z, i) => {
          if (i % 2 === 0) addBoxTo('ruin-wall', undefined, x, 0, z, 18 + rnd() * 14, 5 + rnd() * 8, 1.8);
          else addBoxTo('rock', undefined, x, 0, z, 6 + rnd() * 8, 2 + rnd() * 3, 5 + rnd() * 7);
        });
        scatter(14, 16, 80, (x, z) => addOuterTree(x, z, 4 + rnd() * 3));
        scatter(8, 120, 260, (x, z) => addConeTo('backdrop-hill', '#6a705d', x, z, 50 + rnd() * 30, 14 + rnd() * 14));
        for (let i = 0; i < 10; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 12 - rnd() * 16);
          const z = (rnd() * 2 - 1) * (bz - 12);
          addBoxTo('rock', undefined, x, 0, z, 2 + rnd() * 3, 1 + rnd() * 1.8, 2 + rnd() * 3);
        }
      } else if (decor === 'airfield') {
        scatter(28, 16, 110, (x, z) => addOuterTree(x, z, 5 + rnd() * 6));
        scatter(10, 26, 150, (x, z, i) => {
          if (i % 4 === 0) addBoxTo('warehouse', undefined, x, 0, z, 24 + rnd() * 12, 7 + rnd() * 4, 16 + rnd() * 8);
          else if (i % 4 === 1) addCylTo('stack', undefined, x, 0, z, 2 + rnd(), 12 + rnd() * 8, 10);
          else addBoxTo('village-house', undefined, x, 0, z, 12 + rnd() * 8, 5 + rnd() * 3, 9 + rnd() * 5);
        });
        scatter(8, 130, 260, (x, z) => addConeTo('backdrop-hill', '#5e7c55', x, z, 70 + rnd() * 60, 26 + rnd() * 24));
        scatter(5, 135, 230, (x, z) => addConeTo('backdrop-hill', '#8a8d86', x, z, 50 + rnd() * 40, 38 + rnd() * 26));
        for (let i = 0; i < 12; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 30 - rnd() * 50);
          const z = (rnd() * 2 - 1) * (bz - 30);
          addCylTo('backdrop-hay', '#c9ad5e', x, 0, z, 1.2, 1.4, 10);
        }
      } else if (decor === 'desert') {
        scatter(18, 28, 170, (x, z, i) => {
          const h = 24 + rnd() * 42;
          if (i % 2 === 0) addBoxTo('rock', undefined, x, 0, z, 26 + rnd() * 26, h, 20 + rnd() * 22);
          else addCylTo('rock', undefined, x, 0, z, 12 + rnd() * 14, h, 8);
        });
        scatter(16, 18, 110, (x, z) => {
          const h = 8 + rnd() * 16;
          addCylTo('backdrop-cactus', '#5d7a4a', x, 0, z, 0.9, h, 8);
          addCylTo('backdrop-cactus', '#5d7a4a', x + 1.4, h * 0.35, z, 0.55, h * 0.42, 6);
          addCylTo('backdrop-cactus', '#5d7a4a', x - 1.3, h * 0.45, z, 0.5, h * 0.36, 6);
        });
        scatter(8, 140, 280, (x, z) => addConeTo('backdrop-hill', '#a06b4a', x, z, 70 + rnd() * 50, 24 + rnd() * 22));
        for (let i = 0; i < 10; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 22 - rnd() * 30);
          const z = (rnd() * 2 - 1) * (bz - 22);
          addConeTo('rock', undefined, x, z, 2 + rnd() * 3, 1.4 + rnd() * 2.4, 6);
        }
      } else if (decor === 'village') {
        scatter(16, 26, 130, (x, z, i) => {
          if (i % 4 === 3) addBoxTo('warehouse', undefined, x, 0, z, 22 + rnd() * 10, 7 + rnd() * 3, 16);
          else addBoxTo('village-house', undefined, x, 0, z, 12 + rnd() * 4, 5 + rnd() * 2.5, 9 + rnd() * 3);
        });
        scatter(34, 14, 100, (x, z) => addOuterTree(x, z, 5 + rnd() * 6));
        scatter(8, 140, 260, (x, z) => addConeTo('backdrop-hill', '#5a7a50', x, z, 55 + rnd() * 40, 16 + rnd() * 16));
        for (let i = 0; i < 8; i++) {
          const x = (i % 2 === 0 ? -1 : 1) * (bx - 18 - rnd() * 22);
          const z = (rnd() * 2 - 1) * (bz - 18);
          addBoxTo('village-house', undefined, x, 0, z, 5 + rnd() * 3, 2.6, 4 + rnd() * 2);
        }
      } else if (decor === 'alpine-fjord' || decor === 'riverlands') {
        const layout = PLANE_LAYOUTS[this.mapId as PlaneMapId];
        groundDecor = true;
        for (const forest of layout.forests) {
          for (let i = 0; i < forest.count; i++) {
            const angle = rnd() * Math.PI * 2;
            const radial = Math.sqrt(rnd()) * forest.radius;
            const x = forest.x + Math.cos(angle) * radial;
            const z = forest.z + Math.sin(angle) * radial;
            const h = forest.minHeight + rnd() * (forest.maxHeight - forest.minHeight);
            addOuterTree(x, z, h);
          }
        }
        for (let i = 0; i < 90; i++) {
          const x = (rnd() * 2 - 1) * bx * 0.86;
          const z = (rnd() * 2 - 1) * bz * 0.86;
          if (Math.abs(x) < 260 && Math.abs(z) < 980) continue;
          addOuterTree(x, z, 10 + rnd() * 15);
        }
        if (decor === 'riverlands') {
          for (let i = 0; i < 80; i++) {
            const x = (rnd() * 2 - 1) * bx * 0.82;
            const z = (rnd() * 2 - 1) * bz * 0.82;
            if (Math.abs(x) < 280 && Math.abs(z) < 1000) continue;
            addBoxTo('backdrop-hay', '#c9ad5e', x, 0, z, 5 + rnd() * 4, 4 + rnd() * 3, 5 + rnd() * 4, rnd() * 3);
          }
        }
        groundDecor = false;
      } else if (decor === 'canyon-coast') {
        groundDecor = true;
        for (let i = 0; i < 90; i++) {
          const x = (rnd() * 2 - 1) * bx * 0.86;
          const z = (rnd() * 2 - 1) * bz * 0.86;
          if (Math.abs(x) < 360 && Math.abs(z) < 920) continue;
          if (i % 3 === 0) {
            addBoxTo('rock', undefined, x, 0, z, 45 + rnd() * 85, 32 + rnd() * 78, 36 + rnd() * 70, rnd() * 3);
          } else if (i % 3 === 1) {
            addCylTo('rock', undefined, x, 0, z, 18 + rnd() * 36, 42 + rnd() * 84, 8);
          } else {
            addConeTo('rock', undefined, x, z, 32 + rnd() * 42, 28 + rnd() * 52, 7);
          }
        }
        groundDecor = false;
      } else {
        scatter(22, 18, 120, (x, z) => addOuterTree(x, z, 5 + rnd() * 5));
      }
    }

    // Inner edge dressing for every outdoor theme (keeps central race lines open).
    const innerBand = (
      count: number,
      cb: (x: number, z: number, i: number) => void
    ) => {
      groundDecor = true;
      for (let i = 0; i < count; i++) {
        const side = i % 4;
        const along = (rnd() * 2 - 1) * 0.82;
        if (side === 0) cb(-bx + 8 + rnd() * 24, along * bz, i);
        else if (side === 1) cb(bx - 8 - rnd() * 24, along * bz, i);
        else if (side === 2) cb(along * bx, -bz + 8 + rnd() * 24, i);
        else cb(along * bx, bz - 8 - rnd() * 24, i);
      }
      groundDecor = false;
    };
    const carColors = ['#b84a3c', '#3f6fa3', '#d1b24a', '#5c6a70', '#d7d9d6', '#3f7a58'];
    if (!this.map.render.indoor && !this.map.planeOnly) {
      if (decor === 'industrial' || decor === 'warehouse' || decor === 'harbor') {
        const palette = ['#b4532a', '#356f7c', '#c39a2c', '#3e6d88', '#5f7f62'];
        innerBand(34, (x, z, i) => {
          if (i % 4 === 0) {
            addBoxTo('container', palette[i % palette.length], x, 0, z, 6.1, 2.5, 2.5, i * 0.7);
          } else if (i % 4 === 1) {
            addBoxTo('furniture', '#8a6b43', x, 0, z, 1.9, 1.5, 1.7, i * 0.4);
            addBoxTo('furniture', '#a88a5c', x + 0.7, 1.5, z - 0.5, 1.2, 1.1, 1.2, i * 0.9);
          } else if (i % 4 === 2) {
            for (let k = 0; k < 4; k++) {
              addCylTo('furniture', '#3f6b7c', x + (k % 2) * 0.9, 0, z + Math.floor(k / 2) * 0.9, 0.4, 1.1, 10);
            }
          } else {
            addBoxTo('furniture', '#6c6252', x, 0, z, 2.2, 1.1, 1.1, i * 0.5);
          }
        });
      } else if (decor === 'city' || decor === 'parking') {
        innerBand(26, (x, z, i) => {
          if (i % 3 === 0) {
            addBoxTo('car', carColors[i % carColors.length], x, 0, z, 4.2, 1.25, 1.85, i * 0.6);
            addBoxTo('glass', undefined, x, 1.25, z, 2.3, 0.45, 1.55, i * 0.6);
          } else if (i % 3 === 1) {
            addBoxTo('hedge', undefined, x, 0, z, 2.8, 0.65, 1.3);
            addBoxTo('column', undefined, x, 0, z, 2.4, 0.05, 1.1);
            addCrownAt(x, 1.5, z, 1.2, 0.9);
          } else {
            addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.7, i * 0.3);
            addBoxTo('column', undefined, x - 0.8, 0, z, 0.16, 0.45, 0.5);
            addBoxTo('column', undefined, x + 0.8, 0, z, 0.16, 0.45, 0.5);
          }
        });
      } else if (decor === 'park') {
        innerBand(40, (x, z) => addOuterTree(x, z, 5 + rnd() * 3.5));
        innerBand(10, (x, z, i) => {
          addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.7, i * 0.4);
        });
        for (const [x, z, size] of [
          [-48, -20, 7.5],
          [-31, -35, 6.5],
          [-47, 41, 7.8],
          [-29, 49, 6.8],
          [8, -49, 7.2],
          [-14, -43, 6.2],
          [-52, 56, 7.4],
          [44, 52, 6.6]
        ] as [number, number, number][]) {
          addOuterTree(x, z, size);
        }
        for (const [x, z] of [
          [-44, 2.2],
          [-34, 2.2],
          [-44, 7.8],
          [-34, 7.8],
          [24, 2.2],
          [24, 7.8]
        ]) {
          addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.7);
          addBoxTo('column', undefined, x - 0.8, 0, z, 0.18, 0.45, 0.5);
          addBoxTo('column', undefined, x + 0.8, 0, z, 0.18, 0.45, 0.5);
        }
        for (const [x, z] of [
          [-41, 1.2],
          [-31, 1.2],
          [-41, 8.8],
          [-31, 8.8]
        ]) {
          addBoxTo('furniture', '#5c5140', x, 0, z, 2.3, 0.24, 0.95);
          for (let k = -2; k <= 2; k++) {
            addCylTo('furniture', k % 2 === 0 ? '#d87386' : '#e5b347', x + k * 0.42, 0.24, z, 0.17, 0.26, 6);
          }
        }
        for (const [tx, tz] of [
          [-61, 23],
          [-55, 28]
        ]) {
          addBoxTo('furniture', '#8b6b47', tx, 0.74, tz, 2.4, 0.1, 1.2);
          for (const sx of [-1, 1]) addBoxTo('column', undefined, tx + sx * 0.85, 0, tz, 0.12, 0.74, 0.8);
          for (const sz of [-1, 1]) addBoxTo('furniture', '#6d5a42', tx, 0.38, tz + sz * 0.95, 2.4, 0.1, 0.35);
        }
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2;
          addCylTo('rock', undefined, -40 + Math.cos(a) * 15, 0, -55 + Math.sin(a) * 11, 1.3, 0.7, 7);
        }
        for (const [lx, lz, r] of [
          [-46, -57, 0.55],
          [-39, -61, 0.45],
          [-34, -53, 0.6],
          [-44, -50, 0.4]
        ]) {
          addCylTo('furniture', '#3f7a4c', lx, 0.04, lz, r, 0.06, 8);
        }
      } else if (decor === 'ruins') {
        innerBand(24, (x, z, i) => {
          if (i % 3 === 0) {
            addBoxTo('ruin-wall', undefined, x, 0, z, 6 + rnd() * 8, 2 + rnd() * 4, 1.6, i * 0.3);
          } else if (i % 3 === 1) {
            addBoxTo('rock', undefined, x, 0, z, 2 + rnd() * 3, 1 + rnd() * 2, 2 + rnd() * 3, i * 0.5);
          } else {
            addCylTo('column', undefined, x, 0, z, 0.5, 2 + rnd() * 3, 8);
          }
        });
      } else if (decor === 'airfield') {
        innerBand(18, (x, z, i) => {
          if (i % 2 === 0) addCylTo('backdrop-hay', '#c9ad5e', x, 0, z, 1.25, 1.45, 10);
          else addBoxTo('furniture', '#7b6b52', x, 0, z, 2.4, 1.1, 1.2, i * 0.4);
        });
      } else if (decor === 'desert') {
        innerBand(20, (x, z, i) => {
          if (i % 2 === 0) {
            const h = 5 + rnd() * 4;
            addCylTo('backdrop-cactus', '#5d7a4a', x, 0, z, 0.65, h, 8);
            addCylTo('backdrop-cactus', '#5d7a4a', x + 0.95, h * 0.4, z, 0.4, h * 0.35, 6);
          } else {
            addConeTo('rock', undefined, x, z, 1.6 + rnd() * 2, 1.2 + rnd() * 1.6, 6);
          }
        });
      } else if (decor === 'village') {
        innerBand(24, (x, z, i) => {
          if (i % 3 === 0) {
            addBoxTo('village-house', undefined, x, 0, z, 5 + rnd() * 3, 2.6, 4 + rnd() * 2);
          } else if (i % 3 === 1) {
            addBoxTo('hedge', undefined, x, 0, z, 3 + rnd() * 3, 0.9, 0.9, i * 0.4);
          } else {
            const h = 5 + rnd() * 3;
            addCylTo('tree', undefined, x, 0, z, 0.32, h * 0.5, 6);
            addCrownAt(x, h * 0.78, z, h * 0.34, 0.95);
            addCrownAt(x - h * 0.18, h * 0.6, z + h * 0.08, h * 0.24, 0.9);
          }
        });
      } else {
        innerBand(24, (x, z) => addOuterTree(x, z, 5 + rnd() * 4));
      }
    }

    // Airstrip markings, runway lights and perimeter fencing on the big plane maps.
    if (this.mapId === 'alpine-valley' || this.mapId === 'desert-mesa') {
      groundDecor = true;
      const zMin = this.mapId === 'alpine-valley' ? -166 : -286;
      const zMax = this.mapId === 'alpine-valley' ? 86 : 8;
      for (let z = zMin + 4; z <= zMax - 4; z += 12) {
        addBoxTo('road-marking', '#e8e4d6', 0, 0.025, z, 0.55, 0.015, 5.5);
      }
      for (let x = -11; x <= 11; x += 1.62) {
        addBoxTo('road-marking', '#e8e4d6', x, 0.025, zMin + 5, 0.8, 0.015, 6);
        addBoxTo('road-marking', '#e8e4d6', x, 0.025, zMax - 5, 0.8, 0.015, 6);
      }
      for (let z = zMin; z <= zMax; z += 18) {
        for (const x of [-15.5, 15.5]) {
          const g = new THREE.BoxGeometry(0.3, 0.24, 0.3);
          g.translate(x, (terrain ? terrain.heightAt(x, z) : 0) + 0.32, z);
          lampGeoms.push(g);
        }
      }
      for (const x of [-18.5, 18.5]) {
        for (let z = zMin; z <= zMax; z += 10) {
          addBoxTo('furniture', '#8a7354', x, 0, z, 0.14, 1.15, 0.14);
          addBoxTo('furniture', '#8a7354', x, 0.52, z + 5, 0.1, 0.1, 9.9);
          addBoxTo('furniture', '#8a7354', x, 0.86, z + 5, 0.1, 0.1, 9.9);
        }
      }
      groundDecor = false;
    }

    // Rooftop units, parapet trim and column base plates.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'city-building') continue;
      const top = col.y + col.height;
      addBoxTo('column', undefined, col.x, top, col.z, col.width * 0.36, 1.2, col.depth * 0.32);
      addBoxTo('column', undefined, col.x - col.width * 0.25, top, col.z + col.depth * 0.22, 2.2, 2.0, 2.0);
      addBoxTo('column', undefined, col.x + col.width * 0.28, top, col.z - col.depth * 0.2, 1.6, 1.4, 1.6);
      for (const side of [-1, 1]) {
        addBoxTo('column', undefined, col.x, top, col.z + side * (col.depth / 2 - 0.2), col.width, 0.38, 0.38);
        addBoxTo('column', undefined, col.x + side * (col.width / 2 - 0.2), top, col.z, 0.38, 0.38, col.depth - 0.4);
      }
    }
    for (const col of this.map.colliders) {
      if (col.kind !== 'cylinder') continue;
      if (
        col.tag !== 'column' &&
        col.tag !== 'pipe-support' &&
        col.tag !== 'gantry-leg' &&
        col.tag !== 'floodlight' &&
        col.tag !== 'lamppost'
      ) {
        continue;
      }
      addCylTo('column', undefined, col.x, col.y, col.z, col.radius * 1.45, 0.18, 10);
    }

    // Indoor dressing: rugs, baseboards, cabinet fronts, cushions and lamps.
    if (this.map.render.indoor) {
      for (const col of this.map.colliders) {
        if (col.kind !== 'box' || col.tag !== 'house-wall' || col.y !== 0) continue;
        addBoxTo('furniture', '#d9d1c1', col.x, 0.012, col.z, col.width + 0.03, 0.12, col.depth + 0.03);
      }
      for (const col of this.map.colliders) {
        if (col.kind !== 'box' || col.tag !== 'furniture') continue;
        if (col.height >= 0.85) {
          const panelColor = col.height > 1.3 ? '#d8dde0' : '#5b4432';
          const count = col.width > 2.4 ? 3 : 2;
          for (let k = 0; k < count; k++) {
            const px = col.x - col.width / 2 + ((k + 0.5) * col.width) / count;
            addBoxTo('furniture', panelColor, px, col.y + 0.12, col.z + col.depth / 2 + 0.02, col.width / count - 0.12, col.height - 0.25, 0.05);
            addBoxTo('furniture', '#3c3f42', px, col.y + col.height * 0.55, col.z + col.depth / 2 + 0.06, 0.12, 0.12, 0.06);
          }
        } else if (col.width >= 1.2) {
          const padColor = col.height < 0.55 ? '#cfc5b1' : '#7a6652';
          addBoxTo('furniture', padColor, col.x, col.y + col.height, col.z, col.width * 0.82, 0.11, col.depth * 0.76);
        }
      }
      for (const light of this.map.render.pointLights ?? []) {
        if (light.y < 2) continue;
        const g = new THREE.CylinderGeometry(0.28, 0.36, 0.12, 14);
        g.translate(light.x, light.y + 0.2, light.z);
        lampGeoms.push(g);
      }
    }


    // Shipping containers: corner castings, roof ribs and door lock bars.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'container') continue;
      const rot = (-col.yaw * Math.PI) / 180;
      const hw = col.width / 2;
      const hd = col.depth / 2;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const p = localPoint(col, sx * (hw - 0.1), sz * (hd - 0.08));
          addBoxTo('furniture', '#282c2e', p.x, col.y + 0.01, p.z, 0.2, 0.18, 0.2, rot);
          addBoxTo('furniture', '#282c2e', p.x, col.y + col.height - 0.19, p.z, 0.2, 0.18, 0.2, rot);
        }
      }
      for (let k = -3; k <= 3; k++) {
        const p = localPoint(col, (k * hw) / 3.6, 0);
        addBoxTo('container', col.color, p.x, col.y + col.height, p.z, 0.08, 0.035, col.depth * 0.96, rot);
      }
      for (const end of [-1, 1]) {
        for (let k = -2; k <= 2; k++) {
          const p = localPoint(col, end * (hw + 0.025), (k * hd) / 2.4);
          addBoxTo('furniture', '#2d3134', p.x, col.y + 0.12, p.z, 0.06, col.height - 0.24, 0.055, rot);
        }
        for (const barY of [0.55, 1.75]) {
          const p = localPoint(col, end * (hw + 0.03), 0);
          addBoxTo('furniture', '#2d3134', p.x, col.y + barY, p.z, 0.08, 0.09, col.depth * 0.82, rot);
        }
      }
    }

    // Parking deck: perimeter railings, wheel stops and bay arrows.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'parking-slab' || col.width < 40) continue;
      const top = col.y + col.height;
      const hw = col.width / 2 - 0.35;
      const hd = col.depth / 2 - 0.35;
      for (const side of [-1, 1]) {
        for (let k = -4; k <= 4; k++) {
          const px = col.x + (k / 4) * hw;
          addBoxTo('column', undefined, px, top, col.z + side * hd, 0.14, 1.05, 0.14);
          const pz = col.z + (k / 4) * hd;
          addBoxTo('column', undefined, col.x + side * hw, top, pz, 0.14, 1.05, 0.14);
        }
        addBoxTo('column', undefined, col.x, top + 0.95, col.z + side * hd, hw * 2, 0.1, 0.12);
        addBoxTo('column', undefined, col.x + side * hw, top + 0.95, col.z, 0.12, 0.1, hd * 2);
      }
      for (const lx of [-22, -10, 10, 22]) {
        for (const lz of [-20, -4]) {
          addBoxTo('furniture', '#b9b4a8', col.x + lx, top, col.z + lz, 2.0, 0.14, 0.24);
        }
      }
      for (const lz of [-14, 2, 16]) {
        addBoxTo('road-marking', '#e2cf72', col.x, top + 0.005, col.z + lz, 4.5, 0.02, 0.35);
        addBoxTo('road-marking', '#e2cf72', col.x, top + 0.005, col.z + lz, 0.35, 0.02, 4.5);
      }
    }

    // Plaza fountain water surface and jet.
    for (const col of this.map.colliders) {
      if (col.kind !== 'cylinder' || col.id !== 'mp-fountain') continue;
      addCylTo('glass', undefined, col.x, col.y + col.height - 0.03, col.z, col.radius * 0.84, 0.07, 24);
      addCylTo('glass', undefined, col.x, col.y + col.height, col.z, 0.18, 1.3, 10);
    }

    // Ruined walls: broken top courses and rubble at their feet.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'ruin-wall') continue;
      const rot = (-col.yaw * Math.PI) / 180;
      const top = col.y + col.height;
      const chunks = Math.max(3, Math.floor(col.width / 3.2));
      for (let k = 0; k < chunks; k++) {
        const lx = -col.width / 2 + ((k + 0.5) * col.width) / chunks;
        const p = localPoint(col, lx, 0);
        const chunkH = 0.25 + rnd() * 0.65;
        addBoxTo('ruin-wall', undefined, p.x, top - 0.12 + rnd() * 0.18, p.z, col.width / chunks - 0.25, chunkH, col.depth * 0.82, rot);
      }
      for (let k = 0; k < 3; k++) {
        const p = localPoint(col, (rnd() - 0.5) * col.width * 0.8, (rnd() > 0.5 ? 1 : -1) * (col.depth / 2 + 0.7));
        addBoxTo(
          'rock',
          undefined,
          p.x,
          terrain ? terrain.heightAt(p.x, p.z) : 0,
          p.z,
          0.6 + rnd() * 0.8,
          0.3 + rnd() * 0.5,
          0.5 + rnd() * 0.7,
          rnd() * 1.8
        );
      }
    }

    // Indoor window panes, sills, door frames and corrected wall art / rugs.
    if (this.map.render.indoor) {
      const isHouse = this.mapId === 'tiny-house';
      const wallFrames: [number, number, number, number, number][] = isHouse
        ? [
            [0, -2.42, 0.19, 2.2, 0.09],
            [0, -1.58, 0.19, 2.2, 0.09],
            [0, 3.58, 0.19, 2.2, 0.09],
            [0, 4.42, 0.19, 2.2, 0.09]
          ]
        : [
            [1.5, -0.92, 0.17, 2.2, 0.09],
            [1.5, -0.08, 0.17, 2.2, 0.09],
            [1.5, 3.08, 0.17, 2.2, 0.09],
            [1.5, 3.92, 0.17, 2.2, 0.09]
          ];
      for (const [fx, fz, fw, fh, fd] of wallFrames) {
        addBoxTo('furniture', '#a89578', fx, 0, fz, fw, fh, fd);
      }
      if (isHouse) {
        for (const z of [-2, 4]) addBoxTo('furniture', '#a89578', 0, 2.24, z, 0.19, 0.14, 0.98);
        for (const x of [-3, 3.5]) addBoxTo('furniture', '#a89578', x, 2.24, 1.5, 1.04, 0.14, 0.2);
      } else {
        for (const z of [-0.5, 3.5]) addBoxTo('furniture', '#a89578', 1.5, 2.24, z, 0.17, 0.14, 0.9);
        for (const x of [-1.92, -1.08]) addBoxTo('furniture', '#a89578', x, 0, 0, 0.08, 2.2, 0.17);
        addBoxTo('furniture', '#a89578', -1.5, 2.24, 0, 0.94, 0.14, 0.17);
      }
      // Open outer window and exterior-door frames: the wall openings are passable.
      const wallT = isHouse ? 0.15 : 0.12;
      const frameD = wallT + 0.14;
      const frameW = 0.14;
      const addXO = (
        z: number,
        cx: number,
        width: number,
        bottom: number,
        top: number,
        kind: 'window' | 'door'
      ) => {
        const x1 = cx - width / 2;
        const x2 = cx + width / 2;
        addBoxTo('furniture', '#a89578', x1 - frameW / 2, bottom, z, frameW, top - bottom, frameD);
        addBoxTo('furniture', '#a89578', x2 + frameW / 2, bottom, z, frameW, top - bottom, frameD);
        addBoxTo('furniture', '#a89578', cx, top, z, width + frameW * 2, frameW, frameD);
        if (kind === 'window') {
          addBoxTo('furniture', '#3c3832', cx, bottom - 0.09, z, width + frameW * 2 + 0.08, 0.09, frameD + 0.08);
        }
      };
      const addZO = (
        x: number,
        cz: number,
        width: number,
        bottom: number,
        top: number,
        kind: 'window' | 'door'
      ) => {
        const z1 = cz - width / 2;
        const z2 = cz + width / 2;
        addBoxTo('furniture', '#a89578', x, bottom, z1 - frameW / 2, frameD, top - bottom, frameW);
        addBoxTo('furniture', '#a89578', x, bottom, z2 + frameW / 2, frameD, top - bottom, frameW);
        addBoxTo('furniture', '#a89578', x, top, cz, frameD, frameW, width + frameW * 2);
        if (kind === 'window') {
          addBoxTo('furniture', '#3c3832', x, bottom - 0.09, cz, frameD + 0.08, 0.09, width + frameW * 2 + 0.08);
        }
      };
      const wallZ = isHouse ? 6.5 : 5;
      for (const x of isHouse ? [-3.75, 3.75] : [-3, 3]) {
        for (const z of [-wallZ, wallZ]) addXO(z, x, 1.46, 1.05, 2.33, 'window');
      }
      if (isHouse) {
        addZO(-7.5, -5.25, 1.2, 1.05, 2.33, 'window');
        addZO(-7.5, -3, 1.0, 0, 2.15, 'door');
        addZO(7.5, -2, 1.0, 0, 2.15, 'door');
        addZO(7.5, 4.2, 1.3, 1.05, 2.33, 'window');
      } else {
        addZO(-6, 1.2, 1.3, 1.05, 2.33, 'window');
        addZO(-6, 2.8, 1.0, 0, 2.15, 'door');
        addZO(6, -2.5, 1.3, 1.05, 2.33, 'window');
        addZO(6, 0.5, 1.0, 0, 2.15, 'door');
      }
      if (isHouse) {
        addBoxTo('furniture', '#8d7c62', 3.5, 0.014, -4.5, 3.0, 0.025, 2.2);
        addBoxTo('furniture', '#6b4f42', -3.6, 0.014, 4.2, 2.8, 0.025, 2.0);
        addBoxTo('furniture', '#3f4b5a', -5.3, 1.45, -6.35, 1.1, 0.8, 0.05);
        addBoxTo('furniture', '#7a4038', 5.3, 1.35, -6.35, 1.1, 0.75, 0.05);
        addBoxTo('furniture', '#41585f', 0.09, 1.4, 5.1, 0.05, 0.8, 1.2);
      } else {
        addBoxTo('furniture', '#8d7c62', -2.6, 0.014, -3.1, 2.4, 0.025, 1.8);
        addBoxTo('furniture', '#6b4f42', 4.0, 0.014, 2.3, 1.8, 0.025, 1.4);
        addBoxTo('furniture', '#3f4b5a', -4.8, 1.45, -4.88, 1.1, 0.8, 0.05);
        addBoxTo('furniture', '#7a4038', 4.8, 1.35, 4.88, 1.1, 0.75, 0.05);
        addBoxTo('furniture', '#41585f', 1.59, 1.4, 1.5, 0.05, 0.8, 1.2);
      }
    }

    // Merge all extra detail buckets.
    const glassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#9fc4d8',
        roughness: 0.22,
        metalness: 0.45,
        emissive: '#315565',
        emissiveIntensity: 0.35
      })
    );
    for (const entry of extraBuckets.values()) {
      if (entry.geoms.length === 0) continue;
      const merged = mergeGeometries(entry.geoms, false);
      for (const g of entry.geoms) g.dispose();
      if (!merged) continue;
      const mat =
        entry.tag === 'glass'
          ? glassMat
          : materialForTag(entry.tag, entry.color, this.textureCache, this.disposables);
      const mesh = new THREE.Mesh(this.track(merged), mat);
      mesh.castShadow = entry.tag !== 'glass';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (crownGeoms.length > 0) {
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

function buildGateFrameGeometry(scale = 1): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const box of gateFrameBoxes({ scale })) {
    const g = new THREE.BoxGeometry(box.hx * 2, box.hy * 2, box.hz * 2);
    g.translate(box.lx, box.ly, box.lz);
    parts.push(g);
  }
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
  private gateFrameGeometry = new Map<number, THREE.BufferGeometry>();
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
    const scale = gateScale(gate);
    let geometry = this.gateFrameGeometry.get(scale);
    if (!geometry) {
      geometry = buildGateFrameGeometry(scale);
      this.gateFrameGeometry.set(scale, geometry);
      this.disposables.push(geometry);
    }
    const mat = new THREE.MeshStandardMaterial({
      color: GATE_STATE_COLORS.pending.clone(),
      emissive: GATE_STATE_COLORS.pending.clone(),
      emissiveIntensity: 0.12,
      roughness: 0.42,
      metalness: 0.3
    });
    this.disposables.push(mat);
    const mesh = new THREE.Mesh(geometry, mat);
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
      sprite.position.set(gate.x, gate.y + GATE_OUTER.height * scale + 0.55, gate.z);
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
    this.gateFrameGeometry.clear();
    this.gateLabelTextures = [];
    this.textureCache.clear();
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
