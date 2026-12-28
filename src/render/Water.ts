import * as THREE from 'three';
import type { MaterialLibrary } from './MaterialLibrary';
import type { TerrainSampler } from '../sim/terrain';
import type { WaterEllipse, WaterPolyline } from '../content/terrain';

export type WaterSurfaceInput =
  | WaterEllipse
  | WaterPolyline
  | { kind: 'harbor'; edgeZ: number; level: number; width: number; depth: number };

export interface WaterSurface {
  group: THREE.Group;
  material: THREE.MeshStandardMaterial;
  update(timeSec: number): void;
  dispose(): void;
}

export function createWaterMaterial(
  materials: MaterialLibrary,
  color = '#2d6274'
): THREE.MeshStandardMaterial {
  const textures = materials.surfaceTextureSet('water-normal');
  const uTime = { value: 0 };
  const material = materials.createStandardMaterial({
    color: new THREE.Color(color),
    normalMap: textures.normalMap,
    roughnessMap: textures.roughnessMap,
    roughness: 1,
    metalness: 0.28,
    emissive: new THREE.Color('#0a2530'),
    emissiveIntensity: 0.32,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
    normalScale: new THREE.Vector2(0.8, 0.8)
  });
  material.name = 'water';
  material.userData.uTime = uTime;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uTime;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  vec3 waterView = normalize(vViewPosition);
  float waterFresnel = pow(1.0 - clamp(abs(dot(normalize(normal), waterView)), 0.0, 1.0), 3.0);
  totalEmissiveRadiance += vec3(0.14, 0.26, 0.34) * waterFresnel * (0.65 + 0.35 * sin(uTime * 0.7));
}`
      );
  };
  material.customProgramCacheKey = () => 'water-animated-fresnel';
  return material;
}

function applyWorldUv(geo: THREE.BufferGeometry, tile = 8): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / tile;
    uv[i * 2 + 1] = pos.getZ(i) / tile;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

function buildEllipseWater(
  water: WaterEllipse,
  terrain: TerrainSampler | null,
  material: THREE.MeshStandardMaterial,
  foamMaterial: THREE.MeshBasicMaterial,
  geometries: THREE.BufferGeometry[],
  group: THREE.Group
): void {
  const segments = 64;
  const geo = new THREE.CircleGeometry(1, segments);
  geo.rotateX(-Math.PI / 2);
  geo.scale(water.rx, 1, water.rz);
  geo.translate(water.x, water.level - 0.05, water.z);
  applyWorldUv(geo);
  geo.computeVertexNormals();
  geometries.push(geo);
  group.add(new THREE.Mesh(geo, material));

  const foamPositions: number[] = [];
  const foamIndices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const ix = water.x + ca * (water.rx + 0.9);
    const iz = water.z + sa * (water.rz + 0.9);
    const ox = water.x + ca * (water.rx - 0.3);
    const oz = water.z + sa * (water.rz - 0.3);
    const iy =
      terrain !== null
        ? Math.min(water.level + 0.05, Math.max(terrain.heightAt(ix, iz) + 0.03, water.level - 0.02))
        : water.level + 0.05;
    foamPositions.push(ix, iy, iz, ox, iy, oz);
  }
  for (let i = 0; i < segments; i++) {
    const o = i * 2;
    foamIndices.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
  }
  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(foamPositions, 3));
  foamGeo.setIndex(foamIndices);
  applyWorldUv(foamGeo);
  foamGeo.computeVertexNormals();
  geometries.push(foamGeo);
  group.add(new THREE.Mesh(foamGeo, foamMaterial));
}

function buildPolylineWater(
  water: WaterPolyline,
  terrain: TerrainSampler | null,
  material: THREE.MeshStandardMaterial,
  foamMaterial: THREE.MeshBasicMaterial,
  geometries: THREE.BufferGeometry[],
  group: THREE.Group
): void {
  const pts = water.points;
  const positions: number[] = [];
  const indices: number[] = [];
  const foamPositions: number[] = [];
  const foamIndices: number[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next[0] - prev[0];
    let tz = next[1] - prev[1];
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const nx = -tz;
    const nz = tx;
    const half = p[3] / 2;
    positions.push(p[0] + nx * half, p[2] - 0.05, p[1] + nz * half);
    positions.push(p[0] - nx * half, p[2] - 0.05, p[1] - nz * half);
    const edgeY = (ef: number): number => {
      const fx = p[0] + nx * half * ef;
      const fz = p[1] + nz * half * ef;
      if (terrain === null) return p[2] + 0.05;
      return Math.min(p[2] + 0.05, Math.max(terrain.heightAt(fx, fz) + 0.03, p[2] - 0.02));
    };
    const fy = edgeY(1);
    foamPositions.push(
      p[0] + nx * (half + 1.1),
      fy,
      p[1] + nz * (half + 1.1),
      p[0] + nx * half,
      fy,
      p[1] + nz * half,
      p[0] - nx * (half + 1.1),
      fy,
      p[1] - nz * (half + 1.1),
      p[0] - nx * half,
      fy,
      p[1] - nz * half
    );
  }
  for (let i = 0; i < pts.length - 1; i++) {
    const o = i * 2;
    indices.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    const fo = i * 4;
    foamIndices.push(fo, fo + 4, fo + 1, fo + 1, fo + 4, fo + 5);
    foamIndices.push(fo + 2, fo + 3, fo + 6, fo + 3, fo + 7, fo + 6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  applyWorldUv(geo);
  geo.computeVertexNormals();
  geometries.push(geo);
  group.add(new THREE.Mesh(geo, material));

  const foamGeo = new THREE.BufferGeometry();
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(foamPositions, 3));
  foamGeo.setIndex(foamIndices);
  applyWorldUv(foamGeo);
  foamGeo.computeVertexNormals();
  geometries.push(foamGeo);
  group.add(new THREE.Mesh(foamGeo, foamMaterial));
}

function buildHarborWater(
  water: { edgeZ: number; level: number; width: number; depth: number },
  material: THREE.MeshStandardMaterial,
  foamMaterial: THREE.MeshBasicMaterial,
  geometries: THREE.BufferGeometry[],
  group: THREE.Group
): void {
  const geo = new THREE.PlaneGeometry(water.width, water.depth, 1, 1);
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, water.level - 0.05, water.edgeZ - water.depth / 2);
  applyWorldUv(geo);
  geo.computeVertexNormals();
  geometries.push(geo);
  group.add(new THREE.Mesh(geo, material));

  const foamGeo = new THREE.PlaneGeometry(water.width, 1.7, 1, 1);
  foamGeo.rotateX(-Math.PI / 2);
  foamGeo.translate(0, water.level + 0.05, water.edgeZ - 0.85);
  applyWorldUv(foamGeo);
  foamGeo.computeVertexNormals();
  geometries.push(foamGeo);
  group.add(new THREE.Mesh(foamGeo, foamMaterial));
}

export function createWaterSurface(
  water: WaterSurfaceInput,
  terrain: TerrainSampler | null,
  materials: MaterialLibrary
): WaterSurface {
  const group = new THREE.Group();
  group.name = `water-${water.kind}`;
  const color =
    water.kind === 'ellipse' && Math.max(water.rx, water.rz) < 80 ? '#315d66' : '#2d6274';
  const material = createWaterMaterial(materials, color);
  const foamMaterial = materials.createBasicMaterial({
    color: '#d7ecef',
    transparent: true,
    opacity: 0.55,
    side: THREE.DoubleSide,
    depthWrite: false
  });
  const geometries: THREE.BufferGeometry[] = [];
  if (water.kind === 'ellipse') {
    buildEllipseWater(water, terrain, material, foamMaterial, geometries, group);
  } else if (water.kind === 'polyline') {
    buildPolylineWater(water, terrain, material, foamMaterial, geometries, group);
  } else {
    buildHarborWater(water, material, foamMaterial, geometries, group);
  }
  return {
    group,
    material,
    update(timeSec: number): void {
      const rawTime: unknown = material.userData.uTime;
      if (rawTime && typeof rawTime === 'object' && 'value' in rawTime) {
        const uTime = rawTime as { value: number };
        if (typeof uTime.value === 'number') uTime.value = timeSec;
      }
      if (material.normalMap) {
        material.normalMap.offset.x = timeSec * 0.02;
        material.normalMap.offset.y = timeSec * 0.013;
      }
    },
    dispose(): void {
      for (const geo of geometries) geo.dispose();
      geometries.length = 0;
    }
  };
}
