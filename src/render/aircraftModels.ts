import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type {
  AircraftSpec,
  DroneClass,
  MultirotorSpec,
  WingModelStyle,
  WingSpec
} from '../content/aircraft';
import type { AircraftState } from '../sim/aircraft';

export interface AircraftVisual {
  readonly group: THREE.Group;
  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void;
  spin(dt: number, motors: readonly number[]): void;
  setFromState(state: AircraftState): void;
  dispose(): void;
}

const CLASS_ACCENTS: Record<DroneClass, string> = {
  whoop: '#32c9e0',
  micro: '#ff9a2a',
  freestyle: '#ff6a1a',
  longrange: '#d8b84a'
};

const STYLE_ACCENTS: Record<WingModelStyle, string> = {
  'forward-swept': '#ff6a1a',
  'forward-swept-long': '#c9d84a',
  'twin-v-tail': '#3a9bd8',
  'pusher-v-tail': '#e4e7ea',
  'swept-wing': '#4fbf7a'
};

function makePropGeometry(radius: number, blades: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const hub = new THREE.CylinderGeometry(radius * 0.13, radius * 0.15, radius * 0.14, 8);
  parts.push(hub);
  for (let i = 0; i < blades; i++) {
    const blade = new THREE.BoxGeometry(radius * 0.94, radius * 0.028, radius * 0.27);
    blade.translate(radius * 0.52, 0, 0);
    blade.rotateX(radius > 0.12 ? 0.28 : 0.36);
    blade.rotateY((i * Math.PI * 2) / blades);
    parts.push(blade);
  }
  const merged = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return merged;
}

class MultirotorVisual implements AircraftVisual {
  readonly group = new THREE.Group();
  private props: { mesh: THREE.Mesh; dir: number }[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor(spec: MultirotorSpec) {
    this.group.scale.setScalar(spec.wheelbaseMm / 230);
    const accentColor = CLASS_ACCENTS[spec.class];
    const carbon = new THREE.MeshStandardMaterial({ color: '#171b20', roughness: 0.42, metalness: 0.58 });
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.4,
      metalness: 0.38,
      emissive: accentColor,
      emissiveIntensity: 0.12
    });
    const metal = new THREE.MeshStandardMaterial({ color: '#8f989e', roughness: 0.3, metalness: 0.84 });
    const dark = new THREE.MeshStandardMaterial({ color: '#111519', roughness: 0.55, metalness: 0.35 });
    const batteryMat = new THREE.MeshStandardMaterial({ color: '#2d3842', roughness: 0.56, metalness: 0.22 });
    const lensMat = new THREE.MeshStandardMaterial({
      color: '#3cd3f5',
      roughness: 0.18,
      metalness: 0.4,
      emissive: '#1688a3',
      emissiveIntensity: 0.85
    });
    const ledMat = new THREE.MeshStandardMaterial({
      color: accentColor,
      emissive: accentColor,
      emissiveIntensity: 1.25,
      roughness: 0.3
    });
    const propMat = new THREE.MeshStandardMaterial({
      color: '#252a2e',
      roughness: 0.5,
      metalness: 0.18,
      side: THREE.DoubleSide
    });
    this.disposables.push(carbon, accent, metal, dark, batteryMat, lensMat, ledMat, propMat);

    const propDiam = Math.max(0.055, (spec.propIn * 0.0254 * 230) / spec.wheelbaseMm);
    const propR = propDiam / 2;
    const ps = Math.max(0.55, Math.min(1.35, propDiam / 0.127));
    const isWhoop = spec.class === 'whoop';
    const isCine = spec.class === 'micro';
    const longRange = spec.class === 'longrange';
    const freestyle = spec.class === 'freestyle';
    const ducted = isWhoop || isCine;

