import { Injectable } from '@angular/core';
import JSZip from 'jszip';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  degrees,
  rgb,
} from 'pdf-lib';
import {
  PdfAnnotation,
  PdfFontChoice,
  PdfInlineTextEditAnnotation,
  PdfPageModel,
  PdfRedactAnnotation,
} from '../models/pdf.models';
import {
  getEffectiveRotation,
  getVisualPageSizePt,
  hexToPdfRgb,
  normalizedVisualPointToPdfPt,
  normalizedVisualRectToPdfBox,
} from '../utilities/pdf-coords';
import { stripTextInBoxesFromPage } from '../utilities/pdf-text-stream';

export interface PdfNormalExportInput {
  pages: PdfPageModel[];
  sourceBytesByDocId: Map<string, Uint8Array>;
  annotations: PdfAnnotation[];
  formValues: Record<string, string | boolean>;
  flattenForms?: boolean;
  title?: string;
}

export interface PdfRedactionExportInput {
  pages: PdfPageModel[];
  annotations: PdfAnnotation[];
  dpi: number;
  renderPageToDataUrl: (
    page: PdfPageModel,
    redactionsOnPage: PdfRedactAnnotation[],
    nonRedactionAnnotations: PdfAnnotation[],
    dpi: number,
  ) => Promise<{ pngBytes: Uint8Array; widthPt: number; heightPt: number }>;
  onProgress?: (percent: number, message: string) => void;
}

