export function shadowTexelSize(extent: number, shadowSize: number): number {
  return (extent * 2) / Math.max(1, shadowSize);
}

export function snapToShadowTexel(value: number, extent: number, shadowSize: number): number {
  const texel = shadowTexelSize(extent, shadowSize);
  if (!Number.isFinite(texel) || texel <= 0) return value;
  return Math.round(value / texel) * texel;
}

export function shadowCameraRange(
  bounds: { x: number; z: number },
  sunDistance: number,
  extent: number
): { near: number; far: number } {
  const mapped = Math.hypot(bounds.x, bounds.z) * 0.5 + extent * 0.5;
  const reach = Math.max(extent * 0.5, Math.min(extent * 1.5, mapped));
  const near = Math.max(1, sunDistance - reach);
  const far = Math.max(near + 1, sunDistance + reach);
  return { near, far };
}
