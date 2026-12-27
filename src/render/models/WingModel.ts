import * as THREE from 'three';
import type { WingModelStyle, WingSpec } from '../../content/aircraft';
import {
  boxGeometry,
  buildAirfoilLoft,
  buildFuselageLoft,
  buildPropGeometry,
  capsuleGeometry,
  cylinderGeometry,
  makeHalfFuselageSections,
  mergeAndDispose,
  sphereGeometry
} from './geometry';
import {
  makeCarbonTexture,
  makeWingDecalTexture,
  makeWingLiveryTexture
} from './textures';
import type { AircraftVisual } from './types';

const STYLE_ACCENTS: Record<WingModelStyle, string> = {
  'forward-swept': '#ff6a1a',
  'forward-swept-long': '#c9d84a',
  'twin-v-tail': '#3a9bd8',
  'pusher-v-tail': '#e14d3f',
  'swept-wing': '#4fbf7a'
};

const STYLE_BODY: Record<WingModelStyle, string> = {
  'forward-swept': '#20262c',
  'forward-swept-long': '#1e261f',
  'twin-v-tail': '#e3e8eb',
  'pusher-v-tail': '#d6dce0',
  'swept-wing': '#1d2429'
};

export class WingModel implements AircraftVisual {
  readonly group = new THREE.Group();
  private props: THREE.Mesh[] = [];
  private disposables: (THREE.BufferGeometry | THREE.Material | THREE.Texture)[] = [];