    const buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
    const add = (mat: THREE.Material, g: THREE.BufferGeometry) => {
      let list = buckets.get(mat);
      if (!list) {
        list = [];
        buckets.set(mat, list);
      }
      list.push(g);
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
    ) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (rx !== 0) g.rotateX(rx);
      if (ry !== 0) g.rotateY(ry);
      if (rz !== 0) g.rotateZ(rz);
      g.translate(x, y, z);
      add(mat, g);
    };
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
      rz = 0
    ) => {
      const g = new THREE.CylinderGeometry(rTop, rBot, h, segs);
      if (rx !== 0) g.rotateX(rx);
      if (rz !== 0) g.rotateZ(rz);
      g.translate(x, y, z);
      add(mat, g);
    };
    const sphere = (
      mat: THREE.Material,
      radius: number,
      x: number,
      y: number,
      z: number,
      sx = 1,
      sy = 1,
      sz = 1
    ) => {
      const g = new THREE.SphereGeometry(radius, 10, 8);
      g.scale(sx, sy, sz);
      g.translate(x, y, z);
      add(mat, g);
    };
    const torus = (
      mat: THREE.Material,
      radius: number,
      tube: number,
      radial: number,
      tubular: number,
      x: number,
      y: number,
      z: number
    ) => {
      const g = new THREE.TorusGeometry(radius, tube, radial, tubular);
      g.rotateX(Math.PI / 2);
      g.translate(x, y, z);
      add(mat, g);
    };

    // Bevelled carbon X-frame: separate lower and upper plates plus side rails.
    box(carbon, 0.105, 0.01, 0.155, 0, 0.018, 0);
    box(carbon, 0.094, 0.006, 0.142, 0, 0.023, 0);
    box(carbon, 0.086, 0.008, 0.118, 0, 0.036, 0);
    box(carbon, 0.078, 0.005, 0.045, 0, 0.026, -0.088);
    box(carbon, 0.078, 0.005, 0.045, 0, 0.026, 0.088);
    if (freestyle || longRange) {
      box(carbon, 0.02, 0.018, 0.09, 0.062, 0.03, 0);
      box(carbon, 0.02, 0.018, 0.09, -0.062, 0.03, 0);
    }

    // FC / ESC stack and silicone wire runs.
    box(dark, 0.044, 0.01, 0.044, 0, 0.028, 0);
    box(accent, 0.038, 0.005, 0.038, 0, 0.035, 0);
    box(dark, 0.032, 0.008, 0.032, 0, 0.041, 0);
    box(accent, 0.006, 0.006, 0.06, 0.022, 0.031, -0.02);
    box(accent, 0.006, 0.006, 0.06, -0.022, 0.031, -0.02);

    // Battery pack, strap, connector and lead.
    const batW = 0.06 * Math.max(0.78, Math.min(1.15, ps));
    const batL = 0.104 * Math.max(0.8, Math.min(1.22, ps));
    const batH = longRange ? 0.05 : 0.032;
    const batY = 0.044 + batH / 2;
    box(batteryMat, batW, batH, batL, 0, batY, 0.024);
    box(dark, batW + 0.008, 0.007, 0.024, 0, batY + batH / 2 + 0.002, 0.004);
    box(accent, 0.014, 0.01, 0.022, 0.016, batY + batH / 2 + 0.004, batL / 2 + 0.022);
    cyl(accent, 0.0025, 0.0025, 0.035, 5, 0.022, batY + 0.005, batL / 2 + 0.045, Math.PI / 2);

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
      // Arm and motor mount.
      box(carbon, isWhoop ? 0.017 : 0.021, 0.008, 0.164, x / 2, 0.026, z / 2, 0, angle);
      box(carbon, 0.048 * ps, 0.006, 0.048 * ps, x, 0.03, z, 0, angle);
      if (freestyle || longRange) {
        box(carbon, 0.016, 0.014, 0.032, x * 1.1, 0.019, z * 1.1, 0, angle);
      }
      // Motor base, ribbed bell and shaft.
      cyl(metal, 0.0165 * ps, 0.0175 * ps, 0.03, 10, x, 0.043, z);
      cyl(accent, 0.0205 * ps, 0.0195 * ps, 0.016, 12, x, 0.059, z);
      cyl(metal, 0.021 * ps, 0.021 * ps, 0.0025, 12, x, 0.055, z);
      cyl(metal, 0.021 * ps, 0.021 * ps, 0.0025, 12, x, 0.06, z);
      cyl(metal, 0.021 * ps, 0.021 * ps, 0.0025, 12, x, 0.065, z);
      cyl(metal, 0.0034, 0.0034, 0.013, 6, x, 0.069, z);
      // Ducted shells for whoop and cinewhoop classes.
      if (ducted) {
        const ductRadius = propR * (isWhoop ? 1.14 : 1.16) + 0.01;
        torus(accent, ductRadius, isWhoop ? 0.01 : 0.0115, 6, 16, x, 0.061, z);
        torus(carbon, ductRadius - 0.004, 0.0032, 4, 14, x, 0.045, z);
        for (const side of [-1, 1]) {
          box(accent, 0.004, 0.022, 0.018, x + side * (ductRadius - 0.003), 0.053, z + 0.004);
        }
      }
      // LED strip pointing aft on each rear arm.
      if (sz > 0) {
        box(ledMat, 0.01, 0.005, 0.03, x * 0.72, 0.034, z * 0.72);
      }
      const propGeo = makePropGeometry(propR, 3);
      this.disposables.push(propGeo);
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(x, 0.07, z);
      prop.castShadow = true;
      this.group.add(prop);
      this.props.push({ mesh: prop, dir });
    }

    // FPV camera pod, lens ring, lens and standoffs.
    box(carbon, 0.044, 0.038, 0.052, 0, 0.054, -0.084, -0.25);
    cyl(metal, 0.016, 0.016, 0.012, 12, 0, 0.06, -0.109, Math.PI / 2);
    sphere(lensMat, 0.0115, 0, 0.06, -0.116);
    cyl(carbon, 0.004, 0.004, 0.034, 6, 0.022, 0.043, -0.068);
    cyl(carbon, 0.004, 0.004, 0.034, 6, -0.022, 0.043, -0.068);

    // Antenna(s) and long-range GPS puck.
    if (longRange) {
      cyl(carbon, 0.003, 0.003, 0.14, 6, 0.036, 0.104, 0.074, 0.6);
      cyl(carbon, 0.003, 0.003, 0.14, 6, -0.036, 0.104, 0.074, 0.6);
      sphere(accent, 0.008, 0.036, 0.155, 0.04);
      sphere(accent, 0.008, -0.036, 0.155, 0.04);
      cyl(dark, 0.018, 0.02, 0.008, 12, 0, 0.064 + batH, 0.055);
      cyl(metal, 0.006, 0.006, 0.02, 6, 0, 0.03, 0.088);
    } else {
      cyl(carbon, 0.0026, 0.0026, isWhoop ? 0.075 : 0.11, 6, 0.032, 0.1, 0.072, 0.5);
      sphere(accent, 0.0065, 0.032, 0.105, 0.052);
    }

    for (const [mat, geoms] of buckets) {
      const merged = mergeGeometries(geoms, false);
      for (const g of geoms) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.disposables.push(merged);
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

  setFromState(state: AircraftState): void {
    this.group.position.set(state.position.x, state.position.y, state.position.z);
    this.group.quaternion.set(
      state.quaternion.x,
      state.quaternion.y,
      state.quaternion.z,
      state.quaternion.w
    );
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.props = [];
  }
}

