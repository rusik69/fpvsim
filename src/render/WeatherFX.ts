import * as THREE from 'three';
import { WEATHER_PRESETS, type MapWeather } from '../content/weather';
import type { TerrainSampler } from '../sim/terrain';
import { hash2 } from './textureMath';

export interface WeatherParticleState {
  x: number;
  y: number;
  z: number;
  speed: number;
  drift: number;
  length: number;
  phase: number;
}

export interface WeatherBox {
  halfX: number;
  halfY: number;
  halfZ: number;
}

export const WEATHER_BOX: WeatherBox = { halfX: 60, halfY: 40, halfZ: 60 };
export const RAIN_COUNT = 1200;
export const SNOW_COUNT = 900;
export const RAIN_SPLASH_COUNT = 12;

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

function wrap(value: number, radius: number): number {
  const r = Math.abs(radius);
  if (r <= 0) return 0;
  const span = r * 2;
  return ((((value + r) % span) + span) % span) - r;
}

/** Deterministically steps one particle in place and returns the same object. */
export function stepWeatherParticle(
  state: WeatherParticleState,
  dt: number,
  wind: { x: number; z: number },
  box: WeatherBox
): WeatherParticleState {
  const step = Math.max(0, dt);
  const curl = Math.sin(state.x * 0.09 + state.y * 0.07 + state.z * 0.08 + state.phase) * 0.18;
  state.x = wrap(state.x + (wind.x * state.drift + curl) * step, box.halfX);
  state.z = wrap(state.z + wind.z * state.drift * step, box.halfZ);
  state.y = wrap(state.y - state.speed * step, box.halfY);
  return state;
}

export class WeatherSystem {
  readonly group = new THREE.Group();
  private readonly terrain: TerrainSampler | null;
  private readonly weather: MapWeather;
  private readonly kind: 'none' | 'rain' | 'snow';
  private readonly intensity: number;
  private readonly lightning: number;
  private readonly states: WeatherParticleState[] = [];
  private readonly rainPositions: Float32Array | null = null;
  private readonly snowPositions: Float32Array | null = null;
  private lineGeometry: THREE.BufferGeometry | null = null;
  private pointGeometry: THREE.BufferGeometry | null = null;
  private lineMaterial: THREE.LineBasicMaterial | null = null;
  private pointMaterial: THREE.PointsMaterial | null = null;
  private lineSegments: THREE.LineSegments | null = null;
  private snowPoints: THREE.Points | null = null;
  private splashPositions: Float32Array | null = null;
  private splashGeometry: THREE.BufferGeometry | null = null;
  private splashMaterial: THREE.PointsMaterial | null = null;
  private splashOffsets: { x: number; z: number; phase: number }[] = [];
  private time = 0;
  lightningFlash = 0;

  constructor(
    terrain: TerrainSampler | null,
    weather: MapWeather,
    _cameraBounds: { x: number; z: number },
    particleScale = 1
  ) {
    this.terrain = terrain;
    this.weather = weather;
    this.group.name = 'weather-fx';
    const preset = WEATHER_PRESETS[weather.preset];
    this.kind = preset.precipitation;
    this.intensity = preset.precipitationIntensity;
    this.lightning = preset.lightning;
    if (this.kind === 'none') return;
    const seed = hashString(`${weather.preset}|${weather.windDirDeg}`);
    const rnd = mulberry32(seed);
    const scale = Number.isFinite(particleScale) ? Math.max(0.1, particleScale) : 1;
    const count = Math.max(1, Math.round((this.kind === 'rain' ? RAIN_COUNT : SNOW_COUNT) * scale));
    const positions = new Float32Array(count * (this.kind === 'rain' ? 6 : 3));
    for (let i = 0; i < count; i++) {
      const state: WeatherParticleState = {
        x: (rnd() * 2 - 1) * WEATHER_BOX.halfX,
        y: (rnd() * 2 - 1) * WEATHER_BOX.halfY,
        z: (rnd() * 2 - 1) * WEATHER_BOX.halfZ,
        speed: this.kind === 'rain' ? 16 : 1.2,
        drift: this.kind === 'rain' ? 0.55 : 0.38,
        length: this.kind === 'rain' ? 0.8 + rnd() * 0.8 : 0,
        phase: rnd() * Math.PI * 2
      };
      this.states.push(state);
      if (this.kind === 'rain') {
        const o = i * 6;
        positions[o] = state.x;
        positions[o + 1] = state.y;
        positions[o + 2] = state.z;
        positions[o + 3] = state.x;
        positions[o + 4] = state.y - state.length;
        positions[o + 5] = state.z;
      } else {
        const o = i * 3;
        positions[o] = state.x;
        positions[o + 1] = state.y;
        positions[o + 2] = state.z;
      }
    }
    if (this.kind === 'rain') {
      this.rainPositions = positions;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      this.lineGeometry = geo;
      const mat = new THREE.LineBasicMaterial({
        color: '#b8d4e6',
        transparent: true,
        opacity: 0.35 + this.intensity * 0.35,
        depthWrite: false
      });
      this.lineMaterial = mat;
      const lines = new THREE.LineSegments(geo, mat);
      lines.frustumCulled = false;
      lines.renderOrder = 4;
      this.lineSegments = lines;
      this.group.add(lines);
      const splashCount = Math.max(1, Math.round(RAIN_SPLASH_COUNT * scale));
      const splash = new Float32Array(splashCount * 3);
      for (let i = 0; i < splashCount; i++) {
        this.splashOffsets.push({
          x: (rnd() * 2 - 1) * 26,
          z: (rnd() * 2 - 1) * 26,
          phase: rnd() * Math.PI * 2
        });
      }
      this.splashPositions = splash;
      const splashGeo = new THREE.BufferGeometry();
      splashGeo.setAttribute('position', new THREE.BufferAttribute(splash, 3));
      this.splashGeometry = splashGeo;
      const splashMat = new THREE.PointsMaterial({
        color: '#d4ecfa',
        size: 0.22,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.55,
        depthWrite: false
      });
      this.splashMaterial = splashMat;
      const splashPoints = new THREE.Points(splashGeo, splashMat);
      splashPoints.frustumCulled = false;
      splashPoints.renderOrder = 4;
      this.group.add(splashPoints);
    } else {
      this.snowPositions = positions;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      this.pointGeometry = geo;
      const mat = new THREE.PointsMaterial({
        color: '#f4f8ff',
        size: 0.24,
        sizeAttenuation: true,
        transparent: true,
        opacity: 0.55 + this.intensity * 0.35,
        depthWrite: false
      });
      this.pointMaterial = mat;
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.renderOrder = 4;
      this.snowPoints = points;
      this.group.add(points);
    }
  }

