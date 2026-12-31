import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MapId, EditorObject, GateObject, TrackDef } from '../data/schemas';
import type { RingDef } from '../content/lessons';
import { distancePointSegment, getMapDef, type MapDef, type MapRenderSpec } from '../content/maps';
import { BUILTIN_TRACKS } from '../content/tracks';
import type { MapColliderDef, MapTag } from '../content/structureKit';
import { GATE_OUTER } from '../data/constants';
import { gateFrameBoxes, gateScale } from '../content/gates';
import type { TerrainSampler, TerrainSurface } from '../sim/terrain';
import { TERRAIN_RECIPES } from '../content/terrain';
import { PLANE_LAYOUTS, type PlaneMapId } from '../content/planeLayouts';
import { MaterialLibrary } from './MaterialLibrary';
import type { SurfaceKind } from './textures';
import { scaleBoxUv, tileMetersForTag } from './uvMath';
import {
  chunkGrid,
  createTerrainMaterial,
  SURFACE_COLORS,
  terrainMeshGrid,
  terrainTileMeters,
  terrainWorldUv
} from './TerrainMaterial';
import { createWaterSurface, type WaterSurface } from './Water';
import { createAtmosphereSky, type AtmosphereSky } from './Atmosphere';
import { shadowCameraRange, snapToShadowTexel } from './shadowMath';
import { buildTerrainPatch, type TerrainPatchMesh } from './TerrainPatch';
import { pylonCrossarms, ruinRubbleOffsets, siloDetailSpec } from './decorMath';
import { buildGroundPaths } from './GroundPaths';
import { scatterDensity, treeStyleFor } from './scatterMath';
import {
  advanceCloudOffset,
  buildCloudTexture,
  createCloudCluster,
  createCloudDeckMaterial,
  wrapUnitOffset,
  type CloudStyle
} from './Clouds';
import { WEATHER_PRESETS, weatherFogFactors, weatherLightingFactor } from '../content/weather';
import { WeatherSystem } from './WeatherFX';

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

const GROUND_SURFACES: Record<MapRenderSpec['groundStyle'], { kind: SurfaceKind; color: string }> = {
  industrial: { kind: 'concrete', color: '#dfe2e0' },
  harbor: { kind: 'concrete', color: '#abc1c8' },
  city: { kind: 'asphalt', color: '#c6cace' },
  park: { kind: 'grass', color: '#ffffff' },
  warehouse: { kind: 'concrete', color: '#e6e8e7' },
  parking: { kind: 'asphalt', color: '#b9bec4' },
  ruins: { kind: 'gravel', color: '#d6c8ae' },
  suburb: { kind: 'grass', color: '#d7e6c8' },
  desert: { kind: 'sand', color: '#ffffff' },
  farm: { kind: 'farmland', color: '#ffffff' },
  wood: { kind: 'wood-planks', color: '#e0c3a2' },
  carpet: { kind: 'carpet', color: '#e0d5c7' },
  alpine: { kind: 'grass', color: '#dfe9d1' },
  canyon: { kind: 'sand', color: '#e0b088' },
  riverlands: { kind: 'grass', color: '#d0e2bd' }
};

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

// ---------------------------------------------------------------------------
// Map visual
// ---------------------------------------------------------------------------

