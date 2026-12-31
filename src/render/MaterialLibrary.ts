import * as THREE from 'three';
import type { MapTag } from '../content/structureKit';
import { buildSurfaceTextureSet, type SurfaceKind, type SurfaceTextureSet } from './textures';

export interface TagMaterialSpec {
  kind: SurfaceKind | null;
  roughness: number;
  metalness: number;
  color?: string;
  transparent?: boolean;
  opacity?: number;
  emissive?: string;
  emissiveIntensity?: number;
}

export const TAG_MATERIAL_SPECS: Record<MapTag, TagMaterialSpec> = {
  warehouse: { kind: 'concrete', roughness: 0.86, metalness: 0.12, color: '#d7dcda' },
  'hangar-frame': { kind: 'painted-metal', roughness: 0.55, metalness: 0.35, color: '#e3a12d' },
  container: { kind: 'container', roughness: 0.6, metalness: 0.3, color: '#ffffff' },
  roof: {
    kind: 'corrugated',
    roughness: 0.6,
    metalness: 0.45,
    color: '#5a666b',
    transparent: true,
    opacity: 0.93
  },
  column: { kind: 'painted-metal', roughness: 0.6, metalness: 0.5, color: '#4a5358' },
  'pipe-rack': { kind: 'painted-metal', roughness: 0.65, metalness: 0.45, color: '#8a5237' },
  'pipe-support': { kind: 'painted-metal', roughness: 0.6, metalness: 0.5, color: '#4a5358' },
  floodlight: { kind: 'painted-metal', roughness: 0.5, metalness: 0.55, color: '#5b666b' },
  'gantry-leg': { kind: 'painted-metal', roughness: 0.6, metalness: 0.5, color: '#4a5358' },
  'gantry-beam': { kind: 'painted-metal', roughness: 0.55, metalness: 0.35, color: '#d18a25' },
  bollard: { kind: 'painted-metal', roughness: 0.55, metalness: 0.3, color: '#c8a333' },
  lamppost: { kind: 'painted-metal', roughness: 0.5, metalness: 0.55, color: '#5b666b' },
  crane: { kind: 'painted-metal', roughness: 0.58, metalness: 0.4, color: '#d18a25' },
  stack: { kind: 'concrete', roughness: 0.9, metalness: 0.05, color: '#767b79' },
  'ship-hull': { kind: 'ship-hull', roughness: 0.65, metalness: 0.35, color: '#ffffff' },
  'ship-bridge': { kind: 'painted-metal', roughness: 0.75, metalness: 0.12, color: '#c4c8c5' },
  'city-building': { kind: 'concrete', roughness: 0.78, metalness: 0.16, color: '#7f8891' },
  tree: { kind: 'bark', roughness: 0.9, metalness: 0.02, color: '#ffffff' },
  'parking-slab': { kind: 'concrete', roughness: 0.85, metalness: 0.08, color: '#a4a8aa' },
  'ruin-wall': { kind: 'concrete', roughness: 0.92, metalness: 0.04, color: '#b8ac96' },
  'village-house': { kind: 'siding', roughness: 0.88, metalness: 0.04, color: '#e4d6b6' },
  'roof-pitched': { kind: 'shingle', roughness: 0.92, metalness: 0.04, color: '#ffffff' },
  'house-wall': { kind: 'plaster', roughness: 0.93, metalness: 0.02, color: '#e7dfd0' },
  furniture: { kind: 'wood-planks', roughness: 0.8, metalness: 0.08, color: '#c8a37b' },
  ceiling: { kind: 'plaster', roughness: 0.95, metalness: 0.02, color: '#f0eadc' },
  rock: { kind: 'rock', roughness: 0.95, metalness: 0.02, color: '#ffffff' },
  'wind-turbine': { kind: 'painted-metal', roughness: 0.5, metalness: 0.35, color: '#e2e7e9' },
  bridge: { kind: 'concrete', roughness: 0.85, metalness: 0.1, color: '#b0a89a' },
  car: { kind: 'car-paint', roughness: 0.42, metalness: 0.45, color: '#b84a3c' },
  hedge: { kind: 'foliage', roughness: 0.95, metalness: 0.02, color: '#d8e6d0' },
  pyramid: { kind: 'rock', roughness: 0.95, metalness: 0.02, color: '#f0d2aa' },
  church: { kind: 'plaster', roughness: 0.9, metalness: 0.02, color: '#e7dfcf' },
  lighthouse: { kind: 'plaster', roughness: 0.75, metalness: 0.08, color: '#e9e7df' },
  windmill: { kind: 'siding', roughness: 0.85, metalness: 0.08, color: '#c7b89a' },
  arch: { kind: 'rock', roughness: 0.95, metalness: 0.02, color: '#ffffff' },
  barn: { kind: 'siding', roughness: 0.88, metalness: 0.04, color: '#9f4736' },
  'adobe-house': { kind: 'plaster', roughness: 0.93, metalness: 0.02, color: '#d5a271' },
  'radio-mast': { kind: 'painted-metal', roughness: 0.55, metalness: 0.45, color: '#b54a3e' },
  chalet: { kind: 'siding', roughness: 0.88, metalness: 0.04, color: '#e5d3b1' },
  pylon: { kind: 'painted-metal', roughness: 0.55, metalness: 0.45, color: '#7d878c' },
  crate: { kind: 'wood-planks', roughness: 0.8, metalness: 0.06, color: '#c8a37b' },
  barrel: { kind: 'painted-metal', roughness: 0.6, metalness: 0.35, color: '#8a6b48' },
  fence: { kind: 'wood-planks', roughness: 0.85, metalness: 0.04, color: '#c4b391' },
  sign: { kind: 'painted-metal', roughness: 0.55, metalness: 0.25, color: '#ddd7c6' },
  watchtower: { kind: 'wood-planks', roughness: 0.86, metalness: 0.05, color: '#b69672' },
  'water-tower': { kind: 'painted-metal', roughness: 0.6, metalness: 0.35, color: '#98a2a5' },
  cable: { kind: 'painted-metal', roughness: 0.55, metalness: 0.4, color: '#353b3e' },
  silo: { kind: 'concrete', roughness: 0.88, metalness: 0.08, color: '#c4c8c6' }
};

