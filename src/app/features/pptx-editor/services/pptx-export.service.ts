import { Injectable } from '@angular/core';
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import PptxGenJS from 'pptxgenjs';
import { PresentationModel, SlideObject } from '../models/pptx.models';
import { inchesToPt } from '../utilities/pptx-units';

@Injectable({ providedIn: 'root' })
export class PptxExportService {
  /**
   * Generates a real editable OOXML .pptx presentation preserving slide size, order,
   * backgrounds, editable text boxes, shapes, images, rotations, z-order, and speaker notes.
   */
  async exportToPptx(presentation: PresentationModel): Promise<Uint8Array> {
    const pptx = new PptxGenJS();
    pptx.title = presentation.title || 'OpenEdit Presentation';
    pptx.author = 'OpenEdit';

    pptx.defineLayout({
      name: 'OPENEDIT_CUSTOM',
      width: presentation.slideWidthIn,
      height: presentation.slideHeightIn,
    });
    pptx.layout = 'OPENEDIT_CUSTOM';

    for (const slideModel of presentation.slides) {
      const slide = pptx.addSlide();
      const bgHex = this.stripHash(slideModel.backgroundColor || '#ffffff');
      if (slideModel.backgroundImageDataUrl) {
        slide.background = { data: slideModel.backgroundImageDataUrl };
      } else {
        slide.background = { color: bgHex };
      }

      if (slideModel.notes?.trim()) {
        slide.addNotes(slideModel.notes);
      }

      const sorted = [...slideModel.objects].sort((a, b) => a.zIndex - b.zIndex);
      for (const obj of sorted) {
        this.addObjectToSlide(slide, obj);
      }
    }

    const out = await pptx.write({ outputType: 'uint8array' });
    return out instanceof Uint8Array ? out : new Uint8Array(out as ArrayBuffer);
  }

  private addObjectToSlide(slide: PptxGenJS.Slide, obj: SlideObject): void {
    const basePos = {
      x: obj.xIn,
      y: obj.yIn,
      w: Math.max(0.1, obj.wIn),
      h: Math.max(0.1, obj.hIn),
      rotate: obj.rotation || 0,
    };

    if (obj.kind === 'text') {
      const lines = (obj.text ?? '').split(/\r?\n/);
      const textItems: PptxGenJS.TextProps[] = lines.map((line, idx) => ({
        text: line,
        options: {
          breakLine: idx < lines.length - 1,
          bullet:
            obj.listType === 'bullet'
              ? true
              : obj.listType === 'number'
                ? { type: 'number' }
                : undefined,
        },
      }));

      slide.addText(textItems, {
        ...basePos,
        fontFace: obj.fontFamily || 'Arial',
        fontSize: obj.fontSizePt || 18,
        bold: Boolean(obj.bold),
        italic: Boolean(obj.italic),
        underline: obj.underline ? { style: 'sng' } : undefined,
        color: this.stripHash(obj.color || '#0f172a'),
        align: obj.align || 'left',
        valign: obj.valign || 'top',
        transparency: Math.round((1 - (obj.opacity ?? 1)) * 100),
      });
      return;
    }

    if (obj.kind === 'image' && obj.dataUrl) {
      slide.addImage({
        data: obj.dataUrl,
        ...basePos,
        altText: obj.altText || obj.name,
      });
      return;
    }

    if (obj.kind === 'unsupported') {
      slide.addShape('rect', {
        ...basePos,
        fill: { color: 'FEF3C7' },
        line: { color: 'D97706', width: 1.5, dashType: 'dash' },
      });
      slide.addText(obj.unsupportedLabel || 'Unsupported Element', {
        ...basePos,
        fontSize: 12,
        color: '92400E',
        align: 'center',
        valign: 'middle',
      });
      return;
    }

    const shapeMap: Record<string, PptxGenJS.SHAPE_NAME> = {
      rect: 'rect',
      roundRect: 'roundRect',
      ellipse: 'ellipse',
      triangle: 'triangle',
      line: 'line',
      arrow: 'rightArrow',
    };
    const shapeType = shapeMap[obj.kind] ?? 'rect';
    const hasFill = Boolean(obj.fillColor && obj.fillColor !== 'transparent');
    const hasStroke = Boolean(obj.strokeColor && obj.strokeColor !== 'transparent');

    slide.addShape(shapeType, {
      ...basePos,
      fill: hasFill
        ? {
            color: this.stripHash(obj.fillColor!),
            transparency: Math.round((1 - (obj.opacity ?? 1)) * 100),
          }
        : undefined,
      line: hasStroke
        ? {
            color: this.stripHash(obj.strokeColor!),
            width: obj.strokeWidthPt ?? 1.5,
          }
        : undefined,
    });

    if (obj.text?.trim()) {
      slide.addText(obj.text, {
        ...basePos,
        fontFace: obj.fontFamily || 'Arial',
        fontSize: obj.fontSizePt || 16,
        bold: Boolean(obj.bold),
        italic: Boolean(obj.italic),
        color: this.stripHash(obj.color || '#0f172a'),
        align: obj.align || 'center',
        valign: 'middle',
      });
    }
  }

