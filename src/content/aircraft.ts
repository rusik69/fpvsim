import { AIRCRAFT_IDS, DEFAULT_AIRCRAFT_ID, DRONE_IDS, WING_IDS } from '../data/constants';

export { DEFAULT_AIRCRAFT_ID };

export type AircraftKind = 'multirotor' | 'wing';
export type DroneClass = 'whoop' | 'micro' | 'freestyle' | 'longrange';
export type WingClass = 'wing';
export type AircraftClass = DroneClass | WingClass;
export type DroneId = (typeof DRONE_IDS)[number];
export type WingId = (typeof WING_IDS)[number];
export type AircraftId = (typeof AIRCRAFT_IDS)[number];
export type WingModelStyle =
  | 'forward-swept'
  | 'forward-swept-long'
  | 'twin-v-tail'
  | 'pusher-v-tail'
  | 'swept-wing';

export interface AircraftBaseSpec {
  id: AircraftId;
  name: string;
  kind: AircraftKind;
  massKg: number;
  maxThrustN: number;
  batteryCells: number;
  batteryCapacityMah: number;
  maxPowerW: number;
  packResistanceOhm: number;
  linkRangeM: number;
  groundClearanceM: number;
  collisionRadiusM: number;
  fpvCamForwardM: number;
  fpvCamUpM: number;
  groundCrashVy: number;
  groundCrashVh: number;
}

export interface MultirotorSpec extends AircraftBaseSpec {
  id: DroneId;
  kind: 'multirotor';
  class: DroneClass;
  wheelbaseMm: number;
  propIn: number;
  armM: number;
  maxThrustPerMotorN: number;
  yawTorqueCoeff: number;
  inertia: { x: number; y: number; z: number };
  motorTauS: number;
  linearDrag: number;
  quadraticDrag: number;
  angularDrag1: number;
  angularDrag2: number;
}

export interface WingSpec extends AircraftBaseSpec {
  id: WingId;
  kind: 'wing';
  class: 'wing';
  wingspanM: number;
  lengthM: number;
  wingAreaM2: number;
  chordM: number;
  topSpeedMs: number;
  stallSpeedMs: number;
  launchSpeedMs: number;
  rollRateDegS: number;
  pitchRateDegS: number;
  yawRateDegS: number;
  twinMotor: boolean;
  landingMaxSinkMs: number;
  landingMaxGroundSpeedMs: number;
  modelStyle: WingModelStyle;
  inertia: { x: number; y: number; z: number };
  cl0: number;
  clAlphaPerRad: number;
  clMax: number;
  stallAlphaRad: number;
  inducedK: number;
  cd0: number;
}

export type AircraftSpec = MultirotorSpec | WingSpec;

export interface MultirotorEntry {
  id: DroneId;
  name: string;
  class: DroneClass;
  wheelbaseMm: number;
  propIn: number;
  massKg: number;
  maxThrustN: number;
  batteryCells: number;
  batteryCapacityMah: number;
}

export interface WingEntry {
  id: WingId;
  name: string;
  wingspanM: number;
  lengthM: number;
  wingAreaM2: number;
  massKg: number;
  maxThrustN: number;
  batteryCells: number;
  batteryCapacityMah: number;
  maxPowerW: number;
  topSpeedMs: number;
  stallSpeedMs: number;
  launchSpeedMs: number;
  rollRateDegS: number;
  pitchRateDegS: number;
  yawRateDegS: number;
  twinMotor: boolean;
  landingMaxSinkMs: number;
  landingMaxGroundSpeedMs: number;
  linkRangeM: number;
  modelStyle: WingModelStyle;
}

export const AIRCRAFT_CLASS_ORDER: readonly AircraftClass[] = [
  'whoop',
  'micro',
  'freestyle',
  'longrange',
  'wing'
];

export const AIRCRAFT_CLASS_LABELS: Record<AircraftClass, string> = {
  whoop: 'Tiny Whoop',
  micro: 'Micro / Cinewhoop',
  freestyle: '5-inch Freestyle',
  longrange: '7–10-inch Long-Range',
  wing: 'FPV Wings'
};

const LINK_RANGE_M: Record<DroneClass, number> = {
  whoop: 80,
  micro: 140,
  freestyle: 260,
  longrange: 420
};