function buildWingGeometry(
  span: number,
  rootChord: number,
  tipChord: number,
  forwardSweep: number,
  thickness: number,
  dihedral: number
): THREE.BufferGeometry {
  const half = span / 2;
  const shape = new THREE.Shape();
  shape.moveTo(0, rootChord * 0.55);
  shape.lineTo(half, tipChord * 0.55 + forwardSweep);
  shape.lineTo(half, -tipChord * 0.45 + forwardSweep);
  shape.lineTo(0, -rootChord * 0.45);
  shape.lineTo(-half, -tipChord * 0.45 + forwardSweep);
  shape.lineTo(-half, tipChord * 0.55 + forwardSweep);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: thickness * 0.25,
    bevelSize: thickness * 0.3,
    bevelSegments: 1,
    curveSegments: 1
  });
  geo.translate(0, 0, -thickness / 2);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    pos.setY(i, y + (Math.abs(x) / half) * dihedral);
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function makePropeller(radius: number, blades: number, material: THREE.Material): {
  group: THREE.Group;
  disposables: (THREE.BufferGeometry | THREE.Material)[];
} {
  const group = new THREE.Group();
  const disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  const hubGeo = new THREE.CylinderGeometry(radius * 0.12, radius * 0.12, radius * 0.3, 10);
  hubGeo.rotateX(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeo, material);
  disposables.push(hubGeo);
  group.add(hub);
  const bladeGeo = new THREE.BoxGeometry(radius * 0.16, radius * 1.9, radius * 0.035);
  disposables.push(bladeGeo);
  for (let i = 0; i < blades; i++) {
    const blade = new THREE.Mesh(bladeGeo, material);
    blade.rotation.z = (i * Math.PI) / blades;
    blade.castShadow = true;
    group.add(blade);
  }
  return { group, disposables };
}

