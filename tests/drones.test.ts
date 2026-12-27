import { describe, expect, it } from 'vitest';
import {
  DEFAULT_DRONE_ID,
  DRONE_CLASS_LABELS,
  DRONE_CLASS_ORDER,
  DRONE_LIST,
  getDefaultDroneSpec,
  getDroneSpec,
  makeDroneSpec,
  type DroneClass
} from '../src/content/drones';
import { DRONE_IDS } from '../src/data/constants';
import { DEFAULT_SETTINGS, DroneIdSchema } from '../src/data/schemas';
import { fpvMountForWheelbase } from '../src/render/CameraRig';

describe('drone catalog', () => {
  it('has 40 unique models, exactly 10 per size class, in class order', () => {
    expect(DRONE_LIST).toHaveLength(40);
    expect(DRONE_IDS).toHaveLength(40);
    expect(new Set(DRONE_LIST.map((d) => d.id)).size).toBe(40);
    expect(DRONE_LIST.map((d) => d.id)).toEqual([...DRONE_IDS]);
    expect(DRONE_CLASS_ORDER).toEqual(['whoop', 'micro', 'freestyle', 'longrange']);
    expect(DRONE_CLASS_LABELS).toEqual({
      whoop: 'Tiny Whoop',
      micro: 'Micro / Cinewhoop',
      freestyle: '5-inch Freestyle',
      longrange: '7–10-inch Long-Range'
    });
    for (const cls of DRONE_CLASS_ORDER) {
      expect(DRONE_LIST.filter((d) => d.class === cls)).toHaveLength(10);
    }
    const orderIndices = DRONE_LIST.map((d) => DRONE_CLASS_ORDER.indexOf(d.class));
    expect(orderIndices).toEqual([...orderIndices].sort((a, b) => a - b));
  });

  it('derives finite positive physics values from the catalog formulas', () => {
    const numericKeys = [
      'wheelbaseMm',
      'propIn',
      'massKg',
      'maxThrustN',
      'batteryCells',
      'batteryCapacityMah',
      'armM',
      'maxThrustPerMotorN',
      'yawTorqueCoeff',
      'motorTauS',
      'linearDrag',
      'quadraticDrag',
      'angularDrag1',
      'angularDrag2',
      'collisionRadiusM',
      'maxPowerW',
      'packResistanceOhm',
      'linkRangeM'
    ] as const;
    for (const spec of DRONE_LIST) {
      for (const key of numericKeys) {
        expect(Number.isFinite(spec[key])).toBe(true);
        expect(spec[key]).toBeGreaterThan(0);
      }
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Number.isFinite(spec.inertia[axis])).toBe(true);
        expect(spec.inertia[axis]).toBeGreaterThan(0);
      }
      expect(spec.inertia.y).toBeGreaterThan(spec.inertia.x);
      expect(spec.maxThrustPerMotorN * 4).toBeCloseTo(spec.maxThrustN, 9);
      const rebuilt = makeDroneSpec({
        id: spec.id,
        name: spec.name,
        class: spec.class,
        wheelbaseMm: spec.wheelbaseMm,
        propIn: spec.propIn,
        massKg: spec.massKg,
        maxThrustN: spec.maxThrustN,
        batteryCells: spec.batteryCells,
        batteryCapacityMah: spec.batteryCapacityMah
      });
      expect(rebuilt).toEqual(spec);
    }
  });

  it('has varied mass, thrust, radius, battery and class link ranges', () => {
    expect(new Set(DRONE_LIST.map((d) => d.massKg)).size).toBeGreaterThan(10);
    expect(new Set(DRONE_LIST.map((d) => d.maxThrustN)).size).toBeGreaterThan(10);
    expect(new Set(DRONE_LIST.map((d) => d.collisionRadiusM)).size).toBeGreaterThan(3);
    expect(new Set(DRONE_LIST.map((d) => `${d.batteryCells}S${d.batteryCapacityMah}`)).size).toBeGreaterThan(5);
    const rangeFor = (cls: DroneClass) => DRONE_LIST.find((d) => d.class === cls)!.linkRangeM;
    expect(rangeFor('whoop')).toBe(80);
    expect(rangeFor('micro')).toBe(140);
    expect(rangeFor('freestyle')).toBe(260);
    expect(rangeFor('longrange')).toBe(420);
    expect(getDroneSpec('betafpv-air65-ii').collisionRadiusM).toBeCloseTo(0.05 + 0.018 * 1.22, 9);
    expect(getDroneSpec('geprc-moz7-v2').class).toBe('longrange');
  });

  it('hits the class thrust-to-weight targets after rounding', () => {
    const targetTwr: Record<DroneClass, number> = { whoop: 2.8, micro: 3.6, freestyle: 5.8, longrange: 3.2 };
    for (const spec of DRONE_LIST) {
      if (spec.id === 'geprc-vapor-d5') {
        expect(spec.maxThrustN).toBe(42);
        expect(spec.maxThrustN / (spec.massKg * 9.81)).toBeCloseTo(5.79, 2);
        continue;
      }
      const ideal = spec.massKg * 9.81 * targetTwr[spec.class];
      expect(Math.abs(spec.maxThrustN - ideal), spec.id).toBeLessThanOrEqual(0.1);
    }
    expect(getDroneSpec('betafpv-air65-ii').maxThrustN).toBe(0.8);
    expect(getDroneSpec('betafpv-pavo-pico-ii').maxThrustN).toBe(3.2);
    expect(getDroneSpec('happymodel-mobula8-o4-wide').maxThrustN).toBe(1.9);
    expect(getDroneSpec('iflight-chimera7-pro-v2').maxThrustN).toBe(33.0);
    expect(getDroneSpec('geprc-moz7-v2').maxThrustN).toBe(35.2);
  });

  it('uses mass-relative linear and quadratic drag', () => {
    for (const spec of DRONE_LIST) {
      expect(spec.linearDrag).toBeCloseTo(spec.massKg * (0.20 + 0.01 * spec.propIn), 8);
      expect(spec.quadraticDrag).toBeCloseTo(spec.massKg * (0.025 + 0.001 * spec.propIn), 8);
    }
    const vapor = getDroneSpec('geprc-vapor-d5');
    expect(vapor.linearDrag).toBeCloseTo(0.185, 6);
    expect(vapor.quadraticDrag).toBeCloseTo(0.0222, 6);
  });

  it('resolves the default and falls back to it for unknown persisted ids', () => {
    expect(DEFAULT_DRONE_ID).toBe('geprc-vapor-d5');
    expect(getDefaultDroneSpec().id).toBe(DEFAULT_DRONE_ID);
    expect(getDefaultDroneSpec().name).toBe('GEPRC Vapor-D5 O4 Pro');
    expect(getDroneSpec(DEFAULT_DRONE_ID)).toBe(getDefaultDroneSpec());
    expect(getDroneSpec('not-a-real-drone')).toBe(getDefaultDroneSpec());
  });

  it('places every FPV camera ahead of the model nose with near-plane clearance', () => {
    for (const spec of DRONE_LIST) {
      const mount = fpvMountForWheelbase(spec.wheelbaseMm);
      expect(mount.forwardM).toBeGreaterThan((spec.wheelbaseMm / 230) * 0.115 + 0.02);
      expect(mount.upM).toBeGreaterThan(0.055);
    }
  });

  it('validates drone ids in settings with default backfill', () => {
    for (const id of DRONE_IDS) {
      expect(DroneIdSchema.safeParse(id).success).toBe(true);
    }
    expect(DroneIdSchema.safeParse('nope').success).toBe(false);
    expect(DEFAULT_SETTINGS.flight.droneId).toBe(DEFAULT_DRONE_ID);
  });
});