export function makeMultirotorSpec(entry: MultirotorEntry): MultirotorSpec {
  const armM = entry.wheelbaseMm / 2000;
  const maxThrustPerMotorN = entry.maxThrustN / 4;
  const yawTorqueCoeff = 0.174 * armM;
  const xx = 0.512 * entry.massKg * armM * armM;
  const yy = 0.85 * entry.massKg * armM * armM;
  const motorTauS = 0.02 + 0.002 * entry.propIn;
  const dragScale = 0.35 + 0.13 * entry.propIn;
  const collisionRadiusM = 0.05 + 0.018 * entry.propIn;
  const scale = entry.wheelbaseMm / 230;
  return {
    ...entry,
    kind: 'multirotor',
    armM,
    maxThrustPerMotorN,
    yawTorqueCoeff,
    inertia: { x: xx, y: yy, z: xx },
    motorTauS,
    linearDrag: entry.massKg * (0.20 + 0.01 * entry.propIn),
    quadraticDrag: entry.massKg * (0.025 + 0.001 * entry.propIn),
    angularDrag1: 3.0 * dragScale,
    angularDrag2: 0.3 * dragScale,
    groundClearanceM: collisionRadiusM,
    collisionRadiusM,
    fpvCamForwardM: Math.max(0.075, scale * 0.16 + 0.02),
    fpvCamUpM: 0.055 + scale * 0.02,
    groundCrashVy: 2.5,
    groundCrashVh: 6.0,
    maxPowerW: (entry.maxThrustN * 100) / entry.propIn,
    packResistanceOhm: entry.batteryCells * (0.0025 + 3.5 / entry.batteryCapacityMah),
    linkRangeM: LINK_RANGE_M[entry.class]
  };
}

export function makeWingSpec(entry: WingEntry): WingSpec {
  const chordM = entry.wingAreaM2 / entry.wingspanM;
  const aspectRatio = (entry.wingspanM * entry.wingspanM) / entry.wingAreaM2;
  const inducedK = 1 / (Math.PI * 0.8 * aspectRatio);
  const qTop = 0.5 * 1.225 * entry.topSpeedMs * entry.topSpeedMs;
  const clCruise = (entry.massKg * 9.81) / (qTop * entry.wingAreaM2);
  const cd0 = Math.max(
    0.018,
    entry.maxThrustN / (qTop * entry.wingAreaM2) - inducedK * clCruise * clCruise
  );
  const groundClearanceM = 0.08;
  const collisionRadiusM = entry.wingspanM / 2;
  return {
    ...entry,
    kind: 'wing',
    class: 'wing',
    chordM,
    inertia: {
      x: (entry.massKg * chordM * chordM) / 12,
      y: (entry.massKg * (entry.wingspanM * entry.wingspanM + chordM * chordM)) / 12,
      z: (entry.massKg * entry.wingspanM * entry.wingspanM) / 12
    },
    cl0: 0.12,
    clAlphaPerRad: 4.8,
    clMax: 1.15,
    stallAlphaRad: 0.26,
    inducedK,
    cd0,
    groundClearanceM,
    collisionRadiusM,
    fpvCamForwardM: entry.lengthM * 0.42 + 0.04,
    fpvCamUpM: 0.06,
    groundCrashVy: entry.landingMaxSinkMs,
    groundCrashVh: entry.landingMaxGroundSpeedMs,
    packResistanceOhm: entry.batteryCells * (0.0025 + 3.5 / entry.batteryCapacityMah)
  };
}

