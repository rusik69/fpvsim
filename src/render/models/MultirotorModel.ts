import * as THREE from 'three';
import type { DroneClass, MultirotorSpec } from '../../content/aircraft';
import {
  boxGeometry,
  buildPropGeometry,
  cylinderGeometry,
  mergeAndDispose,
  sphereGeometry,
  torusGeometry
} from './geometry';
import { batteryLabelFor, makeBatteryTexture, makeCarbonTexture } from './textures';
import type { AircraftVisual } from './types';

const CLASS_ACCENTS: Record<DroneClass, string> = {
  whoop: '#32c9e0',
  micro: '#ff9a2a',
  freestyle: '#ff6a1a',
  longrange: '#d8b84a'
};

const CLASS_PROP_COLORS: Record<DroneClass, string> = {
  whoop: '#3d97a8',
  micro: '#333a40',
  freestyle: '#252b30',
  longrange: '#20262b'
};

export class MultirotorModel implements AircraftVisual {
  readonly group = new THREE.Group();
  private props: { mesh: THREE.Mesh; dir: number }[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  constructor(spec: MultirotorSpec) {
    const scaleFactor = spec.wheelbaseMm / 230;
    this.group.scale.setScalar(scaleFactor);
    const accentColor = CLASS_ACCENTS[spec.class];
    const carbonTex = makeCarbonTexture(2.4, 2.4);
    const batteryTex = makeBatteryTexture(
      batteryLabelFor(spec.class, spec.batteryCells, spec.batteryCapacityMah),
      accentColor
    );
    const carbon = new THREE.MeshStandardMaterial({
      map: carbonTex,
      color: '#d7dde2',
      roughness: 0.42,
      metalness: 0.58
    });
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.38,
      metalness: 0.38,
      emissive: accentColor,
      emissiveIntensity: 0.1
    });
    const canopy = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.35,
      metalness: 0.22
    });
    const metal = new THREE.MeshStandardMaterial({ color: '#9aa4ab', roughness: 0.28, metalness: 0.86 });
    const dark = new THREE.MeshStandardMaterial({ color: '#101418', roughness: 0.55, metalness: 0.32 });
    const batteryMat = new THREE.MeshStandardMaterial({
      map: batteryTex,
      color: '#ffffff',
      roughness: 0.52,
      metalness: 0.2
    });
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#3cd3f5',
      roughness: 0.16,
      metalness: 0.4,
      emissive: '#1688a3',
      emissiveIntensity: 0.9
    });
    const ledMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.4,
      roughness: 0.3
    });
    const propMat = new THREE.MeshStandardMaterial({
      color: CLASS_PROP_COLORS[spec.class],
      roughness: 0.46,
      metalness: 0.18,
      side: THREE.DoubleSide
    });
    this.disposables.push(
      carbonTex,
      batteryTex,
      carbon,
      accent,
      canopy,
      metal,
      dark,
      batteryMat,
      lensMat,
      ledMat,
      propMat
    );

    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (mat: THREE.Material, geo: THREE.BufferGeometry) => {
      let list = buckets.get(mat);
      if (!list) {
        list = [];
        buckets.set(mat, list);
      }
      list.push(geo);
    };
    const box = (
      mat: THREE.Material,
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => add(mat, boxGeometry(w, h, d, x, y, z, rx, ry, rz));
    const cyl = (
      mat: THREE.Material,
      rTop: number,
      rBot: number,
      h: number,
      segs: number,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => add(mat, cylinderGeometry(rTop, rBot, h, segs, x, y, z, rx, ry, rz));
    const sphere = (
      mat: THREE.Material,
      radius: number,
      x: number,
      y: number,
      z: number,
      sx = 1,
      sy = 1,
      sz = 1
    ) => add(mat, sphereGeometry(radius, x, y, z, sx, sy, sz));
    const torus = (
      mat: THREE.Material,
      radius: number,
      tube: number,
      radial: number,
      tubular: number,
      x: number,
      y: number,
      z: number
    ) => add(mat, torusGeometry(radius, tube, radial, tubular, x, y, z));

    const propDiam = Math.max(0.055, (spec.propIn * 0.0254 * 230) / spec.wheelbaseMm);
    const propR = propDiam / 2;
    const ps = Math.max(0.55, Math.min(1.5, propDiam / 0.127));
    const isWhoop = spec.class === 'whoop';
    const isCine = spec.class === 'micro';
    const freestyle = spec.class === 'freestyle';
    const longRange = spec.class === 'longrange';
    const ducted = isWhoop || isCine;

    // Carbon frame: stacked plates, rails and class-specific braces.
    box(carbon, 0.112, 0.009, 0.162, 0, 0.017, 0);
    box(carbon, 0.094, 0.006, 0.145, 0, 0.023, 0);
    box(carbon, 0.083, 0.008, 0.112, 0, 0.036, 0);
    box(carbon, 0.077, 0.005, 0.042, 0, 0.025, -0.088);
    box(carbon, 0.077, 0.005, 0.042, 0, 0.025, 0.088);
    if (freestyle || longRange) {
      box(carbon, 0.022, 0.016, 0.09, 0.062, 0.03, 0);
      box(carbon, 0.022, 0.016, 0.09, -0.062, 0.03, 0);
      box(carbon, 0.06, 0.012, 0.09, 0, 0.026, 0);
    }
    if (longRange) {
      box(carbon, 0.125, 0.008, 0.25, 0, 0.028, 0.012);
      box(carbon, 0.02, 0.016, 0.12, 0.074, 0.036, 0.01);
      box(carbon, 0.02, 0.016, 0.12, -0.074, 0.036, 0.01);
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          box(carbon, 0.012, 0.048, 0.012, sx * 0.07, 0.008, sz * 0.07);
          box(carbon, 0.014, 0.045, 0.09, sx * 0.07, -0.016, sz * 0.09);
        }
      }
    }

    // Flight controller, ESC and wiring.
    box(dark, 0.048, 0.01, 0.048, 0, 0.028, 0);
    box(accent, 0.04, 0.005, 0.04, 0, 0.035, 0);
    box(dark, 0.034, 0.008, 0.034, 0, 0.041, 0);
    if (freestyle || longRange) {
      box(metal, 0.005, 0.004, 0.005, 0.018, 0.046, 0.012);
      box(metal, 0.005, 0.004, 0.005, -0.018, 0.046, 0.012);
      box(metal, 0.005, 0.004, 0.005, 0.018, 0.046, -0.012);
      box(metal, 0.005, 0.004, 0.005, -0.018, 0.046, -0.012);
    }
    box(accent, 0.005, 0.005, 0.06, 0.024, 0.031, -0.018);
    box(accent, 0.005, 0.005, 0.06, -0.024, 0.031, -0.018);
    cyl(dark, 0.009, 0.009, 0.02, 8, 0.036, 0.031, 0.022, Math.PI / 2);
    box(metal, 0.012, 0.009, 0.022, -0.034, 0.031, 0.026);

    // Battery pack with wrap texture, strap, connector and balance lead.
    const batW = 0.06 * Math.max(0.78, Math.min(1.18, ps));
    const batL = longRange ? 0.16 : isWhoop ? 0.092 : 0.112;
    const batH = longRange ? 0.054 : isWhoop ? 0.024 : 0.036;
    const batY = 0.044 + batH / 2;
    const batZ = longRange ? 0.035 : 0.022;
    box(batteryMat, batW, batH, batL, 0, batY, batZ);
    box(dark, batW + 0.008, 0.007, 0.022, 0, batY + batH / 2 + 0.002, batZ - 0.004);
    if (freestyle || longRange) {
      box(dark, batW + 0.012, 0.009, 0.016, 0, batY + batH / 2 + 0.003, batZ + batL * 0.22);
      box(dark, batW + 0.008, 0.006, 0.012, 0, batY + 0.006, batZ - batL * 0.26);
    }
    box(accent, 0.014, 0.01, 0.022, 0.016, batY + batH / 2 + 0.004, batZ + batL / 2 + 0.02);
    cyl(accent, 0.0025, 0.0025, 0.035, 5, 0.022, batY + 0.005, batZ + batL / 2 + 0.043, Math.PI / 2);

    // Camera pod, lens ring, lens, side plates and standoffs.
    const camY = isWhoop ? 0.062 : 0.058;
    const camZ = isWhoop ? -0.088 : -0.086;
    box(carbon, 0.046, 0.038, 0.052, 0, camY, camZ, -0.25);
    cyl(metal, 0.016, 0.016, 0.012, 14, 0, camY, camZ - 0.027, Math.PI / 2);
    sphere(lensMat, 0.0118, 0, camY, camZ - 0.034);
    cyl(dark, 0.005, 0.005, 0.036, 6, 0.022, 0.043, camZ + 0.016);
    cyl(dark, 0.005, 0.005, 0.036, 6, -0.022, 0.043, camZ + 0.016);
    if (freestyle || longRange) {
      for (const sx of [-1, 1]) {
        box(carbon, 0.006, 0.05, 0.04, sx * 0.031, camY + 0.004, camZ - 0.002);
      }
      box(carbon, 0.07, 0.007, 0.035, 0, camY + 0.032, camZ - 0.004);
      box(metal, 0.007, 0.007, 0.007, 0.031, camY + 0.037, camZ - 0.018);
      box(metal, 0.007, 0.007, 0.007, -0.031, camY + 0.037, camZ - 0.018);
    }

    // Class-specific body kits.
    if (isWhoop) {
      // Rounded one-piece canopy over the stack and camera.
      const shell = sphereGeometry(0.086, 0, 0.064, -0.004, 0.95, 0.64, 1.28, 14, 10);
      add(canopy, shell);
      box(dark, 0.045, 0.022, 0.018, 0, 0.086, -0.058, -0.18);
      box(metal, 0.007, 0.007, 0.007, 0, 0.06, -0.04);
      box(dark, 0.058, 0.012, 0.04, 0, 0.039, 0.075);
      for (const sx of [-1, 1]) {
        sphere(ledMat, 0.008, sx * 0.073, 0.052, 0.078);
        box(dark, 0.009, 0.02, 0.022, sx * 0.068, 0.022, -0.068);
      }
      // Extra canopy details: vents and a gloss highlight strip.
      for (const z of [-0.036, 0.028, 0.066]) {
        box(dark, 0.048, 0.003, 0.008, 0, 0.108, z);
      }
    } else if (isCine) {
      // Action camera cage and TPU bumper strips around the ducts.
      box(dark, 0.06, 0.052, 0.038, 0, 0.103, -0.064, -0.14);
      box(canopy, 0.064, 0.01, 0.042, 0, 0.132, -0.064, -0.14);
      cyl(metal, 0.018, 0.018, 0.014, 14, 0, 0.108, -0.09, Math.PI / 2);
      sphere(lensMat, 0.012, 0, 0.108, -0.097);
      box(accent, 0.072, 0.012, 0.06, 0, 0.043, 0.03);
      for (const sx of [-1, 1]) {
        box(dark, 0.01, 0.026, 0.07, sx * 0.066, 0.038, 0.06);
        box(ledMat, 0.008, 0.006, 0.032, sx * 0.075, 0.05, 0.072);
      }
    } else if (freestyle) {
      // Top strap, camera cage brace, VTX antenna and buzzer.
      box(dark, 0.072, 0.01, 0.036, 0, 0.091, 0.064);
      box(accent, 0.068, 0.005, 0.012, 0, 0.098, 0.064);
      cyl(metal, 0.004, 0.004, 0.03, 6, 0.038, 0.045, 0.06);
      sphere(metal, 0.009, 0.038, 0.062, 0.059);
      cyl(dark, 0.003, 0.003, 0.16, 6, 0.038, 0.14, 0.075, 0.58);
      sphere(accent, 0.007, 0.038, 0.216, 0.038);
      box(accent, 0.075, 0.008, 0.05, 0, 0.035, 0.078);
      box(dark, 0.018, 0.015, 0.018, 0, 0.032, 0.098);
      for (const sx of [-1, 1]) {
        box(ledMat, 0.012, 0.007, 0.036, sx * 0.064, 0.036, 0.072);
      }
    } else {
      // Long-range kit: GPS puck mast, twin antennas and tall landing gear.
      cyl(dark, 0.005, 0.005, 0.035, 8, 0, 0.06, 0.074);
      cyl(metal, 0.019, 0.021, 0.012, 14, 0, 0.082, 0.074);
      box(accent, 0.024, 0.004, 0.024, 0, 0.089, 0.074);
      for (const sx of [-1, 1]) {
        cyl(dark, 0.0035, 0.0035, 0.19, 6, sx * 0.042, 0.135, 0.102, 0.55, sx * 0.08);
        sphere(accent, 0.008, sx * 0.042, 0.224, 0.045);
        box(dark, 0.014, 0.012, 0.026, sx * 0.062, 0.041, 0.092);
        box(ledMat, 0.009, 0.006, 0.032, sx * 0.071, 0.041, 0.08);
        box(metal, 0.008, 0.08, 0.008, sx * 0.086, 0.022, 0.048, 0.3);
        box(metal, 0.008, 0.08, 0.008, sx * 0.086, 0.022, 0.048, -0.3);
      }
      box(accent, 0.065, 0.008, 0.045, 0, 0.039, 0.102);
    }

    // Arms, motors, ducts and solid-state details.
    const motorPositions: [number, number, number][] = [
      [-0.115, -0.115, 1],
      [0.115, -0.115, -1],
      [-0.115, 0.115, -1],
      [0.115, 0.115, 1]
    ];
    for (const [x, z, dir] of motorPositions) {
      const sx = Math.sign(x);
      const sz = Math.sign(z);
      const angle = Math.atan2(sx, sz);
      box(carbon, isWhoop ? 0.018 : 0.022, 0.008, 0.165, x / 2, 0.026, z / 2, 0, angle);
      box(carbon, 0.046 * ps, 0.006, 0.046 * ps, x, 0.03, z, 0, angle);
      if (freestyle || longRange) {
        box(carbon, 0.017, 0.014, 0.034, x * 1.06, 0.019, z * 1.06, 0, angle);
        box(metal, 0.008, 0.008, 0.008, x * 0.92, 0.034, z * 0.92);
        box(metal, 0.008, 0.008, 0.008, x * 1.18, 0.034, z * 1.18);
      }
      // Motor base, ribbed bell, cooling holes and shaft.
      cyl(metal, 0.0165 * ps, 0.0175 * ps, 0.03, 10, x, 0.043, z);
      cyl(dark, 0.0185 * ps, 0.0185 * ps, 0.008, 12, x, 0.045, z);
      cyl(accent, 0.0205 * ps, 0.0195 * ps, 0.017, 14, x, 0.061, z);
      for (const dy of [0.056, 0.061, 0.066]) {
        cyl(metal, 0.021 * ps, 0.021 * ps, 0.0022, 14, x, dy, z);
      }
      if (freestyle || longRange) {
        for (let vent = 0; vent < 4; vent++) {
          const a = (vent / 4) * Math.PI * 2 + 0.35;
          box(dark, 0.006, 0.008, 0.004, x + Math.cos(a) * 0.021 * ps, 0.061, z + Math.sin(a) * 0.021 * ps, 0, -a);
        }
      }
      cyl(metal, 0.0034, 0.0034, 0.014, 6, x, 0.071, z);
      if (ducted) {
        const ductRadius = propR * (isWhoop ? 1.14 : 1.16) + 0.011;
        torus(accent, ductRadius, isWhoop ? 0.01 : 0.0115, 6, 20, x, 0.061, z);
        torus(carbon, ductRadius - 0.004, 0.0032, 4, 18, x, 0.044, z);
        for (let spoke = 0; spoke < (isWhoop ? 3 : 4); spoke++) {
          const a = (spoke / (isWhoop ? 3 : 4)) * Math.PI * 2 + Math.PI / 4;
          box(
            accent,
            0.005,
            0.021,
            ductRadius * 0.35,
            x + Math.cos(a) * ductRadius * 0.72,
            0.054,
            z + Math.sin(a) * ductRadius * 0.72,
            0,
            -a + Math.PI / 2
          );
        }
        if (isCine) {
          torus(dark, ductRadius + 0.013, 0.016, 5, 18, x, 0.06, z);
        }
        box(dark, 0.01, 0.024, 0.03, x + sx * ductRadius * 0.98, 0.057, z + 0.002);
      }
      if (sz > 0) {
        box(ledMat, 0.011, 0.005, 0.03, x * 0.72, 0.033, z * 0.72);
      }
    }

    // Merge all static parts by material.
    for (const [mat, geoms] of buckets) {
      const merged = mergeAndDispose(geoms);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.disposables.push(merged);
    }

    // Separate propellers so motor speed drives visible spin.
    const blades = longRange ? 2 : 3;
    const propGeo = buildPropGeometry(propR, blades, { axis: 'y', pitch: 0.3 });
    this.disposables.push(propGeo);
    for (const [x, z, dir] of motorPositions) {
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(x, 0.075, z);
      prop.castShadow = true;
      this.group.add(prop);
      this.props.push({ mesh: prop, dir });
    }
  }

  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position);
    this.group.quaternion.copy(quaternion);
  }

  spin(dt: number, motors: readonly number[]): void {
    for (let i = 0; i < this.props.length; i++) {
      const prop = this.props[i];
      const speed = motors[i] ?? 0;
      if (speed > 0.001) prop.mesh.rotation.y += (speed * 115 + 2.5) * dt * prop.dir;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.props = [];
  }
}
