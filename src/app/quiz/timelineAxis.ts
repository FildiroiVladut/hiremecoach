/**
 * The timeline's time axis (B5). Linear, except when the last twelve months
 * are crowded (three roles or more): then the current year gets three times
 * the width of any other ("lupă pe ultimul an"), after a visible break.
 */

export const ZOOM = 3;
export const ZOOM_ROLES = 3;

export interface Axis {
  y0: number;
  y1: number;
  /** Month index where the magnified year starts; null when the axis is linear. */
  zoomFrom: number | null;
  /** Month index (year * 12 + month0) → 0–100 along the axis. */
  pct: (m: number) => number;
  nowM: number;
}

export function axisOf(years: readonly number[], spans: Iterable<readonly [number, number]>, now: Date): Axis {
  const y1 = now.getFullYear() + 1;
  const y0 = Math.min(y1 - 4, ...years.filter((y) => y > 1950));
  const nowM = now.getFullYear() * 12 + now.getMonth() + 0.5;
  let recent = 0;
  for (const [a, b] of spans) if (b >= nowM - 12 && a <= nowM) recent++;
  const zoomFrom = recent >= ZOOM_ROLES && y1 - y0 > 1 ? (y1 - 1) * 12 : null;
  const start = y0 * 12;
  if (zoomFrom === null) {
    const span = (y1 - y0) * 12;
    return { y0, y1, zoomFrom, nowM, pct: (m) => ((m - start) / span) * 100 };
  }
  const total = zoomFrom - start + ZOOM * 12;
  return { y0, y1, zoomFrom, nowM, pct: (m) => ((m < zoomFrom ? m - start : zoomFrom - start + ZOOM * (m - zoomFrom)) / total) * 100 };
}

/** "Private Chef" → "PC": what a block too narrow for its name shows. */
export const initialsOf = (role: string) =>
  role
    .split(/[\s/&·-]+/)
    .filter((w) => /^\p{L}/u.test(w))
    .slice(0, 3)
    .map((w) => w[0].toUpperCase())
    .join("") || "?";
