import { WEATHER_PRESETS, windVector, type MapWeather } from '../content/weather';
import type { TerrainSampler } from './terrain';
import { clamp01, fbm2 } from '../render/textureMath';
import type { FlightEnvironment } from './aircraft';

export class WindField {
  private readonly weather: MapWeather;
  private readonly seed: number;
  private readonly preset: (typeof WEATHER_PRESETS)[keyof typeof WEATHER_PRESETS];

  constructor(weather: MapWeather, seed: number) {
    this.weather = weather;
    this.seed = seed >>> 0;
    this.preset = WEATHER_PRESETS[weather.preset] ?? WEATHER_PRESETS.calm;
  }

  sample(
    x: number,
    y: number,
    z: number,
    timeSec: number,
    _terrain: TerrainSampler | null,
    out: FlightEnvironment
  ): FlightEnvironment {
    const dir = windVector(this.weather.windDirDeg);
    const shear = 0.75 + 0.25 * clamp01(y / 120);
    const gustNoise = fbm2(timeSec * 0.35, x * 0.01 + z * 0.013, this.seed, 2) * 2 - 1;
    const speed = (this.preset.windSpeedMps + this.preset.gustMps * gustNoise) * shear;
    const seed = this.seed;
    out.windX = dir.x * speed;
    out.windY = 0;
    out.windZ = dir.z * speed;
    const turb = this.preset.turbulenceMps;
    out.turbulenceX =
      turb * (fbm2(x * 0.023 + timeSec * 0.6, z * 0.019 + y * 0.011, seed + 11, 2) * 2 - 1);
    out.turbulenceY =
      turb * (fbm2(x * 0.017 + y * 0.013, z * 0.021 + timeSec * 0.5, seed + 29, 2) * 2 - 1);
    out.turbulenceZ =
      turb * (fbm2(x * 0.027 + timeSec * 0.4, z * 0.015 + y * 0.009, seed + 47, 2) * 2 - 1);
    return out;
  }
}