export interface MaterialLibraryOptions {
  maxAnisotropy: number;
  textureSize: 128 | 256 | 512;
}

function metalnessForSurface(kind: SurfaceKind): number {
  switch (kind) {
    case 'corrugated':
    case 'painted-metal':
    case 'container':
    case 'ship-hull':
    case 'car-paint':
      return 0.45;
    case 'rust':
      return 0.22;
    default:
      return 0.02;
  }
}

export class MaterialLibrary {
  private readonly maxAnisotropy: number;
  private readonly textureSize: 128 | 256 | 512;
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly dynamicMaterials: THREE.Material[] = [];
  private readonly textures = new Set<THREE.Texture>();
  private readonly textureSets = new Map<string, SurfaceTextureSet>();

  constructor(options: MaterialLibraryOptions) {
    this.maxAnisotropy = Math.max(1, options.maxAnisotropy);
    this.textureSize = options.textureSize;
  }

  private textureSet(kind: SurfaceKind, repeatX: number, repeatY: number): SurfaceTextureSet {
    const key = `${kind}|${repeatX}|${repeatY}`;
    let set = this.textureSets.get(key);
    if (!set) {
      set = buildSurfaceTextureSet(kind, this.textureSize, 1);
      for (const tex of [set.map, set.normalMap, set.roughnessMap]) {
        tex.anisotropy = this.maxAnisotropy;
        tex.repeat.set(repeatX, repeatY);
        this.textures.add(tex);
      }
      this.textureSets.set(key, set);
    }
    return set;
  }

  surfaceTextureSet(kind: SurfaceKind, repeatX = 1, repeatY = 1): SurfaceTextureSet {
    return this.textureSet(kind, repeatX, repeatY);
  }

