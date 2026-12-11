/**
 * The CV photo (r4 F3): a square cut from the picture, at most 400×400,
 * JPEG quality .85, kept as a data URL. Pure geometry here; the canvas work
 * is in the page (PhotoCrop).
 */
export const PHOTO_SIZE = 400;
export const PHOTO_QUALITY = 0.85;

export interface Crop {
  /** 1 = the largest square that fits; 3 = a third of it. */
  zoom: number;
  /** Where the square sits, -1 … 1 on each axis (0 = centred). */
  x: number;
  y: number;
}

/** The part of the source picture (in its own pixels) that becomes the photo. */
export function sourceRect(w: number, h: number, c: Crop): { sx: number; sy: number; side: number } {
  const zoom = Math.min(Math.max(c.zoom, 1), 3);
  const side = Math.min(w, h) / zoom;
  const clamp = (v: number) => Math.min(Math.max(v, -1), 1);
  const sx = ((w - side) / 2) * (1 + clamp(c.x));
  const sy = ((h - side) / 2) * (1 + clamp(c.y));
  return { sx: Math.round(sx), sy: Math.round(sy), side: Math.round(side) };
}

/** Output size: never larger than what the picture really has. */
export const outputSide = (side: number) => Math.min(PHOTO_SIZE, Math.round(side));