  update(
    dt: number,
    cameraPos: { x: number; y: number; z: number },
    windX: number,
    windZ: number
  ): void {
    this.time += Math.max(0, dt);
    if (this.lightning > 0) {
      this.lightningFlash = 0;
      const slot = Math.floor(this.time * 0.12);
      const phase = this.time * 0.12 - slot;
      const active = hash2(slot, 17, 7331) > 0.25;
      if (active && phase < 0.08) {
        const burst = Math.max(0, 1 - phase / 0.08);
        const pulse = 0.65 + hash2(slot, 31, 7331) * 0.35;
        this.lightningFlash = Math.min(1, burst * pulse * this.lightning);
      }
    }
    if (this.kind === 'none') return;
    this.group.position.set(cameraPos.x, cameraPos.y, cameraPos.z);
    const wind = { x: windX, z: windZ };
    for (let i = 0; i < this.states.length; i++) {
      const state = this.states[i];
      const lean =
        this.kind === 'snow'
          ? Math.sin(this.time * 1.7 + state.phase) * 0.18
          : 0;
      stepWeatherParticle(state, dt, { x: wind.x + lean, z: wind.z }, WEATHER_BOX);
      if (this.kind === 'rain' && this.rainPositions) {
        const o = i * 6;
        this.rainPositions[o] = state.x;
        this.rainPositions[o + 1] = state.y;
        this.rainPositions[o + 2] = state.z;
        this.rainPositions[o + 3] = state.x - windX * 0.03;
        this.rainPositions[o + 4] = state.y - state.length;
        this.rainPositions[o + 5] = state.z - windZ * 0.03;
      } else if (this.snowPositions) {
        const o = i * 3;
        this.snowPositions[o] = state.x;
        this.snowPositions[o + 1] = state.y;
        this.snowPositions[o + 2] = state.z;
      }
    }
    if (this.lineGeometry) {
      (this.lineGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.pointGeometry) {
      (this.pointGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
    if (this.splashGeometry && this.splashPositions) {
      for (let i = 0; i < this.splashOffsets.length; i++) {
        const s = this.splashOffsets[i];
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 3.1 + s.phase);
        const ox = s.x + Math.sin(this.time * 0.7 + s.phase) * 1.2;
        const oz = s.z + Math.cos(this.time * 0.6 + s.phase) * 1.2;
        const wx = cameraPos.x + ox;
        const wz = cameraPos.z + oz;
        const ground = this.terrain ? this.terrain.heightAt(wx, wz) : cameraPos.y - WEATHER_BOX.halfY + 0.1;
        this.splashPositions[i * 3] = ox;
        this.splashPositions[i * 3 + 1] = ground - cameraPos.y + 0.08 + pulse * 0.06;
        this.splashPositions[i * 3 + 2] = oz;
      }
      (this.splashGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  getActiveCount(): number {
    return this.states.length;
  }

  dispose(): void {
    this.lineGeometry?.dispose();
    this.pointGeometry?.dispose();
    this.lineMaterial?.dispose();
    this.pointMaterial?.dispose();
    this.splashGeometry?.dispose();
    this.splashMaterial?.dispose();
    this.splashGeometry = null;
    this.splashMaterial = null;
    this.splashPositions = null;
    this.splashOffsets = [];
    this.group.clear();
    this.lineSegments = null;
    this.snowPoints = null;
    this.states.length = 0;
  }
}