function makeWingDecal(name: string, accent: string): { texture: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = 'rgba(10,13,15,0.66)';
  ctx.fillRect(8, 18, 496, 92);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 18, 496, 92);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.toUpperCase(), 256, 64, 468);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { texture, aspect: 4 };
}

class WingVisual implements AircraftVisual {
  readonly group = new THREE.Group();
  private props: THREE.Group[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];
  private propDisposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor(spec: WingSpec) {
    const accentColor = STYLE_ACCENTS[spec.modelStyle];
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.42,
      metalness: 0.25
    });
    const carbon = new THREE.MeshStandardMaterial({
      color: '#1b2025',
      roughness: 0.5,
      metalness: 0.35
    });
    const dark = new THREE.MeshStandardMaterial({ color: '#12161a', roughness: 0.6, metalness: 0.2 });
    const glass = new THREE.MeshStandardMaterial({
      color: '#26343d',
      roughness: 0.2,
      metalness: 0.5
    });
    const metal = new THREE.MeshStandardMaterial({ color: '#8b9499', roughness: 0.35, metalness: 0.7 });
    const lens = new THREE.MeshStandardMaterial({
      color: '#3cd3f5',
      roughness: 0.2,
      metalness: 0.3,
      emissive: '#1688a3',
      emissiveIntensity: 0.7
    });
    const ledRed = new THREE.MeshStandardMaterial({
      color: '#ff4040',
      emissive: '#ff2020',
      emissiveIntensity: 0.8
    });
    const ledGreen = new THREE.MeshStandardMaterial({
      color: '#42ff7a',
      emissive: '#18c04a',
      emissiveIntensity: 0.8
    });
    const propMat = new THREE.MeshStandardMaterial({ color: '#252a2e', roughness: 0.55, metalness: 0.2 });
    this.disposables.push(accent, carbon, dark, glass, metal, lens, ledRed, ledGreen, propMat);

    const span = spec.wingspanM;
    const chord = spec.chordM;
    const style = spec.modelStyle;
    const isForwardSwept = style === 'forward-swept' || style === 'forward-swept-long';
    const isSweptWing = style === 'swept-wing';
    const rootChord = isSweptWing ? chord * 1.25 : isForwardSwept ? chord * 1.75 : chord * 1.4;
    const tipChord = isSweptWing ? chord * 0.42 : isForwardSwept ? chord * 0.58 : chord * 0.55;
    const forwardSweep = isForwardSwept ? chord * 0.85 : isSweptWing ? -chord * 0.35 : -chord * 0.12;
    const dihedral = style === 'twin-v-tail' ? 0.03 : isForwardSwept ? 0.02 : 0.015;
    const thickness = Math.max(0.018, span * 0.022);

    const wingGeo = buildWingGeometry(span, rootChord, tipChord, forwardSweep, thickness, dihedral);
    this.disposables.push(wingGeo);
    const wing = new THREE.Mesh(wingGeo, isSweptWing ? accent : carbon);
    wing.castShadow = true;
    wing.receiveShadow = true;
    this.group.add(wing);

    // Center fuselage pod.
    const podLength = spec.lengthM * (isForwardSwept || isSweptWing ? 0.78 : 0.92);
    const podGeo = new THREE.CapsuleGeometry(
      Math.max(0.025, chord * 0.32),
      Math.max(0.04, podLength * 0.62),
      6,
      12
    );
    podGeo.rotateX(Math.PI / 2);
    this.disposables.push(podGeo);
    const pod = new THREE.Mesh(podGeo, carbon);
    pod.position.set(0, 0.005, isForwardSwept || isSweptWing ? 0.015 : -podLength * 0.05);
    pod.scale.set(1, 0.72, 1);
    pod.castShadow = true;
    this.group.add(pod);

    // Canopy.
    const canopyGeo = new THREE.SphereGeometry(
      Math.max(0.045, chord * 0.42),
      12,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.55
    );
    this.disposables.push(canopyGeo);
    const canopy = new THREE.Mesh(canopyGeo, glass);
    canopy.position.set(0, thickness * 0.7, -podLength * 0.16);
    canopy.scale.set(0.72, 0.55, 1.35);
    this.group.add(canopy);

    // FPV camera lens at the nose.
    const lensGeo = new THREE.SphereGeometry(Math.max(0.012, chord * 0.11), 10, 8);
    this.disposables.push(lensGeo);
    const fpvLens = new THREE.Mesh(lensGeo, lens);
    fpvLens.position.set(0, spec.fpvCamUpM - 0.005, -spec.fpvCamForwardM + 0.025);
    this.group.add(fpvLens);

    // Wingtip LEDs, winglets and control-surface seams.
    const tipGeo = new THREE.BoxGeometry(Math.max(0.03, span * 0.035), thickness * 1.15, tipChord * 0.85);
    this.disposables.push(tipGeo);
    const ledGeo = new THREE.SphereGeometry(Math.max(0.008, span * 0.01), 8, 6);
    this.disposables.push(ledGeo);
    for (const side of [-1, 1]) {
      const tipX = side * (span / 2);
      const tipZ = tipChord * 0.05 - forwardSweep;
      const tip = new THREE.Mesh(tipGeo, accent);
      tip.position.set(tipX, dihedral + thickness * 0.15, tipZ);
      this.group.add(tip);
      const led = new THREE.Mesh(ledGeo, side < 0 ? ledRed : ledGreen);
      led.position.set(tipX, dihedral + thickness * 0.25, tipZ + tipChord * 0.2);
      this.group.add(led);
      if (isForwardSwept || isSweptWing) {
        const finGeo = new THREE.BoxGeometry(
          Math.max(0.008, span * 0.012),
          Math.max(0.05, span * 0.075),
          tipChord * 0.55
        );
        this.disposables.push(finGeo);
        const fin = new THREE.Mesh(finGeo, accent);
        fin.position.set(tipX, dihedral + Math.max(0.03, span * 0.04), tipZ + tipChord * 0.2);
        fin.rotation.x = -0.12;
        this.group.add(fin);
      }
      const seamGeo = new THREE.BoxGeometry(Math.max(0.02, span * 0.22), 0.004, 0.012);
      this.disposables.push(seamGeo);
      const seam = new THREE.Mesh(seamGeo, dark);
      seam.position.set(
        side * span * 0.3,
        dihedral * 0.55 + thickness * 0.8,
        chord * 0.36 + forwardSweep * 0.35
      );
      this.group.add(seam);
    }

    // V-tail for the conventional fuselage models.
    if (style === 'twin-v-tail' || style === 'pusher-v-tail') {
      const tailLength = Math.max(0.11, podLength * 0.32);
      const tailGeo = new THREE.BoxGeometry(
        Math.max(0.016, span * 0.02),
        tailLength,
        Math.max(0.012, chord * 0.1)
      );
      this.disposables.push(tailGeo);
      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(tailGeo, accent);
        fin.position.set(side * tailLength * 0.32, tailLength * 0.36, podLength * 0.46);
        fin.rotation.z = side * -0.72;
        fin.castShadow = true;
        this.group.add(fin);
      }
    }

    // Motors, nacelles and propellers.
    const propRadius = style === 'twin-v-tail' ? Math.max(0.055, span * 0.095) : Math.max(0.07, span * 0.13);
    const motorGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.045, 12);
    motorGeo.rotateX(Math.PI / 2);
    this.disposables.push(motorGeo);
    const nacelleGeo = new THREE.CapsuleGeometry(0.034, 0.12, 4, 8);
    nacelleGeo.rotateX(Math.PI / 2);
    this.disposables.push(nacelleGeo);
    const spinnerGeo = new THREE.ConeGeometry(propRadius * 0.16, propRadius * 0.34, 10);
    spinnerGeo.rotateX(Math.PI / 2);
    this.disposables.push(spinnerGeo);

    const motorPositions: [number, number, number][] = [];
    if (spec.twinMotor) {
      for (const side of [-1, 1]) {
        motorPositions.push([side * span * 0.24, thickness * 0.35, -rootChord * 0.36]);
      }
    } else if (style === 'pusher-v-tail') {
      motorPositions.push([0, thickness * 0.4, podLength * 0.5]);
    } else {
      motorPositions.push([0, thickness * 0.45, podLength * 0.44]);
    }
    motorPositions.forEach(([x, y, z]) => {
      const motor = new THREE.Mesh(motorGeo, metal);
      motor.position.set(x, y, z);
      this.group.add(motor);
      if (spec.twinMotor) {
        const nacelle = new THREE.Mesh(nacelleGeo, accent);
        nacelle.position.set(x, y - 0.005, z + 0.05);
        nacelle.castShadow = true;
        this.group.add(nacelle);
      }
      const prop = makePropeller(propRadius, 2, propMat);
      prop.group.position.set(x, y, z + (style === 'twin-v-tail' ? -0.03 : 0.026));
      this.group.add(prop.group);
      this.props.push(prop.group);
      this.propDisposables.push(...prop.disposables);
      const spinner = new THREE.Mesh(spinnerGeo, accent);
      spinner.position.set(
        x,
        y,
        z + (style === 'twin-v-tail' ? -0.075 : 0.07)
      );
      this.group.add(spinner);
    });

    // Battery hatch, antenna and wing name decal.
    const hatchGeo = new THREE.BoxGeometry(chord * 0.45, thickness * 0.5, podLength * 0.24);
    this.disposables.push(hatchGeo);
    const hatch = new THREE.Mesh(hatchGeo, dark);
    hatch.position.set(0, thickness * 0.65, podLength * 0.12);
    this.group.add(hatch);
    const antennaGeo = new THREE.CylinderGeometry(0.003, 0.003, Math.max(0.1, span * 0.16), 5);
    this.disposables.push(antennaGeo);
    const antenna = new THREE.Mesh(antennaGeo, metal);
    antenna.position.set(span * 0.06, thickness + Math.max(0.06, span * 0.08), podLength * 0.3);
    antenna.rotation.x = 0.5;
    this.group.add(antenna);

    const decal = makeWingDecal(spec.name, accentColor);
    this.disposables.push(decal.texture);
    const decalMat = new THREE.MeshBasicMaterial({
      map: decal.texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    this.disposables.push(decalMat);
    const decalWidth = Math.min(span * 0.5, chord * 3.2);
    const decalGeo = new THREE.PlaneGeometry(decalWidth, decalWidth / decal.aspect);
    this.disposables.push(decalGeo);
    const decalMesh = new THREE.Mesh(decalGeo, decalMat);
    decalMesh.rotation.x = -Math.PI / 2;
    decalMesh.position.set(0, thickness * 0.95 + 0.002, 0.01);
    this.group.add(decalMesh);
  }

  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position);
    this.group.quaternion.copy(quaternion);
  }

  spin(dt: number, motors: readonly number[]): void {
    if (this.props.length === 0) return;
    for (let i = 0; i < this.props.length; i++) {
      const speed =
        this.props.length === 1 ? (motors[0] + motors[1] + motors[2] + motors[3]) / 4 : motors[i] ?? 0;
      if (speed > 0.001) this.props[i].rotation.z += (speed * 95 + 2) * dt * (i % 2 === 0 ? 1 : -1);
    }
  }

  setFromState(state: AircraftState): void {
    this.group.position.set(state.position.x, state.position.y, state.position.z);
    this.group.quaternion.set(
      state.quaternion.x,
      state.quaternion.y,
      state.quaternion.z,
      state.quaternion.w
    );
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const d of this.propDisposables) d.dispose();
    this.disposables = [];
    this.propDisposables = [];
    this.props = [];
  }
}

export function createAircraftVisual(spec: AircraftSpec): AircraftVisual {
  return spec.kind === 'wing' ? new WingVisual(spec) : new MultirotorVisual(spec);
}