@Injectable({ providedIn: 'root' })
export class PdfExportService {
  /**
   * Exports edited PDF preserving vector content, page order, page rotations,
   * form values (with optional flattening), annotations, images, signatures, stamps, and cover-and-replace.
   */
  async exportNormalPdf(input: PdfNormalExportInput): Promise<Uint8Array> {
    const outDoc = await PDFDocument.create();
    if (input.title) {
      outDoc.setTitle(input.title);
    }
    outDoc.setProducer('OpenEdit (Local Browser PDF Editor)');

    const loadedSources = new Map<string, PDFDocument>();
    for (const [docId, bytes] of input.sourceBytesByDocId.entries()) {
      loadedSources.set(docId, await PDFDocument.load(bytes));
    }

    // Check if we can mutate a single unmodified-order source directly to keep AcroForms intact
    const canPreserveFormFields =
      loadedSources.size === 1 &&
      input.pages.every((p) => p.sourcePageIndex >= 0) &&
      Object.keys(input.formValues).length > 0;

    let targetDoc = outDoc;
    const pageMap = new Map<string, PDFPage>();

    if (canPreserveFormFields) {
      const onlyBytes = Array.from(input.sourceBytesByDocId.values())[0];
      targetDoc = await PDFDocument.load(onlyBytes);
      // Apply form field edits first before reordering/removing pages
      this.applyFormValues(targetDoc, input.formValues, Boolean(input.flattenForms));

      // Reorder/delete/duplicate pages safely if order changed from [0,1,2...]
      const isOriginalOrder =
        input.pages.length === targetDoc.getPageCount() &&
        input.pages.every((p, idx) => p.sourcePageIndex === idx);

      if (isOriginalOrder) {
        const allPages = targetDoc.getPages();
        input.pages.forEach((p, idx) => {
          const pdfPage = allPages[idx];
          pdfPage.setRotation(degrees(getEffectiveRotation(p)));
          pageMap.set(p.id, pdfPage);
        });
      } else {
        // Reassemble with updated form values flattened or copied
        const formBytes = await targetDoc.save();
        const formUpdatedSource = await PDFDocument.load(formBytes);
        targetDoc = outDoc;
        for (const pageModel of input.pages) {
          const [copied] = await targetDoc.copyPages(formUpdatedSource, [
            pageModel.sourcePageIndex,
          ]);
          copied.setRotation(degrees(getEffectiveRotation(pageModel)));
          const added = targetDoc.addPage(copied);
          pageMap.set(pageModel.id, added);
        }
      }
    } else {
      for (const pageModel of input.pages) {
        if (pageModel.sourcePageIndex < 0) {
          const blank = targetDoc.addPage([pageModel.widthPt, pageModel.heightPt]);
          blank.setRotation(degrees(getEffectiveRotation(pageModel)));
          pageMap.set(pageModel.id, blank);
        } else {
          const srcDoc = loadedSources.get(pageModel.sourceDocId);
          if (!srcDoc) continue;
          const [copied] = await targetDoc.copyPages(srcDoc, [pageModel.sourcePageIndex]);
          copied.setRotation(degrees(getEffectiveRotation(pageModel)));
          const added = targetDoc.addPage(copied);
          pageMap.set(pageModel.id, added);
        }
      }
    }

    // Embed standard fonts once
    const fonts = {
      Helvetica: await targetDoc.embedFont(StandardFonts.Helvetica),
      HelveticaBold: await targetDoc.embedFont(StandardFonts.HelveticaBold),
      HelveticaOblique: await targetDoc.embedFont(StandardFonts.HelveticaOblique),
      TimesRoman: await targetDoc.embedFont(StandardFonts.TimesRoman),
      TimesRomanBold: await targetDoc.embedFont(StandardFonts.TimesRomanBold),
      TimesRomanItalic: await targetDoc.embedFont(StandardFonts.TimesRomanItalic),
      Courier: await targetDoc.embedFont(StandardFonts.Courier),
      CourierBold: await targetDoc.embedFont(StandardFonts.CourierBold),
      CourierOblique: await targetDoc.embedFont(StandardFonts.CourierOblique),
    };

    const pickFont = (choice: PdfFontChoice, bold = false, italic = false) => {
      if (choice === 'TimesRoman') {
        if (bold) return fonts.TimesRomanBold;
        if (italic) return fonts.TimesRomanItalic;
        return fonts.TimesRoman;
      }
      if (choice === 'Courier') {
        if (bold) return fonts.CourierBold;
        if (italic) return fonts.CourierOblique;
        return fonts.Courier;
      }
      if (bold) return fonts.HelveticaBold;
      if (italic) return fonts.HelveticaOblique;
      return fonts.Helvetica;
    };

    // Draw annotations in z-index order per page (skip pending redaction marks in normal export)
    const sortedAnnots = [...input.annotations]
      .filter((a) => a.kind !== 'redact')
      .sort((a, b) => a.zIndex - b.zIndex);

    for (const pageModel of input.pages) {
      const pdfPage = pageMap.get(pageModel.id);
      if (!pdfPage) continue;
      const pageAnnots = sortedAnnots.filter((a) => a.pageId === pageModel.id);

      // Strip original PDF text-drawing operators for any inline text edits on this page
      const inlineEdits = pageAnnots.filter(
        (a): a is PdfInlineTextEditAnnotation => a.kind === 'inline-edit',
      );
      const strippedInlineIds =
        inlineEdits.length > 0
          ? stripTextInBoxesFromPage(
              pdfPage,
              inlineEdits.map((e) => ({ id: e.id, pdfBox: e.pdfBox })),
            )
          : new Set<string>();

      for (const annot of pageAnnots) {
        const box = normalizedVisualRectToPdfBox(annot.rect, pageModel);
        const pageRot = getEffectiveRotation(pageModel);

        switch (annot.kind) {
          case 'inline-edit': {
            const fg = hexToPdfRgb(annot.textColor);
            const font = pickFont(annot.fontFamily, annot.bold, annot.italic);
            // If original stream operators were not directly stripped (e.g. inside a Form XObject),
            // paint the auto-sampled page background seamlessly behind the replacement text.
            if (!strippedInlineIds.has(annot.id)) {
              const bg = hexToPdfRgb(annot.backgroundColor);
              const origBox = normalizedVisualRectToPdfBox(annot.originalRect, pageModel);
              pdfPage.drawRectangle({
                x: origBox.x,
                y: origBox.y,
                width: origBox.width,
                height: origBox.height,
                color: bg,
                opacity: 1,
              });
            }
            if (annot.text.length > 0) {
              pdfPage.drawText(this.toWinAnsiSafe(annot.text), {
                x: annot.pdfBox.x,
                y: annot.pdfBox.baselineY,
                size: annot.fontSize,
                font,
                color: fg,
              });
            }
            break;
          }
          case 'highlight': {
            const color = hexToPdfRgb(annot.color);
            for (const r of annot.rects) {
              const rBox = normalizedVisualRectToPdfBox(r, pageModel);
              pdfPage.drawRectangle({
                x: rBox.x,
                y: rBox.y,
                width: rBox.width,
                height: rBox.height,
                color,
                opacity: annot.opacity ?? 0.35,
              });
            }
            break;
          }
          case 'underline': {
            const color = hexToPdfRgb(annot.color);
            for (const r of annot.rects) {
              const rBox = normalizedVisualRectToPdfBox(r, pageModel);
              pdfPage.drawLine({
                start: { x: rBox.x, y: rBox.y + 1.5 },
                end: { x: rBox.x + rBox.width, y: rBox.y + 1.5 },
                thickness: 1.5,
                color,
                opacity: annot.opacity,
              });
            }
            break;
          }
          case 'strike': {
            const color = hexToPdfRgb(annot.color);
            for (const r of annot.rects) {
              const rBox = normalizedVisualRectToPdfBox(r, pageModel);
              const midY = rBox.y + rBox.height / 2;
              pdfPage.drawLine({
                start: { x: rBox.x, y: midY },
                end: { x: rBox.x + rBox.width, y: midY },
                thickness: 1.5,
                color,
                opacity: annot.opacity,
              });
            }
            break;
          }
          case 'text': {
            const font = pickFont(annot.fontFamily, annot.bold, annot.italic);
            const color = hexToPdfRgb(annot.color);
            const lines = annot.text.split(/\r?\n/);
            const lineHeight = annot.fontSize * 1.25;
            lines.forEach((line, lineIdx) => {
              const safeLine = this.toWinAnsiSafe(line);
              pdfPage.drawText(safeLine, {
                x: box.x + 2,
                y: Math.max(4, box.y + box.height - annot.fontSize - lineIdx * lineHeight),
                size: annot.fontSize,
                font,
                color,
                opacity: annot.opacity,
                rotate: degrees(pageRot),
              });
            });
            break;
          }
          case 'cover-replace': {
            const bg = hexToPdfRgb(annot.backgroundColor);
            const fg = hexToPdfRgb(annot.textColor);
            const font = pickFont(annot.fontFamily, false, false);
            pdfPage.drawRectangle({
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
              color: bg,
              opacity: 1,
            });
            const lines = annot.replacementText.split(/\r?\n/);
            const lineHeight = annot.fontSize * 1.2;
            lines.forEach((line, lineIdx) => {
              pdfPage.drawText(this.toWinAnsiSafe(line), {
                x: box.x + 2,
                y: Math.max(4, box.y + box.height - annot.fontSize - lineIdx * lineHeight),
                size: annot.fontSize,
                font,
                color: fg,
                rotate: degrees(pageRot),
              });
            });
            break;
          }
          case 'rect': {
            pdfPage.drawRectangle({
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
              borderColor: hexToPdfRgb(annot.strokeColor),
              borderWidth: annot.strokeWidth,
              color:
                annot.fillColor && annot.fillColor !== 'transparent'
                  ? hexToPdfRgb(annot.fillColor)
                  : undefined,
              opacity: annot.opacity,
              borderOpacity: annot.opacity,
            });
            break;
          }
          case 'ellipse': {
            pdfPage.drawEllipse({
              x: box.x + box.width / 2,
              y: box.y + box.height / 2,
              xScale: box.width / 2,
              yScale: box.height / 2,
              borderColor: hexToPdfRgb(annot.strokeColor),
              borderWidth: annot.strokeWidth,
              color:
                annot.fillColor && annot.fillColor !== 'transparent'
                  ? hexToPdfRgb(annot.fillColor)
                  : undefined,
              opacity: annot.opacity,
              borderOpacity: annot.opacity,
            });
            break;
          }
          case 'line':
          case 'arrow': {
            const start = normalizedVisualPointToPdfPt(
              { x: annot.x1 ?? annot.rect.x, y: annot.y1 ?? annot.rect.y },
              pageModel,
            );
            const end = normalizedVisualPointToPdfPt(
              {
                x: annot.x2 ?? annot.rect.x + annot.rect.w,
                y: annot.y2 ?? annot.rect.y + annot.rect.h,
              },
              pageModel,
            );
            const color = hexToPdfRgb(annot.strokeColor);
            pdfPage.drawLine({
              start,
              end,
              thickness: annot.strokeWidth,
              color,
              opacity: annot.opacity,
            });
            if (annot.kind === 'arrow') {
              const angle = Math.atan2(end.y - start.y, end.x - start.x);
              const headLen = Math.max(8, annot.strokeWidth * 4);
              const left = {
                x: end.x - headLen * Math.cos(angle - Math.PI / 6),
                y: end.y - headLen * Math.sin(angle - Math.PI / 6),
              };
              const right = {
                x: end.x - headLen * Math.cos(angle + Math.PI / 6),
                y: end.y - headLen * Math.sin(angle + Math.PI / 6),
              };
              pdfPage.drawLine({
                start: end,
                end: left,
                thickness: annot.strokeWidth,
                color,
                opacity: annot.opacity,
              });
              pdfPage.drawLine({
                start: end,
                end: right,
                thickness: annot.strokeWidth,
                color,
                opacity: annot.opacity,
              });
            }
            break;
          }
          case 'draw': {
            if (annot.points.length >= 2) {
              const color = hexToPdfRgb(annot.strokeColor);
              for (let i = 1; i < annot.points.length; i++) {
                const start = normalizedVisualPointToPdfPt(annot.points[i - 1], pageModel);
                const end = normalizedVisualPointToPdfPt(annot.points[i], pageModel);
                pdfPage.drawLine({
                  start,
                  end,
                  thickness: annot.strokeWidth,
                  color,
                  opacity: annot.opacity,
                });
              }
            }
            break;
          }
          case 'note': {
            const noteColor = hexToPdfRgb(annot.color || '#fef08a');
            const noteW = Math.max(box.width, 130);
            const noteH = Math.max(box.height, 44);
            pdfPage.drawRectangle({
              x: box.x,
              y: Math.max(8, box.y + box.height - noteH),
              width: noteW,
              height: noteH,
              color: noteColor,
              borderColor: rgb(0.7, 0.53, 0.04),
              borderWidth: 1,
              opacity: 0.94,
            });
            pdfPage.drawText(this.toWinAnsiSafe(`Note: ${annot.content}`).slice(0, 120), {
              x: box.x + 6,
              y: Math.max(14, box.y + box.height - 16),
              size: 9,
              font: fonts.Helvetica,
              color: rgb(0.1, 0.1, 0.1),
              maxWidth: noteW - 12,
            });
            break;
          }
          case 'stamp': {
            const color = hexToPdfRgb(annot.color);
            pdfPage.drawRectangle({
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
              borderColor: color,
              borderWidth: 2.5,
              opacity: 0.1,
              color,
              borderOpacity: 0.9,
            });
            const fontSize = Math.max(10, Math.min(24, box.height * 0.48));
            pdfPage.drawText(this.toWinAnsiSafe(annot.label.toUpperCase()), {
              x: box.x + 10,
              y: box.y + (box.height - fontSize) / 2 + 2,
              size: fontSize,
              font: fonts.HelveticaBold,
              color,
              opacity: 0.92,
            });
            break;
          }
          case 'image':
          case 'signature': {
            const imgBytes = this.dataUrlToUint8Array(annot.dataUrl);
            const embedded =
              annot.mimeType === 'image/jpeg'
                ? await targetDoc.embedJpg(imgBytes)
                : await targetDoc.embedPng(imgBytes);
            pdfPage.drawImage(embedded, {
              x: box.x,
              y: box.y,
              width: box.width,
              height: box.height,
              opacity: annot.opacity,
              rotate: degrees(annot.rotation || 0),
            });
            break;
          }
        }
      }
    }

    return targetDoc.save();
  }

