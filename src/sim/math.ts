export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function vec3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function quat(x = 0, y = 0, z = 0, w = 1): Quat {
  return { x, y, z, w };
}

export function quatIdentity(out: Quat): Quat {
  out.x = 0;
  out.y = 0;
  out.z = 0;
  out.w = 1;
  return out;
}

export function quatAxisAngle(ax: number, ay: number, az: number, angle: number, out: Quat): Quat {
  const half = angle * 0.5;
  const s = Math.sin(half);
  out.x = ax * s;
  out.y = ay * s;
  out.z = az * s;
  out.w = Math.cos(half);
  return out;
}

export function quatMul(a: Quat, b: Quat, out: Quat): Quat {
  const ax = a.x;
  const ay = a.y;
  const az = a.z;
  const aw = a.w;
  const bx = b.x;
  const by = b.y;
  const bz = b.z;
  const bw = b.w;
  out.x = aw * bx + ax * bw + ay * bz - az * by;
  out.y = aw * by - ax * bz + ay * bw + az * bx;
  out.z = aw * bz + ax * by - ay * bx + az * bw;
  out.w = aw * bw - ax * bx - ay * by - az * bz;
  return out;
}

export function quatConj(q: Quat, out: Quat): Quat {
  out.x = -q.x;
  out.y = -q.y;
  out.z = -q.z;
  out.w = q.w;
  return out;
}

export function quatNormalize(q: Quat): Quat {
  const len = Math.hypot(q.x, q.y, q.z, q.w);
  if (len < 1e-12) {
    q.x = 0;
    q.y = 0;
    q.z = 0;
    q.w = 1;
  } else {
    const inv = 1 / len;
    q.x *= inv;
    q.y *= inv;
    q.z *= inv;
    q.w *= inv;
  }
  return q;
}

export function quatFromYawClockwise(yawRad: number, out: Quat): Quat {
  // Heading clockwise from north (-Z): rotate about world +Y by -yaw.
  return quatAxisAngle(0, 1, 0, -yawRad, out);
}

export function rotateVec(q: Quat, vx: number, vy: number, vz: number, out: Vec3): Vec3 {
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

export function rotateVecInverse(q: Quat, vx: number, vy: number, vz: number, out: Vec3): Vec3 {
  const qx = -q.x;
  const qy = -q.y;
  const qz = -q.z;
  const qw = q.w;
  const tx = 2 * (qy * vz - qz * vy);
  const ty = 2 * (qz * vx - qx * vz);
  const tz = 2 * (qx * vy - qy * vx);
  out.x = vx + qw * tx + (qy * tz - qz * ty);
  out.y = vy + qw * ty + (qz * tx - qx * tz);
  out.z = vz + qw * tz + (qx * ty - qy * tx);
  return out;
}

export function quatIntegrateBodyRate(q: Quat, wx: number, wy: number, wz: number, dt: number): Quat {
  const hx = wx * 0.5 * dt;
  const hy = wy * 0.5 * dt;
  const hz = wz * 0.5 * dt;
  const qx = q.x;
  const qy = q.y;
  const qz = q.z;
  const qw = q.w;
  const dx = qw * hx + qy * hz - qz * hy;
  const dy = qw * hy - qx * hz + qz * hx;
  const dz = qw * hz + qx * hy - qy * hx;
  const dw = -(qx * hx + qy * hy + qz * hz);
  q.x = qx + dx;
  q.y = qy + dy;
  q.z = qz + dz;
  q.w = qw + dw;
  return quatNormalize(q);
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function applyExpo(stick: number, expo: number): number {
  const s = clamp(stick, -1, 1);
  return (1 - expo) * s + expo * s * s * s;
}

export function shapedRateDeg(stick: number, rate: number, superRate: number, expo: number): number {
  const c = applyExpo(stick, expo);
  return rate * c * (1 + superRate * c * c);
}
