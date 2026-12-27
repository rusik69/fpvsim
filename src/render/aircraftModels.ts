import * as THREE from 'three';
import type { AircraftSpec, WingSpec, WingModelStyle } from '../content/aircraft';
import type { AircraftState } from '../sim/aircraft';
import { DroneVisual } from './MapScene';

export interface AircraftVisual {
  readonly group: THREE.Group;
  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void;
  spin(dt: number, motors: readonly number[]): void;
  setFromState(state: AircraftState): void;
  dispose(): void;
}

const STYLE_ACCENTS: Record<WingModelStyle, string> = {
  'forward-swept': '#ff6a1a',
  'forward-swept-long': '#c9d84a',
  'twin-v-tail': '#3a9bd8',
  'pusher-v-tail': '#e4e7ea',
  'swept-wing': '#4fbf7a'
};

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
  // Shape space: x = span, y = -z chord (positive y is nose/front).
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

class WingVisual implements AircraftVisual {
  readonly group = new THREE.Group();
  private props: THREE.Group[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material)[] = [];
  private propDisposables: (THREE.BufferGeometry | THREE.Material)[] = [];

  constructor(spec: WingSpec) {
    const accent = new THREE.MeshStandardMaterial({
      color: STYLE_ACCENTS[spec.modelStyle],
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
    const canopyGeo = new THREE.SphereGeometry(Math.max(0.045, chord * 0.42), 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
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

    // Wingtip LEDs and winglets.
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
        const finGeo = new THREE.BoxGeometry(Math.max(0.008, span * 0.012), Math.max(0.05, span * 0.075), tipChord * 0.55);
        this.disposables.push(finGeo);
        const fin = new THREE.Mesh(finGeo, accent);
        fin.position.set(tipX, dihedral + Math.max(0.03, span * 0.04), tipZ + tipChord * 0.2);
        fin.rotation.x = -0.12;
        this.group.add(fin);
      }
    }

    // V-tail for the conventional fuselage models.
    if (style === 'twin-v-tail' || style === 'pusher-v-tail') {
      const tailLength = Math.max(0.11, podLength * 0.32);
      const tailGeo = new THREE.BoxGeometry(Math.max(0.016, span * 0.02), tailLength, Math.max(0.012, chord * 0.1));
      this.disposables.push(tailGeo);
      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(tailGeo, accent);
        fin.position.set(side * tailLength * 0.32, tailLength * 0.36, podLength * 0.46);
        fin.rotation.z = side * -0.72;
        fin.castShadow = true;
        this.group.add(fin);
      }
    }

    // Motors and propellers.
    const propRadius = style === 'twin-v-tail' ? Math.max(0.055, span * 0.095) : Math.max(0.07, span * 0.13);
    const motorGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.045, 12);
    motorGeo.rotateX(Math.PI / 2);
    this.disposables.push(motorGeo);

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
    motorPositions.forEach(([x, y, z], index) => {
      const motor = new THREE.Mesh(motorGeo, metal);
      motor.position.set(x, y, z);
      this.group.add(motor);
      const prop = makePropeller(propRadius, 2, propMat);
      prop.group.position.set(x, y, z + (style === 'twin-v-tail' ? -0.03 : 0.026));
      this.group.add(prop.group);
      this.props.push(prop.group);
      this.propDisposables.push(...prop.disposables);
      void index;
    });

    // Battery hatch line.
    const hatchGeo = new THREE.BoxGeometry(chord * 0.45, thickness * 0.5, podLength * 0.24);
    this.disposables.push(hatchGeo);
    const hatch = new THREE.Mesh(hatchGeo, dark);
    hatch.position.set(0, thickness * 0.65, podLength * 0.12);
    this.group.add(hatch);
  }

  setPose(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.group.position.copy(position);
    this.group.quaternion.copy(quaternion);
  }

  spin(dt: number, motors: readonly number[]): void {
    if (this.props.length === 0) return;
    for (let i = 0; i < this.props.length; i++) {
      const speed = this.props.length === 1 ? (motors[0] + motors[1] + motors[2] + motors[3]) / 4 : motors[i] ?? 0;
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
  return spec.kind === 'wing' ? new WingVisual(spec) : new DroneVisual(spec);
}