  /**
   * TRUE SECURE IRREVERSIBLE PDF REDACTION
   * Builds a completely new PDF from sanitized pixel renderings (default 200 DPI).
   * Copies ZERO original streams, ZERO text layers, ZERO metadata, ZERO forms,
   * ZERO annotations, ZERO attachments, and ZERO scripts.
   */
  async exportSecureRedactedPdf(input: PdfRedactionExportInput): Promise<Uint8Array> {
    const cleanDoc = await PDFDocument.create();
    // Explicitly blank sensitive metadata
    cleanDoc.setTitle('');
    cleanDoc.setAuthor('');
    cleanDoc.setSubject('');
    cleanDoc.setKeywords([]);
    cleanDoc.setCreator('');
    cleanDoc.setProducer('OpenEdit Secure Redaction');

    const total = input.pages.length;
    for (let i = 0; i < total; i++) {
      const pageModel = input.pages[i];
      input.onProgress?.(
        Math.round(((i + 0.2) / Math.max(1, total)) * 100),
        `Sanitizing page ${i + 1} of ${total} at ${input.dpi} DPI...`,
      );

      const redactionsOnPage = input.annotations.filter(
        (a): a is PdfRedactAnnotation => a.pageId === pageModel.id && a.kind === 'redact',
      );
      const otherAnnots = input.annotations.filter(
        (a) => a.pageId === pageModel.id && a.kind !== 'redact',
      );

      const rendered = await input.renderPageToDataUrl(
        pageModel,
        redactionsOnPage,
        otherAnnots,
        input.dpi,
      );

      const visualSize = getVisualPageSizePt(pageModel);
      const widthPt = rendered.widthPt || visualSize.width;
      const heightPt = rendered.heightPt || visualSize.height;

      const embeddedPng = await cleanDoc.embedPng(rendered.pngBytes);
      const newPage = cleanDoc.addPage([widthPt, heightPt]);
      newPage.drawImage(embeddedPng, {
        x: 0,
        y: 0,
        width: widthPt,
        height: heightPt,
      });
    }

    input.onProgress?.(100, 'Finalizing sanitized PDF...');
    return cleanDoc.save({ useObjectStreams: false });
  }

