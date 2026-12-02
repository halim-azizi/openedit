import { PdfPageModel } from '../models/pdf.models';
import {
  getEffectiveRotation,
  getVisualPageSizePt,
  hexToPdfRgb,
  normalizedVisualPointToPdfPt,
  normalizedVisualRectToPdfBox,
  pdfRectToNormalizedVisual,
} from './pdf-coords';

describe('pdf-coords', () => {
  const basePage: PdfPageModel = {
    id: 'p1',
    sourceDocId: 'src',
    sourcePageIndex: 0,
    widthPt: 600,
    heightPt: 800,
    originalRotation: 0,
    addedRotation: 0,
  };

  it('computes effective rotation and swapped visual dimensions for 90 and 270 deg', () => {
    expect(getEffectiveRotation({ ...basePage, originalRotation: 90, addedRotation: 90 })).toBe(
      180,
    );
    expect(getEffectiveRotation({ ...basePage, originalRotation: 270, addedRotation: 180 })).toBe(
      90,
    );
    expect(getVisualPageSizePt(basePage)).toEqual({ width: 600, height: 800 });
    expect(getVisualPageSizePt({ ...basePage, addedRotation: 90 })).toEqual({
      width: 800,
      height: 600,
    });
  });

  it('maps normalized visual points to PDF bottom-left coordinates accurately at 0 deg', () => {
    const topLeft = normalizedVisualPointToPdfPt({ x: 0, y: 0 }, basePage);
    expect(topLeft).toEqual({ x: 0, y: 800 });
    const bottomRight = normalizedVisualPointToPdfPt({ x: 1, y: 1 }, basePage);
    expect(bottomRight).toEqual({ x: 600, y: 0 });
  });

  it('round-trips PDF rectangles through normalized visual coordinates across all 4 rotations', () => {
    for (const rot of [0, 90, 180, 270]) {
      const page: PdfPageModel = { ...basePage, addedRotation: rot };
      const origRect: [number, number, number, number] = [60, 160, 300, 400];
      const norm = pdfRectToNormalizedVisual(origRect, page);
      const back = normalizedVisualRectToPdfBox(norm, page);
      expect(back.x).toBeCloseTo(60, 1);
      expect(back.y).toBeCloseTo(160, 1);
      expect(back.width).toBeCloseTo(240, 1);
      expect(back.height).toBeCloseTo(240, 1);
    }
  });

  it('converts 3-digit and 6-digit hex colors to pdf-lib rgb values', () => {
    const red = hexToPdfRgb('#ff0000');
    expect(red.red).toBeCloseTo(1, 3);
    expect(red.green).toBeCloseTo(0, 3);
    expect(red.blue).toBeCloseTo(0, 3);

    const shortWhite = hexToPdfRgb('#fff');
    expect(shortWhite.red).toBeCloseTo(1, 3);
    expect(shortWhite.green).toBeCloseTo(1, 3);
    expect(shortWhite.blue).toBeCloseTo(1, 3);
  });
});
