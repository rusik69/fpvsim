export interface PylonCrossarm {
  y: number;
  span: number;
}

export function pylonCrossarms(height: number): PylonCrossarm[] {
  return [
    { y: height * 0.72, span: 6 },
    { y: height * 0.84, span: 4.4 },
    { y: height * 0.92, span: 3 }
  ];
}

export interface SiloDetailSpec {
  capRadius: number;
  capHeight: number;
  finRadius: number;
  finHeight: number;
}

export function siloDetailSpec(radius: number): SiloDetailSpec {
  return {
    capRadius: radius * 0.82,
    capHeight: 0.9,
    finRadius: radius * 0.5,
    finHeight: 0.7
  };
}

export function ruinRubbleOffsets(id: string): [number, number][] {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  const next = (): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const out: [number, number][] = [];
  for (let i = 0; i < 3; i++) {
    const angle = next() * Math.PI * 2;
    const dist = 1 + next() * 1.4;
    out.push([Math.cos(angle) * dist, Math.sin(angle) * dist]);
  }
  return out;
}