function mergeBoxGroup(
  colliders: MapColliderDef[],
  disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[],
  materials: MaterialLibrary,
  castShadow: boolean
): THREE.Group {
  const group = new THREE.Group();
  // Group by key: box colliders + cylinder colliders separately.
  const boxGroups = new Map<string, { tag: MapTag; color?: string; geoms: THREE.BufferGeometry[] }>();
  const cylGroups = new Map<string, { tag: MapTag; color?: string; geoms: THREE.BufferGeometry[] }>();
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
      const uvAttr = g.getAttribute('uv') as THREE.BufferAttribute;
      g.setAttribute(
        'uv',
        new THREE.BufferAttribute(
          scaleBoxUv(
            uvAttr.array as Float32Array,
            col.width,
            col.height,
            col.depth,
            tileMetersForTag(col.tag)
          ),
          2
        )
      );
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
    const mat = materials.materialForTag(entry.tag, entry.color);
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
    const mat = materials.materialForTag(entry.tag, entry.color);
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
  readonly exposure: number;
  readonly group = new THREE.Group();
  readonly hemisphere: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  private pointLights: THREE.PointLight[] = [];
  private disposables: (THREE.Texture | THREE.Material | THREE.BufferGeometry)[] = [];
  readonly materials: MaterialLibrary;
  private scene: THREE.Scene;
  private shadowSize: number;
  private shadowExtent = 110;
  private shadowThreshold = 22;
  private shadowInitialized = false;
  private lastShadowX = 0;
  private lastShadowZ = 0;
  private shadowsEnabled: boolean;
  private skyRadius = 560;
  private skyMesh: THREE.Mesh | null = null;
  private atmosphere: AtmosphereSky | null = null;
  private lastSkyTime = 0;
  private lastSkyCamera = new THREE.Vector3();
  private cloudMesh: THREE.Mesh | null = null;
  private cloudDeckTextures: THREE.Texture[] = [];
  private cloudShadowMesh: THREE.Mesh | null = null;
  private weatherSystem: WeatherSystem | null = null;
  private lastWeatherTick: number | null = null;
  private cloudDriftX = 0;
  private cloudDriftZ = 0;
  private cloudWrapRadius = 100;
  private cloudOffsetX = 0;
  private cloudOffsetZ = 0;
  private lastCloudTick: number | null = null;
  private windDirX = 0.8;
  private windDirZ = 0.6;
  private sunDisc: THREE.Mesh | null = null;
  private sunDirection = new THREE.Vector3(0, 1, 0);
  private baseHemisphereIntensity = 0;
  private baseSunIntensity = 0;
  private baseBackgroundColor = new THREE.Color();
  private lightningTint = new THREE.Color('#dce9ff');
  private ceilingGroup: THREE.Group | null = null;
  private windRotors: { group: THREE.Group; phase: number; speed: number }[] = [];
  private waterSurfaces: WaterSurface[] = [];
  private terrainPatches: TerrainPatchMesh[] = [];
  private readonly terrainDetailScale: number;
  private readonly cloudScale: number;
  private readonly weatherParticleScale: number;

  constructor(
    scene: THREE.Scene,
    mapId: MapId,
    opts: {
      shadows: boolean;
      shadowMapSize: number;
      maxAnisotropy: number;
      textureSize?: 128 | 256 | 512;
      terrainDetailScale?: number;
      cloudScale?: number;
      weatherParticleScale?: number;
    }
  ) {
    this.scene = scene;
    this.terrainDetailScale = Math.max(0.1, opts.terrainDetailScale ?? 1);
    this.cloudScale = Math.max(0.1, opts.cloudScale ?? 1);
    this.weatherParticleScale = Math.max(0.1, opts.weatherParticleScale ?? 1);
    this.mapId = mapId;
    this.map = getMapDef(mapId);
    const weatherPreset = this.map.render.weather?.preset ?? 'calm';
    const fogFactors = weatherFogFactors(weatherPreset);
    const weatherLightFactor = weatherLightingFactor(weatherPreset);
    this.exposure = (this.map.render.exposure ?? 1.08) * weatherLightFactor;
    this.materials = new MaterialLibrary({
      maxAnisotropy: opts.maxAnisotropy,
      textureSize: opts.textureSize ?? 256
    });
    this.shadowsEnabled = opts.shadows;
    this.shadowSize = opts.shadowMapSize;
    const render = this.map.render;
    scene.background = new THREE.Color(render.background);
    this.baseBackgroundColor.set(render.background);
    const fogColor = new THREE.Color(render.fogColor).lerp(
      new THREE.Color(render.skyHorizon),
      fogFactors.horizonBlend
    );
    scene.fog = new THREE.Fog(
      fogColor,
      render.fogNear * fogFactors.near,
      render.fogFar * fogFactors.far
    );
    this.group.name = `map-${mapId}`;
    scene.add(this.group);

    this.hemisphere = new THREE.HemisphereLight(
      render.hemiSky,
      render.hemiGround,
      render.ambient * weatherLightFactor
    );
    this.baseHemisphereIntensity = this.hemisphere.intensity;
    this.group.add(this.hemisphere);

    const baseSun = render.sunIntensity * weatherLightFactor;
    this.sun = new THREE.DirectionalLight(render.sunColor, baseSun);
    this.baseSunIntensity = baseSun;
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
    this.shadowExtent = extent;
    this.shadowThreshold = Math.max(20, extent * 0.2);
    const sunDistance = Math.hypot(render.sunPos[0], render.sunPos[1], render.sunPos[2]);
    const shadowRange = shadowCameraRange(this.map.bounds, sunDistance, extent);
    this.sun.shadow.camera.near = shadowRange.near;
    this.sun.shadow.camera.far = shadowRange.far;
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
    this.buildCableLines();
    this.buildClouds();
    if (!this.map.render.indoor) {
      this.weatherSystem = new WeatherSystem(
        this.map.terrain ?? null,
        this.map.render.weather ?? { preset: 'calm', windDirDeg: 0 },
        this.map.bounds,
        this.weatherParticleScale
      );
      this.group.add(this.weatherSystem.group);
    }
    this.buildFence();
    this.buildColliderVisuals();
    this.buildDecor();
    this.buildPointLights();
  }

  private terrainTile(planeOnly: boolean): number {
    return terrainTileMeters(planeOnly) / this.terrainDetailScale;
  }

  private buildPlaneTerrain(terrain: TerrainSampler): void {
    const bounds = this.map.bounds;
    const margin = 350;
    const grid = chunkGrid(bounds, margin, 6, 32);
    const { totalW, totalD, chunks, cells, chunkW, chunkD } = grid;
    const tileMeters = this.terrainTile(true);
    const mat = createTerrainMaterial(this.materials, { tileMeters });
    const color = new THREE.Color();
    for (let ix = 0; ix < chunks; ix++) {
      for (let iz = 0; iz < chunks; iz++) {
        const cx = -totalW / 2 + (ix + 0.5) * chunkW;
        const cz = -totalD / 2 + (iz + 0.5) * chunkD;
        const geo = this.track(new THREE.PlaneGeometry(chunkW, chunkD, cells, cells));
        geo.rotateX(-Math.PI / 2);
        geo.translate(cx, 0, cz);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
        const colors = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const z = pos.getZ(i);
          const surface = terrain.surfaceAt(x, z);
          const y = terrain.heightAt(x, z);
          pos.setY(i, y - 0.05);
          const [u, v] = terrainWorldUv(x, z, tileMeters);
          uvAttr.setXY(i, u, v);
          color.set(SURFACE_COLORS[surface]);
          const shade = 0.92 + 0.08 * Math.sin(x * 0.0041 + z * 0.0033) + 0.03 * Math.sin(z * 0.013);
          colors[i * 3] = color.r * shade;
          colors[i * 3 + 1] = color.g * shade;
          colors[i * 3 + 2] = color.b * shade;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        geo.computeVertexNormals();
        const mesh = new THREE.Mesh(geo, mat);
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  private buildPlaneWater(): void {
    const recipe = TERRAIN_RECIPES[this.mapId];
    if (!recipe?.waters?.length) return;
    for (const water of recipe.waters) {
      const surface =
        water.kind === 'harbor'
          ? createWaterSurface(
              {
                kind: 'harbor',
                edgeZ: water.edgeZ,
                level: water.level,
                width: (this.map.bounds.x + 60) * 2,
                depth: this.map.bounds.z + 80
              },
              this.map.terrain ?? null,
              this.materials
            )
          : createWaterSurface(water, this.map.terrain ?? null, this.materials);
      this.waterSurfaces.push(surface);
      this.group.add(surface.group);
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
    const asphalt = this.materials.surfaceMaterial(
      'asphalt',
      '#c6ccd0',
      Math.max(1, af.width / 10),
      Math.max(1, af.length / 10)
    );
    const apronMat = this.materials.surfaceMaterial('concrete', '#8d9598', 10, 10);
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
      const markMat = this.materials.emissiveMaterial('#ebe7da', '#3a3a34', 0.25, 0.75, 0.02);
      group.add(new THREE.Mesh(this.track(merged), markMat));
    }
    this.group.add(group);
  }

  private buildClouds(): void {
    const render = this.map.render;
    const cloudiness = render.cloudiness ?? 0;
    if (cloudiness <= 0) return;
    const bounds = this.map.bounds;
    const plane = this.map.planeOnly === true;
    const weatherPreset = render.weather?.preset;
    const style: CloudStyle = weatherPreset
      ? WEATHER_PRESETS[weatherPreset].cloudStyle
      : 'fair';
    const rnd = mulberry32((0x7a31 ^ (bounds.x * 73856093) ^ (bounds.z * 19349663)) >>> 0);
    const seedBase = Math.floor(rnd() * 100000);
    const baseClusterCount = plane ? Math.round(10 + cloudiness * 14) : Math.round(6 + cloudiness * 8);
    const clusterCount = Math.max(1, Math.round(baseClusterCount * this.cloudScale));
    const clusterScale = plane
      ? 170 + cloudiness * 90
      : Math.max(16, bounds.x * 0.13) * (style === 'storm' ? 1.2 : 1);
    const clusterBaseY = plane ? 2100 : 250;
    const clusterYSpan = plane ? 1850 : 380;
    const clusterGeos: THREE.BufferGeometry[] = [];
    for (let i = 0; i < clusterCount; i++) {
      const geo = createCloudCluster(style, seedBase + i * 97);
      const scale = clusterScale * (0.82 + rnd() * 0.55) * (style === 'storm' ? 1.2 : 1);
      geo.scale(scale, scale * 0.82, scale);
      geo.rotateY(rnd() * Math.PI * 2);
      geo.translate(
        (rnd() * 2 - 1) * bounds.x * (plane ? 1.12 : 1.28),
        clusterBaseY + rnd() * clusterYSpan,
        (rnd() * 2 - 1) * bounds.z * (plane ? 1.12 : 1.28)
      );
      clusterGeos.push(geo);
    }
    const merged = mergeGeometries(clusterGeos, false);
    for (const g of clusterGeos) g.dispose();
    if (merged) {
      const clusterMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        color: '#ffffff',
        transparent: true,
        opacity: 0.72,
        roughness: 1,
        metalness: 0,
        depthWrite: false,
        side: THREE.DoubleSide
      });
      clusterMat.name = 'cloud-clusters';
      const clouds = new THREE.Mesh(this.track(merged), this.track(clusterMat));
      clouds.renderOrder = 1;
      clouds.frustumCulled = false;
      this.cloudMesh = clouds;
      this.group.add(clouds);
    }
    const deckDark = style === 'storm' || style === 'overcast';
    const deckTexture = this.track(buildCloudTexture(seedBase + 117, 256));
    const deckTexture2 = this.track(buildCloudTexture(seedBase + 831, 256));
    deckTexture.repeat.set(deckDark ? 2.5 : 3, deckDark ? 2.5 : 3);
    deckTexture2.repeat.set(4, 4);
    this.cloudDeckTextures.push(deckTexture, deckTexture2);
    this.cloudWrapRadius = plane ? 1200 : Math.max(70, bounds.x * 0.45);
    const deckColor = style === 'storm' ? '#4a5661' : style === 'overcast' ? '#7d8b96' : '#ffffff';
    const deckWidth = bounds.x * (deckDark ? 3.1 : 2.6);
    const deckDepth = bounds.z * (deckDark ? 3.1 : 2.6);
    const deckY = plane
      ? deckDark
        ? 2200
        : 3300
      : deckDark
        ? 420
        : 720;
    const deckOpacity = 0.35 + cloudiness * 0.35;
    const addDeck = (
      texture: THREE.Texture,
      yOffset: number,
      sizeMul: number,
      opacity: number,
      yaw: number
    ) => {
      const geo = new THREE.PlaneGeometry(deckWidth * sizeMul, deckDepth * sizeMul, 1, 1);
      geo.rotateX(-Math.PI / 2);
      geo.rotateY(yaw);
      const mat = createCloudDeckMaterial(texture);
      mat.color.set(deckColor);
      mat.opacity = opacity;
      const deck = new THREE.Mesh(this.track(geo), this.track(mat));
      deck.position.set(0, deckY + yOffset, 0);
      deck.renderOrder = 2;
      this.group.add(deck);
    };
    addDeck(deckTexture, 0, deckDark ? 1.18 : 1, deckOpacity, 0);
    if (deckDark) {
      addDeck(deckTexture2, plane ? -260 : -80, 1.32, deckOpacity * 0.9, 0.55);
    }
    this.buildCloudShadow(seedBase);
  }

  private buildCloudShadow(seedBase: number): void {
    const cloudiness = this.map.render.cloudiness ?? 0;
    if (cloudiness <= 0 || this.map.render.indoor) return;
    const terrain = this.map.terrain ?? null;
    const bounds = this.map.bounds;
    const plane = this.map.planeOnly === true;
    const segs = plane ? 32 : 18;
    const geo = new THREE.PlaneGeometry(bounds.x * 2.1, bounds.z * 2.1, segs, segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, terrain ? terrain.heightAt(x, z) + 0.3 : 0.3);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    const texture = this.track(buildCloudTexture(seedBase + 1777, 256));
    texture.repeat.set(plane ? 3 : 2, plane ? 3 : 2);
    this.cloudDeckTextures.push(texture);
    const material = new THREE.MeshBasicMaterial({
      map: texture,
      color: '#121a20',
      transparent: true,
      opacity: 0.12 + cloudiness * 0.15,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    material.name = 'cloud-shadow';
    const mesh = new THREE.Mesh(this.track(geo), this.track(material));
    mesh.name = 'cloud-shadow';
    mesh.renderOrder = 3;
    mesh.frustumCulled = false;
    this.cloudShadowMesh = mesh;
    this.group.add(mesh);
  }

  private buildSky(): void {
    const render = this.map.render;
    const radius = this.skyRadius;
    const atmosphere = createAtmosphereSky(render, radius);
    this.atmosphere = atmosphere;
    this.skyMesh = atmosphere.mesh;
    this.group.add(atmosphere.mesh);
    if (render.sunDisc) {
      const discRadius = radius * (this.map.planeOnly ? 0.03 : 0.042);
      const discGeo = this.track(new THREE.CircleGeometry(discRadius, 40));
      const discMat = this.materials.createBasicMaterial({
        color: render.sunColor,
        fog: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.96
      });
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
      const recipe = TERRAIN_RECIPES[this.mapId];
      if (recipe?.detailRegion) {
        const tileMeters = this.terrainTile(true);
        const patchMat = createTerrainMaterial(this.materials, { tileMeters });
        const patch = buildTerrainPatch(terrain, recipe.detailRegion, patchMat, tileMeters);
        this.terrainPatches.push(patch);
        this.group.add(patch);
      }
      return;
    }
    if (terrain) {
      const margin = Math.max(25, Math.max(bounds.x, bounds.z) * 0.15);
      const grid = terrainMeshGrid(bounds, margin, 3, { x: 240, z: 190 });
      const tileMeters = this.terrainTile(false);
      const geo = this.track(
        new THREE.PlaneGeometry(grid.width, grid.depth, grid.segX, grid.segZ)
      );
      geo.rotateX(-Math.PI / 2);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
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
        const [u, v] = terrainWorldUv(x, z, tileMeters);
        uvAttr.setXY(i, u, v);
        color.set(SURFACE_COLORS[surface]);
        const slope = terrain.slopeRadAt(x, z);
        const slopeShade = 0.88 + 0.12 * Math.max(0, Math.min(1, 1 - slope / 1.4));
        const shade = slopeShade * (surface === 'snow' ? 1.06 : 1);
        colors[i * 3] = color.r * shade;
        colors[i * 3 + 1] = color.g * shade;
        colors[i * 3 + 2] = color.b * shade;
      }
      geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geo.computeVertexNormals();
      const mat = createTerrainMaterial(this.materials, { tileMeters });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      return;
    }
    const harborEdge = render.water?.kind === 'harbor' ? render.water.edgeZ : null;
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
    const surface = GROUND_SURFACES[render.groundStyle];
    const mat = this.materials.surfaceMaterial(
      surface.kind,
      surface.color,
      width / tileMeters,
      depth / tileMeters
    );
    const geo = this.track(new THREE.PlaneGeometry(width, depth));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(0, -0.02, centerZ);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  private buildApron(): void {
    const apron = this.map.apron;
    if (!apron) return;
    const mat = this.materials.surfaceMaterial('concrete', '#d8dcda', 10, 10);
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
    const discMat = this.materials.surfaceMaterial('asphalt', '#b8bec2', 1, 1);
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.receiveShadow = true;
    pad.add(disc);
    const ringGeo = this.track(new THREE.RingGeometry(1.15, 1.35, 36));
    const ringMat = this.materials.emissiveMaterial('#f08a24', '#bc5d10', 0.35, 0.5, 0.25);
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.003;
    pad.add(ring);
    // Simple orientation bar pointing north (-Z).
    const barGeo = this.track(new THREE.BoxGeometry(0.12, 0.015, 0.9));
    const barMat = this.materials.surfaceMaterial('plaster', '#dbe6e8', 1, 1);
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
    const level = this.map.terrain?.waterAt(0, quayEdge - 1) ?? -0.34;
    const harborSurface = createWaterSurface(
      { kind: 'harbor', edgeZ: quayEdge, level, width: waterW, depth: waterD },
      this.map.terrain ?? null,
      this.materials
    );
    this.waterSurfaces.push(harborSurface);
    this.group.add(harborSurface.group);
    // Quay wall face.
    const wallGeo = this.track(new THREE.BoxGeometry((bounds.x + 30) * 2, 0.55, 0.5));
    const wallMat = this.materials.surfaceMaterial('concrete', '#8d989d', 6, 1);
    const wall = new THREE.Mesh(wallGeo, wallMat);
    wall.position.set(0, -0.27, quayEdge - 0.22);
    wall.receiveShadow = true;
    this.group.add(wall);
    // Water ripples: thin emissive strips for a dusk glint.
    const glintMat = this.materials.createBasicMaterial({
      color: '#7fb8c7',
      transparent: true,
      opacity: 0.34
    });
    for (let i = 0; i < 9; i++) {
      const w = 18 + (i % 4) * 14;
      const g = this.track(new THREE.PlaneGeometry(w, 0.25));
      const m = new THREE.Mesh(g, glintMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set(-110 + i * 26, -0.32, quayEdge - 8 - (i % 5) * 8);
      this.group.add(m);
    }
  }

  private buildCableLines(): void {
    const lines = this.map.render.cableLines;
    if (!lines) return;
    for (const cable of lines) {
      const base = this.map.colliders.find((c) => c.id === 'granite-cable-base');
      const top = this.map.colliders.find((c) => c.id === 'granite-cable-top');
      const pylons = this.map.colliders
        .filter((c) => c.id.startsWith('granite-pylon-'))
        .sort((a, b) => {
          const da = Math.hypot(a.x - cable.from[0], a.z - cable.from[1]);
          const db = Math.hypot(b.x - cable.from[0], b.z - cable.from[1]);
          return da - db;
        });
      const nodes: MapColliderDef[] = [
        ...(base ? [base] : []),
        ...pylons,
        ...(top ? [top] : [])
      ];
      if (nodes.length < 2) continue;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < nodes.length - 1; i++) {
        const a = nodes[i];
        const b = nodes[i + 1];
        const ay = a.y + a.height;
        const by = b.y + b.height;
        const steps = 6;
        for (let k = i === 0 ? 0 : 1; k <= steps; k++) {
          const t = k / steps;
          const sag = 1.4 * Math.sin(Math.PI * t);
          pts.push(
            new THREE.Vector3(
              a.x + (b.x - a.x) * t,
              ay + (by - ay) * t - sag,
              a.z + (b.z - a.z) * t
            )
          );
        }
      }
      if (pts.length < 2) continue;
      const geo = this.track(new THREE.BufferGeometry().setFromPoints(pts));
      const mat = this.materials.createLineMaterial({ color: '#2f3539' });
      this.group.add(new THREE.Line(geo, mat));
    }
  }

  private buildThemeFeatures(): void {
    const render = this.map.render;
    const terrain = this.map.terrain ?? null;
    if (render.water?.kind === 'pond') {
      const { x, z, width, depth } = render.water;
      const level = terrain ? terrain.waterAt(x, z) ?? -0.05 : -0.05;
      const pondSurface = createWaterSurface(
        {
          kind: 'ellipse',
          x,
          z,
          rx: width / 2,
          rz: depth / 2,
          level: level + 0.03,
          bedDepth: 2
        },
        terrain,
        this.materials
      );
      this.waterSurfaces.push(pondSurface);
      this.group.add(pondSurface.group);
      const rimPoints: THREE.Vector3[] = [];
      for (let i = 0; i <= 48; i++) {
        const angle = (i / 48) * Math.PI * 2;
        const px = x + Math.cos(angle) * (width / 2 + 0.4);
        const pz = z + Math.sin(angle) * (depth / 2 + 0.4);
        const py = (terrain ? terrain.heightAt(px, pz) : 0) + 0.03;
        rimPoints.push(new THREE.Vector3(px, py, pz));
      }
      const rimGeo = this.track(new THREE.BufferGeometry().setFromPoints(rimPoints));
      const rimMat = this.materials.createLineMaterial({ color: '#9bb0ab' });
      this.group.add(new THREE.Line(rimGeo, rimMat));
    }
    const paths = buildGroundPaths(this.map, terrain, this.materials);
    if (paths.children.length > 0) {
      paths.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) this.disposables.push(mesh.geometry);
      });
      this.group.add(paths);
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
    const mat = this.materials.createLineMaterial({ color: render.fenceColor });
    const lines = new THREE.LineSegments(geo, mat);
    lines.name = 'bounds-fence';
    this.group.add(lines);
  }

  private buildColliderVisuals(): void {
    const nonCeiling = this.map.colliders.filter((c) => c.tag !== 'ceiling');
    const visual = mergeBoxGroup(nonCeiling, this.disposables, this.materials, this.shadowsEnabled);
    this.group.add(visual);
    const ceilings = this.map.colliders.filter((c) => c.tag === 'ceiling');
    if (ceilings.length > 0) {
      this.ceilingGroup = mergeBoxGroup(ceilings, this.disposables, this.materials, this.shadowsEnabled);
      this.group.add(this.ceilingGroup);
    }
  }

  setWind(windX: number, windZ: number): void {
    const len = Math.hypot(windX, windZ);
    if (len < 1e-4) {
      this.windDirX = 0;
      this.windDirZ = 0;
    } else {
      this.windDirX = windX / len;
      this.windDirZ = windZ / len;
    }
  }

  /** Keep the sky dome centred on the viewpoint so it never clips at the far plane. */
  setViewpoint(x: number, y: number, z: number): void {
    this.lastSkyCamera.set(x, y, z);
    if (this.atmosphere) this.atmosphere.update(this.lastSkyTime, this.lastSkyCamera);
    if (this.sunDisc) {
      this.sunDisc.position.set(
        x + this.sunDirection.x * this.skyRadius * 0.92,
        y + this.sunDirection.y * this.skyRadius * 0.92,
        z + this.sunDirection.z * this.skyRadius * 0.92
      );
      this.sunDisc.lookAt(x, y, z);
    }
  }

  setShadowFocus(x: number, y: number, z: number): boolean {
    if (!this.map.render.shadowFollow) {
      const moved =
        !this.shadowInitialized ||
        Math.hypot(x - this.lastShadowX, z - this.lastShadowZ) > this.shadowThreshold;
      if (!moved) return false;
      this.shadowInitialized = true;
      this.lastShadowX = x;
      this.lastShadowZ = z;
      return true;
    }
    const snapX = snapToShadowTexel(x, this.shadowExtent, this.shadowSize);
    const snapZ = snapToShadowTexel(z, this.shadowExtent, this.shadowSize);
    const moved =
      !this.shadowInitialized ||
      Math.hypot(snapX - this.lastShadowX, snapZ - this.lastShadowZ) > this.shadowThreshold;
    if (!moved) return false;
    this.shadowInitialized = true;
    this.lastShadowX = snapX;
    this.lastShadowZ = snapZ;
    const [sx, sy, sz] = this.map.render.sunPos;
    this.sun.position.set(snapX + sx, y + sy, snapZ + sz);
    this.sun.target.position.set(snapX, y, snapZ);
    this.sun.target.updateMatrixWorld();
    return true;
  }

  setCameraMode(mode: string): void {
    if (!this.ceilingGroup) return;
    this.ceilingGroup.visible = !(this.map.render.indoor && mode === 'overview');
  }

  tick(timeSec: number): void {
    this.lastSkyTime = timeSec;
    this.atmosphere?.update(timeSec, this.lastSkyCamera);
    const presetWind = WEATHER_PRESETS[this.map.render.weather?.preset ?? 'calm'].windSpeedMps;
    const windActive = this.windDirX !== 0 || this.windDirZ !== 0;
    const windRotorScale = windActive ? 0.5 + Math.min(1, presetWind / 8.5) * 1.8 : 0.2;
    for (const rotor of this.windRotors) {
      rotor.group.rotation.z = rotor.phase + timeSec * rotor.speed * windRotorScale;
    }
    for (const surface of this.waterSurfaces) {
      surface.update(timeSec);
    }
    if (this.weatherSystem) {
      const previousWeather = this.lastWeatherTick;
      this.lastWeatherTick = timeSec;
      if (previousWeather !== null) {
        const weatherDt = Math.min(0.25, Math.max(0, timeSec - previousWeather));
        if (weatherDt > 0) {
          const presetName = this.map.render.weather?.preset ?? 'calm';
          const windSpeed = WEATHER_PRESETS[presetName].windSpeedMps;
          this.weatherSystem.update(
            weatherDt,
            this.lastSkyCamera,
            this.windDirX * windSpeed,
            this.windDirZ * windSpeed
          );
        }
      }
    }
    const flash = this.weatherSystem?.lightningFlash ?? 0;
    this.hemisphere.intensity = this.baseHemisphereIntensity * (1 + 0.35 * flash);
    this.sun.intensity = this.baseSunIntensity * (1 + 0.35 * flash);
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background
        .copy(this.baseBackgroundColor)
        .lerp(this.lightningTint, Math.min(0.6, flash * 0.55));
    }
    if (this.cloudDeckTextures.length > 0 || this.cloudMesh || this.cloudShadowMesh) {
      const previous = this.lastCloudTick;
      this.lastCloudTick = timeSec;
      if (previous !== null) {
        const dt = Math.min(0.25, Math.max(0, timeSec - previous));
        if (dt > 0) {
          const speed = this.map.planeOnly ? 32 : 6;
          const advanced = advanceCloudOffset(
            this.cloudDriftX,
            this.cloudDriftZ,
            this.windDirX,
            this.windDirZ,
            dt,
            speed,
            this.cloudWrapRadius
          );
          this.cloudOffsetX = wrapUnitOffset(this.cloudOffsetX + advanced.textureX);
          this.cloudOffsetZ = wrapUnitOffset(this.cloudOffsetZ + advanced.textureZ);
          this.cloudDriftX = advanced.x;
          this.cloudDriftZ = advanced.z;
          if (this.cloudMesh) {
            this.cloudMesh.position.x = advanced.x;
            this.cloudMesh.position.z = advanced.z;
          }
          for (const texture of this.cloudDeckTextures) {
            texture.offset.set(this.cloudOffsetX, this.cloudOffsetZ);
          }
        }
      }
    }
  }

  private buildDecor(): void {
    const extraBuckets = new Map<
      string,
      { tag: string; color?: string; geoms: THREE.BufferGeometry[] }
    >();
    const lampGeoms: THREE.BufferGeometry[] = [];
    const terrain = this.map.terrain ?? null;
    const mapRender = this.map.render;
    const treeStyle = treeStyleFor(this.mapId, mapRender.groundStyle);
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
      bucketFor('hedge', treeStyle.crownColor).geoms.push(g);
    };
    const addConeAt = (
      tag: string,
      color: string | undefined,
      x: number,
      yBottom: number,
      z: number,
      radius: number,
      height: number,
      segs = 7
    ) => {
      const g = new THREE.ConeGeometry(radius, height, segs);
      g.translate(x, yBottom + groundOffset(x, z) + height / 2, z);
      bucketFor(tag, color).geoms.push(g);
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
      const h = tree.height * treeStyle.scale;
      if (treeStyle.species === 'pine') {
        const r = Math.max(1.1, h * 0.3);
        addConeAt('hedge', treeStyle.crownColor, tree.x, tree.y + h * 0.28, tree.z, r, h * 0.52, 7);
        addConeAt('hedge', treeStyle.crownColor, tree.x, tree.y + h * 0.56, tree.z, r * 0.72, h * 0.48, 7);
        addConeAt('hedge', treeStyle.crownColor, tree.x, tree.y + h * 0.8, tree.z, r * 0.44, h * 0.4, 7);
      } else if (treeStyle.species === 'scrub') {
        const r = Math.max(0.85, h * 0.34);
        addCrownAt(tree.x, tree.y + h * 0.5, tree.z, r, 0.52);
        addCrownAt(tree.x - r * 0.6, tree.y + h * 0.42, tree.z + r * 0.28, r * 0.55, 0.45);
        addCrownAt(tree.x + r * 0.55, tree.y + h * 0.44, tree.z - r * 0.26, r * 0.5, 0.45);
      } else {
        const crownR = Math.max(1.35, h * 0.36);
        addCrownAt(tree.x, tree.y + h, tree.z, crownR, 0.92);
        addCrownAt(tree.x - crownR * 0.55, tree.y + h * 0.8, tree.z + crownR * 0.25, crownR * 0.66, 0.9);
        addCrownAt(tree.x + crownR * 0.5, tree.y + h * 0.86, tree.z - crownR * 0.3, crownR * 0.6, 0.9);
        addCrownAt(tree.x + crownR * 0.1, tree.y + h * 1.2, tree.z + crownR * 0.1, crownR * 0.52, 0.95);
      }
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

    // Modern chalets: gabled roofs, balconies, railings, glazing and doors.
    for (const col of this.map.colliders) {
      if (col.kind !== 'box' || col.tag !== 'chalet') continue;
      const rot = (-col.yaw * Math.PI) / 180;
      const rise = Math.min(4.2, Math.max(1.2, Math.min(col.width, col.depth) * 0.32));
      const roof = gableRoofGeometry(col.width + 1.1, col.depth + 1.1, rise);
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(col.x, col.y + col.height, col.z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot),
        new THREE.Vector3(1, 1, 1)
      );
      roof.applyMatrix4(m);
      bucketFor('roof-pitched').geoms.push(roof);
      addBoxTo('furniture', '#7d766b', col.x, col.y, col.z, col.width * 1.01, 0.7, col.depth * 1.01, rot);
      const balY = col.y + col.height * 0.52;
      const front = localPoint(col, 0, col.depth / 2 + 0.55);
      addBoxTo('furniture', '#6d4f36', front.x, balY, front.z, col.width * 0.82, 0.16, 1.0, rot);
      for (const side of [-1, 1]) {
        const post = localPoint(col, side * col.width * 0.38, col.depth / 2 + 0.95);
        addBoxTo('furniture', '#5c4230', post.x, balY + 0.16, post.z, 0.12, 0.9, 0.12, rot);
      }
      const rail = localPoint(col, 0, col.depth / 2 + 0.95);
      addBoxTo('furniture', '#5c4230', rail.x, balY + 1.0, rail.z, col.width * 0.8, 0.09, 0.09, rot);
      if (col.height >= 5) {
        const win = localPoint(col, col.width * 0.22, col.depth / 2 + 0.03);
        addBoxTo('glass', undefined, win.x, col.y + col.height * 0.25, win.z, 1.2, 1.3, 0.12, rot);
        for (const side of [-1, 1]) {
          const shutter = localPoint(col, col.width * 0.22 + side * 1.05, col.depth / 2 + 0.05);
          addBoxTo('furniture', '#3f5a45', shutter.x, col.y + col.height * 0.25, shutter.z, 0.42, 1.3, 0.08, rot);
        }
        const door = localPoint(col, -col.width * 0.22, col.depth / 2 + 0.04);
        addBoxTo('furniture', '#4a3526', door.x, col.y, door.z, 1.2, 2.1, 0.16, rot);
      }
    }

    // Architectural detail for structureKit tags, merged into material buckets.
    groundDecor = false;
    for (const col of this.map.colliders) {
      const rot = col.kind === 'box' ? (-col.yaw * Math.PI) / 180 : 0;
      if (col.kind === 'cylinder' && col.tag === 'silo') {
        const spec = siloDetailSpec(col.radius);
        addCylTo('painted-metal', '#8d979a', col.x, col.y + col.height, col.z, spec.capRadius, spec.capHeight, 12);
        addCylTo('silo', undefined, col.x, col.y + col.height + spec.capHeight, col.z, spec.finRadius, spec.finHeight, 10);
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          addBoxTo(
            'painted-metal',
            '#8d979a',
            col.x + Math.cos(a) * col.radius * 0.98,
            col.y,
            col.z + Math.sin(a) * col.radius * 0.98,
            0.14,
            col.height,
            0.14
          );
        }
      } else if (col.kind === 'cylinder' && col.tag === 'water-tower') {
        addCylTo('painted-metal', '#7d878c', col.x, col.y - 0.25, col.z, col.radius * 1.04, 0.35, 12);
        addCylTo('painted-metal', '#7d878c', col.x, col.y + col.height, col.z, col.radius * 0.88, 0.55, 12);
        addCylTo('painted-metal', '#7d878c', col.x, col.y - 0.3, col.z, 1.9, 0.2, 12);
      } else if (col.kind === 'box' && col.tag === 'watchtower') {
        if (col.height > 9) {
          addBoxTo('watchtower', '#c4b391', col.x, col.y + col.height * 0.35, col.z, 0.62, 0.16, 0.62, rot);
        } else if (col.height <= 1) {
          addBoxTo('watchtower', '#7c6147', col.x, col.y + col.height, col.z, col.width + 0.8, 0.18, col.depth + 0.8, rot);
        } else {
          const hw = col.width / 2 - 0.15;
          const hd = col.depth / 2 - 0.15;
          const railPts: [number, number][] = [
            [-hw, -hd],
            [hw, -hd],
            [-hw, hd],
            [hw, hd],
            [0, -hd],
            [0, hd],
            [-hw, 0],
            [hw, 0]
          ];
          for (const [lx, lz] of railPts) {
            const p = localPoint(col, lx, lz);
            addBoxTo('furniture', '#6d5a42', p.x, col.y + col.height, p.z, 0.12, 0.9, 0.12, rot);
          }
          const rf = localPoint(col, 0, hd);
          addBoxTo('furniture', '#6d5a42', rf.x, col.y + col.height + 0.86, rf.z, col.width - 0.2, 0.08, 0.08, rot);
          const rb = localPoint(col, 0, -hd);
          addBoxTo('furniture', '#6d5a42', rb.x, col.y + col.height + 0.86, rb.z, col.width - 0.2, 0.08, 0.08, rot);
          const rl = localPoint(col, -hw, 0);
          addBoxTo('furniture', '#6d5a42', rl.x, col.y + col.height + 0.86, rl.z, 0.08, 0.08, col.depth - 0.2, rot);
          const rr = localPoint(col, hw, 0);
          addBoxTo('furniture', '#6d5a42', rr.x, col.y + col.height + 0.86, rr.z, 0.08, 0.08, col.depth - 0.2, rot);
        }
      } else if (col.kind === 'box' && col.tag === 'crane') {
        if (col.height > 20) {
          const cab = localPoint(col, col.width / 2 - 3.2, 0);
          addBoxTo('painted-metal', '#4a5358', cab.x, col.y - 2.2, cab.z, 2.4, 2.0, 2.0, rot);
          for (const side of [-1, 1]) {
            const tip = localPoint(col, side * (col.width / 2 - 1.5), 0);
            addBoxTo('cable', '#30363a', tip.x, col.y - 5.5, tip.z, 0.12, 5.5, 0.12, rot);
            addBoxTo('painted-metal', '#4a5358', tip.x, col.y - 6.1, tip.z, 0.7, 0.6, 0.7, rot);
          }
          const arm = localPoint(col, -col.width / 2 + 2, 0);
          addBoxTo('painted-metal', '#4a5358', arm.x, col.y + col.height, arm.z, 3.5, 0.8, 2.4, rot);
        }
      } else if (col.kind === 'cylinder' && col.tag === 'pylon') {
        for (const arm of pylonCrossarms(col.height)) {
          addBoxTo('painted-metal', '#6f7a7f', col.x, col.y + arm.y, col.z, arm.span, 0.16, 0.16);
        }
        for (const [sx, sz] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1]
        ]) {
          addBoxTo(
            'painted-metal',
            '#6f7a7f',
            col.x + sx * col.radius * 0.62,
            col.y,
            col.z + sz * col.radius * 0.62,
            0.12,
            col.height,
            0.12
          );
        }
      } else if (col.kind === 'cylinder' && col.tag === 'lamppost') {
        const g = new THREE.BoxGeometry(col.radius * 2.6, 0.22, col.radius * 2.6);
        g.translate(col.x, col.y + col.height + 0.11, col.z);
        lampGeoms.push(g);
      } else if (col.kind === 'box' && col.tag === 'crate') {
        addBoxTo('crate', undefined, col.x, col.y + col.height, col.z, col.width * 0.95, 0.08, 0.16, rot);
        addBoxTo('crate', undefined, col.x, col.y + col.height, col.z, 0.16, 0.08, col.depth * 0.95, rot);
      } else if (col.kind === 'cylinder' && col.tag === 'barrel') {
        addCylTo('painted-metal', '#6f5a3f', col.x, col.y + col.height, col.z, col.radius * 1.02, 0.08, 10);
        addCylTo('painted-metal', '#6f5a3f', col.x, col.y + col.height * 0.22, col.z, col.radius * 1.035, 0.08, 10);
        addCylTo('painted-metal', '#6f5a3f', col.x, col.y + col.height * 0.72, col.z, col.radius * 1.035, 0.08, 10);
      } else if (col.kind === 'box' && col.tag === 'fence') {
        for (const side of [-1, 1]) {
          const p = localPoint(col, side * (col.width / 2 - 0.1), 0);
          addBoxTo('furniture', '#6d5a42', p.x, col.y, p.z, 0.14, col.height + 0.18, 0.14, rot);
        }
        addBoxTo('furniture', '#6d5a42', col.x, col.y + col.height * 0.55, col.z, col.width, 0.09, 0.07, rot);
      } else if (col.kind === 'box' && col.tag === 'sign') {
        addBoxTo('furniture', '#5c4a34', col.x, col.y, col.z, 0.12, col.height + 0.35, 0.12, rot);
      } else if (col.kind === 'box' && col.tag === 'ruin-wall' && col.height > 4) {
        const offs = ruinRubbleOffsets(col.id);
        offs.forEach(([ox, oz], i) => {
          addCylTo(
            'rock',
            undefined,
            col.x + ox * (col.width * 0.3 + 0.6),
            col.y,
            col.z + oz * (col.depth * 0.3 + 0.6),
            0.35 + i * 0.12,
            0.35 + i * 0.1,
            6
          );
        });
        const hsh = col.id.length + col.id.charCodeAt(0);
        const bx = ((hsh % 5) - 2) * 0.8;
        addBoxTo('ruin-wall', undefined, col.x + bx, col.y + col.height, col.z, 1.1, 0.7, col.depth * 0.85, rot);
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
    const sailMat = this.materials.createStandardMaterial({
      color: new THREE.Color('#e4d7b8'),
      roughness: 0.82,
      metalness: 0.05
    });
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
    const turbineMat = this.materials.surfaceMaterial('painted-metal', '#eef2f4', 1, 1);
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
    const clearOfStructures = (x: number, z: number, pad = 12, anyTag = false): boolean => {
      for (const col of this.map.colliders) {
        if (!anyTag && !structuralTags[col.tag]) continue;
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
      const total = scatterDensity(count, this.mapId);
      for (let i = 0; i < total; i++) {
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
    const addOuterTree = (x: number, z: number, hBase: number) => {
      const h = hBase * treeStyle.scale;
      addCylTo('tree', undefined, x, 0, z, 0.28 + h * 0.03, h * 0.48, 6);
      if (treeStyle.species === 'pine') {
        const r = Math.max(1.15, h * 0.3);
        addConeAt('hedge', treeStyle.crownColor, x, h * 0.26, z, r, h * 0.56, 7);
        addConeAt('hedge', treeStyle.crownColor, x, h * 0.56, z, r * 0.72, h * 0.48, 7);
        addConeAt('hedge', treeStyle.crownColor, x, h * 0.8, z, r * 0.44, h * 0.4, 7);
      } else if (treeStyle.species === 'scrub') {
        const r = Math.max(0.9, h * 0.34);
        addCrownAt(x, h * 0.5, z, r, 0.52);
        addCrownAt(x - r * 0.6, h * 0.42, z + r * 0.28, r * 0.55, 0.45);
        addCrownAt(x + r * 0.55, h * 0.44, z - r * 0.26, r * 0.5, 0.45);
      } else {
        addCrownAt(x, h * 0.74, z, h * 0.35, 1.02);
        addCrownAt(x - h * 0.18, h * 0.58, z + h * 0.1, h * 0.25, 0.95);
        addCrownAt(x + h * 0.2, h * 0.62, z - h * 0.12, h * 0.23, 0.95);
      }
    };

    const raceSegments: [number, number, number, number][] = [];
    for (const track of BUILTIN_TRACKS) {
      if (track.mapId !== this.mapId) continue;
      const gates = track.route
        .map((id) => track.objects.find((o) => o.id === id))
        .filter((g): g is GateObject => g !== undefined);
      for (let i = 0; i < gates.length; i++) {
        const a = i === 0 ? track.start : gates[i - 1];
        const b = gates[i];
        raceSegments.push([a.x, a.z, b.x, b.z]);
      }
      if (gates.length > 1) {
        const first = gates[0];
        const last = gates[gates.length - 1];
        raceSegments.push([last.x, last.z, first.x, first.z]);
      }
    }
    const clearOfRace = (x: number, z: number, pad: number): boolean => {
      for (const [ax, az, ex, ez] of raceSegments) {
        if (distancePointSegment(x, z, ax, az, ex, ez) < pad) return false;
      }
      return true;
    };
    const planeLayout = this.map.planeOnly ? PLANE_LAYOUTS[this.mapId as PlaneMapId] : null;
    const clearOfAirfield = (x: number, z: number, pad: number): boolean => {
      if (!planeLayout) return true;
      const af = planeLayout.airfield;
      const dx = x - af.x;
      const dz = z - af.z;
      const halfW = af.width / 2;
      const halfL = af.length / 2;
      if (Math.abs(dx) <= halfW + pad && Math.abs(dz) <= halfL + pad) return false;
      if (
        dx >= halfW - pad &&
        dx <= halfW + 340 + pad &&
        Math.abs(dz) <= af.length * 0.28 + pad
      ) {
        return false;
      }
      if (dx <= -halfW + pad && dx >= -halfW - 210 - pad && Math.abs(dz) <= halfL + pad) {
        return false;
      }
      return true;
    };
    const clearOfPaths = (x: number, z: number, pad: number): boolean => {
      for (const path of mapRender.paths ?? []) {
        const dx = x - path.x;
        const dz = z - path.z;
        const a = (-path.yaw * Math.PI) / 180;
        const lx = dx * Math.cos(a) - dz * Math.sin(a);
        const lz = dx * Math.sin(a) + dz * Math.cos(a);
        if (Math.abs(lx) < path.width / 2 + pad && Math.abs(lz) < path.depth / 2 + pad) {
          return false;
        }
      }
      return true;
    };
    const apron = this.map.apron;
    const canPlaceDecor = (
      x: number,
      z: number,
      pad = 4,
      maxSlope = 0.55,
      clearancePad = pad + 3
    ): boolean => {
      if (Math.abs(x) > bx * 0.93 || Math.abs(z) > bz * 0.93) return false;
      if (
        apron &&
        x > apron.minX - 6 &&
        x < apron.maxX + 6 &&
        z > apron.minZ - 6 &&
        z < apron.maxZ + 6
      ) {
        return false;
      }
      if (!clearOfAirfield(x, z, pad + 4)) return false;
      if (!clearOfRace(x, z, clearancePad)) return false;
      if (!clearOfPaths(x, z, pad + 1)) return false;
      if (!clearOfStructures(x, z, pad, true)) return false;
      if (terrain) {
        if (terrain.waterAt(x, z) !== null) return false;
        if (terrain.slopeRadAt(x, z) > maxSlope) return false;
      }
      return true;
    };
    const canPlaceField = (
      x: number,
      z: number,
      w: number,
      d: number,
      yawDeg: number,
      maxSlope = 0.12
    ): boolean => {
      if (!canPlaceDecor(x, z, Math.hypot(w / 2, d / 2) + 2, maxSlope)) return false;
      const col = { x, z, yaw: yawDeg };
      for (const [lx, lz] of [
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [-w / 2, d / 2],
        [w / 2, d / 2],
        [0, 0]
      ] as [number, number][]) {
        const p = localPoint(col, lx, lz);
        if (!canPlaceDecor(p.x, p.z, 2, maxSlope)) return false;
      }
      return true;
    };
    const scatterBand = (
      baseCount: number,
      depthMin: number,
      depthMax: number,
      pad: number,
      cb: (x: number, z: number, i: number) => boolean | void,
      maxSlope = 0.55
    ) => {
      groundDecor = true;
      const total = scatterDensity(baseCount, this.mapId);
      let placed = 0;
      let attempts = 0;
      while (placed < total && attempts < total * 20) {
        attempts++;
        const side = Math.floor(rnd() * 4);
        const along = (rnd() * 2 - 1) * 0.9;
        const depth = depthMin + rnd() * (depthMax - depthMin);
        let x: number;
        let z: number;
        if (side === 0 || side === 1) {
          x = (side === 0 ? -1 : 1) * bx * depth;
          z = along * bz;
        } else {
          x = along * bx;
          z = (side === 2 ? -1 : 1) * bz * depth;
        }
        if (!canPlaceDecor(x, z, pad, maxSlope)) continue;
        if (cb(x, z, placed) === false) continue;
        placed++;
      }
      groundDecor = false;
    };
    const scatterArea = (
      baseCount: number,
      pad: number,
      cb: (x: number, z: number, i: number) => boolean | void,
      maxSlope = 0.55
    ) => {
      groundDecor = true;
      const total = scatterDensity(baseCount, this.mapId);
      let placed = 0;
      let attempts = 0;
      while (placed < total && attempts < total * 28) {
        attempts++;
        const x = (rnd() * 2 - 1) * bx * 0.92;
        const z = (rnd() * 2 - 1) * bz * 0.92;
        if (!canPlaceDecor(x, z, pad, maxSlope)) continue;
        if (cb(x, z, placed) === false) continue;
        placed++;
      }
      groundDecor = false;
    };
    const fillContainerColors = ['#b4532a', '#356f7c', '#c39a2c', '#3e6d88', '#5f7f62'];
    const addCrateStack = (x: number, z: number, seed: number) => {
      const count = 2 + (Math.abs(seed) % 3);
      for (let k = 0; k < count; k++) {
        const ox = (((seed * 7 + k * 13) % 5) - 2) * 0.55;
        const oz = (((seed * 11 + k * 17) % 5) - 2) * 0.55;
        const size = 1.1 + ((Math.abs(seed) + k) % 3) * 0.28;
        addBoxTo('crate', undefined, x + ox, k > 1 ? 0.9 : 0, z + oz, size, size, size, (seed + k) * 0.7);
      }
    };
    const addBarrelCluster = (x: number, z: number, seed: number) => {
      for (let k = 0; k < 4; k++) {
        const a = k * 1.57 + seed * 0.3;
        const r = k === 0 ? 0 : 0.85;
        addCylTo('barrel', undefined, x + Math.cos(a) * r, 0, z + Math.sin(a) * r, 0.38, 1.1, 8);
      }
    };
    const addContainerStack = (x: number, z: number, seed: number) => {
      const yaw = (Math.abs(seed) % 4) * (Math.PI / 2) + 0.08 * ((seed % 3) - 1);
      addBoxTo('container', fillContainerColors[Math.abs(seed) % fillContainerColors.length], x, 0, z, 12, 2.6, 2.8, yaw);
      if (Math.abs(seed) % 3 === 0) {
        addBoxTo(
          'container',
          fillContainerColors[(Math.abs(seed) + 2) % fillContainerColors.length],
          x + 0.25,
          2.6,
          z - 0.15,
          12,
          2.6,
          2.8,
          yaw + 0.05
        );
      }
    };
    const addCarVisual = (x: number, z: number, yaw: number, color: string) => {
      addBoxTo('car', color, x, 0.15, z, 4.2, 1.15, 1.85, yaw);
      addBoxTo('glass', undefined, x, 1.3, z, 2.3, 0.45, 1.55, yaw);
      addBoxTo('car', color, x, 1.75, z, 2.5, 0.12, 1.7, yaw);
    };
    const addLampPost = (x: number, z: number) => {
      addCylTo('lamppost', undefined, x, 0, z, 0.16, 6.2, 6);
      addBoxTo('lamppost', undefined, x, 5.9, z, 0.9, 0.14, 0.14);
      const g = new THREE.BoxGeometry(0.34, 0.14, 0.4);
      g.translate(x + 0.38, groundOffset(x, z) + 6.05, z);
      lampGeoms.push(g);
    };
    const addYardClutter = (x: number, z: number, seed: number) => {
      addBoxTo('furniture', '#8a6b43', x, 0, z, 2.2, 0.28, 1.5, (seed % 6) * 0.3);
      addBoxTo('furniture', '#6f7a7f', x + 1.4, 0, z + 0.4, 1.2, 0.8, 1.2, seed * 0.4);
      if (seed % 2 === 0) addCrateStack(x - 1.5, z + 0.7, seed + 3);
    };
    const addGableBuilding = (
      tag: string,
      x: number,
      z: number,
      w: number,
      d: number,
      h: number,
      yawDeg: number,
      door = true
    ) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const sink = 0.45;
      addBoxTo(tag, undefined, x, -sink, z, w, h, d, rot);
      const rise = Math.min(4.5, Math.max(1.1, Math.min(w, d) * 0.28));
      const roof = gableRoofGeometry(w + 0.9, d + 0.9, rise);
      roof.rotateY(rot);
      roof.translate(x, groundOffset(x, z) + h - sink, z);
      bucketFor('roof-pitched').geoms.push(roof);
      if (h >= 4) {
        const col = { x, z, yaw: yawDeg };
        for (const face of [-1, 1]) {
          const p = localPoint(col, w * 0.22, face * (d / 2 + 0.03));
          addBoxTo('glass', undefined, p.x, 1.15, p.z, 1.05, 1.25, 0.12, rot);
        }
        if (door) {
          const p = localPoint(col, -w * 0.18, d / 2 + 0.04);
          addBoxTo('furniture', '#4a3526', p.x, 0, p.z, 1.15, 2.0, 0.16, rot);
        }
      }
    };
    const addAdobeBuilding = (x: number, z: number, w: number, d: number, h: number, yawDeg: number) => {
      const rot = (-yawDeg * Math.PI) / 180;
      addBoxTo('adobe-house', undefined, x, -0.3, z, w, h, d, rot);
      addBoxTo('adobe-house', undefined, x, h - 0.3, z, w + 0.7, 0.35, d + 0.7, rot);
      addBoxTo('adobe-house', undefined, x, h + 0.05, z, w * 0.4, 0.4, d * 0.4, rot);
      const col = { x, z, yaw: yawDeg };
      for (const face of [-1, 1]) {
        const p = localPoint(col, w * 0.15, face * (d / 2 + 0.03));
        addBoxTo('glass', undefined, p.x, 1.2, p.z, 0.85, 1.1, 0.12, rot);
      }
      const doorPt = localPoint(col, -w * 0.2, d / 2 + 0.04);
      addBoxTo('furniture', '#4a3526', doorPt.x, 0, doorPt.z, 1.15, 2.0, 0.16, rot);
    };
    const addSiloVisual = (x: number, z: number, radius: number, height: number) => {
      addCylTo('silo', undefined, x, 0, z, radius, height, 12);
      addCylTo('silo', undefined, x, height, z, radius * 0.82, radius * 0.45, 12);
    };
    const addFieldPatch = (
      x: number,
      z: number,
      w: number,
      d: number,
      yawDeg: number,
      fieldColor: string,
      rowColor: string
    ) => {
      const rot = (-yawDeg * Math.PI) / 180;
      addBoxTo('crop-field', fieldColor, x, 0.02, z, w, 0.14, d, rot);
      const rows = Math.max(4, Math.floor(w / 3.4));
      for (let k = 0; k < rows; k++) {
        const p = localPoint({ x, z, yaw: yawDeg }, -w / 2 + ((k + 0.5) * w) / rows, 0);
        addBoxTo('crop-row', rowColor, p.x, 0.16, p.z, 0.85, 0.22, d * 0.92, rot);
      }
    };
    const addFenceRunVisual = (x: number, z: number, length: number, yawDeg: number) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const col = { x, z, yaw: yawDeg };
      const posts = Math.max(2, Math.round(length / 4.5));
      for (let k = 0; k <= posts; k++) {
        const p = localPoint(col, -length / 2 + (k * length) / posts, 0);
        addBoxTo('furniture', '#8a7354', p.x, 0, p.z, 0.16, 1.25, 0.16, rot);
      }
      addBoxTo('furniture', '#8a7354', x, 0.55, z, length, 0.1, 0.1, rot);
      addBoxTo('furniture', '#8a7354', x, 0.95, z, length, 0.1, 0.1, rot);
    };
    const addBushCluster = (x: number, z: number, size: number) => {
      const r = Math.max(0.7, size * 0.3);
      if (treeStyle.species === 'pine') {
        addConeAt('hedge', treeStyle.crownColor, x, 0, z, r, r * 1.1, 6);
        addConeAt('hedge', treeStyle.crownColor, x + r * 0.7, 0, z + r * 0.2, r * 0.7, r * 0.8, 6);
        addConeAt('hedge', treeStyle.crownColor, x - r * 0.6, 0, z - r * 0.3, r * 0.65, r * 0.75, 6);
        return;
      }
      addCrownAt(x, r * 0.5, z, r, 0.6);
      addCrownAt(x + r * 0.75, r * 0.4, z + r * 0.2, r * 0.62, 0.55);
      addCrownAt(x - r * 0.6, r * 0.38, z - r * 0.35, r * 0.55, 0.55);
    };
    const addRockCluster = (x: number, z: number, scale: number, seed: number) => {
      addBoxTo('rock', undefined, x, 0, z, 2.2 * scale, 1.4 * scale, 1.8 * scale, seed * 0.7);
      addBoxTo('rock', undefined, x + 1.5 * scale, 0, z + 0.5 * scale, 1.4 * scale, 0.9 * scale, 1.2 * scale, seed * 1.1);
      addCylTo('rock', undefined, x - 1.2 * scale, 0, z + 0.9 * scale, 0.9 * scale, 1.1 * scale, 6);
    };
    const decorCarColors = ['#b84a3c', '#3f6fa3', '#d1b24a', '#5c6a70', '#d7d9d6', '#3f7a58'];
    const decorContainerColors = ['#b4532a', '#356f7c', '#c39a2c', '#3e6d88', '#5f7f62'];
    const addWaterTowerVisual = (x: number, z: number, height = 15) => {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBoxTo('water-tower', '#7d878c', x + sx * 1.7, 0, z + sz * 1.7, 0.34, height, 0.34);
        }
      }
      addBoxTo('water-tower', '#7d878c', x, height * 0.45, z, 3.8, 0.24, 0.24, 0.78);
      addBoxTo('water-tower', '#7d878c', x, height * 0.45, z, 0.24, 0.24, 3.8, 0.78);
      addCylTo('water-tower', '#909a9e', x, height, z, 3.8, 3.5, 12);
      addConeAt('water-tower', '#7d878c', x, height + 3.5, z, 3.5, 1.7, 12);
      addCylTo('painted-metal', '#4a5358', x, height + 5.2, z, 0.28, 1.4, 8);
    };
    const addWatchtowerVisual = (x: number, z: number, height = 9) => {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          addBoxTo('watchtower', '#7c6147', x + sx * 1.2, 0, z + sz * 1.2, 0.26, height, 0.26);
        }
      }
      addBoxTo('watchtower', '#c4b391', x, height, z, 3.8, 0.28, 3.8);
      addBoxTo('watchtower', '#8a6b43', x, height + 0.28, z, 2.8, 2.2, 2.8);
      addConeAt('watchtower', '#5c4a3c', x, height + 2.48, z, 2.35, 1.3, 4);
      addBoxTo('furniture', '#4a3526', x, 0, z + 1.45, 0.9, height, 0.12, 0.85);
    };
    const addCraneVisual = (x: number, z: number, yawDeg: number, height = 26) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const col = { x, z, yaw: yawDeg };
      addBoxTo('crane', '#c48a3a', x, 0, z, 2.4, height, 2.4, rot);
      const cab = localPoint(col, -1.5, 0);
      addBoxTo('painted-metal', '#4a5358', cab.x, height - 2.6, cab.z, 2.4, 2.1, 2.1, rot);
      const jib = localPoint(col, 7, 0);
      addBoxTo('crane', '#c48a3a', jib.x, height - 0.2, jib.z, 22, 0.8, 1.3, rot);
      const counter = localPoint(col, -4.4, 0);
      addBoxTo('painted-metal', '#4a5358', counter.x, height - 0.2, counter.z, 6, 0.9, 1.5, rot);
      const tip = localPoint(col, 15, 0);
      addBoxTo('cable', '#30363a', tip.x, height - 7.5, tip.z, 0.15, 7.2, 0.15, rot);
      addBoxTo('painted-metal', '#4a5358', tip.x, height - 8.3, tip.z, 1.1, 0.8, 0.8, rot);
      for (const side of [-1, 1]) {
        const brace = localPoint(col, side * 2.2, 0);
        addBoxTo('cable', '#30363a', brace.x, height - 4.5, brace.z, 0.12, 4.3, 0.12, rot);
      }
    };
    const addBillboardVisual = (x: number, z: number, yawDeg: number) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const col = { x, z, yaw: yawDeg };
      for (const side of [-1, 1]) {
        const p = localPoint(col, side * 2.1, 0);
        addBoxTo('furniture', '#3d464b', p.x, 0, p.z, 0.24, 3.5, 0.24, rot);
      }
      addBoxTo('sign', '#e8e1ce', x, 3.1, z, 5.8, 2.3, 0.16, rot);
      addBoxTo('sign', '#b84a3c', x, 3.8, z, 4.4, 0.7, 0.18, rot);
    };
    const addPicnicTableVisual = (x: number, z: number, yawDeg: number) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const col = { x, z, yaw: yawDeg };
      addBoxTo('furniture', '#8b6b47', x, 0.74, z, 2.4, 0.12, 1.2, rot);
      for (const side of [-1, 1]) {
        const bench = localPoint(col, 0, side * 0.95);
        addBoxTo('furniture', '#6d5a42', bench.x, 0.38, bench.z, 2.4, 0.1, 0.35, rot);
        for (const end of [-1, 1]) {
          const leg = localPoint(col, end * 0.85, side * 0.48);
          addBoxTo('column', undefined, leg.x, 0, leg.z, 0.14, 0.78, 0.14, rot);
        }
      }
    };
    const addTrailerVisual = (x: number, z: number, yawDeg: number) => {
      const rot = (-yawDeg * Math.PI) / 180;
      const col = { x, z, yaw: yawDeg };
      addBoxTo('container', decorCarColors[4], x, 0.55, z, 6.6, 2.5, 2.4, rot);
      const cab = localPoint(col, 3.8, 0);
      addBoxTo('car', decorCarColors[1], cab.x, 0.35, cab.z, 2.2, 2.0, 2.2, rot);
      for (const side of [-1, 1]) {
        const wheelF = localPoint(col, 1.8, side * 1.15);
        const wheelB = localPoint(col, -1.9, side * 1.15);
        for (const w of [wheelF, wheelB]) {
          addBoxTo('furniture', '#2e3436', w.x, 0, w.z, 1.0, 0.9, 0.34, rot);
        }
      }
    };
    const addFountainVisual = (x: number, z: number, radius = 3.4) => {
      addCylTo('furniture', '#8b8f8a', x, 0, z, radius, 0.65, 12);
      addCylTo('furniture', '#5f9db5', x, 0.55, z, radius * 0.82, 0.18, 12);
      addCylTo('furniture', '#8b8f8a', x, 0.65, z, 0.38, 1.8, 8);
      addCylTo('furniture', '#8b8f8a', x, 2.25, z, 0.85, 0.22, 10);
      addConeAt('furniture', '#bfe4ef', x, 2.45, z, 0.5, 1.1, 8);
    };
    const addHayBalesVisual = (x: number, z: number, seed: number) => {
      for (let k = 0; k < 4; k++) {
        addCylTo(
          'backdrop-hay',
          '#c9ad5e',
          x + ((k % 2) - 0.5) * 2.2,
          k > 1 ? 1.35 : 0,
          z + (Math.floor(k / 2) - 0.5) * 1.8,
          1.15,
          1.35,
          10
        );
      }
      if (seed % 3 === 0) addFenceRunVisual(x, z + 2.8, 6, 0);
    };
    const addTurbineVisual = (x: number, z: number, height = 32) => {
      addCylTo('wind-turbine', '#eef2f4', x, 0, z, 0.8, height, 10);
      addBoxTo('wind-turbine', '#d7dde0', x, height - 0.35, z, 2.1, 1.5, 1.8);
      const blade = (angle: number) => {
        const g = new THREE.BoxGeometry(0.65, 10, 0.35);
        g.translate(0, 5.2, 0);
        g.rotateZ(angle);
        g.translate(x, height + 0.3 + groundOffset(x, z), z + 1.3);
        bucketFor('wind-turbine', '#eef2f4').geoms.push(g);
      };
      for (let k = 0; k < 3; k++) blade((k * Math.PI * 2) / 3 + 0.4);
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
          const treeCount = Math.ceil(forest.count * 2.6);
          for (let i = 0; i < treeCount; i++) {
            const angle = rnd() * Math.PI * 2;
            const radial = Math.sqrt(rnd()) * forest.radius;
            const x = forest.x + Math.cos(angle) * radial;
            const z = forest.z + Math.sin(angle) * radial;
            if (!canPlaceDecor(x, z, 3, 0.65)) continue;
            const h = forest.minHeight + rnd() * (forest.maxHeight - forest.minHeight);
            addOuterTree(x, z, h);
          }
        }
        for (let i = 0; i < 220; i++) {
          const x = (rnd() * 2 - 1) * bx * 0.86;
          const z = (rnd() * 2 - 1) * bz * 0.86;
          if (Math.abs(x) < 260 && Math.abs(z) < 980) continue;
          if (!canPlaceDecor(x, z, 3, 0.65)) continue;
          addOuterTree(x, z, 10 + rnd() * 15);
        }
        if (decor === 'riverlands') {
          for (let i = 0; i < 180; i++) {
            const x = (rnd() * 2 - 1) * bx * 0.82;
            const z = (rnd() * 2 - 1) * bz * 0.82;
            if (Math.abs(x) < 280 && Math.abs(z) < 1000) continue;
            if (!canPlaceDecor(x, z, 2, 0.45)) continue;
            addBoxTo('backdrop-hay', '#c9ad5e', x, 0, z, 5 + rnd() * 4, 4 + rnd() * 3, 5 + rnd() * 4, rnd() * 3);
          }
        }
        groundDecor = false;
      } else if (decor === 'granite-ridge') {
        groundDecor = true;
        const graniteTerrain = this.map.terrain ?? null;
        let placedTrees = 0;
        let tries = 0;
        while (placedTrees < 460 && tries < 5200) {
          tries++;
          const x = (rnd() * 2 - 1) * bx * 0.86;
          const z = (rnd() * 2 - 1) * bz * 0.86;
          if (Math.abs(x) < 150 && Math.abs(z - 3600) < 920) continue;
          const surface = graniteTerrain ? graniteTerrain.surfaceAt(x, z) : 'grass';
          if (surface !== 'forest' && surface !== 'grass') continue;
          if (graniteTerrain && graniteTerrain.heightAt(x, z) >= 900) continue;
          if (graniteTerrain && graniteTerrain.waterAt(x, z) !== null) continue;
          if (!clearOfStructures(x, z, 14)) continue;
          addOuterTree(x, z, 18 + rnd() * 16);
          placedTrees++;
        }
        let placedRocks = 0;
        tries = 0;
        while (placedRocks < 90 && tries < 5400 && graniteTerrain) {
          tries++;
          const x = (rnd() * 2 - 1) * bx * 0.9;
          const z = (rnd() * 2 - 1) * bz * 0.9;
          if (graniteTerrain.heightAt(x, z) < 900) continue;
          if (!clearOfStructures(x, z, 18)) continue;
          addConeTo('rock', undefined, x, z, 6 + rnd() * 10, 8 + rnd() * 14, 7);
          placedRocks++;
        }
        let placedSnow = 0;
        tries = 0;
        while (placedSnow < 8 && tries < 7000 && graniteTerrain) {
          tries++;
          const x = (rnd() * 2 - 1) * bx * 0.6;
          const z = (rnd() * 2 - 1) * bz * 0.6;
          const h = graniteTerrain.heightAt(x, z);
          if (h < 950) continue;
          if (graniteTerrain.slopeRadAt(x, z) > 0.7) continue;
          if (!clearOfStructures(x, z, 35)) continue;
          addCylTo('snow-patch', '#eef5f8', x, 0.04, z, 28 + rnd() * 32, 0.12, 16);
          placedSnow++;
        }
        for (const path of this.map.render.paths ?? []) {
          const yawRad = (path.yaw * Math.PI) / 180;
          const lx = path.width / 2 + 1.6;
          const lz = -path.depth / 2;
          const px = path.x + lx * Math.cos(yawRad) + lz * Math.sin(yawRad);
          const pz = path.z - lx * Math.sin(yawRad) + lz * Math.cos(yawRad);
          addBoxTo('furniture', '#6d5a42', px, 0, pz, 0.16, 2.4, 0.16);
          addBoxTo('sign', '#e8e1ce', px, 2.0, pz, 1.5, 1.0, 0.12, yawRad);
        }
        addBoxTo('sign', '#e46f2c', 120.7, 7.1, 3600, 1.3, 0.3, 0.1, 0.35);
        addBoxTo('sign', '#f2f4ef', 120.7, 6.78, 3600, 0.95, 0.26, 0.1, 0.35);
        groundDecor = false;
      } else if (decor === 'canyon-coast') {
        groundDecor = true;
        for (let i = 0; i < 180; i++) {
          const x = (rnd() * 2 - 1) * bx * 0.86;
          const z = (rnd() * 2 - 1) * bz * 0.86;
          if (Math.abs(x) < 360 && Math.abs(z) < 920) continue;
          if (!canPlaceDecor(x, z, 5, 0.9)) continue;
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
      const total = scatterDensity(count, this.mapId);
      for (let i = 0; i < total; i++) {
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

    // Dense mid-field dressing fills the space between the inner yard and outer ring
    // while keeping race lines, paths, water and existing colliders clear.
    const cropFields: [string, string][] = [
      ['#7f9a4d', '#6e8c43'],
      ['#c4ae62', '#d8c377']
    ];
    if (!this.map.render.indoor && !this.map.planeOnly) {
      if (decor === 'industrial' || decor === 'warehouse' || decor === 'harbor') {
        scatterBand(96, 0.26, 0.74, 5, (x, z, i) => {
          const k = i % 7;
          if (k === 0 || k === 1) addContainerStack(x, z, i + 1);
          else if (k === 2) addCrateStack(x, z, i);
          else if (k === 3) addBarrelCluster(x, z, i);
          else if (k === 4) addYardClutter(x, z, i);
          else if (k === 5) addCarVisual(x, z, (i * 0.73) % Math.PI, carColors[i % carColors.length]);
          else addLampPost(x, z);
        });
        scatterBand(28, 0.32, 0.86, 4, (x, z) => addOuterTree(x, z, 4 + rnd() * 4));
        scatterBand(18, 0.32, 0.86, 4, (x, z, i) => addRockCluster(x, z, 1 + rnd() * 1.2, i));
      } else if (decor === 'city' || decor === 'parking') {
        scatterBand(72, 0.25, 0.7, 9, (x, z, i) => {
          const k = i % 6;
          if (k === 0) {
            const w = 10 + rnd() * 10;
            const d = 10 + rnd() * 10;
            const h = 12 + rnd() * 28;
            addBoxTo('city-building', undefined, x, 0, z, w, h, d, rnd() * 0.6);
            addBoxTo('column', undefined, x, h, z, w * 0.32, 1.0, d * 0.3);
          } else if (k === 1) addCarVisual(x, z, rnd() * 6.28, carColors[i % carColors.length]);
          else if (k === 2) addOuterTree(x, z, 6 + rnd() * 5);
          else if (k === 3) {
            addBoxTo('hedge', undefined, x, 0, z, 3 + rnd() * 3, 0.9, 1.1, rnd() * 1.6);
            addBoxTo('column', undefined, x, 0, z, 1.2, 0.45, 1.2);
          } else if (k === 4) addLampPost(x, z);
          else addBoxTo('sign', undefined, x, 0, z, 2.4, 1.6, 0.18, rnd() * 3);
        });
        scatterBand(28, 0.32, 0.86, 4, (x, z) => addOuterTree(x, z, 5 + rnd() * 5));
      } else if (decor === 'park') {
        scatterBand(112, 0.2, 0.85, 5, (x, z, i) => {
          const k = i % 8;
          if (k < 5) addOuterTree(x, z, 7 + rnd() * 7);
          else if (k === 5) addBushCluster(x, z, 3 + rnd() * 2);
          else if (k === 6) addRockCluster(x, z, 0.8 + rnd() * 1.1, i);
          else addLampPost(x, z);
        });
        scatterBand(28, 0.24, 0.82, 3, (x, z, i) => {
          if (i % 2 === 0) {
            addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.7, i * 0.4);
            addBoxTo('column', undefined, x - 0.8, 0, z, 0.18, 0.45, 0.5);
            addBoxTo('column', undefined, x + 0.8, 0, z, 0.18, 0.45, 0.5);
          } else {
            addBoxTo('furniture', '#8b6b47', x, 0.74, z, 2.4, 0.1, 1.2);
            for (const sx of [-1, 1]) addBoxTo('column', undefined, x + sx * 0.85, 0, z, 0.12, 0.74, 0.8);
          }
        });
        if (mapRender.water?.kind === 'pond' && terrain) {
          const { x, z } = mapRender.water;
          const y = (terrain.waterAt(x, z) ?? 0) + 0.05;
          for (const [ox, oz, boatYaw] of [
            [-4, 2, 0.5],
            [5, -3, -0.8]
          ] as [number, number, number][]) {
            addBoxTo('furniture', '#7a5a38', x + ox, y, z + oz, 3.4, 0.35, 1.2, boatYaw);
            addBoxTo('furniture', '#6b4f33', x + ox, y + 0.3, z + oz, 1.1, 0.22, 1.0, boatYaw);
          }
        }
      } else if (decor === 'ruins') {
        scatterBand(88, 0.24, 0.84, 6, (x, z, i) => {
          const k = i % 6;
          if (k === 0) addBoxTo('ruin-wall', undefined, x, 0, z, 5 + rnd() * 7, 1.6 + rnd() * 4, 1.4, rnd() * 3);
          else if (k === 1) addCylTo('column', undefined, x, 0, z, 0.55, 2 + rnd() * 4.5, 8);
          else if (k === 2) addRockCluster(x, z, 1 + rnd() * 1.6, i);
          else if (k === 3) addOuterTree(x, z, 4 + rnd() * 5);
          else if (k === 4) {
            addBoxTo('ruin-wall', undefined, x, 0, z, 0.6, 3 + rnd() * 3, 0.6, 0);
            addBoxTo('ruin-wall', undefined, x + 4, 0, z, 0.6, 3 + rnd() * 3, 0.6, 0);
            addBoxTo('ruin-wall', undefined, x + 2, 3.2 + rnd(), z, 5.2, 0.7, 0.8, 0);
          } else addBushCluster(x, z, 3 + rnd() * 2);
        });
      } else if (decor === 'airfield') {
        scatterBand(82, 0.26, 0.85, 8, (x, z, i) => {
          const k = i % 7;
          if (k < 2) {
            addGableBuilding(
              rnd() > 0.45 ? 'chalet' : 'barn',
              x,
              z,
              8 + rnd() * 4,
              6 + rnd() * 3,
              5 + rnd() * 3,
              rnd() * 360
            );
          } else if (k < 4) addOuterTree(x, z, 5 + rnd() * 5);
          else if (k === 4) addSiloVisual(x, z, 1.8 + rnd() * 0.8, 8 + rnd() * 3);
          else if (k === 5) {
            for (let b = 0; b < 3; b++) {
              addCylTo('backdrop-hay', '#c9ad5e', x + b * 2.6, 0, z + (b % 2) * 1.6, 1.15, 1.35, 10);
            }
            addFenceRunVisual(x, z + 4.5, 8, 0);
          } else addRockCluster(x, z, 1 + rnd() * 1.4, i);
        }, 0.25);
        scatterBand(18, 0.28, 0.85, 18, (x, z, i) => {
          const w = 18 + rnd() * 10;
          const d = 12 + rnd() * 8;
          const yaw = rnd() * 180;
          if (!canPlaceField(x, z, w, d, yaw, 0.14)) return false;
          addFieldPatch(x, z, w, d, yaw, cropFields[i % 2][0], cropFields[i % 2][1]);
        }, 0.14);
      } else if (decor === 'desert') {
        scatterBand(92, 0.26, 0.85, 8, (x, z, i) => {
          const k = i % 7;
          if (k === 0) addBoxTo('rock', undefined, x, 0, z, 14 + rnd() * 22, 8 + rnd() * 20, 12 + rnd() * 18, rnd() * 3);
          else if (k === 1) addCylTo('rock', undefined, x, 0, z, 4 + rnd() * 7, 8 + rnd() * 16, 8);
          else if (k === 2) {
            const h = 5 + rnd() * 5;
            addCylTo('backdrop-cactus', '#5d7a4a', x, 0, z, 0.6, h, 8);
            addCylTo('backdrop-cactus', '#5d7a4a', x + 1.1, h * 0.35, z, 0.38, h * 0.4, 6);
            addCylTo('backdrop-cactus', '#5d7a4a', x - 1.0, h * 0.45, z, 0.34, h * 0.32, 6);
          } else if (k === 3) addAdobeBuilding(x, z, 8 + rnd() * 4, 7 + rnd() * 3, 4 + rnd() * 2, rnd() * 360);
          else if (k === 4) addRockCluster(x, z, 1.2 + rnd() * 2, i);
          else if (k === 5) addOuterTree(x, z, 4 + rnd() * 3);
          else addFenceRunVisual(x, z, 7, rnd() * 180);
        });
      } else if (decor === 'village') {
        scatterBand(90, 0.25, 0.85, 8, (x, z, i) => {
          const k = i % 7;
          if (k === 0 || k === 1) {
            addGableBuilding(
              rnd() > 0.28 ? 'village-house' : 'barn',
              x,
              z,
              8 + rnd() * 4,
              6 + rnd() * 3,
              4.5 + rnd() * 2.5,
              rnd() * 360
            );
          } else if (k === 2) addOuterTree(x, z, 5 + rnd() * 6);
          else if (k === 3) addBushCluster(x, z, 3 + rnd() * 2);
          else if (k === 4) addCarVisual(x, z, (i * 0.7) % Math.PI, carColors[i % carColors.length]);
          else if (k === 5) addFenceRunVisual(x, z, 8, rnd() * 180);
          else {
            for (let b = 0; b < 3; b++) {
              addCylTo('backdrop-hay', '#c9ad5e', x + b * 2.6, 0, z + (b % 2) * 1.6, 1.15, 1.35, 10);
            }
          }
        }, 0.3);
        scatterBand(48, 0.28, 0.86, 4, (x, z) => addOuterTree(x, z, 5 + rnd() * 4));
        scatterBand(16, 0.28, 0.85, 18, (x, z, i) => {
          const w = 18 + rnd() * 10;
          const d = 12 + rnd() * 8;
          const yaw = rnd() * 180;
          if (!canPlaceField(x, z, w, d, yaw, 0.14)) return false;
          addFieldPatch(x, z, w, d, yaw, cropFields[i % 2][0], cropFields[i % 2][1]);
        }, 0.14);
      } else {
        scatterBand(40, 0.25, 0.85, 4, (x, z) => addOuterTree(x, z, 5 + rnd() * 5));
      }
    }

    // Interior pockets and landmark clusters fill the gaps between race corridors.
    if (!this.map.render.indoor && !this.map.planeOnly) {
      if (decor === 'industrial' || decor === 'warehouse' || decor === 'harbor') {
        scatterArea(100, 3, (x, z, i) => {
          const k = i % 9;
          if (k === 0) {
            if (!canPlaceDecor(x, z, 7, 0.55)) return false;
            addContainerStack(x, z, i + 1);
          } else if (k === 1) {
            addCrateStack(x, z, i + 3);
          } else if (k === 2) {
            addBarrelCluster(x, z, i);
          } else if (k === 3) {
            addYardClutter(x, z, i);
          } else if (k === 4) {
            if (!canPlaceDecor(x, z, 5, 0.55)) return false;
            addTrailerVisual(x, z, rnd() * 6.28);
          } else if (k === 5) {
            addCarVisual(x, z, rnd() * 6.28, decorCarColors[i % decorCarColors.length]);
          } else if (k === 6) {
            addLampPost(x, z);
          } else if (k === 7) {
            if (!canPlaceDecor(x, z, 6, 0.55)) return false;
            const length = 6 + rnd() * 6;
            for (let p = 0; p < 3; p++) {
              addCylTo('pipe-rack', '#5b666b', x, 0.5 + p * 1.15, z, 0.28, length, 8);
            }
            for (const side of [-1, 1]) {
              addBoxTo('pipe-support', '#4a5358', x + side * 2.6, 0, z, 0.3, 3.0, 0.3);
            }
          } else {
            addBoxTo(
              'container',
              decorContainerColors[i % decorContainerColors.length],
              x,
              0.5,
              z,
              3.2 + rnd() * 2.4,
              2.1,
              1.8 + rnd() * 1.2,
              i * 0.7
            );
          }
        });
        scatterArea(14, 15, (x, z, i) => {
          if (i % 3 === 0) addCraneVisual(x, z, rnd() * 360, 22 + rnd() * 10);
          else if (i % 3 === 1) addWaterTowerVisual(x, z, 12 + rnd() * 8);
          else addWatchtowerVisual(x, z, 8 + rnd() * 4);
        });
      } else if (decor === 'city' || decor === 'parking') {
        scatterArea(96, 3, (x, z, i) => {
          const k = i % 8;
          if (k === 0) addCarVisual(x, z, rnd() * 6.28, decorCarColors[i % decorCarColors.length]);
          else if (k === 1) addOuterTree(x, z, 5 + rnd() * 5);
          else if (k === 2) {
            addBoxTo('hedge', undefined, x, 0, z, 3 + rnd() * 3, 0.85, 1.1, rnd() * 1.6);
            addBoxTo('column', undefined, x, 0, z, 2.2, 0.05, 0.9);
          } else if (k === 3) addLampPost(x, z);
          else if (k === 4) {
            addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.8, rnd() * 3);
            addBoxTo('column', undefined, x - 0.8, 0, z, 0.16, 0.45, 0.5);
            addBoxTo('column', undefined, x + 0.8, 0, z, 0.16, 0.45, 0.5);
          } else if (k === 5) {
            if (!canPlaceDecor(x, z, 8, 0.55)) return false;
            addBillboardVisual(x, z, rnd() * 180);
          } else if (k === 6) {
            addBoxTo('furniture', '#8b6b47', x, 0, z, 2.4, 2.2, 2.2, rnd() * 3);
            addBoxTo('glass', undefined, x, 1.4, z, 2.0, 0.9, 2.0);
          } else {
            addBoxTo('city-building', undefined, x, 0, z, 4 + rnd() * 4, 4 + rnd() * 5, 4 + rnd() * 4, rnd());
          }
        });
        scatterArea(30, 14, (x, z, i) => {
          if (i % 5 === 0) {
            addBillboardVisual(x, z, rnd() * 180);
          } else if (i % 5 === 1) {
            addWaterTowerVisual(x, z, 10 + rnd() * 5);
          } else {
            const w = 9 + rnd() * 6;
            const d = 9 + rnd() * 5;
            const h = 10 + rnd() * 30;
            addBoxTo('city-building', undefined, x, 0, z, w, h, d, rnd() * 0.8);
            addBoxTo('column', undefined, x, h, z, 1.1, 2 + rnd() * 4, 1.1);
            addBoxTo('column', undefined, x + w * 0.16, h, z - d * 0.12, w * 0.28, 0.9, d * 0.25);
          }
        });
      } else if (decor === 'park') {
        scatterArea(130, 3, (x, z, i) => {
          const k = i % 10;
          if (k < 4) addOuterTree(x, z, 5 + rnd() * 6);
          else if (k < 6) addBushCluster(x, z, 2.4 + rnd() * 2);
          else if (k === 6) addRockCluster(x, z, 0.9 + rnd() * 1.2, i);
          else if (k === 7) {
            addBoxTo('furniture', '#6d5a42', x, 0, z, 2.2, 0.45, 0.7, rnd() * 3);
            addBoxTo('column', undefined, x - 0.8, 0, z, 0.16, 0.45, 0.5);
            addBoxTo('column', undefined, x + 0.8, 0, z, 0.16, 0.45, 0.5);
          } else if (k === 8) addPicnicTableVisual(x, z, rnd() * 180);
          else addLampPost(x, z);
        });
        scatterArea(5, 8, (x, z, i) => {
          if (i === 0) addFountainVisual(x, z, 3.2 + rnd() * 0.8);
          else addWatchtowerVisual(x, z, 7 + rnd() * 2);
        });
      } else if (decor === 'ruins') {
        scatterArea(108, 3, (x, z, i) => {
          const k = i % 8;
          if (k === 0) {
            if (!canPlaceDecor(x, z, 7, 0.55)) return false;
            addBoxTo('ruin-wall', undefined, x, 0, z, 5 + rnd() * 6, 1.8 + rnd() * 4, 1.4, rnd() * 3);
          } else if (k === 1) addCylTo('column', undefined, x, 0, z, 0.55 + rnd() * 0.3, 2 + rnd() * 4.5, 8);
          else if (k === 2) addRockCluster(x, z, 1 + rnd() * 1.8, i);
          else if (k === 3) addOuterTree(x, z, 4 + rnd() * 5);
          else if (k === 4) addBushCluster(x, z, 2.4 + rnd() * 2);
          else if (k === 5) addPicnicTableVisual(x, z, rnd() * 180);
          else if (k === 6) {
            addBoxTo('ruin-wall', undefined, x, 0, z, 0.7, 3 + rnd() * 3, 0.7);
            addBoxTo('ruin-wall', undefined, x + 4, 0, z, 0.7, 3 + rnd() * 3, 0.7);
            addBoxTo('ruin-wall', undefined, x + 2, 3 + rnd(), z, 5.2, 0.7, 0.8);
          } else addLampPost(x, z);
        });
        scatterArea(14, 11, (x, z, i) => {
          const rot = rnd() * 3;
          addBoxTo('ruin-wall', undefined, x, 0, z, 0.8, 4 + rnd() * 3, 0.8, rot);
          addBoxTo('ruin-wall', undefined, x + Math.cos(rot) * 5, 0, z + Math.sin(rot) * 5, 0.8, 4 + rnd() * 3, 0.8, rot);
          addBoxTo('ruin-wall', undefined, x + Math.cos(rot) * 2.5, 4.2 + (i % 3), z + Math.sin(rot) * 2.5, 6.2, 0.75, 0.8, rot);
        });
      } else if (decor === 'airfield') {
        scatterArea(104, 4, (x, z, i) => {
          const k = i % 9;
          if (k < 2) addOuterTree(x, z, 5 + rnd() * 6);
          else if (k === 2) addHayBalesVisual(x, z, i);
          else if (k === 3) {
            if (!canPlaceDecor(x, z, 5, 0.55)) return false;
            addFenceRunVisual(x, z, 6 + rnd() * 4, rnd() * 180);
          } else if (k === 4) addRockCluster(x, z, 1 + rnd() * 1.3, i);
          else if (k === 5) addBushCluster(x, z, 2.4 + rnd() * 2);
          else if (k === 6) addCarVisual(x, z, rnd() * 6.28, decorCarColors[i % decorCarColors.length]);
          else if (k === 7) addPicnicTableVisual(x, z, rnd() * 180);
          else addLampPost(x, z);
        });
        scatterArea(22, 14, (x, z, i) => {
          const rot = rnd() * 180;
          if (i % 4 === 0) {
            addGableBuilding('barn', x, z, 9 + rnd() * 4, 7 + rnd() * 3, 5 + rnd() * 2, rot);
          } else if (i % 4 === 1) {
            addGableBuilding('village-house', x, z, 8 + rnd() * 3, 6 + rnd() * 2.5, 4.5 + rnd() * 2, rot);
          } else if (i % 4 === 2) {
            addSiloVisual(x, z, 1.8 + rnd() * 0.7, 8 + rnd() * 3);
          } else if (i % 3 === 0) addWatchtowerVisual(x, z, 8 + rnd() * 3);
          else addWaterTowerVisual(x, z, 10 + rnd() * 6);
        });
        scatterArea(18, 18, (x, z, i) => {
          const w = 18 + rnd() * 10;
          const d = 12 + rnd() * 8;
          const yaw = rnd() * 180;
          if (!canPlaceField(x, z, w, d, yaw, 0.16)) return false;
          addFieldPatch(x, z, w, d, yaw, cropFields[i % 2][0], cropFields[i % 2][1]);
        }, 0.16);
      } else if (decor === 'desert') {
        scatterArea(116, 3, (x, z, i) => {
          const k = i % 9;
          if (k < 3) {
            const h = 4 + rnd() * 5;
            addCylTo('backdrop-cactus', '#5d7a4a', x, 0, z, 0.55, h, 8);
            addCylTo('backdrop-cactus', '#5d7a4a', x + 1.0, h * 0.35, z, 0.35, h * 0.38, 6);
            addCylTo('backdrop-cactus', '#5d7a4a', x - 0.9, h * 0.45, z, 0.32, h * 0.32, 6);
          } else if (k < 5) addRockCluster(x, z, 1.2 + rnd() * 2.2, i);
          else if (k === 5) addOuterTree(x, z, 4 + rnd() * 3);
          else if (k === 6) {
            if (!canPlaceDecor(x, z, 5, 0.55)) return false;
            addFenceRunVisual(x, z, 6 + rnd() * 4, rnd() * 180);
          } else if (k === 7) addPicnicTableVisual(x, z, rnd() * 180);
          else addBoxTo('furniture', '#a9744e', x, 0, z, 2 + rnd() * 2, 1.2, 2 + rnd() * 2, rnd() * 3);
        });
        scatterArea(20, 14, (x, z, i) => {
          if (i % 4 === 0) addAdobeBuilding(x, z, 8 + rnd() * 4, 7 + rnd() * 3, 4 + rnd() * 2, rnd() * 360);
          else if (i % 4 === 1) addWatchtowerVisual(x, z, 8 + rnd() * 4);
          else if (i % 4 === 2) addWaterTowerVisual(x, z, 9 + rnd() * 4);
          else addBillboardVisual(x, z, rnd() * 180);
        });
      } else if (decor === 'village') {
        scatterArea(104, 4, (x, z, i) => {
          const k = i % 9;
          if (k < 3) addOuterTree(x, z, 5 + rnd() * 5);
          else if (k === 3) addBushCluster(x, z, 2.4 + rnd() * 2);
          else if (k === 4) addCarVisual(x, z, rnd() * 6.28, decorCarColors[i % decorCarColors.length]);
          else if (k === 5) {
            if (!canPlaceDecor(x, z, 5, 0.55)) return false;
            addFenceRunVisual(x, z, 6 + rnd() * 4, rnd() * 180);
          } else if (k === 6) addHayBalesVisual(x, z, i);
          else if (k === 7) addPicnicTableVisual(x, z, rnd() * 180);
          else addLampPost(x, z);
        });
        scatterArea(28, 14, (x, z, i) => {
          const rot = rnd() * 180;
          if (i % 5 === 0) addGableBuilding('barn', x, z, 10 + rnd() * 4, 7 + rnd() * 3, 5 + rnd() * 2, rot);
          else if (i % 5 === 1 || i % 5 === 2) {
            addGableBuilding('village-house', x, z, 8 + rnd() * 3, 6 + rnd() * 2.5, 4.5 + rnd() * 2, rot);
          } else if (i % 5 === 3) addSiloVisual(x, z, 1.8 + rnd() * 0.7, 8 + rnd() * 3);
          else if (i % 2 === 0) addWatchtowerVisual(x, z, 8 + rnd() * 3);
          else addWaterTowerVisual(x, z, 10 + rnd() * 6);
        });
        scatterArea(22, 18, (x, z, i) => {
          const w = 18 + rnd() * 10;
          const d = 12 + rnd() * 8;
          const yaw = rnd() * 180;
          if (!canPlaceField(x, z, w, d, yaw, 0.16)) return false;
          addFieldPatch(x, z, w, d, yaw, cropFields[i % 2][0], cropFields[i % 2][1]);
        }, 0.16);
      }
    }

    // Plane maps: fill the whole landscape with forests, rocks, fields and farmsteads.
    if (this.map.planeOnly && planeLayout && !this.map.render.indoor) {
      const isCanyon = decor === 'canyon-coast';
      const isRiver = decor === 'riverlands';
      const isGranite = decor === 'granite-ridge';
      const treeSurfaceOk = (x: number, z: number): boolean => {
        if (!terrain) return true;
        const surface = terrain.surfaceAt(x, z);
        if (isCanyon) return surface === 'sand' || surface === 'canyon';
        if (isGranite) return (surface === 'forest' || surface === 'grass') && terrain.heightAt(x, z) < 900;
        return surface === 'forest' || surface === 'grass' || surface === 'farm';
      };
      scatterArea(isCanyon ? 160 : 300, 3, (x, z) => {
        if (!treeSurfaceOk(x, z)) return false;
        if (isCanyon) addOuterTree(x, z, 3 + rnd() * 4);
        else addOuterTree(x, z, 9 + rnd() * 12);
      }, 0.55);
      scatterArea(isCanyon ? 120 : 110, 4, (x, z, i) => {
        if (isCanyon) {
          const scale = 1.6 + rnd() * 3.4;
          if (i % 3 === 0) {
            addBoxTo('rock', undefined, x, 0, z, 5 * scale, 3.6 * scale, 4.2 * scale, rnd() * 3);
          } else if (i % 3 === 1) {
            addCylTo('rock', undefined, x, 0, z, 2.2 * scale, 3.4 * scale, 8);
          } else {
            addConeTo('rock', undefined, x, z, 2.8 * scale, 3.8 * scale, 7);
          }
        } else {
          addRockCluster(x, z, 1 + rnd() * 2.4, i);
        }
      }, 0.85);
      scatterArea(isCanyon ? 100 : 85, 3, (x, z) => {
        if (isCanyon) {
          if (rnd() < 0.55) {
            const h = 4 + rnd() * 6;
            addCylTo('backdrop-cactus', '#5d7a4a', x, 0, z, 0.55, h, 8);
            addCylTo('backdrop-cactus', '#5d7a4a', x + 1.0, h * 0.35, z, 0.34, h * 0.38, 6);
            addCylTo('backdrop-cactus', '#5d7a4a', x - 0.9, h * 0.45, z, 0.3, h * 0.3, 6);
          } else {
            addOuterTree(x, z, 2.5 + rnd() * 3);
          }
        } else {
          addBushCluster(x, z, 2 + rnd() * 2.2);
        }
      }, 0.5);
      if (!isCanyon) {
        scatterArea(24, 4, (x, z, i) => {
          if (terrain) {
            const surface = terrain.surfaceAt(x, z);
            if (surface !== 'grass' && surface !== 'farm') return false;
          }
          const w = 28 + rnd() * 34;
          const d = 18 + rnd() * 22;
          const yaw = rnd() * 180;
          if (!canPlaceField(x, z, w, d, yaw, 0.09)) return false;
          const field = cropFields[i % cropFields.length];
          addFieldPatch(x, z, w, d, yaw, field[0], field[1]);
          const col = { x, z, yaw };
          for (const [lx, lz] of [
            [w / 2 - 3, -d / 2 + 3],
            [-w / 2 + 3, d / 2 - 3]
          ] as [number, number][]) {
            const p = localPoint(col, lx, lz);
            addCylTo('backdrop-hay', '#c9ad5e', p.x, 0.1, p.z, 1.1, 1.3, 10);
          }
          return true;
        }, 0.1);
      }
      scatterArea(isCanyon ? 14 : 18, 26, (x, z, i) => {
        const yaw = rnd() * 360;
        const col = { x, z, yaw };
        if (isCanyon) {
          const p = localPoint(col, 9, 2);
          if (!canPlaceDecor(p.x, p.z, 3, 0.3)) return false;
          addAdobeBuilding(x, z, 8 + rnd() * 4, 7 + rnd() * 3, 4 + rnd() * 1.8, yaw);
          addAdobeBuilding(p.x, p.z, 6.5 + rnd() * 2.5, 5.5 + rnd() * 2, 3.5 + rnd() * 1.4, yaw + 90);
          const cacti = localPoint(col, 0, -9);
          for (let k = 0; k < 3; k++) {
            addCylTo('backdrop-cactus', '#5d7a4a', cacti.x + k * 2.4, 0, cacti.z + (k % 2) * 1.4, 0.45, 3.5 + rnd() * 2.5, 6);
          }
          const fencePt = localPoint(col, -10, -8);
          addFenceRunVisual(fencePt.x, fencePt.z, 12, yaw + 90);
          return true;
        }
        const p1 = localPoint(col, 14, 1);
        const p2 = localPoint(col, -11, 10);
        const p3 = localPoint(col, 2, -11);
        if (
          !canPlaceDecor(p1.x, p1.z, 3, 0.28) ||
          !canPlaceDecor(p2.x, p2.z, 3, 0.28) ||
          !canPlaceDecor(p3.x, p3.z, 3, 0.28)
        ) {
          return false;
        }
        addGableBuilding(
          isGranite ? (i % 2 === 0 ? 'chalet' : 'barn') : 'village-house',
          x,
          z,
          9 + rnd() * 4,
          7 + rnd() * 3,
          5 + rnd() * 2.5,
          yaw
        );
        addGableBuilding('barn', p1.x, p1.z, 12 + rnd() * 4, 9 + rnd() * 3, 6 + rnd() * 2, yaw + 90);
        addSiloVisual(p2.x, p2.z, 2 + rnd() * 0.6, 8 + rnd() * 3);
        addOuterTree(p3.x, p3.z, 8 + rnd() * 6);
        for (let k = 0; k < 3; k++) {
          const h = localPoint(col, -2 + k * 2.7, -10);
          addCylTo('backdrop-hay', '#c9ad5e', h.x, 0, h.z, 1.1 + rnd() * 0.2, 1.3 + rnd() * 0.2, 10);
        }
        const fenceStart = localPoint(col, -6, -14);
        addFenceRunVisual(fenceStart.x, fenceStart.z, 14, yaw);
        const extra = localPoint(col, 5, 12);
        if (canPlaceDecor(extra.x, extra.z, 2, 0.3)) {
          if (isGranite) addGableBuilding('chalet', extra.x, extra.z, 7 + rnd() * 3, 6 + rnd() * 2, 4.5 + rnd() * 1.5, yaw + 30);
          else if (isRiver) addGableBuilding('barn', extra.x, extra.z, 9 + rnd() * 3, 7 + rnd() * 2, 5 + rnd() * 1.5, yaw + 30);
          else addOuterTree(extra.x, extra.z, 9 + rnd() * 8);
        }
        return true;
      }, 0.16);

      groundDecor = true;
      for (const village of planeLayout.villages) {
        const target = village.style === 'adobe' ? 8 : 10;
        let extraPlaced = 0;
        let attempts = 0;
        while (extraPlaced < target && attempts < target * 8) {
          attempts++;
          const angle = rnd() * Math.PI * 2;
          const radial = village.radius * (1.18 + rnd() * 0.55);
          const x = village.x + Math.cos(angle) * radial;
          const z = village.z + Math.sin(angle) * radial;
          if (!canPlaceDecor(x, z, 6, 0.28)) continue;
          const yaw = rnd() * 360;
          if (village.style === 'adobe') {
            addAdobeBuilding(x, z, 7 + rnd() * 4, 6 + rnd() * 3, 3.5 + rnd() * 2, yaw);
          } else if (village.style === 'farm') {
            if (extraPlaced % 3 === 0) addGableBuilding('barn', x, z, 10 + rnd() * 4, 8 + rnd() * 3, 5 + rnd() * 2, yaw);
            else if (extraPlaced % 3 === 1) addGableBuilding('village-house', x, z, 8 + rnd() * 3, 6 + rnd() * 2.5, 4.5 + rnd() * 2, yaw);
            else addSiloVisual(x, z, 1.8 + rnd() * 0.6, 8 + rnd() * 3);
          } else {
            addGableBuilding(rnd() > 0.35 ? 'chalet' : 'barn', x, z, 8 + rnd() * 4, 6 + rnd() * 3, 5 + rnd() * 2.5, yaw);
          }
          extraPlaced++;
        }
      }
      scatterArea(32, 6, (x, z, i) => {
        if (isCanyon) {
          const k = i % 6;
          if (k === 0) {
            addAdobeBuilding(x, z, 8 + rnd() * 4, 7 + rnd() * 3, 4 + rnd() * 2, rnd() * 360);
            for (let c = 0; c < 3; c++) {
              const h = 4 + rnd() * 4;
              const cx = x + (c - 1) * 5.2;
              const cz = z + (c % 2) * 3.2;
              if (canPlaceDecor(cx, cz, 2, 0.35)) {
                addCylTo('backdrop-cactus', '#5d7a4a', cx, 0, cz, 0.5, h, 8);
                addCylTo('backdrop-cactus', '#5d7a4a', cx + 0.9, h * 0.35, cz, 0.32, h * 0.35, 6);
              }
            }
          } else if (k === 1) addFenceRunVisual(x, z, 10, rnd() * 180);
          else if (k === 2) addRockCluster(x, z, 2 + rnd() * 3, i);
          else if (k === 3) addWatchtowerVisual(x, z, 8 + rnd() * 4);
          else if (k === 4) addBillboardVisual(x, z, rnd() * 180);
          else {
            const building = localPoint({ x, z, yaw: rnd() * 360 }, 8, 0);
            if (!canPlaceDecor(building.x, building.z, 3, 0.35)) return false;
            const yaw = rnd() * 360;
            if (i % 3 === 0) addGableBuilding('village-house', x, z, 8 + rnd() * 3, 6 + rnd() * 2, 4.2 + rnd() * 1.5, yaw);
            else if (i % 3 === 1) addAdobeBuilding(x, z, 7 + rnd() * 3, 6 + rnd() * 2, 3.8 + rnd() * 1.5, yaw);
            else addGableBuilding('barn', x, z, 9 + rnd() * 3, 7 + rnd() * 2, 4.8 + rnd() * 1.5, yaw);
          }
        } else {
          const k = i % 7;
          if (k === 0) addWatchtowerVisual(x, z, 8 + rnd() * 4);
          else if (k === 1) addWaterTowerVisual(x, z, 11 + rnd() * 6);
          else if (k === 2) {
            const yaw = rnd() * 360;
            addGableBuilding(
              isRiver ? 'village-house' : isGranite ? 'chalet' : 'barn',
              x,
              z,
              8 + rnd() * 4,
              6 + rnd() * 3,
              4.8 + rnd() * 2,
              yaw
            );
          } else if (k === 3) addSiloVisual(x, z, 1.8 + rnd() * 0.7, 8 + rnd() * 3);
          else if (k === 4) addTurbineVisual(x, z, 28 + rnd() * 14);
          else if (k === 5) addHayBalesVisual(x, z, i);
          else addFenceRunVisual(x, z, 8 + rnd() * 5, rnd() * 180);
        }
      }, 0.25);
      groundDecor = false;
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

    // Deterministic rock outcrops, shore reeds and high-slope snow patches.
    groundDecor = false;
    let rockDetailIndex = 0;
    for (const rockCol of this.map.colliders) {
      if (rockCol.kind !== 'cylinder' || rockCol.tag !== 'rock') continue;
      const seed = Math.abs(
        Math.sin(rockCol.x * 12.9898 + rockCol.z * 78.233 + rockDetailIndex * 37.719)
      );
      const angle = seed * Math.PI * 2;
      const off = rockCol.radius * 1.05;
      addCylTo(
        'rock',
        undefined,
        rockCol.x + Math.cos(angle) * off,
        rockCol.y,
        rockCol.z + Math.sin(angle) * off,
        rockCol.radius * 0.58,
        rockCol.height * 0.55,
        7
      );
      addBoxTo(
        'rock',
        undefined,
        rockCol.x - Math.cos(angle) * off * 1.15,
        rockCol.y,
        rockCol.z - Math.sin(angle) * off,
        rockCol.radius * 1.1,
        rockCol.height * 0.35,
        rockCol.radius * 0.85,
        angle
      );
      rockDetailIndex++;
    }
    if (!mapRender.indoor) {
      groundDecor = true;
      const formationTarget = scatterDensity(this.map.planeOnly ? 24 : 16, this.mapId);
      let formations = 0;
      let formationTries = 0;
      while (formations < formationTarget && formationTries < formationTarget * 20) {
        formationTries++;
        const side = Math.floor(rnd() * 4);
        const along = (rnd() * 2 - 1) * 0.9;
        const depth = 0.7 + rnd() * 0.23;
        let x: number;
        let z: number;
        if (side === 0 || side === 1) {
          x = (side === 0 ? -1 : 1) * bx * depth;
          z = along * bz;
        } else {
          x = along * bx;
          z = (side === 2 ? -1 : 1) * bz * depth;
        }
        if (terrain && terrain.waterAt(x, z) !== null) continue;
        if (!clearOfStructures(x, z, 16)) continue;
        const kind = formations % 3;
        if (kind === 0) {
          addBoxTo('rock', undefined, x, 0, z, 4 + rnd() * 8, 2.5 + rnd() * 5, 3 + rnd() * 7, rnd() * 3);
        } else if (kind === 1) {
          addCylTo('rock', undefined, x, 0, z, 2 + rnd() * 4, 3 + rnd() * 7, 7);
        } else {
          addConeTo('rock', undefined, x, z, 2 + rnd() * 4, 3 + rnd() * 8, 7);
        }
        formations++;
      }
      if (terrain && mapRender.water?.kind === 'pond') {
        const { x, z, width, depth } = mapRender.water;
        for (let i = 0; i < 40; i++) {
          const angle = (i / 40) * Math.PI * 2 + (rnd() - 0.5) * 0.12;
          const px = x + Math.cos(angle) * (width / 2 + 0.8 + rnd() * 1.5);
          const pz = z + Math.sin(angle) * (depth / 2 + 0.8 + rnd() * 1.5);
          if (terrain.waterAt(px, pz) !== null) continue;
          addCylTo('hedge', '#7a8350', px, 0, pz, 0.07 + rnd() * 0.04, 0.8 + rnd() * 0.7, 4);
        }
      }
      if (terrain) {
        const plane = this.map.planeOnly === true;
        const minHeight = this.mapId === 'alpine-valley' ? 52 : Infinity;
        const maxPatches = plane ? 6 : 12;
        let snowPlaced = 0;
        let snowTries = 0;
        while (snowPlaced < maxPatches && snowTries < 180) {
          snowTries++;
          const x = (rnd() * 2 - 1) * bx * 0.88;
          const z = (rnd() * 2 - 1) * bz * 0.88;
          if (plane) {
            if (terrain.surfaceAt(x, z) !== 'snow') continue;
          } else {
            if (terrain.heightAt(x, z) < minHeight) continue;
          }
          if (terrain.slopeRadAt(x, z) > 0.75) continue;
          if (!clearOfStructures(x, z, 24)) continue;
          const radius = plane ? 18 + rnd() * 22 : 4 + rnd() * 6;
          addCylTo('snow-patch', '#eef5f8', x, 0.04, z, radius, 0.12, 12);
          snowPlaced++;
        }
      }
      groundDecor = false;
    }

    // Merge all extra detail buckets.
    for (const entry of extraBuckets.values()) {
      if (entry.geoms.length === 0) continue;
      const merged = mergeGeometries(entry.geoms, false);
      for (const g of entry.geoms) g.dispose();
      if (!merged) continue;
      const mat = this.materials.materialForDetailTag(entry.tag, entry.color);
      const mesh = new THREE.Mesh(this.track(merged), mat);
      mesh.castShadow = entry.tag !== 'glass' && entry.tag !== 'snow-patch';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
    if (lampGeoms.length) {
      const merged = mergeGeometries(lampGeoms, false);
      for (const g of lampGeoms) g.dispose();
      if (merged) {
        const isHarbor = this.mapId === 'harbor-terminal';
        const mat = this.materials.emissiveMaterial(
          isHarbor ? '#ffbe76' : '#fff3cf',
          isHarbor ? '#ff9d4b' : '#fff0c2',
          isHarbor ? 2.1 : 1.2,
          0.4,
          0.1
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
    if (this.weatherSystem) {
      this.weatherSystem.dispose();
      this.weatherSystem = null;
    }
    this.atmosphere?.dispose();
    this.atmosphere = null;
    for (const patch of this.terrainPatches) patch.dispose();
    this.terrainPatches = [];
    for (const surface of this.waterSurfaces) surface.dispose();
    this.waterSurfaces = [];
    for (const point of this.pointLights) {
      this.group.remove(point);
    }
    for (const d of this.disposables) {
      if (d instanceof THREE.BufferGeometry) d.dispose();
      else if (d instanceof THREE.Material) d.dispose();
      else d.dispose();
    }
    this.disposables = [];
    this.materials.dispose();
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
  private currentNextId: string | null = null;

  constructor(
    objects: readonly EditorObject[],
    routeGateIds: readonly string[],
    shadows: boolean,
    private readonly materials: MaterialLibrary
  ) {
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
      const mat = this.materials.surfaceMaterial('corrugated', entry.color, 1, 1);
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
      const mat = this.materials.materialForTag('column', entry.color);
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
    const mat = this.materials.createStandardMaterial({
      color: GATE_STATE_COLORS.pending.clone(),
      emissive: GATE_STATE_COLORS.pending.clone(),
      emissiveIntensity: 0.12,
      roughness: 0.42,
      metalness: 0.3
    });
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
      this.disposables.push(tex);
      const smat = this.materials.createSpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        color: GATE_STATE_COLORS.pending.clone()
      });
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
  }
}

// ---------------------------------------------------------------------------
// Training pad helper for custom starts
// ---------------------------------------------------------------------------

export function makePadMesh(materials: MaterialLibrary): THREE.Mesh {
  const geo = new THREE.RingGeometry(1.15, 1.35, 36);
  const mat = materials.createBasicMaterial({ color: '#f08a24', side: THREE.DoubleSide });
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

  constructor(rings: readonly RingDef[], private readonly materials: MaterialLibrary) {
    const geo = new THREE.TorusGeometry(0.9, 0.05, 10, 40);
    this.disposables.push(geo);
    rings.forEach((ring, i) => {
      const material = this.materials.createStandardMaterial({
        color: GATE_STATE_COLORS.pending.clone(),
        emissive: GATE_STATE_COLORS.pending.clone(),
        emissiveIntensity: 0.25,
        roughness: 0.4,
        metalness: 0.35
      });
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
      const smat = this.materials.createSpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
        depthWrite: false,
        color: GATE_STATE_COLORS.pending.clone()
      });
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