  constructor(spec: WingSpec) {
    const style = spec.modelStyle;
    const accentColor = STYLE_ACCENTS[style];
    const isFlyingWing =
      style === 'forward-swept' || style === 'forward-swept-long' || style === 'swept-wing';
    const isForward = style === 'forward-swept' || style === 'forward-swept-long';
    const isSwept = style === 'swept-wing';

    const carbonTex = makeCarbonTexture(2.6, 2.6);
    const liveryTex = makeWingLiveryTexture(style, accentColor, spec.name);
    const carbon = new THREE.MeshStandardMaterial({
      map: carbonTex,
      color: '#d6dde2',
      roughness: 0.46,
      metalness: 0.5
    });
    const livery = new THREE.MeshStandardMaterial({
      map: liveryTex,
      color: '#ffffff',
      roughness: 0.46,
      metalness: 0.18,
      side: THREE.DoubleSide
    });
    const body = new THREE.MeshStandardMaterial({
      color: STYLE_BODY[style],
      roughness: 0.42,
      metalness: 0.22
    });
    const accent = new THREE.MeshStandardMaterial({
      color: accentColor,
      roughness: 0.4,
      metalness: 0.28
    });
    const dark = new THREE.MeshStandardMaterial({ color: '#10151a', roughness: 0.56, metalness: 0.25 });
    const glass = new THREE.MeshStandardMaterial({
      color: '#273842',
      roughness: 0.16,
      metalness: 0.55,
      transparent: true,
      opacity: 0.86
    });
    const metal = new THREE.MeshStandardMaterial({ color: '#929ca3', roughness: 0.3, metalness: 0.82 });
    const lens = new THREE.MeshStandardMaterial({
      color: '#43d4f6',
      roughness: 0.16,
      metalness: 0.35,
      emissive: '#1688a3',
      emissiveIntensity: 0.8
    });
    const ledRed = new THREE.MeshStandardMaterial({
      color: '#ff3c3c',
      emissive: '#ff1c1c',
      emissiveIntensity: 1.1
    });
    const ledGreen = new THREE.MeshStandardMaterial({
      color: '#3fff78',
      emissive: '#17b544',
      emissiveIntensity: 1.1
    });
    const propMat = new THREE.MeshStandardMaterial({
      color: '#23282d',
      roughness: 0.48,
      metalness: 0.2,
      side: THREE.DoubleSide
    });
    this.disposables.push(
      carbonTex,
      liveryTex,
      carbon,
      livery,
      body,
      accent,
      dark,
      glass,
      metal,
      lens,
      ledRed,
      ledGreen,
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
    const capsule = (
      mat: THREE.Material,
      radius: number,
      length: number,
      segments: number,
      x: number,
      y: number,
      z: number,
      rx = 0,
      ry = 0,
      rz = 0
    ) => add(mat, capsuleGeometry(radius, length, segments, x, y, z, rx, ry, rz));

    const span = spec.wingspanM;
    const chord = spec.chordM;
    const length = spec.lengthM;
    const rootChord = isFlyingWing ? chord * 1.45 : chord * 1.18;
    const tipChord = isFlyingWing ? chord * (isSwept ? 0.44 : 0.58) : chord * 0.52;
    const sweep = isForward ? -chord * 0.68 : isSwept ? chord * 0.34 : chord * 0.04;
    const dihedral = style === 'forward-swept' ? 0.02 : style === 'twin-v-tail' ? 0.026 : 0.014;
    const thicknessRoot = 0.125;
    const thicknessTip = 0.082;
    const wingY = isFlyingWing ? 0.008 : style === 'twin-v-tail' ? 0.056 : 0.03;
    const wingZ = isFlyingWing ? 0.02 : -length * 0.035;

    // Main wing: lofted airfoil sections with sweep, dihedral, washout and livery UVs.
    const wingGeo = buildAirfoilLoft({
      span,
      rootChord,
      tipChord,
      sweep,
      dihedral,
      thicknessRoot,
      thicknessTip,
      washoutDeg: isFlyingWing ? -2.5 : -1.5,
      camber: isSwept || isForward ? 0.025 : 0.018,
      yOffset: wingY,
      zOffset: wingZ,
      spanSegments: 10,
      aroundSegments: 16
    });
    this.disposables.push(wingGeo);
    const wingMesh = new THREE.Mesh(wingGeo, livery);
    wingMesh.castShadow = true;
    wingMesh.receiveShadow = true;
    this.group.add(wingMesh);

    // Wingtip winglets / fins on flying-wing layouts.
    if (isFlyingWing) {
      const finHeight = isSwept ? Math.max(0.055, span * 0.075) : Math.max(0.05, span * 0.068);
      const finBase = buildAirfoilLoft({
        spanStart: 0,
        spanEnd: finHeight,
        rootChord: tipChord * 0.95,
        tipChord: tipChord * 0.48,
        sweep: tipChord * 0.32,
        dihedral: 0,
        thicknessRoot: 0.09,
        thicknessTip: 0.06,
        yOffset: 0,
        zOffset: 0,
        spanSegments: 3,
        aroundSegments: 8
      });
      finBase.rotateZ(Math.PI / 2);
      for (const side of [-1, 1]) {
        const fin = finBase.clone();
        fin.translate(side * (span / 2), wingY + dihedral + 0.004, wingZ + sweep + tipChord * 0.06);
        add(accent, fin);
      }
      finBase.dispose();
    }

    // Fuselage / center pod.
    if (isFlyingWing) {
      const podSections = [
        { z: wingZ - length * 0.5, width: chord * 0.24, height: chord * 0.26, y: wingY + 0.012 },
        { z: wingZ - length * 0.28, width: chord * 0.58, height: chord * 0.52, y: wingY + 0.018 },
        { z: wingZ + length * 0.02, width: chord * 0.52, height: chord * 0.44, y: wingY + 0.022 },
        { z: wingZ + length * 0.34, width: chord * 0.2, height: chord * 0.22, y: wingY + 0.026 },
        { z: wingZ + length * 0.48, width: chord * 0.08, height: chord * 0.12, y: wingY + 0.03 }
      ];
      add(carbon, buildFuselageLoft(podSections, 12));
      // Canopy hump and nose accent.
      add(glass, sphereGeometry(chord * 0.34, 0, wingY + chord * 0.2, wingZ - chord * 0.2, 0.74, 0.5, 1.25, 12, 8));
      add(accent, boxGeometry(chord * 0.22, chord * 0.035, chord * 0.32, 0, wingY + chord * 0.17, wingZ - chord * 0.43, -0.2));
    } else {
      const bodySections = makeHalfFuselageSections(
        length * 0.94,
        Math.max(0.032, chord * 0.3),
        Math.max(0.032, chord * 0.34),
        wingY * 0.35
      );
      add(style === 'pusher-v-tail' ? body : carbon, buildFuselageLoft(bodySections, 12));
      if (style === 'pusher-v-tail') {
        add(dark, sphereGeometry(chord * 0.36, 0, wingY * 0.4 + 0.036, -length * 0.14, 0.72, 0.5, 1.35, 12, 8));
        add(accent, boxGeometry(chord * 0.28, chord * 0.05, chord * 0.5, 0, wingY * 0.4 + 0.01, -length * 0.3, -0.15));
        add(accent, boxGeometry(chord * 0.42, chord * 0.045, chord * 0.22, 0, wingY * 0.4 + 0.035, length * 0.08));
        // Ventral skid.
        box(carbon, 0.018, 0.03, length * 0.16, 0, -chord * 0.22, -length * 0.16);
      } else {
        add(glass, sphereGeometry(chord * 0.4, 0, wingY * 0.4 + 0.05, -length * 0.16, 0.78, 0.52, 1.45, 12, 8));
        add(accent, boxGeometry(chord * 0.42, chord * 0.038, chord * 0.34, 0, wingY * 0.4 + 0.045, -length * 0.37));
        add(accent, boxGeometry(chord * 0.3, chord * 0.045, chord * 0.4, 0, wingY * 0.4 + 0.045, length * 0.22));
      }

      // V-tail pair built from lofted half-surfaces.
      const tailHeight = Math.max(0.12, length * 0.19);
      const tailBase = buildAirfoilLoft({
        spanStart: 0,
        spanEnd: tailHeight,
        rootChord: length * 0.19,
        tipChord: length * 0.075,
        sweep: length * 0.045,
        dihedral: 0,
        thicknessRoot: 0.09,
        thicknessTip: 0.06,
        yOffset: 0,
        zOffset: 0,
        spanSegments: 3,
        aroundSegments: 8
      });
      const tailZ = length * 0.38;
      const tailY = wingY * 0.38 + 0.035;
      const rightTail = tailBase.clone();
      rightTail.rotateZ(0.62);
      rightTail.translate(0, tailY, tailZ);
      add(accent, rightTail);
      const leftTail = tailBase.clone();
      leftTail.rotateZ(Math.PI - 0.62);
      leftTail.translate(0, tailY, tailZ);
      add(accent, leftTail);
      tailBase.dispose();
    }

    // FPV camera lens at the nose of the fuselage/pod.
    const camZ = isFlyingWing ? wingZ - length * 0.4 : -length * 0.43;
    const camY = wingY + (isFlyingWing ? chord * 0.17 : 0.062);
    box(dark, 0.048, 0.034, 0.036, 0, camY, camZ);
    cyl(metal, 0.015, 0.015, 0.012, 12, 0, camY, camZ - 0.023, Math.PI / 2);
    sphere(lens, 0.011, 0, camY, camZ - 0.03);

    // Nacelles and motor mounts.
    const motors: { x: number; y: number; z: number; radius: number; side: number }[] = [];
    if (spec.twinMotor) {
      const motorX = span * 0.24;
      const motorY = wingY + dihedral * 0.24 + 0.01;
      const motorZ = wingZ - rootChord * 0.38;
      const propRadius = Math.max(0.055, span * 0.095);
      for (const side of [-1, 1]) {
        const x = side * motorX;
        capsule(accent, Math.max(0.026, chord * 0.2), 0.13, 10, x, motorY, motorZ + 0.05, Math.PI / 2);
        cyl(metal, 0.019, 0.019, 0.045, 12, x, motorY, motorZ, Math.PI / 2);
        box(dark, 0.075, 0.012, 0.05, x, motorY - 0.032, motorZ + 0.05);
        motors.push({ x, y: motorY, z: motorZ, radius: propRadius, side });
      }
    } else {
      const motorY = isFlyingWing ? wingY + chord * 0.13 : wingY * 0.38 + 0.04;
      const motorZ = isFlyingWing ? wingZ + length * 0.46 : length * 0.45;
      const propRadius = Math.max(0.062, span * 0.115);
      capsule(dark, Math.max(0.022, chord * 0.16), 0.08, 8, 0, motorY, motorZ + 0.01, Math.PI / 2);
      cyl(metal, 0.018, 0.018, 0.045, 12, 0, motorY, motorZ, Math.PI / 2);
      motors.push({ x: 0, y: motorY, z: motorZ, radius: propRadius, side: 0 });
    }

    // Control-surface seams, antenna and wingtip LED navigation lights.
    for (const side of [-1, 1]) {
      const seamSpan = span * 0.24;
      box(
        dark,
        seamSpan,
        0.005,
        0.011,
        side * span * 0.3,
        wingY + dihedral * 0.72 + thicknessRoot * rootChord * 0.48,
        wingZ + sweep * 0.72 + rootChord * 0.3
      );
      const tipX = side * (span / 2);
      const tipY = wingY + dihedral + thicknessRoot * tipChord * 0.25;
      const tipZ = wingZ + sweep + tipChord * 0.16;
      add(side < 0 ? ledRed : ledGreen, sphereGeometry(Math.max(0.008, span * 0.01), tipX, tipY, tipZ));
      box(accent, 0.012, Math.max(0.012, tipChord * 0.1), tipChord * 0.46, side * span * 0.45, wingY + dihedral * 0.9 + 0.004, wingZ + sweep * 0.9);
    }
    cyl(metal, 0.0032, 0.0032, Math.max(0.1, span * 0.14), 6, span * 0.05, wingY + 0.06, length * 0.2, 0.55);

    // Merge static parts by material.
    for (const [mat, geoms] of buckets) {
      const merged = mergeAndDispose(geoms);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.disposables.push(merged);
    }

    // Propellers are separate meshes so they can spin around the longitudinal axis.
    for (const motor of motors) {
      const propGeo = buildPropGeometry(motor.radius, 2, { axis: 'z', pitch: 0.34 });
      this.disposables.push(propGeo);
      const prop = new THREE.Mesh(propGeo, propMat);
      const tractor = spec.twinMotor;
      prop.position.set(motor.x, motor.y, motor.z + (tractor ? -0.045 : 0.045));
      prop.castShadow = true;
      this.group.add(prop);
      this.props.push(prop);
    }

    // Wing name decal.
    const decal = makeWingDecalTexture(spec.name, accentColor);
    this.disposables.push(decal);
    const decalMat = new THREE.MeshBasicMaterial({
      map: decal,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2
    });
    this.disposables.push(decalMat);
    const decalWidth = Math.min(span * 0.44, rootChord * 3.1);
    const decalGeo = new THREE.PlaneGeometry(decalWidth, decalWidth / 4);
    decalGeo.rotateX(-Math.PI / 2);
    this.disposables.push(decalGeo);
    const decalMesh = new THREE.Mesh(decalGeo, decalMat);
    decalMesh.position.set(
      0,
      wingY + thicknessRoot * rootChord * 0.55 + 0.004,
      wingZ + rootChord * 0.06
    );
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
        this.props.length === 1
          ? (motors[0] + motors[1] + motors[2] + motors[3]) / 4
          : motors[i] ?? 0;
      if (speed > 0.001) {
        this.props[i].rotation.z += (speed * 95 + 2) * dt * (i % 2 === 0 ? 1 : -1);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.props = [];
  }
}
