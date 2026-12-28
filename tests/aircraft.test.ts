import { describe, expect, it } from 'vitest';
import {
  AIRCRAFT_CLASS_LABELS,
  AIRCRAFT_CLASS_ORDER,
  AIRCRAFT_LIST,
  DEFAULT_AIRCRAFT_ID,
  MULTIROTOR_LIST,
  WING_LIST,
  getAircraftSpec,
  getDefaultAircraftSpec,
  makeMultirotorSpec,
  makeWingSpec,
  type DroneClass
} from '../src/content/aircraft';
import { AIRCRAFT_IDS, WING_IDS } from '../src/data/constants';
import { CALM_ENVIRONMENT, createAircraftModel } from '../src/sim/aircraft';
import { DEFAULT_FLIGHT_TUNING } from '../src/sim/flight';
import { AircraftIdSchema, DEFAULT_SETTINGS } from '../src/data/schemas';

describe('aircraft catalog', () => {
  it('has 45 unique aircraft: 40 multirotors and 5 wings in class order', () => {
    expect(AIRCRAFT_LIST).toHaveLength(45);
    expect(AIRCRAFT_IDS).toHaveLength(45);
    expect(WING_IDS).toHaveLength(5);
    expect(MULTIROTOR_LIST).toHaveLength(40);
    expect(WING_LIST).toHaveLength(5);
    expect(new Set(AIRCRAFT_LIST.map((a) => a.id)).size).toBe(45);
    expect(AIRCRAFT_LIST.map((a) => a.id)).toEqual([...AIRCRAFT_IDS]);
    expect(AIRCRAFT_CLASS_ORDER).toEqual(['whoop', 'micro', 'freestyle', 'longrange', 'wing']);
    expect(AIRCRAFT_CLASS_LABELS).toEqual({
      whoop: 'Tiny Whoop',
      micro: 'Micro / Cinewhoop',
      freestyle: '5-inch Freestyle',
      longrange: '7–10-inch Long-Range',
      wing: 'FPV Wings'
    });
    for (const cls of AIRCRAFT_CLASS_ORDER) {
      const expected = cls === 'wing' ? 5 : 10;
      expect(AIRCRAFT_LIST.filter((a) => a.class === cls)).toHaveLength(expected);
    }
    const orderIndices = AIRCRAFT_LIST.map((a) => AIRCRAFT_CLASS_ORDER.indexOf(a.class));
    expect(orderIndices).toEqual([...orderIndices].sort((a, b) => a - b));
    expect(WING_LIST.map((w) => w.id)).toEqual([...WING_IDS]);
  });

  it('defaults aircraft stepping to calm air with identical results to explicit CALM_ENVIRONMENT', () => {
    expect(CALM_ENVIRONMENT).toEqual({
      windX: 0,
      windY: 0,
      windZ: 0,
      turbulenceX: 0,
      turbulenceY: 0,
      turbulenceZ: 0
    });
    const input = { throttle: 0.6, roll: 0.2, pitch: -0.1, yaw: 0.3 };
    for (const spec of [getDefaultAircraftSpec(), WING_LIST[0]]) {
      const legacy = createAircraftModel(spec);
      const explicit = createAircraftModel(spec);
      legacy.reset(0, 0, 0, spec.groundClearanceM);
      explicit.reset(0, 0, 0, spec.groundClearanceM);
      for (let i = 0; i < 240; i++) {
        legacy.step(input, 'angle', DEFAULT_FLIGHT_TUNING, 1 / 120, 0.9);
        explicit.step(input, 'angle', DEFAULT_FLIGHT_TUNING, 1 / 120, 0.9, CALM_ENVIRONMENT);
      }
      expect(legacy.state).toEqual(explicit.state);
    }
  });

  it('derives finite positive multirotor physics values from the catalog formulas', () => {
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
      'groundClearanceM',
      'fpvCamForwardM',
      'fpvCamUpM',
      'groundCrashVy',
      'groundCrashVh',
      'maxPowerW',
      'packResistanceOhm',
      'linkRangeM'
    ] as const;
    for (const spec of MULTIROTOR_LIST) {
      expect(spec.kind).toBe('multirotor');
      for (const key of numericKeys) {
        expect(Number.isFinite(spec[key]), `${spec.id} ${key}`).toBe(true);
        expect(spec[key], `${spec.id} ${key}`).toBeGreaterThan(0);
      }
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(Number.isFinite(spec.inertia[axis])).toBe(true);
        expect(spec.inertia[axis]).toBeGreaterThan(0);
      }
      expect(spec.inertia.y).toBeGreaterThan(spec.inertia.x);
      expect(spec.maxThrustPerMotorN * 4).toBeCloseTo(spec.maxThrustN, 9);
      expect(spec.collisionRadiusM).toBeCloseTo(0.05 + 0.018 * spec.propIn, 9);
      expect(spec.groundClearanceM).toBeCloseTo(spec.collisionRadiusM, 9);
      expect(spec.fpvCamForwardM).toBeCloseTo(
        Math.max(0.075, (spec.wheelbaseMm / 230) * 0.16 + 0.02),
        9
      );
      expect(spec.fpvCamUpM).toBeCloseTo(0.055 + (spec.wheelbaseMm / 230) * 0.02, 9);
      expect(spec.groundCrashVy).toBe(2.5);
      expect(spec.groundCrashVh).toBe(6.0);
      expect(spec.linearDrag).toBeCloseTo(spec.massKg * (0.20 + 0.01 * spec.propIn), 8);
      expect(spec.quadraticDrag).toBeCloseTo(spec.massKg * (0.025 + 0.001 * spec.propIn), 8);
      const rebuilt = makeMultirotorSpec({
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

  it('derives finite positive wing specs, inertia, cd0 and landing limits', () => {
    for (const spec of WING_LIST) {
      expect(spec.kind).toBe('wing');
      expect(spec.class).toBe('wing');
      const chord = spec.wingAreaM2 / spec.wingspanM;
      const aspectRatio = (spec.wingspanM * spec.wingspanM) / spec.wingAreaM2;
      const inducedK = 1 / (Math.PI * 0.8 * aspectRatio);
      const qTop = 0.5 * 1.225 * spec.topSpeedMs * spec.topSpeedMs;
      const clCruise = (spec.massKg * 9.81) / (qTop * spec.wingAreaM2);
      const cd0 = Math.max(0.018, spec.maxThrustN / (qTop * spec.wingAreaM2) - inducedK * clCruise * clCruise);
      expect(spec.chordM).toBeCloseTo(chord, 9);
      expect(spec.inducedK).toBeCloseTo(inducedK, 9);
      expect(spec.cd0).toBeCloseTo(cd0, 9);
      expect(spec.cd0).toBeGreaterThan(0);
      expect(spec.cd0).toBeLessThan(0.2);
      expect(spec.inertia.x).toBeCloseTo((spec.massKg * chord * chord) / 12, 9);
      expect(spec.inertia.y).toBeCloseTo(
        (spec.massKg * (spec.wingspanM * spec.wingspanM + chord * chord)) / 12,
        9
      );
      expect(spec.inertia.z).toBeCloseTo((spec.massKg * spec.wingspanM * spec.wingspanM) / 12, 9);
      expect(spec.collisionRadiusM).toBeCloseTo(spec.wingspanM / 2, 9);
      expect(spec.groundClearanceM).toBe(0.08);
      expect(spec.fpvCamForwardM).toBeCloseTo(spec.lengthM * 0.42 + 0.04, 9);
      expect(spec.fpvCamUpM).toBeCloseTo(0.06, 9);
      expect(spec.groundCrashVy).toBe(spec.landingMaxSinkMs);
      expect(spec.groundCrashVh).toBe(spec.landingMaxGroundSpeedMs);
      expect(spec.cl0).toBe(0.12);
      expect(spec.clAlphaPerRad).toBe(4.8);
      expect(spec.clMax).toBe(1.15);
      expect(spec.stallAlphaRad).toBe(0.26);
      expect(spec.packResistanceOhm).toBeCloseTo(
        spec.batteryCells * (0.0025 + 3.5 / spec.batteryCapacityMah),
        9
      );
      for (const key of [
        'wingspanM',
        'lengthM',
        'wingAreaM2',
        'massKg',
        'maxThrustN',
        'maxPowerW',
        'topSpeedMs',
        'stallSpeedMs',
        'launchSpeedMs',
        'rollRateDegS',
        'pitchRateDegS',
        'landingMaxSinkMs',
        'landingMaxGroundSpeedMs',
        'linkRangeM'
      ] as const) {
        expect(Number.isFinite(spec[key]), `${spec.id} ${key}`).toBe(true);
        expect(spec[key], `${spec.id} ${key}`).toBeGreaterThan(0);
      }
      expect(spec.stallSpeedMs).toBeLessThan(spec.topSpeedMs);
      expect(spec.launchSpeedMs).toBeGreaterThan(spec.stallSpeedMs);
      expect(spec.launchSpeedMs).toBeLessThan(spec.topSpeedMs);
      const rebuilt = makeWingSpec({
        id: spec.id,
        name: spec.name,
        wingspanM: spec.wingspanM,
        lengthM: spec.lengthM,
        wingAreaM2: spec.wingAreaM2,
        massKg: spec.massKg,
        maxThrustN: spec.maxThrustN,
        batteryCells: spec.batteryCells,
        batteryCapacityMah: spec.batteryCapacityMah,
        maxPowerW: spec.maxPowerW,
        topSpeedMs: spec.topSpeedMs,
        stallSpeedMs: spec.stallSpeedMs,
        launchSpeedMs: spec.launchSpeedMs,
        rollRateDegS: spec.rollRateDegS,
        pitchRateDegS: spec.pitchRateDegS,
        yawRateDegS: spec.yawRateDegS,
        twinMotor: spec.twinMotor,
        landingMaxSinkMs: spec.landingMaxSinkMs,
        landingMaxGroundSpeedMs: spec.landingMaxGroundSpeedMs,
        linkRangeM: spec.linkRangeM,
        modelStyle: spec.modelStyle
      });
      expect(rebuilt).toEqual(spec);
    }
  });

  it('matches the cited wing catalog rows', () => {
    const chupito = getAircraftSpec('tbs-chupito');
    expect(chupito).toMatchObject({
      kind: 'wing',
      name: 'TBS Chupito',
      wingspanM: 0.8,
      lengthM: 0.36,
      wingAreaM2: 0.13,
      massKg: 0.7,
      maxThrustN: 14.7,
      batteryCells: 6,
      batteryCapacityMah: 1800,
      maxPowerW: 700,
      topSpeedMs: 38.9,
      stallSpeedMs: 9.7,
      launchSpeedMs: 13.5,
      rollRateDegS: 360,
      pitchRateDegS: 160,
      yawRateDegS: 0,
      twinMotor: false,
      landingMaxSinkMs: 1.3,
      landingMaxGroundSpeedMs: 13.9,
      linkRangeM: 1200,
      modelStyle: 'forward-swept'
    });
    const penguin = getAircraftSpec('atomrc-penguin');
    expect(penguin).toMatchObject({
      wingspanM: 0.75,
      wingAreaM2: 0.1506,
      twinMotor: true,
      yawRateDegS: 80,
      modelStyle: 'twin-v-tail'
    });
    const dolphin = getAircraftSpec('atomrc-dolphin-pro');
    expect(dolphin).toMatchObject({ wingAreaM2: 0.1696, modelStyle: 'pusher-v-tail', yawRateDegS: 70 });
    const mojito = getAircraftSpec('tbs-mojito');
    expect(mojito).toMatchObject({
      wingspanM: 1.27,
      wingAreaM2: 0.36,
      batteryCells: 8,
      batteryCapacityMah: 5000,
      topSpeedMs: 55.6,
      modelStyle: 'forward-swept-long'
    });
    const arWing = getAircraftSpec('sonicmodell-ar-wing-pro');
    expect(arWing).toMatchObject({ wingspanM: 1.0, wingAreaM2: 0.18, modelStyle: 'swept-wing' });
  });

  it('hits the multirotor class thrust-to-weight targets after rounding', () => {
    const targetTwr: Record<DroneClass, number> = { whoop: 2.8, micro: 3.6, freestyle: 5.8, longrange: 3.2 };
    for (const spec of MULTIROTOR_LIST) {
      if (spec.id === 'geprc-vapor-d5') {
        expect(spec.maxThrustN).toBe(42);
        expect(spec.maxThrustN / (spec.massKg * 9.81)).toBeCloseTo(5.79, 2);
        continue;
      }
      const ideal = spec.massKg * 9.81 * targetTwr[spec.class];
      expect(Math.abs(spec.maxThrustN - ideal), spec.id).toBeLessThanOrEqual(0.1);
    }
    expect(getAircraftSpec('betafpv-air65-ii').maxThrustN).toBe(0.8);
    expect(getAircraftSpec('betafpv-pavo-pico-ii').maxThrustN).toBe(3.2);
    expect(getAircraftSpec('happymodel-mobula8-o4-wide').maxThrustN).toBe(1.9);
    expect(getAircraftSpec('iflight-chimera7-pro-v2').maxThrustN).toBe(33.0);
    expect(getAircraftSpec('geprc-moz7-v2').maxThrustN).toBe(35.2);
  });

  it('has varied mass, thrust, radius, battery and class link ranges', () => {
    expect(new Set(AIRCRAFT_LIST.map((a) => a.massKg)).size).toBeGreaterThan(10);
    expect(new Set(AIRCRAFT_LIST.map((a) => a.maxThrustN)).size).toBeGreaterThan(10);
    expect(new Set(AIRCRAFT_LIST.map((a) => a.collisionRadiusM)).size).toBeGreaterThan(3);
    expect(new Set(AIRCRAFT_LIST.map((a) => `${a.batteryCells}S${a.batteryCapacityMah}`)).size).toBeGreaterThan(5);
    const rangeFor = (cls: DroneClass) => MULTIROTOR_LIST.find((d) => d.class === cls)!.linkRangeM;
    expect(rangeFor('whoop')).toBe(80);
    expect(rangeFor('micro')).toBe(140);
    expect(rangeFor('freestyle')).toBe(260);
    expect(rangeFor('longrange')).toBe(420);
    expect(getAircraftSpec('geprc-moz7-v2').class).toBe('longrange');
  });

  it('places every FPV camera ahead of the model nose with near-plane clearance', () => {
    for (const spec of MULTIROTOR_LIST) {
      expect(spec.fpvCamForwardM).toBeGreaterThan((spec.wheelbaseMm / 230) * 0.115 + 0.02);
      expect(spec.fpvCamUpM).toBeGreaterThan(0.055);
    }
    for (const spec of WING_LIST) {
      expect(spec.fpvCamForwardM).toBeGreaterThan(spec.lengthM * 0.4);
      expect(spec.fpvCamUpM).toBeGreaterThanOrEqual(0.06);
    }
  });

  it('resolves the default and falls back to it for unknown persisted ids', () => {
    expect(DEFAULT_AIRCRAFT_ID).toBe('geprc-vapor-d5');
    expect(getDefaultAircraftSpec().id).toBe(DEFAULT_AIRCRAFT_ID);
    expect(getDefaultAircraftSpec().name).toBe('GEPRC Vapor-D5 O4 Pro');
    expect(getDefaultAircraftSpec().kind).toBe('multirotor');
    expect(getAircraftSpec(DEFAULT_AIRCRAFT_ID)).toBe(getDefaultAircraftSpec());
    expect(getAircraftSpec('not-a-real-aircraft')).toBe(getDefaultAircraftSpec());
  });

  it('validates aircraft ids in settings with default backfill', () => {
    for (const id of AIRCRAFT_IDS) {
      expect(AircraftIdSchema.safeParse(id).success).toBe(true);
    }
    expect(AircraftIdSchema.safeParse('nope').success).toBe(false);
    expect(DEFAULT_SETTINGS.flight.aircraftId).toBe(DEFAULT_AIRCRAFT_ID);
  });
});
