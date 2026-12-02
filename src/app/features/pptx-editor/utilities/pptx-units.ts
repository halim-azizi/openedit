import { SlideLayoutPreset, SlideModel, SlideObject } from '../models/pptx.models';

export const EMU_PER_INCH = 914400;
export const PT_PER_INCH = 72;
export const BASE_PX_PER_INCH = 96;

export function emuToInches(emu: number): number {
  if (!Number.isFinite(emu)) return 0;
  return Math.round((emu / EMU_PER_INCH) * 10000) / 10000;
}

export function inchesToEmu(inches: number): number {
  if (!Number.isFinite(inches)) return 0;
  return Math.round(inches * EMU_PER_INCH);
}

export function inchesToPt(inches: number): number {
  return inches * PT_PER_INCH;
}

export function inchesToCanvasPx(inches: number, scale: number): number {
  return inches * BASE_PX_PER_INCH * scale;
}

export function canvasPxToInches(px: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 0;
  return Math.round((px / (BASE_PX_PER_INCH * scale)) * 1000) / 1000;
}

export function ooxmlAngleToDegrees(rawAngle: number): number {
  if (!Number.isFinite(rawAngle)) return 0;
  return Math.round((rawAngle / 60000) * 10) / 10;
}

export function snapInches(valueIn: number, gridStepIn = 0.25): number {
  return Math.round(valueIn / gridStepIn) * gridStepIn;
}

export function alignSlideObjects(
  objects: SlideObject[],
  selectedIds: Set<string>,
  mode: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom',
  slideWidthIn: number,
  slideHeightIn: number,
): SlideObject[] {
  const targets = objects.filter((o) => selectedIds.has(o.id) && !o.locked);
  if (targets.length === 0) return objects;

  const refMinX = targets.length > 1 ? Math.min(...targets.map((o) => o.xIn)) : 0;
  const refMaxX =
    targets.length > 1 ? Math.max(...targets.map((o) => o.xIn + o.wIn)) : slideWidthIn;
  const refMidX = (refMinX + refMaxX) / 2;

  const refMinY = targets.length > 1 ? Math.min(...targets.map((o) => o.yIn)) : 0;
  const refMaxY =
    targets.length > 1 ? Math.max(...targets.map((o) => o.yIn + o.hIn)) : slideHeightIn;
  const refMidY = (refMinY + refMaxY) / 2;

  return objects.map((obj) => {
    if (!selectedIds.has(obj.id) || obj.locked) return obj;
    switch (mode) {
      case 'left':
        return { ...obj, xIn: refMinX };
      case 'center':
        return { ...obj, xIn: Math.round((refMidX - obj.wIn / 2) * 1000) / 1000 };
      case 'right':
        return { ...obj, xIn: Math.round((refMaxX - obj.wIn) * 1000) / 1000 };
      case 'top':
        return { ...obj, yIn: refMinY };
      case 'middle':
        return { ...obj, yIn: Math.round((refMidY - obj.hIn / 2) * 1000) / 1000 };
      case 'bottom':
        return { ...obj, yIn: Math.round((refMaxY - obj.hIn) * 1000) / 1000 };
    }
  });
}

export function distributeSlideObjects(
  objects: SlideObject[],
  selectedIds: Set<string>,
  axis: 'horizontal' | 'vertical',
): SlideObject[] {
  const targets = objects.filter((o) => selectedIds.has(o.id) && !o.locked);
  if (targets.length < 3) return objects;

  const sorted = [...targets].sort((a, b) =>
    axis === 'horizontal' ? a.xIn - b.xIn : a.yIn - b.yIn,
  );
  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  const posMap = new Map<string, number>();
  if (axis === 'horizontal') {
    const span = last.xIn - first.xIn;
    const step = span / (sorted.length - 1);
    sorted.forEach((o, i) => posMap.set(o.id, Math.round((first.xIn + i * step) * 1000) / 1000));
  } else {
    const span = last.yIn - first.yIn;
    const step = span / (sorted.length - 1);
    sorted.forEach((o, i) => posMap.set(o.id, Math.round((first.yIn + i * step) * 1000) / 1000));
  }

  return objects.map((obj) => {
    const updated = posMap.get(obj.id);
    if (updated === undefined) return obj;
    return axis === 'horizontal' ? { ...obj, xIn: updated } : { ...obj, yIn: updated };
  });
}