// Columns: id, name, wheelbaseMm, propIn, massKg, maxThrustN, batteryCells, batteryCapacityMah.
const MULTIROTOR_ENTRIES: MultirotorEntry[] = [
  // Tiny Whoop (65–85 mm)
  { id: 'betafpv-meteor75-pro-2-o4', name: 'BetaFPV Meteor75 Pro II O4', class: 'whoop', wheelbaseMm: 80, propIn: 1.8, massKg: 0.05, maxThrustN: 1.4, batteryCells: 1, batteryCapacityMah: 680 },
  { id: 'caddx-curve-micro-p18', name: 'Caddx Curve Micro P18', class: 'whoop', wheelbaseMm: 68, propIn: 1.4, massKg: 0.04, maxThrustN: 1.1, batteryCells: 1, batteryCapacityMah: 460 },
  { id: 'caddx-curve-micro-16', name: 'Caddx Curve Micro 16', class: 'whoop', wheelbaseMm: 75, propIn: 1.8, massKg: 0.055, maxThrustN: 1.5, batteryCells: 1, batteryCapacityMah: 450 },
  { id: 'betafpv-air65-ii', name: 'BetaFPV Air65 II', class: 'whoop', wheelbaseMm: 65, propIn: 1.22, massKg: 0.028, maxThrustN: 0.8, batteryCells: 1, batteryCapacityMah: 300 },
  { id: 'betafpv-air75-ii', name: 'BetaFPV Air75 II', class: 'whoop', wheelbaseMm: 75, propIn: 1.8, massKg: 0.032, maxThrustN: 0.9, batteryCells: 1, batteryCapacityMah: 480 },
  { id: 'betafpv-meteor75-pro-p1', name: 'BetaFPV Meteor75 Pro P1', class: 'whoop', wheelbaseMm: 81, propIn: 1.8, massKg: 0.048, maxThrustN: 1.3, batteryCells: 1, batteryCapacityMah: 550 },
  { id: 'happymodel-mobula7-o4-wide', name: 'Happymodel Mobula7 O4 Wide', class: 'whoop', wheelbaseMm: 80, propIn: 1.8, massKg: 0.06, maxThrustN: 1.6, batteryCells: 2, batteryCapacityMah: 550 },
  { id: 'happymodel-mobula8-o4-wide', name: 'Happymodel Mobula8 O4 Wide', class: 'whoop', wheelbaseMm: 85, propIn: 2, massKg: 0.07, maxThrustN: 1.9, batteryCells: 2, batteryCapacityMah: 550 },
  { id: 'happymodel-mobula6-2024-v3', name: 'Happymodel Mobula6 2024 V3', class: 'whoop', wheelbaseMm: 65, propIn: 1.22, massKg: 0.027, maxThrustN: 0.7, batteryCells: 1, batteryCapacityMah: 300 },
  { id: 'newbeedrone-hummingbird-racespec-v2', name: 'NewBeeDrone Hummingbird RaceSpec V2', class: 'whoop', wheelbaseMm: 65, propIn: 1.22, massKg: 0.026, maxThrustN: 0.7, batteryCells: 1, batteryCapacityMah: 300 },
  // Micro / Cinewhoop (2–3.5")
  { id: 'betafpv-pavo-pico-ii', name: 'BetaFPV Pavo Pico II', class: 'micro', wheelbaseMm: 80, propIn: 2, massKg: 0.09, maxThrustN: 3.2, batteryCells: 2, batteryCapacityMah: 550 },
  { id: 'betafpv-pavo20-pro-ii', name: 'BetaFPV Pavo20 Pro II', class: 'micro', wheelbaseMm: 95, propIn: 2.2, massKg: 0.185, maxThrustN: 6.5, batteryCells: 4, batteryCapacityMah: 550 },
  { id: 'geprc-darkstar22', name: 'GEPRC DarkStar22', class: 'micro', wheelbaseMm: 98, propIn: 2.2, massKg: 0.17, maxThrustN: 6.0, batteryCells: 4, batteryCapacityMah: 450 },
  { id: 'geprc-cinelog25-v2', name: 'GEPRC Cinelog25 V2', class: 'micro', wheelbaseMm: 112, propIn: 2.5, massKg: 0.215, maxThrustN: 7.6, batteryCells: 4, batteryCapacityMah: 650 },
  { id: 'geprc-cinelog30-v3', name: 'GEPRC Cinelog30 V3', class: 'micro', wheelbaseMm: 130, propIn: 3, massKg: 0.265, maxThrustN: 9.4, batteryCells: 4, batteryCapacityMah: 720 },
  { id: 'geprc-cinelog35-v3', name: 'GEPRC Cinelog35 V3', class: 'micro', wheelbaseMm: 142, propIn: 3.5, massKg: 0.44, maxThrustN: 15.5, batteryCells: 6, batteryCapacityMah: 1100 },
  { id: 'iflight-protek35', name: 'iFlight ProTek35', class: 'micro', wheelbaseMm: 150, propIn: 3.5, massKg: 0.4, maxThrustN: 14.1, batteryCells: 6, batteryCapacityMah: 1050 },
  { id: 'emax-tinyhawk-iii-plus', name: 'EMAX Tinyhawk III Plus', class: 'micro', wheelbaseMm: 110, propIn: 2.5, massKg: 0.11, maxThrustN: 3.9, batteryCells: 1, batteryCapacityMah: 650 },
  { id: 'betafpv-aquila20', name: 'BetaFPV Aquila20', class: 'micro', wheelbaseMm: 100, propIn: 2, massKg: 0.125, maxThrustN: 4.4, batteryCells: 2, batteryCapacityMah: 1100 },
  { id: 'deepspace-seeker3', name: 'DeepSpace Seeker3', class: 'micro', wheelbaseMm: 130, propIn: 3, massKg: 0.255, maxThrustN: 9.0, batteryCells: 4, batteryCapacityMah: 850 },
  // 5-inch Freestyle
  { id: 'geprc-vapor-d5', name: 'GEPRC Vapor-D5 O4 Pro', class: 'freestyle', wheelbaseMm: 230, propIn: 5, massKg: 0.74, maxThrustN: 42, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'iflight-nazgul-evoque-f5-v3', name: 'iFlight Nazgul Evoque F5 V3', class: 'freestyle', wheelbaseMm: 236, propIn: 5, massKg: 0.8, maxThrustN: 45.5, batteryCells: 6, batteryCapacityMah: 1550 },
  { id: 'geprc-mark5', name: 'GEPRC MARK5 O4 Pro', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.72, maxThrustN: 41.0, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'speedybee-mario-5', name: 'SpeedyBee Mario 5', class: 'freestyle', wheelbaseMm: 226, propIn: 5, massKg: 0.7, maxThrustN: 39.8, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'diatone-roma-f5-v2', name: 'Diatone Roma F5 V2', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.68, maxThrustN: 38.7, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'emax-hawk-pro', name: 'EMAX Hawk Pro', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.68, maxThrustN: 38.7, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'betafpv-x-knight-5', name: 'BetaFPV X-Knight 5', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.72, maxThrustN: 41.0, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'iflight-nazgul5-v3', name: 'iFlight Nazgul5 V3', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.72, maxThrustN: 41.0, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'iflight-nazgul-xl5-eco', name: 'iFlight Nazgul XL5 ECO', class: 'freestyle', wheelbaseMm: 230, propIn: 5, massKg: 0.75, maxThrustN: 42.7, batteryCells: 6, batteryCapacityMah: 1300 },
  { id: 'hglrc-sector-5-v3', name: 'HGLRC Sector 5 V3', class: 'freestyle', wheelbaseMm: 225, propIn: 5, massKg: 0.7, maxThrustN: 39.8, batteryCells: 6, batteryCapacityMah: 1300 },
  // 7–10-inch Long-Range
  { id: 'iflight-chimera7-pro-v2', name: 'iFlight Chimera7 Pro V2', class: 'longrange', wheelbaseMm: 327, propIn: 7.5, massKg: 1.05, maxThrustN: 33.0, batteryCells: 6, batteryCapacityMah: 4000 },
  { id: 'geprc-moz7-v2', name: 'GEPRC MOZ7 V2', class: 'longrange', wheelbaseMm: 330, propIn: 7.5, massKg: 1.12, maxThrustN: 35.2, batteryCells: 6, batteryCapacityMah: 6000 },
  { id: 'geprc-mark4-lr7', name: 'GEPRC Mark4 LR7', class: 'longrange', wheelbaseMm: 295, propIn: 7, massKg: 0.85, maxThrustN: 26.7, batteryCells: 6, batteryCapacityMah: 3600 },
  { id: 'geprc-crocodile75-v3', name: 'GEPRC Crocodile75 V3', class: 'longrange', wheelbaseMm: 300, propIn: 7.5, massKg: 0.9, maxThrustN: 28.3, batteryCells: 6, batteryCapacityMah: 4000 },
  { id: 'hglrc-rekon7-pro', name: 'HGLRC Rekon7 Pro', class: 'longrange', wheelbaseMm: 295, propIn: 7, massKg: 0.82, maxThrustN: 25.7, batteryCells: 6, batteryCapacityMah: 4000 },
  { id: 'iflight-nazgul-evoque-f7', name: 'iFlight Nazgul Evoque F7', class: 'longrange', wheelbaseMm: 295, propIn: 7, massKg: 0.95, maxThrustN: 29.8, batteryCells: 6, batteryCapacityMah: 4500 },
  { id: 'iflight-cinelr7', name: 'iFlight CineLR7', class: 'longrange', wheelbaseMm: 300, propIn: 7, massKg: 0.9, maxThrustN: 28.3, batteryCells: 6, batteryCapacityMah: 4000 },
  { id: 'axisflying-kolas7', name: 'AxisFlying Kolas7', class: 'longrange', wheelbaseMm: 300, propIn: 7, massKg: 0.9, maxThrustN: 28.3, batteryCells: 6, batteryCapacityMah: 4500 },
  { id: 'iflight-helion-10', name: 'iFlight 2Raw Helion 10', class: 'longrange', wheelbaseMm: 400, propIn: 10, massKg: 1.25, maxThrustN: 39.2, batteryCells: 6, batteryCapacityMah: 6000 },
  { id: 'geprc-pulsar-lr10', name: 'GEPRC Pulsar LR10', class: 'longrange', wheelbaseMm: 400, propIn: 10, massKg: 1.35, maxThrustN: 42.4, batteryCells: 6, batteryCapacityMah: 6000 }
];

