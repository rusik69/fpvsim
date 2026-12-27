import { DEFAULT_DRONE_ID, DRONE_IDS } from '../data/constants';

export { DEFAULT_DRONE_ID };

export type DroneClass = 'whoop' | 'micro' | 'freestyle' | 'longrange';
export type DroneId = (typeof DRONE_IDS)[number];

export interface DroneSpec {
  id: DroneId;
  name: string;
  class: DroneClass;
  wheelbaseMm: number;
  propIn: number;
  massKg: number;
  maxThrustN: number;
  batteryCells: number;
  batteryCapacityMah: number;
  armM: number;
  maxThrustPerMotorN: number;
  yawTorqueCoeff: number;
  inertia: { x: number; y: number; z: number };
  motorTauS: number;
  linearDrag: number;
  quadraticDrag: number;
  angularDrag1: number;
  angularDrag2: number;
  collisionRadiusM: number;
  maxPowerW: number;
  packResistanceOhm: number;
  linkRangeM: number;
}

export interface DroneEntry {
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

export const DRONE_CLASS_ORDER: readonly DroneClass[] = ['whoop', 'micro', 'freestyle', 'longrange'];

export const DRONE_CLASS_LABELS: Record<DroneClass, string> = {
  whoop: 'Tiny Whoop',
  micro: 'Micro / Cinewhoop',
  freestyle: '5-inch Freestyle',
  longrange: '7–10-inch Long-Range'
};

const LINK_RANGE_M: Record<DroneClass, number> = {
  whoop: 80,
  micro: 140,
  freestyle: 260,
  longrange: 420
};

export function makeDroneSpec(entry: DroneEntry): DroneSpec {
  const armM = entry.wheelbaseMm / 2000;
  const maxThrustPerMotorN = entry.maxThrustN / 4;
  const yawTorqueCoeff = 0.174 * armM;
  const xx = 0.512 * entry.massKg * armM * armM;
  const yy = 0.85 * entry.massKg * armM * armM;
  const motorTauS = 0.02 + 0.002 * entry.propIn;
  const dragScale = 0.35 + 0.13 * entry.propIn;
  return {
    ...entry,
    armM,
    maxThrustPerMotorN,
    yawTorqueCoeff,
    inertia: { x: xx, y: yy, z: xx },
    motorTauS,
    linearDrag: entry.massKg * (0.20 + 0.01 * entry.propIn),
    quadraticDrag: entry.massKg * (0.025 + 0.001 * entry.propIn),
    angularDrag1: 3.0 * dragScale,
    angularDrag2: 0.3 * dragScale,
    collisionRadiusM: 0.05 + 0.018 * entry.propIn,
    maxPowerW: (entry.maxThrustN * 100) / entry.propIn,
    packResistanceOhm: entry.batteryCells * (0.0025 + 3.5 / entry.batteryCapacityMah),
    linkRangeM: LINK_RANGE_M[entry.class]
  };
}

// Columns: id, name, wheelbaseMm, propIn, massKg, maxThrustN, batteryCells, batteryCapacityMah.
const DRONE_ENTRIES: DroneEntry[] = [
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

export const DRONE_LIST: readonly DroneSpec[] = DRONE_ENTRIES.map(makeDroneSpec);

const SPECS_BY_ID = new Map<DroneId, DroneSpec>(DRONE_LIST.map((spec) => [spec.id, spec]));

const DEFAULT_SPEC = SPECS_BY_ID.get(DEFAULT_DRONE_ID)!;

export function getDefaultDroneSpec(): DroneSpec {
  return DEFAULT_SPEC;
}

export function getDroneSpec(id: string): DroneSpec {
  return SPECS_BY_ID.get(id as DroneId) ?? DEFAULT_SPEC;
}
