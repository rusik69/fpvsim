import * as THREE from 'three';
import type { CameraMode } from '../data/schemas';
import type { MapRenderSpec } from '../content/maps';
import type { TerrainSampler } from '../sim/terrain';

export type { CameraMode };

export interface CameraSettingsLike {
  mode: CameraMode;
  fov: number;
  tilt: number;
  chaseDistance: number;
}

export const CAMERA_MODES: CameraMode[] = ['fpv', 'chase', 'ground', 'overview'];

export interface FpvMount {
  forwardM: number;
  upM: number;
}

export function nextCameraMode(mode: CameraMode): CameraMode {
  const i = CAMERA_MODES.indexOf(mode);
  return CAMERA_MODES[(i + 1) % CAMERA_MODES.length];
}

/**
 * Camera transform helper. Smoothing is strictly visual and never written back
 * into the simulation.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  mode: CameraMode = 'fpv';
  private spawn = { x: 0, z: 0, yaw: 0 };
  private bounds = { x: 140, z: 110 };
  private skyRadius = 560;
  private terrain: TerrainSampler | null = null;
  private overviewCamera: MapRenderSpec['overviewCamera'] | null = null;
  private chasePos = new THREE.Vector3();
  private hasChase = false;
  private tmpForward = new THREE.Vector3();
  private tmpUp = new THREE.Vector3();
  private tmpRight = new THREE.Vector3();
  private tmpPos = new THREE.Vector3();
  private tmpDir = new THREE.Vector3();
  private tmpLook = new THREE.Vector3();
  private tmpQuat = new THREE.Quaternion();
  private screenGate = new THREE.Vector3();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(90, aspect, 0.03, 900);
  }

  configureEnvironment(
    spawn: { x: number; z: number; yaw: number },
    bounds: { x: number; z: number },
    render?: Pick<
      MapRenderSpec,
      'fogFar' | 'overviewCamera' | 'cameraNear' | 'cameraFar' | 'skyRadius'
    >,
    terrain: TerrainSampler | null = null
  ): void {
    this.spawn = { ...spawn };
    this.bounds = { ...bounds };
    this.terrain = terrain;
    this.skyRadius = Math.max(560, render?.skyRadius ?? (render?.fogFar ?? 560) * 1.8);
    this.overviewCamera = render?.overviewCamera ?? null;
    const near = render?.cameraNear ?? 0.03;
    const far = Math.max(
      900,
      render?.cameraFar ?? 0,
      Math.hypot(bounds.x, bounds.z) * 2.6,
      this.skyRadius * 1.15
    );
    if (this.camera.near !== near || this.camera.far !== far) {
      this.camera.near = near;
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }
  }

  setAspect(aspect: number): void {
    this.camera.aspect = Math.max(0.1, aspect);
    this.camera.updateProjectionMatrix();
  }

  snap(): void {
    this.hasChase = false;
  }

  update(
    dt: number,
    posePos: THREE.Vector3,
    poseQuat: THREE.Quaternion,
    settings: CameraSettingsLike,
    snapChase = false,
    fpvMount?: FpvMount,
    chaseMinDistance = 0
  ): void {
    this.mode = settings.mode;
    if (snapChase) this.hasChase = false;
    const cam = this.camera;
    this.tmpForward.set(0, 0, -1).applyQuaternion(poseQuat);
    this.tmpUp.set(0, 1, 0).applyQuaternion(poseQuat);
    this.tmpRight.set(1, 0, 0).applyQuaternion(poseQuat);

    if (this.mode === 'fpv') {
      // Mount at the nose/camera pod; tilt up from body level by the configured angle.
      const fov = Math.max(60, Math.min(140, settings.fov));
      if (cam.fov !== fov) {
        cam.fov = fov;
        cam.updateProjectionMatrix();
      }
      const tiltRad = (Math.max(0, Math.min(70, settings.tilt)) * Math.PI) / 180;
      cam.position
        .copy(posePos)
        .addScaledVector(this.tmpUp, fpvMount?.upM ?? 0.055)
        .addScaledVector(this.tmpForward, fpvMount?.forwardM ?? 0.075);
      this.tmpDir
        .copy(this.tmpForward)
        .multiplyScalar(Math.cos(tiltRad))
        .addScaledVector(this.tmpUp, Math.sin(tiltRad))
        .normalize();
      this.tmpLook.copy(cam.position).add(this.tmpDir);
      cam.up.copy(this.tmpUp);
      cam.lookAt(this.tmpLook);
      return;
    }

    if (this.mode === 'chase') {
      if (cam.fov !== 65) {
        cam.fov = 65;
        cam.updateProjectionMatrix();
      }
      const dist = Math.max(1, Math.min(12, Math.max(settings.chaseDistance, chaseMinDistance)));
      // Horizontal heading forward, fall back to spawn forward if pointing vertically.
      this.tmpDir.set(this.tmpForward.x, 0, this.tmpForward.z);
      if (this.tmpDir.lengthSq() < 0.001) {
        const yaw = (this.spawn.yaw * Math.PI) / 180;
        this.tmpDir.set(Math.sin(yaw), 0, -Math.cos(yaw));
      } else {
        this.tmpDir.normalize();
      }
      this.tmpPos.copy(posePos).addScaledVector(this.tmpDir, -dist);
      this.tmpPos.y += 1.35;
      const ground = this.terrain ? this.terrain.groundAt(this.tmpPos.x, this.tmpPos.z) : 0;
      const chaseFloor = this.terrain ? ground + 0.35 : 0.35;
      if (this.tmpPos.y < chaseFloor) this.tmpPos.y = chaseFloor;
      if (!this.hasChase) {
        this.chasePos.copy(this.tmpPos);
        this.hasChase = true;
      } else {
        const k = 1 - Math.exp(-Math.max(0, dt) * 6);
        this.chasePos.lerp(this.tmpPos, k);
      }
      cam.position.copy(this.chasePos);
      this.tmpLook.copy(posePos);
      this.tmpLook.y += 0.15;
      cam.up.set(0, 1, 0);
      cam.lookAt(this.tmpLook);
      return;
    }

    if (this.mode === 'ground') {
      if (cam.fov !== 60) {
        cam.fov = 60;
        cam.updateProjectionMatrix();
      }
      const yaw = (this.spawn.yaw * Math.PI) / 180;
      const fx = Math.sin(yaw);
      const fz = -Math.cos(yaw);
      const px = this.spawn.x - fx * 5.2;
      const pz = this.spawn.z - fz * 5.2;
      const py = (this.terrain ? this.terrain.heightAt(px, pz) : 0) + 1.65;
      cam.position.set(px, py, pz);
      cam.up.set(0, 1, 0);
      cam.lookAt(posePos.x, Math.max(py - 1.45, posePos.y), posePos.z);
      return;
    }

    // Overview: elevated fixed map view.
    if (cam.fov !== 55) {
      cam.fov = 55;
      cam.updateProjectionMatrix();
    }
    if (this.overviewCamera) {
      const [px, py, pz] = this.overviewCamera.position;
      const [tx, ty, tz] = this.overviewCamera.target;
      cam.position.set(px, py, pz);
      cam.up.set(0, 1, 0);
      cam.lookAt(tx, ty, tz);
      return;
    }
    cam.position.set(0, this.bounds.x * 1.42, this.bounds.z * 1.45);
    cam.up.set(0, 1, 0);
    cam.lookAt(0, 0, 0);
  }

  /** Projects a world point to screen pixel coordinates, or null when behind the camera. */
  projectToScreen(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number
  ): { x: number; y: number; behind: boolean } {
    this.screenGate.set(x, y, z);
    this.camera.updateMatrixWorld();
    const cameraSpace = this.screenGate.clone().applyMatrix4(this.camera.matrixWorldInverse);
    const behind = cameraSpace.z > -0.05;
    this.screenGate.project(this.camera);
    const sx = (this.screenGate.x * 0.5 + 0.5) * width;
    const sy = (-this.screenGate.y * 0.5 + 0.5) * height;
    if (behind) {
      // Push behind-camera targets to the nearest horizontal edge.
      return { x: width * 0.5 + (sx - width * 0.5) * -1, y: height * 0.5, behind: true };
    }
    return { x: sx, y: sy, behind: false };
  }
}