  /**
   * Extracts a specific subset of 0-based page indices from the edited document.
   */
  async extractPages(input: PdfNormalExportInput, pageIndices: number[]): Promise<Uint8Array> {
    const selectedPages = pageIndices
      .filter((idx) => idx >= 0 && idx < input.pages.length)
      .map((idx) => input.pages[idx]);
    const selectedIds = new Set(selectedPages.map((p) => p.id));
    return this.exportNormalPdf({
      ...input,
      pages: selectedPages,
      annotations: input.annotations.filter((a) => selectedIds.has(a.pageId)),
    });
  }

  /**
   * Splits PDF into multiple files (by ranges, interval, or single pages) and packages as a ZIP.
   */
  async splitToZip(
    input: PdfNormalExportInput,
    groups: Array<{ name: string; pageIndices: number[] }>,
  ): Promise<Uint8Array> {
    const zip = new JSZip();
    for (const group of groups) {
      if (group.pageIndices.length === 0) continue;
      const pdfBytes = await this.extractPages(input, group.pageIndices);
      zip.file(group.name, pdfBytes);
    }
    return zip.generateAsync({ type: 'uint8array' });
  }

  /**
   * Parses user range string such as "1-3, 5, 7-8" into 0-based page indices.
   */
  parsePageRanges(rangeExpr: string, totalPages: number): number[][] {
    const groups: number[][] = [];
    const parts = rangeExpr
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);