  surfaceMaterial(
    kind: SurfaceKind,
    color?: string,
    repeatX = 1,
    repeatY = 1
  ): THREE.MeshStandardMaterial {
    const alpha = color ?? '#ffffff';
    const key = `surface|${kind}|${alpha}|${repeatX}|${repeatY}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const set = this.textureSet(kind, repeatX, repeatY);
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(alpha),
      map: set.map,
      normalMap: set.normalMap,
      roughnessMap: set.roughnessMap,
      roughness: 1,
      metalness: metalnessForSurface(kind),
      normalScale: new THREE.Vector2(0.85, 0.85)
    });
    material.name = `surface-${kind}`;
    this.materials.set(key, material);
    return material;
  }

  materialForTag(tag: MapTag, color?: string): THREE.MeshStandardMaterial {
    const alpha = color ?? TAG_MATERIAL_SPECS[tag].color ?? '#ffffff';
    const key = `tag|${tag}|${alpha}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const spec = TAG_MATERIAL_SPECS[tag];
    const set = spec.kind ? this.textureSet(spec.kind, 1, 1) : null;
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(alpha),
      map: set?.map ?? null,
      normalMap: set?.normalMap ?? null,
      roughnessMap: set?.roughnessMap ?? null,
      roughness: spec.roughness,
      metalness: spec.metalness,
      emissive: new THREE.Color(spec.emissive ?? '#000000'),
      emissiveIntensity: spec.emissiveIntensity ?? 0,
      transparent: spec.transparent ?? false,
      opacity: spec.opacity ?? 1,
      normalScale: new THREE.Vector2(0.85, 0.85)
    });
    material.name = `tag-${tag}`;
    this.materials.set(key, material);
    return material;
  }

  emissiveMaterial(
    color: string,
    emissive: string,
    emissiveIntensity: number,
    roughness = 0.4,
    metalness = 0.1
  ): THREE.MeshStandardMaterial {
    const key = `emissive|${color}|${emissive}|${emissiveIntensity}|${roughness}|${metalness}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      emissive: new THREE.Color(emissive),
      emissiveIntensity,
      roughness,
      metalness
    });
    material.name = 'emissive';
    this.materials.set(key, material);
    return material;
  }

  waterMaterial(color: string, repeatX = 1, repeatY = 1): THREE.MeshStandardMaterial {
    const key = `water|${color}|${repeatX}|${repeatY}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    const set = this.textureSet('water-normal', repeatX, repeatY);
    const material = new THREE.MeshStandardMaterial({
      color: new THREE.Color(color),
      normalMap: set.normalMap,
      roughnessMap: set.roughnessMap,
      roughness: 1,
      metalness: 0.28,
      emissive: new THREE.Color('#0a2530'),
      emissiveIntensity: 0.32,
      side: THREE.DoubleSide,
      normalScale: new THREE.Vector2(0.75, 0.75)
    });
    material.name = `water-${color}`;
    this.materials.set(key, material);
    return material;
  }

  createStandardMaterial(
    params: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial(params);
    this.dynamicMaterials.push(material);
    return material;
  }

  createBasicMaterial(params: THREE.MeshBasicMaterialParameters): THREE.MeshBasicMaterial {
    const material = new THREE.MeshBasicMaterial(params);
    this.dynamicMaterials.push(material);
    return material;
  }

  createLineMaterial(params: THREE.LineBasicMaterialParameters): THREE.LineBasicMaterial {
    const material = new THREE.LineBasicMaterial(params);
    this.dynamicMaterials.push(material);
    return material;
  }

  createSpriteMaterial(params: THREE.SpriteMaterialParameters): THREE.SpriteMaterial {
    const material = new THREE.SpriteMaterial(params);
    this.dynamicMaterials.push(material);
    return material;
  }

  materialForDetailTag(tag: string, color?: string): THREE.MeshStandardMaterial {
    if (Object.prototype.hasOwnProperty.call(TAG_MATERIAL_SPECS, tag)) {
      return this.materialForTag(tag as MapTag, color);
    }
    const alpha = tag === 'glass' ? color ?? '#9fc4d8' : color ?? '#7d878b';
    const key = `detail|${tag}|${alpha}`;
    const cached = this.materials.get(key);
    if (cached) return cached;
    let material: THREE.MeshStandardMaterial;
    switch (tag) {
      case 'glass':
        material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(alpha),
          roughness: 0.22,
          metalness: 0.45,
          emissive: new THREE.Color('#315565'),
          emissiveIntensity: 0.35
        });
        break;
      case 'backdrop-hay':
        material = this.surfaceMaterial('sand', alpha);
        break;
      case 'backdrop-hill':
        material = this.surfaceMaterial('grass', alpha);
        break;
      case 'backdrop-cactus':
        material = this.surfaceMaterial('foliage', alpha);
        break;
      case 'crop-field':
        material = this.surfaceMaterial('farmland', alpha);
        break;
      case 'crop-row':
        material = this.surfaceMaterial('grass', alpha);
        break;
      case 'snow-patch':
        material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(alpha),
          roughness: 0.86,
          metalness: 0.02,
          transparent: true,
          opacity: 0.65,
          depthWrite: false
        });
        break;
      default:
        material = new THREE.MeshStandardMaterial({
          color: new THREE.Color(alpha),
          roughness: 0.75,
          metalness: 0.2
        });
    }
    material.name = `detail-${tag}`;
    this.materials.set(key, material);
    return material;
  }

  dispose(): void {
    for (const material of this.materials.values()) material.dispose();
    for (const material of this.dynamicMaterials) material.dispose();
    for (const texture of this.textures) texture.dispose();
    this.materials.clear();
    this.dynamicMaterials.length = 0;
    this.textures.clear();
    this.textureSets.clear();
  }
}