  /**
   * Local vector PPTX-to-PDF exporter (one slide per page, preserves aspect ratio,
   * backgrounds, shapes, searchable text, rotations, and embedded images).
   */
  async exportToPdf(presentation: PresentationModel): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(presentation.title || 'OpenEdit Presentation');
    pdf.setProducer('OpenEdit Local PPTX-to-PDF Exporter');

    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);

    const pageW = inchesToPt(presentation.slideWidthIn);
    const pageH = inchesToPt(presentation.slideHeightIn);

    for (const slideModel of presentation.slides) {
      const page = pdf.addPage([pageW, pageH]);
      page.drawRectangle({
        x: 0,
        y: 0,
        width: pageW,
        height: pageH,
        color: this.hexToRgb(slideModel.backgroundColor || '#ffffff'),
      });

      const sorted = [...slideModel.objects].sort((a, b) => a.zIndex - b.zIndex);
      for (const obj of sorted) {
        const x = inchesToPt(obj.xIn);
        const w = inchesToPt(obj.wIn);
        const h = inchesToPt(obj.hIn);
        const y = pageH - inchesToPt(obj.yIn) - h;

        if (obj.kind === 'image' && obj.dataUrl) {
          try {
            const bytes = this.dataUrlToBytes(obj.dataUrl);
            const img =
              obj.mimeType === 'image/jpeg' ? await pdf.embedJpg(bytes) : await pdf.embedPng(bytes);
            page.drawImage(img, {
              x,
              y,
              width: w,
              height: h,
              opacity: obj.opacity ?? 1,
              rotate: degrees(-(obj.rotation || 0)),
            });
          } catch {
            // Skip invalid image gracefully
          }
          continue;
        }

        if (obj.kind !== 'text') {
          const fill =
            obj.fillColor && obj.fillColor !== 'transparent'
              ? this.hexToRgb(obj.fillColor)
              : undefined;
          const border =
            obj.strokeColor && obj.strokeColor !== 'transparent'
              ? this.hexToRgb(obj.strokeColor)
              : undefined;

          if (obj.kind === 'ellipse') {
            page.drawEllipse({
              x: x + w / 2,
              y: y + h / 2,
              xScale: w / 2,
              yScale: h / 2,
              color: fill,
              borderColor: border,
              borderWidth: obj.strokeWidthPt ?? 1,
              opacity: obj.opacity ?? 1,
            });
          } else if (obj.kind === 'line') {
            page.drawLine({
              start: { x, y: y + h / 2 },
              end: { x: x + w, y: y + h / 2 },
              thickness: Math.max(1.5, obj.strokeWidthPt ?? 2),
              color: border ?? rgb(0.1, 0.1, 0.1),
              opacity: obj.opacity ?? 1,
            });
          } else {
            page.drawRectangle({
              x,
              y,
              width: w,
              height: h,
              color: fill,
              borderColor: border,
              borderWidth: obj.strokeWidthPt ?? 1,
              opacity: obj.opacity ?? 1,
              rotate: degrees(-(obj.rotation || 0)),
            });
          }
        }

        const displayText =
          obj.kind === 'unsupported'
            ? obj.unsupportedLabel || 'Unsupported Element'
            : obj.text || '';
        if (displayText.trim()) {
          const font = obj.bold ? bold : regular;
          const size = Math.max(8, obj.fontSizePt || 16);
          const color = this.hexToRgb(obj.color || '#0f172a');
          const lines = displayText.split(/\r?\n/);
          const lineH = size * 1.25;
          lines.forEach((rawLine, idx) => {
            const prefix =
              obj.listType === 'bullet' ? '- ' : obj.listType === 'number' ? `${idx + 1}. ` : '';
            const safe = this.toWinAnsiSafe(prefix + rawLine);
            page.drawText(safe, {
              x: x + 4,
              y: Math.max(4, y + h - size - 4 - idx * lineH),
              size,
              font,
              color,
              maxWidth: Math.max(20, w - 8),
              opacity: obj.opacity ?? 1,
              rotate: degrees(-(obj.rotation || 0)),
            });
          });
        }
      }
    }

    return pdf.save();
  }

  private stripHash(hex: string): string {
    const cleaned = (hex || 'FFFFFF').replace('#', '').trim();
    if (cleaned.length === 3) {
      return cleaned
        .split('')
        .map((c) => c + c)
        .join('')
        .toUpperCase();
    }
    return cleaned.padEnd(6, '0').slice(0, 6).toUpperCase();
  }

  private hexToRgb(hex: string) {
    const h = this.stripHash(hex);
    const n = Number.parseInt(h, 16);
    if (Number.isNaN(n)) return rgb(0, 0, 0);
    return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
  }

  private toWinAnsiSafe(text: string): string {
    return Array.from(text || '')
      .map((ch) => (ch.charCodeAt(0) <= 0xff ? ch : '?'))
      .join('');
  }

  private dataUrlToBytes(dataUrl: string): Uint8Array {
    const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }
}