    for (const part of parts) {
      const dash = part.match(/^(\d+)\s*-\s*(\d+)$/);
      if (dash) {
        const start = Math.max(1, Number(dash[1]));
        const end = Math.min(totalPages, Number(dash[2]));
        if (start <= end) {
          const list: number[] = [];
          for (let p = start; p <= end; p++) list.push(p - 1);
          groups.push(list);
        }
      } else if (/^\d+$/.test(part)) {
        const num = Number(part);
        if (num >= 1 && num <= totalPages) {
          groups.push([num - 1]);
        }
      }
    }
    return groups;
  }

  private applyFormValues(
    doc: PDFDocument,
    formValues: Record<string, string | boolean>,
    flatten: boolean,
  ): void {
    try {
      const form = doc.getForm();
      for (const [name, val] of Object.entries(formValues)) {
        try {
          const field = form.getField(name);
          if (field instanceof PDFTextField && typeof val === 'string') {
            field.setText(this.toWinAnsiSafe(val));
          } else if (field instanceof PDFCheckBox && typeof val === 'boolean') {
            if (val) field.check();
            else field.uncheck();
          } else if (
            (field instanceof PDFDropdown ||
              field instanceof PDFOptionList ||
              field instanceof PDFRadioGroup) &&
            typeof val === 'string' &&
            val
          ) {
            field.select(val);
          }
        } catch {
          // Skip individual unsupported or missing field gracefully
        }
      }
      if (flatten) {
        form.flatten();
      }
    } catch {
      // Document may have no AcroForm
    }
  }

  private toWinAnsiSafe(text: string): string {
    // Standard pdf-lib WinAnsi fonts throw on unsupported Unicode codepoints; map cleanly
    return Array.from(text || '')
      .map((ch) => (ch.charCodeAt(0) <= 0xff ? ch : '?'))
      .join('');
  }

  private dataUrlToUint8Array(dataUrl: string): Uint8Array {
    const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
}
