import type { AircraftSpec } from '../content/aircraft';
import type { AircraftModel, SimInput } from './aircraft';
import { ANGLE_MAX_TILT, GRAVITY } from './flight';
import { clamp, type Vec3 } from './math';

export const RTH_CLEARANCE_M = 35;
export const RTH_PATH_SAMPLES = 16;
export const RTH_MULTIROTOR_CRUISE_MS = 14;
export const RTH_MULTIROTOR_ARRIVAL_RADIUS_M = 2.5;
export const RTH_WING_LOITER_RADIUS_M = 120;
export const RTH_WING_AIRSPEED_FACTOR = 1.8;

export interface ReturnHomeContext {
  homeX: number;
  homeZ: number;
  homeGroundY: number;
  groundAt: (x: number, z: number) => number;
  powerScale: number;
}

const bodyScratch: Vec3 = { x: 0, y: 0, z: 0 };

export function computeReturnHomeInput(
  spec: AircraftSpec,
  model: AircraftModel,
  ctx: ReturnHomeContext,
  out: SimInput
): void {
  const s = model.state;
  const dx = ctx.homeX - s.position.x;
  const dz = ctx.homeZ - s.position.z;
  const distance = Math.hypot(dx, dz);

  let pathMax = ctx.homeGroundY;
  for (let i = 0; i < RTH_PATH_SAMPLES; i++) {
    const t = i / (RTH_PATH_SAMPLES - 1);
    const ground = ctx.groundAt(s.position.x + dx * t, s.position.z + dz * t);
    if (ground > pathMax) pathMax = ground;
  }
  let targetY = pathMax + RTH_CLEARANCE_M;

  if (spec.kind === 'multirotor') {
    let desiredVx = 0;
    let desiredVz = 0;
    if (distance <= RTH_MULTIROTOR_ARRIVAL_RADIUS_M) {
      targetY = ctx.homeGroundY + spec.groundClearanceM;
    } else {
      const speed = Math.min(RTH_MULTIROTOR_CRUISE_MS, distance * 0.5);
      desiredVx = (dx / distance) * speed;
      desiredVz = (dz / distance) * speed;
    }
    const ax = clamp((desiredVx - s.velocity.x) * 1.4, -7, 7);
    const az = clamp((desiredVz - s.velocity.z) * 1.4, -7, 7);
    model.worldToBody(ax, 0, az, bodyScratch);
    const roll = clamp(bodyScratch.x / 8, -1, 1);
    const pitch = clamp(-bodyScratch.z / 8, -1, 1);
    out.roll = roll;
    out.rawRoll = roll;
    out.pitch = pitch;
    out.rawPitch = pitch;
    out.yaw = 0;
    out.rawYaw = 0;

    const yErr = targetY - s.position.y;
    const ayCmd = clamp(1.1 * yErr - 1.5 * s.velocity.y, -2, 6);
    const tiltCos = Math.max(0.55, Math.cos(ANGLE_MAX_TILT * Math.min(1, Math.hypot(roll, pitch))));
    const thrustN = (spec.massKg * (GRAVITY + ayCmd)) / tiltCos;
    out.throttle = clamp(
      Math.sqrt(clamp(thrustN / (spec.maxThrustN * Math.max(0.05, ctx.powerScale)), 0, 1)),
      0,
      1
    );
    return;
  }

  let desiredHeading: number;
  if (distance > RTH_WING_LOITER_RADIUS_M) {
    desiredHeading = Math.atan2(dx, -dz);
  } else {
    desiredHeading =
      Math.atan2(s.position.x - ctx.homeX, -(s.position.z - ctx.homeZ)) + Math.PI / 2;
  }
  let headingError = desiredHeading - s.headingRad;
  headingError = Math.atan2(Math.sin(headingError), Math.cos(headingError));
  const roll = clamp(headingError / 0.45, -0.75, 0.75);
  out.roll = roll;
  out.rawRoll = roll;

  const vyDes = clamp((targetY - s.position.y) * 0.3, -4, 5);
  let pitch = clamp((s.velocity.y - vyDes) * 0.25, -0.8, 0.8);
  const targetAir = Math.min(
    spec.topSpeedMs * 0.75,
    Math.max(spec.stallSpeedMs * RTH_WING_AIRSPEED_FACTOR, 16)
  );
  let throttle = clamp(
    0.55 +
      (targetAir - model.airspeed) * 0.05 +
      clamp((targetY - s.position.y) * 0.01, -0.1, 0.2),
    0.35,
    0.95
  );
  if (model.stalled || model.airspeed < spec.stallSpeedMs * 1.25) {
    throttle = Math.max(throttle, 0.85);
    pitch = Math.max(pitch, 0.15);
  }
  out.pitch = pitch;
  out.rawPitch = pitch;
  out.throttle = throttle;
  out.yaw = 0;
  out.rawYaw = 0;
}