const WING_ENTRIES: WingEntry[] = [
  {
    id: 'tbs-chupito',
    name: 'TBS Chupito',
    wingspanM: 0.80,
    lengthM: 0.36,
    wingAreaM2: 0.13,
    massKg: 0.70,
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
  },
  {
    id: 'tbs-mojito',
    name: 'TBS Mojito',
    wingspanM: 1.27,
    lengthM: 0.62,
    wingAreaM2: 0.36,
    massKg: 1.85,
    maxThrustN: 27.0,
    batteryCells: 8,
    batteryCapacityMah: 5000,
    maxPowerW: 1400,
    topSpeedMs: 55.6,
    stallSpeedMs: 15.5,
    launchSpeedMs: 21.5,
    rollRateDegS: 180,
    pitchRateDegS: 90,
    yawRateDegS: 0,
    twinMotor: false,
    landingMaxSinkMs: 1.5,
    landingMaxGroundSpeedMs: 18.0,
    linkRangeM: 2400,
    modelStyle: 'forward-swept-long'
  },
  {
    id: 'atomrc-penguin',
    name: 'AtomRC Penguin',
    wingspanM: 0.75,
    lengthM: 0.64,
    wingAreaM2: 0.1506,
    massKg: 0.45,
    maxThrustN: 14.0,
    batteryCells: 4,
    batteryCapacityMah: 1800,
    maxPowerW: 450,
    topSpeedMs: 33.3,
    stallSpeedMs: 7.5,
    launchSpeedMs: 10.5,
    rollRateDegS: 240,
    pitchRateDegS: 130,
    yawRateDegS: 80,
    twinMotor: true,
    landingMaxSinkMs: 1.5,
    landingMaxGroundSpeedMs: 10.0,
    linkRangeM: 900,
    modelStyle: 'twin-v-tail'
  },
  {
    id: 'atomrc-dolphin-pro',
    name: 'AtomRC Dolphin Pro',
    wingspanM: 0.80,
    lengthM: 0.83,
    wingAreaM2: 0.1696,
    massKg: 0.95,
    maxThrustN: 16.0,
    batteryCells: 6,
    batteryCapacityMah: 5000,
    maxPowerW: 750,
    topSpeedMs: 33.3,
    stallSpeedMs: 8.0,
    launchSpeedMs: 11.2,
    rollRateDegS: 190,
    pitchRateDegS: 110,
    yawRateDegS: 70,
    twinMotor: false,
    landingMaxSinkMs: 1.5,
    landingMaxGroundSpeedMs: 11.0,
    linkRangeM: 1600,
    modelStyle: 'pusher-v-tail'
  },
  {
    id: 'sonicmodell-ar-wing-pro',
    name: 'SonicModell AR Wing Pro',
    wingspanM: 1.00,
    lengthM: 0.45,
    wingAreaM2: 0.18,
    massKg: 1.15,
    maxThrustN: 17.0,
    batteryCells: 4,
    batteryCapacityMah: 3300,
    maxPowerW: 650,
    topSpeedMs: 36.1,
    stallSpeedMs: 8.6,
    launchSpeedMs: 12.5,
    rollRateDegS: 200,
    pitchRateDegS: 120,
    yawRateDegS: 0,
    twinMotor: false,
    landingMaxSinkMs: 1.5,
    landingMaxGroundSpeedMs: 12.0,
    linkRangeM: 1400,
    modelStyle: 'swept-wing'
  }
];

export const MULTIROTOR_LIST: readonly MultirotorSpec[] = MULTIROTOR_ENTRIES.map(makeMultirotorSpec);
export const WING_LIST: readonly WingSpec[] = WING_ENTRIES.map(makeWingSpec);
export const AIRCRAFT_LIST: readonly AircraftSpec[] = [...MULTIROTOR_LIST, ...WING_LIST];

const SPECS_BY_ID = new Map<AircraftId, AircraftSpec>(
  AIRCRAFT_LIST.map((spec) => [spec.id, spec])
);

const DEFAULT_SPEC = SPECS_BY_ID.get(DEFAULT_AIRCRAFT_ID)!;
const DEFAULT_MULTIROTOR_SPEC = MULTIROTOR_LIST.find((spec) => spec.id === DEFAULT_AIRCRAFT_ID)!;

export function getDefaultAircraftSpec(): AircraftSpec {
  return DEFAULT_SPEC;
}

export function getDefaultMultirotorSpec(): MultirotorSpec {
  return DEFAULT_MULTIROTOR_SPEC;
}

export function getAircraftSpec(id: string): AircraftSpec {
  return SPECS_BY_ID.get(id as AircraftId) ?? DEFAULT_SPEC;
}
