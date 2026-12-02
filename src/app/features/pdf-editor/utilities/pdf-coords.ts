import { rgb } from 'pdf-lib';
import { NormalizedPoint, NormalizedRect, PdfPageModel } from '../models/pdf.models';

export function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const mod = ((Math.round(angle) % 360) + 360) % 360;
  if (mod === 90 || mod === 180 || mod === 270) return mod;
  return 0;
}

export function getEffectiveRotation(page: PdfPageModel): 0 | 90 | 180 | 270 {
  return normalizeRotation(page.originalRotation + page.addedRotation);
}

export function getVisualPageSizePt(page: PdfPageModel): { width: number; height: number } {
  const rot = getEffectiveRotation(page);
  if (rot === 90 || rot === 270) {
    return { width: page.heightPt, height: page.widthPt };
  }
  return { width: page.widthPt, height: page.heightPt };
}

/**
 * Converts a normalized visual point (top-left origin, [0..1] in the page's current visual rotation)
 * to raw unrotated PDF page points (bottom-left origin, used by pdf-lib drawing APIs).
 */
export function normalizedVisualPointToPdfPt(
  pt: NormalizedPoint,
  page: PdfPageModel,
): { x: number; y: number } {
  const rot = getEffectiveRotation(page);
  const w = page.widthPt;
  const h = page.heightPt;
  const u = clamp01(pt.x);
  const v = clamp01(pt.y);

  switch (rot) {
    case 0:
      return { x: u * w, y: (1 - v) * h };
    case 90:
      return { x: v * w, y: u * h };
    case 180:
      return { x: (1 - u) * w, y: v * h };
    case 270:
      return { x: (1 - v) * w, y: (1 - u) * h };
  }
}

/**
 * Converts a normalized visual rectangle (top-left origin) into an unrotated PDF axis-aligned box
 * (bottom-left x, y, width, height in PDF points) suitable for pdf-lib drawRectangle/drawImage.
 */
export function normalizedVisualRectToPdfBox(
  rect: NormalizedRect,
  page: PdfPageModel,
): { x: number; y: number; width: number; height: number } {
  const p1 = normalizedVisualPointToPdfPt({ x: rect.x, y: rect.y }, page);
  const p2 = normalizedVisualPointToPdfPt({ x: rect.x + rect.w, y: rect.y + rect.h }, page);
  const minX = Math.min(p1.x, p2.x);
  const maxX = Math.max(p1.x, p2.x);
  const minY = Math.min(p1.y, p2.y);
  const maxY = Math.max(p1.y, p2.y);
  return {
    x: minX,
    y: minY,
    width: Math.max(1, maxX - minX),
    height: Math.max(1, maxY - minY),
  };
}

/**
 * Converts a raw PDF rect [x1, y1, x2, y2] (bottom-left unrotated) to normalized visual rect [0..1]
 * taking the page's effective visual rotation into account.
 */
export function pdfRectToNormalizedVisual(
  pdfRect: [number, number, number, number],
  page: PdfPageModel,
): NormalizedRect {
  const [rx1, ry1, rx2, ry2] = pdfRect;
  const rot = getEffectiveRotation(page);
  const w = page.widthPt || 612;
  const h = page.heightPt || 792;

  const toVisual = (px: number, py: number): NormalizedPoint => {
    const nx = px / w;
    const ny = py / h;
    switch (rot) {
      case 0:
        return { x: nx, y: 1 - ny };
      case 90:
        return { x: ny, y: nx };
      case 180:
        return { x: 1 - nx, y: ny };
      case 270:
        return { x: 1 - ny, y: 1 - nx };
    }
  };

  const c1 = toVisual(rx1, ry1);
  const c2 = toVisual(rx2, ry2);
  const x = clamp01(Math.min(c1.x, c2.x));
  const y = clamp01(Math.min(c1.y, c2.y));
  const maxX = clamp01(Math.max(c1.x, c2.x));
  const maxY = clamp01(Math.max(c1.y, c2.y));
  return {
    x,
    y,
    w: Math.max(0.005, maxX - x),
    h: Math.max(0.005, maxY - y),
  };
}

export function hexToPdfRgb(hex: string) {
  const cleaned = (hex || '#000000').replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((c) => c + c)
          .join('')
      : cleaned.padEnd(6, '0').slice(0, 6);
  const num = Number.parseInt(full, 16);
  if (Number.isNaN(num)) {
    return rgb(0, 0, 0);
  }
  const r = ((num >> 16) & 255) / 255;
  const g = ((num >> 8) & 255) / 255;
  const b = (num & 255) / 255;
  return rgb(r, g, b);
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
