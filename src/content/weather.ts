import type { CloudStyle } from '../render/Clouds';

export type WeatherPresetName =
  | 'calm'
  | 'breezy'
  | 'coastal'
  | 'alpine'
  | 'desert'
  | 'storm'
  | 'snow'
  | 'mountain';

export type PrecipitationKind = 'none' | 'rain' | 'snow';

export interface WeatherPreset {
  windSpeedMps: number;
  gustMps: number;
  turbulenceMps: number;
  cloudStyle: CloudStyle;
  precipitation: PrecipitationKind;
  precipitationIntensity: number;
  lightning: number;
}

export interface MapWeather {
  preset: WeatherPresetName;
  windDirDeg: number;
}

export const WEATHER_PRESETS: Record<WeatherPresetName, WeatherPreset> = {
  calm: {
    windSpeedMps: 0.5,
    gustMps: 0.25,
    turbulenceMps: 0.15,
    cloudStyle: 'fair',
    precipitation: 'none',
    precipitationIntensity: 0,
    lightning: 0
  },
  breezy: {
    windSpeedMps: 2.8,
    gustMps: 1.4,
    turbulenceMps: 1.0,
    cloudStyle: 'fair',
    precipitation: 'none',
    precipitationIntensity: 0,
    lightning: 0
  },
  coastal: {
    windSpeedMps: 5.2,
    gustMps: 2.4,
    turbulenceMps: 1.8,
    cloudStyle: 'cumulus',
    precipitation: 'none',
    precipitationIntensity: 0,
    lightning: 0
  },
  alpine: {
    windSpeedMps: 6.0,
    gustMps: 3.0,
    turbulenceMps: 2.5,
    cloudStyle: 'cumulus',
    precipitation: 'none',
    precipitationIntensity: 0,
    lightning: 0
  },
  desert: {
    windSpeedMps: 4.0,
    gustMps: 2.2,
    turbulenceMps: 1.6,
    cloudStyle: 'fair',
    precipitation: 'none',
    precipitationIntensity: 0,
    lightning: 0
  },
  storm: {
    windSpeedMps: 8.5,
    gustMps: 4.2,
    turbulenceMps: 3.8,
    cloudStyle: 'storm',
    precipitation: 'rain',
    precipitationIntensity: 0.85,
    lightning: 0.7
  },
  snow: {
    windSpeedMps: 4.5,
    gustMps: 2.0,
    turbulenceMps: 2.2,
    cloudStyle: 'overcast',
    precipitation: 'snow',
    precipitationIntensity: 0.55,
    lightning: 0
  },
  mountain: {
    windSpeedMps: 7.5,
    gustMps: 3.6,
    turbulenceMps: 3.2,
    cloudStyle: 'cumulus',
    precipitation: 'snow',
    precipitationIntensity: 0.3,
    lightning: 0
  }
};

export type WeatherFactorPreset = WeatherPresetName | 'overcast';

export function weatherLightingFactor(preset: WeatherFactorPreset): number {
  if (preset === 'storm') return 0.78;
  if (preset === 'overcast') return 0.86;
  if (preset === 'snow') return 0.92;
  return 1;
}

export function weatherFogFactors(preset: WeatherFactorPreset): {
  near: number;
  far: number;
  horizonBlend: number;
} {
  const overcast =
    preset === 'overcast' ||
    (preset !== 'storm' && WEATHER_PRESETS[preset as WeatherPresetName]?.cloudStyle === 'overcast');
  return {
    near: 0.85,
    far: preset === 'storm' ? 0.72 : overcast ? 0.82 : 1,
    horizonBlend: 0.35
  };
}

export function windVector(dirDeg: number): { x: number; z: number } {
  const rad = (dirDeg * Math.PI) / 180;
  return { x: Math.sin(rad), z: -Math.cos(rad) };
}
