import { Injectable } from '@angular/core';
import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
} from 'pdf-lib';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  PDFDocumentLoadingTask,
  PDFDocumentProxy,
  PDFPageProxy,
  RenderTask,
} from 'pdfjs-dist';
import { resolveAppAssetUrl } from '../../../core/configuration/app-config';
import { DocumentCapabilities, DocumentMetadata } from '../../../core/models/document.models';
import {
  NormalizedRect,
  PdfDetectedTextLine,
  PdfFontChoice,
  PdfFormFieldModel,
  PdfPageModel,
  PdfSearchMatch,
} from '../models/pdf.models';
import {
  getEffectiveRotation,
  normalizeRotation,
  pdfRectToNormalizedVisual,
} from '../utilities/pdf-coords';

export interface LoadedPdfSource {
  sourceDocId: string;
  bytes: Uint8Array;
  loadingTask: PDFDocumentLoadingTask;
  proxy: PDFDocumentProxy;
  pages: PdfPageModel[];
  formFields: PdfFormFieldModel[];
  metadata: DocumentMetadata;
  capabilities: DocumentCapabilities;
}

export interface RenderedTextSpan {
  str: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
  fontSizePx: number;
}

@Injectable({ providedIn: 'root' })
export class PdfDocumentService {
  private workerConfigured = false;
  private readonly sources = new Map<string, LoadedPdfSource>();

  private configureWorker(): void {
    if (this.workerConfigured) return;
    pdfjsLib.GlobalWorkerOptions.workerSrc = resolveAppAssetUrl('assets/pdfjs/pdf.worker.min.mjs');
    this.workerConfigured = true;
  }

  getSource(sourceDocId: string): LoadedPdfSource | undefined {
    return this.sources.get(sourceDocId);
  }

  getSourceBytes(sourceDocId: string): Uint8Array | undefined {
    return this.sources.get(sourceDocId)?.bytes;
  }

  async disposeSource(sourceDocId: string): Promise<void> {
    const src = this.sources.get(sourceDocId);
    if (src) {
      this.sources.delete(sourceDocId);
      try {
        await src.loadingTask.destroy();
      } catch {
        // ignore cleanup errors
      }
    }
  }

  async disposeAll(): Promise<void> {
    const ids = Array.from(this.sources.keys());
    for (const id of ids) {
      await this.disposeSource(id);
    }
  }

