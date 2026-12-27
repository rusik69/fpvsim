import RAPIER from '@dimforge/rapier3d-compat';
import type { MapId, EditorObject, GateObject } from '../data/schemas';
import { getMapDef } from '../content/maps';

let initPromise: Promise<void> | null = null;
let rapierReady = false;

export async function initRapier(): Promise<void> {
  if (rapierReady) return;
  if (!initPromise) {
    initPromise = RAPIER.init()
      .then(() => {
        rapierReady = true;
      })
      .catch((err) => {
        initPromise = null;
        throw err instanceof Error ? err : new Error(String(err));
      });
  }
  return initPromise;
}

export function isRapierReady(): boolean {
  return rapierReady;
}

export function yawQuaternion(yawDeg: number): { x: number; y: number; z: number; w: number } {
  const half = (-yawDeg * Math.PI) / 360;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
const mapWorlds = new Map<MapId, RAPIER.World>();
const ballCache = new Map<number, RAPIER.Ball>();

function getBall(radius: number): RAPIER.Ball {
  let ball = ballCache.get(radius);
  if (!ball) {
    ball = new RAPIER.Ball(radius);
    ballCache.set(radius, ball);
  }
  return ball;
}

function createWorldForMap(mapId: MapId): RAPIER.World {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const map = getMapDef(mapId);
  for (const col of map.colliders) {
    let desc: RAPIER.ColliderDesc;
    if (col.kind === 'box') {
      desc = RAPIER.ColliderDesc.cuboid(col.width / 2, col.height / 2, col.depth / 2)
        .setTranslation(col.x, col.y + col.height / 2, col.z)
        .setRotation(yawQuaternion(col.yaw));
    } else {
      desc = RAPIER.ColliderDesc.cylinder(col.height / 2, col.radius).setTranslation(
        col.x,
        col.y + col.height / 2,
        col.z
      );
    }
    world.createCollider(desc);
  }
  world.updateSceneQueries();
  return world;
}

export function getMapWorld(mapId: MapId): RAPIER.World {
  let world = mapWorlds.get(mapId);
  if (!world) {
    world = createWorldForMap(mapId);
    mapWorlds.set(mapId, world);
  }
  return world;
}

/** Per-run colliders added into the cached map world and removed on exit. */
export class RunCollisionWorld {
  readonly mapId: MapId;
  private world: RAPIER.World;
  private colliders: RAPIER.Collider[] = [];
  private committed = false;

  constructor(mapId: MapId) {
    this.mapId = mapId;
    this.world = getMapWorld(mapId);
  }

  private addCuboid(
    x: number,
    y: number,
    z: number,
    hx: number,
    hy: number,
    hz: number,
    yawDeg: number
  ): void {
    const desc = RAPIER.ColliderDesc.cuboid(hx, hy, hz)
      .setTranslation(x, y, z)
      .setRotation(yawQuaternion(yawDeg));
    this.colliders.push(this.world.createCollider(desc));
  }

  private addCylinder(x: number, y: number, z: number, halfHeight: number, radius: number): void {
    const desc = RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(x, y, z);
    this.colliders.push(this.world.createCollider(desc));
  }

  addGateFrame(gate: GateObject): void {
    const yaw = (gate.yaw * Math.PI) / 180;
    const rightX = Math.cos(yaw);
    const rightZ = Math.sin(yaw);
    const centerY = gate.y + 1.1;
    const sideOffset = 1.2 + 0.05;
    const capOffset = 1.0 + 0.05;
    // Left and right posts: 0.1 x 2.2 x 0.3 m.
    for (const sign of [-1, 1]) {
      this.addCuboid(
        gate.x + rightX * sideOffset * sign,
        centerY,
        gate.z + rightZ * sideOffset * sign,
        0.05,
        1.1,
        0.15,
        gate.yaw
      );
    }
    // Top and bottom caps: 2.4 x 0.1 x 0.3 m.
    for (const sign of [-1, 1]) {
      this.addCuboid(gate.x, centerY + capOffset * sign, gate.z, 1.2, 0.05, 0.15, gate.yaw);
    }
  }

  addObject(obj: EditorObject): void {
    if (obj.type === 'gate') {
      this.addGateFrame(obj);
    } else if (obj.type === 'box') {
      this.addCuboid(obj.x, obj.height / 2, obj.z, obj.width / 2, obj.height / 2, obj.depth / 2, obj.yaw);
    } else {
      this.addCylinder(obj.x, obj.height / 2, obj.z, obj.height / 2, obj.radius);
    }
  }

  addObjects(objects: readonly EditorObject[]): void {
    for (const obj of objects) this.addObject(obj);
  }

  commit(): void {
    if (!this.committed || this.colliders.length > 0) {
      this.world.updateSceneQueries();
      this.committed = true;
    }
  }

  clear(): void {
    if (this.colliders.length === 0) return;
    for (const c of this.colliders) this.world.removeCollider(c, false);
    this.colliders = [];
    this.world.updateSceneQueries();
  }

  get colliderCount(): number {
    return this.colliders.length;
  }

  /** Returns true if a sphere swept from prev to next touches any collider. */
  sweepSphere(
    prevX: number,
    prevY: number,
    prevZ: number,
    nextX: number,
    nextY: number,
    nextZ: number,
    radius: number
  ): boolean {
    const ball = getBall(radius);
    const dx = nextX - prevX;
    const dy = nextY - prevY;
    const dz = nextZ - prevZ;
    if (dx !== 0 || dy !== 0 || dz !== 0) {
      const hit = this.world.castShape(
        { x: prevX, y: prevY, z: prevZ },
        IDENTITY_ROT,
        { x: dx, y: dy, z: dz },
        ball,
        0,
        1,
        true
      );
      if (hit) return true;
      // Also catch starting penetration when cast is moving out of a shape.
      let startHit = false;
      this.world.intersectionsWithShape(
        { x: prevX, y: prevY, z: prevZ },
        IDENTITY_ROT,
        ball,
        () => {
          startHit = true;
          return false;
        }
      );
      if (startHit) return true;
    }
    let overlap = false;
    this.world.intersectionsWithShape(
      { x: nextX, y: nextY, z: nextZ },
      IDENTITY_ROT,
      ball,
      () => {
        overlap = true;
        return false;
      }
    );
    return overlap;
  }

  dispose(): void {
    this.clear();
  }
}

export { RAPIER };
