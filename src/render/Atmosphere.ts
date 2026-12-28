import * as THREE from 'three';
import type { MapRenderSpec } from '../content/maps';

export interface AtmosphereSky {
  mesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  update(timeSec: number, cameraPos: THREE.Vector3): void;
  dispose(): void;
}

export function createAtmosphereSky(render: MapRenderSpec, radius: number): AtmosphereSky {
  const uniforms = {
    uZenith: { value: new THREE.Color(render.skyTop) },
    uUpper: { value: new THREE.Color(render.skyUpper) },
    uHorizon: { value: new THREE.Color(render.skyHorizon) },
    uLower: { value: new THREE.Color(render.skyLower) },
    uSunDir: {
      value: new THREE.Vector3(render.sunPos[0], render.sunPos[1], render.sunPos[2]).normalize()
    },
    uSunColor: { value: new THREE.Color(render.sunColor) },
    uHaze: { value: Math.max(0, Math.min(1, render.cloudiness ?? 0)) },
    uTime: { value: 0 }
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uUpper;
      uniform vec3 uHorizon;
      uniform vec3 uLower;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform float uHaze;
      uniform float uTime;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col;
        if (h <= 0.0) {
          col = mix(uHorizon, uLower, clamp(-h * 4.0, 0.0, 1.0));
        } else {
          col = mix(uHorizon, uUpper, clamp(h / 0.22, 0.0, 1.0));
          col = mix(col, uZenith, clamp((h - 0.18) / 0.6, 0.0, 1.0));
        }
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float halo = pow(sunDot, 18.0) * 0.28 + pow(sunDot, 4.0) * 0.08;
        col += uSunColor * halo;
        float hazeBand = exp(-abs(h) * 9.0) * uHaze * (0.16 + 0.02 * sin(uTime * 0.2));
        col = mix(col, mix(uHorizon, uUpper, 0.5), clamp(hazeBand, 0.0, 0.35));
        gl_FragColor = vec4(col, 1.0);
      }
    `
  });
  const geometry = new THREE.SphereGeometry(radius, 32, 20);
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return {
    mesh,
    material,
    update(timeSec: number, cameraPos: THREE.Vector3): void {
      uniforms.uTime.value = timeSec;
      mesh.position.copy(cameraPos);
    },
    dispose(): void {
      geometry.dispose();
      material.dispose();
    }
  };
}
