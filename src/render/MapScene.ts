import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapId, EditorObject, GateObject, TrackDef } from '../data/schemas';
import type { RingDef } from '../content/lessons';
import { getMapDef, type MapColliderDef, type MapDef } from '../content/maps';
import { GATE_APERTURE, GATE_OUTER } from '../data/constants';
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

function makeGroundCanvas(mapId: MapId, animationFrameFlag = 0): HTMLCanvasElement {
  const size = 512;
  const canvas = makeCanvas(size, size);
  const ctx = canvas.getContext('2d')!;
  const rnd = mulberry32(mapId === 'foundry-yard' ? 0x51a7 : 0x9b42);
  const harbor = mapId === 'harbor-terminal';
  const base: [number, number, number] = harbor ? [82, 104, 114] : [116, 121, 119];
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const coarse = Math.sin((x / size) * Math.PI * 6) * Math.cos((y / size) * Math.PI * 4) * 3;
      const n = (rnd() - 0.5) * (harbor ? 24 : 22) + coarse;
      img.data[i] = Math.max(0, Math.min(255, base[0] + n));
      img.data[i + 1] = Math.max(0, Math.min(255, base[1] + n));
      img.data[i + 2] = Math.max(0, Math.min(255, base[2] + n + (harbor ? 3 : 0)));
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  // Slab joints / expansion seams.
  ctx.strokeStyle = harbor ? 'rgba(20,30,36,0.55)' : 'rgba(54,58,58,0.45)';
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
  // Cracks / stains.
  for (let k = 0; k < (harbor ? 26 : 18); k++) {
    const x = rnd() * size;
    const y = rnd() * size;
    ctx.strokeStyle = harbor ? 'rgba(18,26,30,0.45)' : 'rgba(60,62,60,0.35)';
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
  // Harbor puddles: soft cool reflections.
  if (harbor) {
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
  } else {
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
  void animationFrameFlag;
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
      tex = canvasTexture(
        kind === 'wall' ? makeWallCanvas(base, seed) : makeCorrugatedCanvas(base, seed),
        1,
        1
      );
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
    const palette = this.map.palette;
    scene.background = new THREE.Color(palette.sky);
    scene.fog = new THREE.Fog(palette.fog, mapId === 'harbor-terminal' ? 95 : 130, mapId === 'harbor-terminal' ? 390 : 470);
    this.group.name = `map-${mapId}`;
    scene.add(this.group);

    this.hemisphere = new THREE.HemisphereLight(
      mapId === 'harbor-terminal' ? '#8eb8ce' : '#eef5f9',
      mapId === 'harbor-terminal' ? '#33474f' : '#898a80',
      palette.ambient
    );
    this.group.add(this.hemisphere);

    this.sun = new THREE.DirectionalLight(
      mapId === 'harbor-terminal' ? '#ffc08c' : '#fff8e8',
      palette.sun
    );
    if (mapId === 'harbor-terminal') {
      this.sun.position.set(-70, 55, 30);
    } else {
      this.sun.position.set(55, 90, 45);
    }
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
    this.buildFence();
    this.buildColliderVisuals();
    this.buildDecor();
    if (mapId === 'harbor-terminal') this.buildHarborGlow();
  }

  private buildSky(): void {
    const harbor = this.mapId === 'harbor-terminal';
    const geo = this.track(new THREE.SphereGeometry(560, 24, 16));
    const pos = geo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);
    const zenith = new THREE.Color(harbor ? '#0d2233' : '#7d95a5');
    const upper = new THREE.Color(harbor ? '#38637c' : '#b8c8d1');
    const horizon = new THREE.Color(harbor ? '#e59a63' : '#e3e9ea');
    const lower = new THREE.Color(harbor ? '#163543' : '#8f9998');
    const tmp = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const h = pos.getY(i) / 560;
      if (h <= 0) {
        tmp.copy(horizon).lerp(lower, Math.min(1, -h * 4));
      } else if (harbor) {
        if (h < 0.14) tmp.copy(horizon).lerp(upper, h / 0.14);
        else tmp.copy(upper).lerp(zenith, Math.min(1, (h - 0.14) / 0.55));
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
    const harbor = this.mapId === 'harbor-terminal';
    const quayEdge = this.map.quayEdgeZ ?? -80;
    const tex = this.track(canvasTexture(makeGroundCanvas(this.mapId), 16, 14));
    const mat = this.track(
      new THREE.MeshStandardMaterial({
        map: tex,
        color: harbor ? '#d3e1e6' : '#ffffff',
        roughness: harbor ? 0.38 : 0.9,
        metalness: harbor ? 0.14 : 0.03
      })
    );
    let width: number;
    let depth: number;
    let centerZ: number;
    if (harbor) {
      width = (bounds.x + 30) * 2;
      depth = bounds.z + 25 - quayEdge;
      centerZ = (quayEdge + bounds.z + 25) / 2;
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
    const quayEdge = this.map.quayEdgeZ;
    if (quayEdge === undefined) return;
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

  private buildFence(): void {
    const bounds = this.map.bounds;
    const harbor = this.mapId === 'harbor-terminal';
    const northZ = harbor ? this.map.quayEdgeZ ?? -80 : -bounds.z;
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
    addFenceRun(-bounds.x, -bounds.z, bounds.x, -bounds.z);
    addFenceRun(-bounds.x, bounds.z, -bounds.x, -bounds.z);
    addFenceRun(bounds.x, -bounds.z, bounds.x, bounds.z);
    addFenceRun(-bounds.x, bounds.z, bounds.x, bounds.z);
    if (harbor) {
      // No fence across the open quay edge; add low rail on land sides only.
      void northZ;
    }
    const geo = this.track(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const mat = this.track(new THREE.LineBasicMaterial({ color: harbor ? '#9fae9f' : '#596063' }));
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
    // Lamp heads, floodlight fixtures and under-roof light strips (emissive, no collider).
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
    for (const roof of roofCols) {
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

  private buildHarborGlow(): void {
    const spots: [number, number, number, string, number][] = [
      [-53, 9.5, 0, '#ffab5e', 65],
      [53, 9.5, 0, '#ff9f52', 65],
      [-53, 9.5, -45, '#ffb36e', 58],
      [53, 9.5, 45, '#ffa45e', 58],
      [0, 12, -51, '#ffd29a', 55]
    ];
    for (const [x, y, z, color, intensity] of spots) {
      const light = new THREE.PointLight(color, intensity, 62, 2);
      light.position.set(x, y, z);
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

  constructor() {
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