  async createBlankPdfBytes(): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.setTitle('Untitled PDF');
    pdf.setCreator('OpenEdit');
    pdf.addPage([612, 792]);
    return pdf.save();
  }

  async loadPdf(
    inputBytes: ArrayBuffer | Uint8Array,
    fileName: string,
    options?: {
      sourceDocId?: string;
      passwordProvider?: (isRetry: boolean) => Promise<string | null>;
    },
  ): Promise<LoadedPdfSource> {
    this.configureWorker();
    const originalCopy =
      inputBytes instanceof Uint8Array ? inputBytes.slice() : new Uint8Array(inputBytes.slice(0));
    const sourceDocId =
      options?.sourceDocId ?? `pdfsrc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // Pass a separate copy to PDF.js because the worker may transfer/detach its ArrayBuffer
    const loadingTask = pdfjsLib.getDocument({
      data: originalCopy.slice(),
      cMapUrl: resolveAppAssetUrl('assets/pdfjs/cmaps/'),
      cMapPacked: true,
      standardFontDataUrl: resolveAppAssetUrl('assets/pdfjs/standard_fonts/'),
      wasmUrl: resolveAppAssetUrl('assets/pdfjs/wasm/'),
    });

    if (options?.passwordProvider) {
      loadingTask.onPassword = (updatePassword: (pw: string) => void, reason: number) => {
        const isRetry = reason === pdfjsLib.PasswordResponses.INCORRECT_PASSWORD;
        void options.passwordProvider!(isRetry).then((pw) => {
          if (pw !== null) {
            updatePassword(pw);
          } else {
            void loadingTask.destroy();
          }
        });
      };
    }

    const proxy = await loadingTask.promise;
    const warnings: string[] = [];

    // Inspect metadata via PDF.js
    const metaResult = await proxy.getMetadata().catch(() => null);
    const info = (metaResult?.info ?? {}) as Record<string, unknown>;
    const hasXfa = Boolean(info['IsXFAPresent']);
    const isEncrypted = Boolean(info['IsEncrypted']);

    if (hasXfa) {
      warnings.push(
        'This PDF contains XFA form data. XFA forms and embedded PDF scripts are not supported; standard annotations and page operations remain available.',
      );
    }

    // Build page models
    const pages: PdfPageModel[] = [];
    for (let i = 1; i <= proxy.numPages; i++) {
      const page = await proxy.getPage(i);
      const unrotated = page.getViewport({ scale: 1, rotation: 0 });
      pages.push({
        id: `${sourceDocId}_p_${i - 1}`,
        sourceDocId,
        sourcePageIndex: i - 1,
        widthPt: unrotated.width,
        heightPt: unrotated.height,
        originalRotation: normalizeRotation(page.rotate || 0),
        addedRotation: 0,
      });
    }

    // Inspect with pdf-lib for AcroForms & native export capability
    let canExportNative = true;
    const formFields: PdfFormFieldModel[] = [];
    try {
      const libDoc = await PDFDocument.load(originalCopy, { ignoreEncryption: false });
      const form = libDoc.getForm();
      const fields = form.getFields();

      // Map field names -> metadata & current values from pdf-lib
      const fieldInfoMap = new Map<
        string,
        {
          kind: PdfFormFieldModel['kind'];
          value: string | boolean;
          options?: string[];
          readOnly: boolean;
        }
      >();

      for (const field of fields) {
        const name = field.getName();
        const readOnly = field.isReadOnly();
        if (field instanceof PDFTextField) {
          fieldInfoMap.set(name, {
            kind: field.isMultiline() ? 'multiline' : 'text',
            value: field.getText() ?? '',
            readOnly,
          });
        } else if (field instanceof PDFCheckBox) {
          fieldInfoMap.set(name, {
            kind: 'checkbox',
            value: field.isChecked(),
            readOnly,
          });
        } else if (field instanceof PDFDropdown) {
          const sel = field.getSelected();
          fieldInfoMap.set(name, {
            kind: 'dropdown',
            value: sel[0] ?? '',
            options: field.getOptions(),
            readOnly,
          });
        } else if (field instanceof PDFOptionList) {
          const sel = field.getSelected();
          fieldInfoMap.set(name, {
            kind: 'listbox',
            value: sel[0] ?? '',
            options: field.getOptions(),
            readOnly,
          });
        } else if (field instanceof PDFRadioGroup) {
          fieldInfoMap.set(name, {
            kind: 'radio',
            value: field.getSelected() ?? '',
            options: field.getOptions(),
            readOnly,
          });
        }
      }

      // Match widget rectangles from PDF.js page annotations
      if (fieldInfoMap.size > 0) {
        const seenNames = new Set<string>();
        for (let idx = 0; idx < pages.length; idx++) {
          const pageModel = pages[idx];
          const pdfPage = await proxy.getPage(idx + 1);
          const annots = await pdfPage.getAnnotations({ intent: 'display' });
          for (const annot of annots) {
            if (annot.subtype !== 'Widget' || !annot.fieldName || !Array.isArray(annot.rect)) {
              continue;
            }
            const meta = fieldInfoMap.get(annot.fieldName);
            if (!meta) continue;
            // Avoid duplicate overlays for non-radio multi-widget fields
            if (meta.kind !== 'radio' && seenNames.has(annot.fieldName)) continue;
            seenNames.add(annot.fieldName);

            const rect = pdfRectToNormalizedVisual(
              annot.rect as [number, number, number, number],
              pageModel,
            );
            formFields.push({
              id: `ff_${idx}_${annot.fieldName}_${formFields.length}`,
              name: annot.fieldName,
              pageId: pageModel.id,
              kind: meta.kind,
              rect,
              value: meta.value,
              defaultValue: meta.value,
              options: meta.options,
              readOnly: meta.readOnly,
            });
          }
        }
      }
    } catch {
      canExportNative = false;
      warnings.push(
        'This PDF is encrypted or uses restrictions that prevent direct vector re-export via pdf-lib. You can still view it and export via Secure Redaction / rasterized reconstruction.',
      );
    }

    const metadata: DocumentMetadata = {
      title: typeof info['Title'] === 'string' && info['Title'] ? info['Title'] : fileName,
      author: typeof info['Author'] === 'string' ? info['Author'] : undefined,
      subject: typeof info['Subject'] === 'string' ? info['Subject'] : undefined,
      creator: typeof info['Creator'] === 'string' ? info['Creator'] : undefined,
      producer: typeof info['Producer'] === 'string' ? info['Producer'] : undefined,
      pageCount: pages.length,
      fileSize: originalCopy.byteLength,
    };

    const capabilities: DocumentCapabilities = {
      canEditText: true,
      canAnnotate: true,
      canFillForms: canExportNative && !hasXfa,
      canRedact: true,
      canExportNative,
      isEncrypted,
      isReadOnly: false,
      warnings,
    };

    const loaded: LoadedPdfSource = {
      sourceDocId,
      bytes: originalCopy,
      loadingTask,
      proxy,
      pages,
      formFields,
      metadata,
      capabilities,
    };
    this.sources.set(sourceDocId, loaded);
    return loaded;
  }

  async renderPageToCanvas(
    pageModel: PdfPageModel,
    canvas: HTMLCanvasElement,
    scale: number,
    dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1,
  ): Promise<{ task: RenderTask | null; widthCss: number; heightCss: number }> {
    const rot = getEffectiveRotation(pageModel);

    // Inserted blank page (no PDF.js source)
    if (pageModel.sourcePageIndex < 0) {
      const isSwapped = rot === 90 || rot === 270;
      const widthCss = Math.round((isSwapped ? pageModel.heightPt : pageModel.widthPt) * scale);
      const heightCss = Math.round((isSwapped ? pageModel.widthPt : pageModel.heightPt) * scale);
      canvas.width = Math.max(1, Math.round(widthCss * dpr));
      canvas.height = Math.max(1, Math.round(heightCss * dpr));
      canvas.style.width = `${widthCss}px`;
      canvas.style.height = `${heightCss}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      return { task: null, widthCss, heightCss };
    }

    const src = this.sources.get(pageModel.sourceDocId);
    if (!src) {
      throw new Error('PDF source document is no longer loaded.');
    }

    const pdfPage: PDFPageProxy = await src.proxy.getPage(pageModel.sourcePageIndex + 1);
    const viewport = pdfPage.getViewport({ scale, rotation: rot });
    const widthCss = Math.max(1, Math.round(viewport.width));
    const heightCss = Math.max(1, Math.round(viewport.height));

    canvas.width = Math.max(1, Math.round(viewport.width * dpr));
    canvas.height = Math.max(1, Math.round(viewport.height * dpr));
    canvas.style.width = `${widthCss}px`;
    canvas.style.height = `${heightCss}px`;

    const transform = dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined;
    const task = pdfPage.render({
      canvas,
      viewport,
      transform,
    });

    return { task, widthCss, heightCss };
  }

  async extractTextSpans(pageModel: PdfPageModel, scale: number): Promise<RenderedTextSpan[]> {
    if (pageModel.sourcePageIndex < 0) return [];
    const src = this.sources.get(pageModel.sourceDocId);
    if (!src) return [];

    const pdfPage = await src.proxy.getPage(pageModel.sourcePageIndex + 1);
    const rot = getEffectiveRotation(pageModel);
    const viewport = pdfPage.getViewport({ scale, rotation: rot });
    const textContent = await pdfPage.getTextContent();
    const spans: RenderedTextSpan[] = [];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const fontHeight = Math.hypot(tx[2], tx[3]) || 12;
      const x = tx[4];
      const y = tx[5] - fontHeight * 0.85;
      const width = Math.max(4, item.width * scale);
      spans.push({
        str: item.str,
        leftPct: (x / viewport.width) * 100,
        topPct: (y / viewport.height) * 100,
        widthPct: (width / viewport.width) * 100,
        heightPct: ((fontHeight * 1.15) / viewport.height) * 100,
        fontSizePx: fontHeight,
      });
    }
    return spans;
  }

  /**
   * Detects and groups PDF text items into directly editable lines with exact PDF user-space
   * coordinates, normalized visual bounding boxes, and inferred typography.
   */
  async extractEditableTextLines(pageModel: PdfPageModel): Promise<PdfDetectedTextLine[]> {
    if (pageModel.sourcePageIndex < 0) return [];
    const src = this.sources.get(pageModel.sourceDocId);
    if (!src) return [];

    const pdfPage = await src.proxy.getPage(pageModel.sourcePageIndex + 1);
    const rot = getEffectiveRotation(pageModel);
    const viewport = pdfPage.getViewport({ scale: 1, rotation: rot });
    const textContent = await pdfPage.getTextContent();
    const styles = (textContent.styles ?? {}) as Record<
      string,
      { fontFamily?: string; ascent?: number; descent?: number }
    >;

    interface RawTextRun {
      str: string;
      visX: number;
      visTop: number;
      visRight: number;
      visBottom: number;
      visBaselineY: number;
      visHeight: number;
      pdfX: number;
      pdfBaselineY: number;
      pdfRight: number;
      pdfFontSize: number;
      fontFamily: PdfFontChoice;
      bold: boolean;
      italic: boolean;
    }

    const runs: RawTextRun[] = [];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str || !item.str.trim()) continue;
      const tx = pdfjsLib.Util.transform(viewport.transform, item.transform);
      const visHeight = Math.hypot(tx[2], tx[3]) || 12;
      const visX = tx[4];
      const visBaselineY = tx[5];
      const visTop = visBaselineY - visHeight * 0.85;
      const visWidth = Math.max(2, item.width);
      const visBottom = visBaselineY + visHeight * 0.25;

      const pdfFontSize =
        Math.hypot(item.transform[0], item.transform[1]) ||
        Math.hypot(item.transform[2], item.transform[3]) ||
        item.height ||
        12;
      const pdfX = item.transform[4];
      const pdfBaselineY = item.transform[5];
      const pdfWidth = Math.max(2, item.width);

      const style = styles[item.fontName];
      const fontDescriptor = `${item.fontName ?? ''} ${style?.fontFamily ?? ''}`.toLowerCase();
      let fontFamily: PdfFontChoice = 'Helvetica';
      if (/mono|courier|consolas|menlo|code/.test(fontDescriptor)) {
        fontFamily = 'Courier';
      } else if (
        /(?<!sans-)serif|times|georgia|garamond|cambria|palatino|baskerville/.test(fontDescriptor)
      ) {
        fontFamily = 'TimesRoman';
      }
      const bold = /bold|black|heavy|semibold|demi|\b[6789]00\b/.test(fontDescriptor);
      const italic = /italic|oblique/.test(fontDescriptor);

      runs.push({
        str: item.str,
        visX,
        visTop,
        visRight: visX + visWidth,
        visBottom,
        visBaselineY,
        visHeight,
        pdfX,
        pdfBaselineY,
        pdfRight: pdfX + pdfWidth,
        pdfFontSize,
        fontFamily,
        bold,
        italic,
      });
    }

    // Sort top-to-bottom visually, then left-to-right
    runs.sort((a, b) => {
      const dy = a.visBaselineY - b.visBaselineY;
      if (Math.abs(dy) > Math.max(3, Math.min(a.visHeight, b.visHeight) * 0.35)) {
        return dy;
      }
      return a.visX - b.visX;
    });

    interface LineBucket {
      runs: RawTextRun[];
      visX: number;
      visTop: number;
      visRight: number;
      visBottom: number;
      visBaselineY: number;
      visHeight: number;
      pdfX: number;
      pdfRight: number;
      pdfBaselineY: number;
      pdfFontSize: number;
      fontFamily: PdfFontChoice;
      bold: boolean;
      italic: boolean;
    }

    const buckets: LineBucket[] = [];

    for (const run of runs) {
      let target: LineBucket | null = null;
      for (let i = buckets.length - 1; i >= 0; i--) {
        const b = buckets[i];
        const sameBaseline =
          Math.abs(run.visBaselineY - b.visBaselineY) <= Math.max(3, b.visHeight * 0.35);
        if (!sameBaseline) {
          if (run.visBaselineY - b.visBaselineY > 24) break;
          continue;
        }
        const gap = run.visX - b.visRight;
        const maxGap = Math.max(run.visHeight * 1.45, 16);
        const sameSize =
          Math.abs(run.pdfFontSize - b.pdfFontSize) <= Math.max(2.2, b.pdfFontSize * 0.25);
        if (gap >= -run.visHeight * 0.5 && gap <= maxGap && sameSize) {
          target = b;
          break;
        }
      }

      if (target) {
        target.runs.push(run);
        target.visX = Math.min(target.visX, run.visX);
        target.visTop = Math.min(target.visTop, run.visTop);
        target.visRight = Math.max(target.visRight, run.visRight);
        target.visBottom = Math.max(target.visBottom, run.visBottom);
        target.pdfX = Math.min(target.pdfX, run.pdfX);
        target.pdfRight = Math.max(target.pdfRight, run.pdfRight);
      } else {
        buckets.push({
          runs: [run],
          visX: run.visX,
          visTop: run.visTop,
          visRight: run.visRight,
          visBottom: run.visBottom,
          visBaselineY: run.visBaselineY,
          visHeight: run.visHeight,
          pdfX: run.pdfX,
          pdfRight: run.pdfRight,
          pdfBaselineY: run.pdfBaselineY,
          pdfFontSize: run.pdfFontSize,
          fontFamily: run.fontFamily,
          bold: run.bold,
          italic: run.italic,
        });
      }
    }

    const lines: PdfDetectedTextLine[] = [];

    for (let idx = 0; idx < buckets.length; idx++) {
      const b = buckets[idx];
      b.runs.sort((a, c) => a.visX - c.visX);

      let joined = '';
      let prevRight = b.runs[0].visX;
      for (let rIdx = 0; rIdx < b.runs.length; rIdx++) {
        const r = b.runs[rIdx];
        if (rIdx > 0) {
          const gap = r.visX - prevRight;
          const needsSpace =
            gap > r.visHeight * 0.16 && !joined.endsWith(' ') && !r.str.startsWith(' ');
          if (needsSpace) joined += ' ';
        }
        joined += r.str;
        prevRight = Math.max(prevRight, r.visRight);
      }

      const trimmed = joined.trim();
      if (!trimmed) continue;

      const padX = 1.5;
      const padY = 1.5;
      const x = Math.max(0, (b.visX - padX) / viewport.width);
      const y = Math.max(0, (b.visTop - padY) / viewport.height);
      const right = Math.min(1, (b.visRight + padX) / viewport.width);
      const bottom = Math.min(1, (b.visBottom + padY) / viewport.height);

      lines.push({
        id: `line_${pageModel.id}_${idx}`,
        pageId: pageModel.id,
        text: trimmed,
        rect: {
          x,
          y,
          w: Math.max(0.015, right - x),
          h: Math.max(0.014, bottom - y),
        },
        pdfBox: {
          x: b.pdfX,
          y: b.pdfBaselineY - b.pdfFontSize * 0.25,
          width: Math.max(4, b.pdfRight - b.pdfX),
          height: b.pdfFontSize * 1.15,
          baselineY: b.pdfBaselineY,
          fontSizePt: b.pdfFontSize,
        },
        fontFamily: b.fontFamily,
        fontSizePt: Math.round(b.pdfFontSize * 10) / 10,
        bold: b.bold,
        italic: b.italic,
      });
    }

    return lines;
  }

  /**
   * Searches text progressively across all pages with cancellation and case/whole-word options.
   */
  async searchDocument(
    pages: PdfPageModel[],
    query: string,
    options: { caseSensitive?: boolean; wholeWord?: boolean; signal?: AbortSignal },
  ): Promise<{ matches: PdfSearchMatch[]; scannedPageCount: number }> {
    const trimmed = query.trim();
    if (!trimmed) return { matches: [], scannedPageCount: 0 };

    const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const pattern = options.wholeWord ? `\\b${escaped}\\b` : escaped;
    const regex = new RegExp(pattern, options.caseSensitive ? 'g' : 'gi');

    const matches: PdfSearchMatch[] = [];
    let scannedPageCount = 0;

    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      if (options.signal?.aborted) {
        throw new DOMException('Search canceled', 'AbortError');
      }
      const pageModel = pages[pageIdx];
      if (pageModel.sourcePageIndex < 0) continue;

      const spans = await this.extractTextSpans(pageModel, 1);
      if (spans.length === 0) {
        scannedPageCount += 1;
        continue;
      }

      for (const span of spans) {
        regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(span.str)) !== null) {
          const totalLen = Math.max(1, span.str.length);
          const startFrac = m.index / totalLen;
          const matchFrac = Math.max(0.05, m[0].length / totalLen);
          const rect: NormalizedRect = {
            x: (span.leftPct + span.widthPct * startFrac) / 100,
            y: span.topPct / 100,
            w: (span.widthPct * matchFrac) / 100,
            h: Math.max(0.014, span.heightPct / 100),
          };
          matches.push({
            id: `match_${pageIdx}_${matches.length}`,
            pageId: pageModel.id,
            pageIndex: pageIdx,
            snippet: span.str,
            rect,
          });
          if (m[0].length === 0) break;
        }
      }
    }

    return { matches, scannedPageCount };
  }
}