export function createSlideFromPreset(
  preset: SlideLayoutPreset,
  slideWidthIn = 10,
  slideHeightIn = 5.625,
): SlideModel {
  const uid = () => `obj_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const id = `slide_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const w = slideWidthIn;
  const h = slideHeightIn;

  const objects: SlideObject[] = [];

  switch (preset) {
    case 'title':
      objects.push(
        {
          id: uid(),
          kind: 'text',
          name: 'Title',
          xIn: 0.7,
          yIn: h * 0.28,
          wIn: w - 1.4,
          hIn: 1.1,
          rotation: 0,
          zIndex: 1,
          opacity: 1,
          locked: false,
          text: 'Presentation Title',
          fontFamily: 'Arial',
          fontSizePt: 36,
          bold: true,
          color: '#0f172a',
          align: 'center',
          valign: 'middle',
          listType: 'none',
          lineHeight: 1.2,
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Subtitle',
          xIn: 1.2,
          yIn: h * 0.52,
          wIn: w - 2.4,
          hIn: 0.8,
          rotation: 0,
          zIndex: 2,
          opacity: 1,
          locked: false,
          text: 'Subtitle or Presenter Name',
          fontFamily: 'Arial',
          fontSizePt: 18,
          color: '#475569',
          align: 'center',
          valign: 'top',
          listType: 'none',
          lineHeight: 1.3,
        },
      );
      break;
    case 'title-content':
      objects.push(
        {
          id: uid(),
          kind: 'text',
          name: 'Slide Heading',
          xIn: 0.6,
          yIn: 0.4,
          wIn: w - 1.2,
          hIn: 0.75,
          rotation: 0,
          zIndex: 1,
          opacity: 1,
          locked: false,
          text: 'Slide Heading',
          fontFamily: 'Arial',
          fontSizePt: 26,
          bold: true,
          color: '#0f172a',
          align: 'left',
          valign: 'middle',
          listType: 'none',
          lineHeight: 1.2,
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Content Body',
          xIn: 0.6,
          yIn: 1.35,
          wIn: w - 1.2,
          hIn: h - 1.9,
          rotation: 0,
          zIndex: 2,
          opacity: 1,
          locked: false,
          text: 'First key point\nSecond key point\nThird key point',
          fontFamily: 'Arial',
          fontSizePt: 16,
          color: '#334155',
          align: 'left',
          valign: 'top',
          listType: 'bullet',
          lineHeight: 1.4,
        },
      );
      break;
    case 'two-column':
      objects.push(
        {
          id: uid(),
          kind: 'text',
          name: 'Two-Column Title',
          xIn: 0.6,
          yIn: 0.4,
          wIn: w - 1.2,
          hIn: 0.7,
          rotation: 0,
          zIndex: 1,
          opacity: 1,
          locked: false,
          text: 'Comparison Overview',
          fontFamily: 'Arial',
          fontSizePt: 26,
          bold: true,
          color: '#0f172a',
          align: 'left',
          valign: 'middle',
          listType: 'none',
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Left Column',
          xIn: 0.6,
          yIn: 1.3,
          wIn: (w - 1.6) / 2,
          hIn: h - 1.8,
          rotation: 0,
          zIndex: 2,
          opacity: 1,
          locked: false,
          text: 'Left column points\nAdd details here',
          fontFamily: 'Arial',
          fontSizePt: 15,
          color: '#334155',
          align: 'left',
          valign: 'top',
          listType: 'bullet',
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Right Column',
          xIn: 1.0 + (w - 1.6) / 2,
          yIn: 1.3,
          wIn: (w - 1.6) / 2,
          hIn: h - 1.8,
          rotation: 0,
          zIndex: 3,
          opacity: 1,
          locked: false,
          text: 'Right column points\nAdd details here',
          fontFamily: 'Arial',
          fontSizePt: 15,
          color: '#334155',
          align: 'left',
          valign: 'top',
          listType: 'bullet',
        },
      );
      break;
    case 'section-heading':
      objects.push(
        {
          id: uid(),
          kind: 'rect',
          name: 'Accent Bar',
          xIn: 0.7,
          yIn: h * 0.36,
          wIn: 1.4,
          hIn: 0.12,
          rotation: 0,
          zIndex: 1,
          opacity: 1,
          locked: false,
          fillColor: '#1d4ed8',
          strokeColor: 'transparent',
          strokeWidthPt: 0,
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Section Title',
          xIn: 0.7,
          yIn: h * 0.42,
          wIn: w - 1.4,
          hIn: 1.0,
          rotation: 0,
          zIndex: 2,
          opacity: 1,
          locked: false,
          text: 'Section Heading',
          fontFamily: 'Arial',
          fontSizePt: 34,
          bold: true,
          color: '#0f172a',
          align: 'left',
          valign: 'top',
          listType: 'none',
        },
      );
      break;
    case 'image-caption':
      objects.push(
        {
          id: uid(),
          kind: 'roundRect',
          name: 'Visual Frame',
          xIn: 0.7,
          yIn: 0.6,
          wIn: w - 1.4,
          hIn: h - 2.1,
          rotation: 0,
          zIndex: 1,
          opacity: 1,
          locked: false,
          fillColor: '#e2e8f0',
          strokeColor: '#94a3b8',
          strokeWidthPt: 1.5,
        },
        {
          id: uid(),
          kind: 'text',
          name: 'Caption',
          xIn: 0.7,
          yIn: h - 1.25,
          wIn: w - 1.4,
          hIn: 0.75,
          rotation: 0,
          zIndex: 2,
          opacity: 1,
          locked: false,
          text: 'Insert an image using the toolbar and edit this caption.',
          fontFamily: 'Arial',
          fontSizePt: 15,
          color: '#334155',
          align: 'center',
          valign: 'middle',
          listType: 'none',
        },
      );
      break;
    case 'blank':
    default:
      break;
  }

  return {
    id,
    backgroundColor: preset === 'section-heading' ? '#eff6ff' : '#ffffff',
    objects,
    notes: '',
  };
}
