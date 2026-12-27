import * as THREE from 'three';
import type { DroneClass, WingModelStyle } from '../../content/aircraft';

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return canvas;
}

export function makeCarbonTexture(repeatX = 2, repeatY = 2): THREE.CanvasTexture {
  const canvas = makeCanvas(128, 128);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#15191e';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 8) {
    for (let x = 0; x < 128; x += 8) {
      const flip = ((x / 8 + y / 8) & 1) === 0;
      ctx.fillStyle = flip ? 'rgba(172,186,196,0.12)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(x, y, 8, 8);
      ctx.strokeStyle = flip ? 'rgba(214,226,234,0.16)' : 'rgba(8,10,12,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (flip) {
        ctx.moveTo(x, y + 8);
        ctx.lineTo(x + 8, y);
      } else {
        ctx.moveTo(x, y);
        ctx.lineTo(x + 8, y + 8);
      }
      ctx.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 4;
  return tex;
}

export function makeBatteryTexture(label: string, accent: string): THREE.CanvasTexture {
  const canvas = makeCanvas(256, 128);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1a222b';
  ctx.fillRect(0, 0, 256, 128);
  ctx.fillStyle = 'rgba(255,255,255,0.05)';
  for (let i = 0; i < 256; i += 16) ctx.fillRect(i, 0, 5, 128);
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, 12, 128);
  ctx.fillRect(0, 0, 256, 7);
  ctx.fillRect(0, 121, 256, 7);
  ctx.fillStyle = '#eef4f7';
  ctx.font = 'bold 25px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label.toUpperCase(), 132, 52, 210);
  ctx.fillStyle = 'rgba(238,244,247,0.55)';
  ctx.font = 'bold 13px system-ui, sans-serif';
  ctx.fillText('ROTORFIELD  ·  LIPO', 132, 88, 210);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface LiveryPalette {
  base: string;
  secondary: string;
  stripe: string;
  light: string;
}

const LIVERY_PALETTES: Record<WingModelStyle, LiveryPalette> = {
  'forward-swept': { base: '#232a31', secondary: '#12171c', stripe: '#ff6a1a', light: '#e8edf0' },
  'forward-swept-long': { base: '#222a25', secondary: '#121813', stripe: '#c9d84a', light: '#eff3ea' },
  'twin-v-tail': { base: '#e4e9ec', secondary: '#24679a', stripe: '#3a9bd8', light: '#173142' },
  'pusher-v-tail': { base: '#d7dde1', secondary: '#3c4650', stripe: '#d9493b', light: '#1d252c' },
  'swept-wing': { base: '#1f272c', secondary: '#11171b', stripe: '#4fbf7a', light: '#e7f2ea' }
};

export function makeWingLiveryTexture(
  style: WingModelStyle,
  accent: string,
  name: string
): THREE.CanvasTexture {
  const palette = LIVERY_PALETTES[style];
  const canvas = makeCanvas(512, 256);
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = palette.base;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = palette.secondary;
  ctx.fillRect(0, 0, 512, 42);
  ctx.fillRect(0, 214, 512, 42);
  ctx.fillStyle = palette.stripe;
  ctx.beginPath();
  ctx.moveTo(0, 176);
  ctx.lineTo(512, 64);
  ctx.lineTo(512, 104);
  ctx.lineTo(0, 216);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 150);
  ctx.lineTo(512, 38);
  ctx.lineTo(512, 50);
  ctx.lineTo(0, 162);
  ctx.closePath();
  ctx.fill();
  // Panel seams and aileron hinge line.
  ctx.strokeStyle = 'rgba(8,12,15,0.38)';
  ctx.lineWidth = 2;
  for (let x = 64; x < 512; x += 85) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x - 14, 256);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(0, 196);
  ctx.lineTo(512, 196);
  ctx.stroke();
  // Nose chevrons and roundel-style marks.
  ctx.fillStyle = palette.light;
  for (const cx of [108, 404]) {
    ctx.beginPath();
    ctx.arc(cx, 112, 29, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.stripe;
    ctx.beginPath();
    ctx.arc(cx, 112, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = palette.light;
  }
  ctx.fillStyle = palette.light;
  ctx.font = 'bold 27px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ROTORFIELD', 256, 134, 250);
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.fillStyle = palette.light;
  ctx.globalAlpha = 0.78;
  ctx.fillText(name.toUpperCase(), 256, 160, 260);
  ctx.globalAlpha = 1;
  // Subtle film-grain mottling keeps large wings from looking flat.
  for (let i = 0; i < 420; i++) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 256;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.035)';
    ctx.fillRect(x, y, 2, 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function makeWingDecalTexture(name: string, accent: string): THREE.CanvasTexture {
  const canvas = makeCanvas(512, 128);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(9,12,15,0.72)';
  ctx.fillRect(10, 20, 492, 88);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 5;
  ctx.strokeRect(10, 20, 492, 88);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 40px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 62, 452);
  ctx.fillStyle = accent;
  ctx.font = 'bold 15px system-ui, sans-serif';
  ctx.fillText('ROTORFIELD  FPV', 256, 95, 300);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function batteryLabelFor(specClass: DroneClass, cells: number, capacityMah: number): string {
  const cls = specClass === 'longrange' ? 'LR' : specClass === 'freestyle' ? 'FREESTYLE' : specClass === 'whoop' ? 'WHOOP' : 'CINE';
  return `${cells}S ${capacityMah}mAh ${cls}`;
}
