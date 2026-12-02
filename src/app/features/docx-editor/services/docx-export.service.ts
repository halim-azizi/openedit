import { Injectable, inject } from '@angular/core';
import type { JSONContent } from '@tiptap/core';
import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageOrientation,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  convertInchesToTwip,
} from 'docx';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { SanitizationService } from '../../../core/security/sanitization.service';
import { DocxPageSettings, PAGE_SIZE_INCHES } from '../models/docx.models';

export interface MarkdownExportOutput {
  markdown: string;
  images: Array<{ fileName: string; bytes: Uint8Array }>;
  warnings: string[];
}

@Injectable({ providedIn: 'root' })
export class DocxExportService {
  private readonly sanitizer = inject(SanitizationService);

  /**
   * Generates a valid editable OOXML .docx binary package from TipTap JSON AST.
   */
  async exportToDocx(
    docJson: JSONContent,
    pageSettings: DocxPageSettings,
    title: string,
  ): Promise<Uint8Array> {
    const children: Array<Paragraph | Table> = [];
    for (const node of docJson.content ?? []) {
      const built = await this.mapBlockNodeToDocx(node, 0);
      children.push(...built);
    }

    if (children.length === 0) {
      children.push(new Paragraph(''));
    }

    const dim = PAGE_SIZE_INCHES[pageSettings.pageSize];
    const isLandscape = pageSettings.orientation === 'landscape';

    const doc = new Document({
      creator: 'OpenEdit',
      title: title.replace(/\.docx$/i, ''),
      numbering: {
        config: [
          {
            reference: 'openedit-ordered-list',
            levels: [0, 1, 2, 3].map((lvl) => ({
              level: lvl,
              format: 'decimal',
              text: `%${lvl + 1}.`,
              alignment: AlignmentType.START,
              style: {
                paragraph: {
                  indent: {
                    left: convertInchesToTwip(0.5 * (lvl + 1)),
                    hanging: convertInchesToTwip(0.25),
                  },
                },
              },
            })),
          },
        ],
      },
      sections: [
        {
          properties: {
            page: {
              size: {
                width: convertInchesToTwip(isLandscape ? dim.height : dim.width),
                height: convertInchesToTwip(isLandscape ? dim.width : dim.height),
                orientation: isLandscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT,
              },
              margin: {
                top: convertInchesToTwip(pageSettings.marginTopIn),
                bottom: convertInchesToTwip(pageSettings.marginBottomIn),
                left: convertInchesToTwip(pageSettings.marginLeftIn),
                right: convertInchesToTwip(pageSettings.marginRightIn),
              },
            },
          },
          headers: pageSettings.headerText
            ? {
                default: new Header({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.RIGHT,
                      children: [
                        new TextRun({ text: pageSettings.headerText, size: 18, color: '64748B' }),
                      ],
                    }),
                  ],
                }),
              }
            : undefined,
          footers: pageSettings.footerText
            ? {
                default: new Footer({
                  children: [
                    new Paragraph({
                      alignment: AlignmentType.CENTER,
                      children: [
                        new TextRun({ text: pageSettings.footerText, size: 18, color: '64748B' }),
                      ],
                    }),
                  ],
                }),
              }
            : undefined,
          children,
        },
      ],
    });

    const blob = await Packer.toBlob(doc);
    return new Uint8Array(await blob.arrayBuffer());
  }

  private async mapBlockNodeToDocx(
    node: JSONContent,
    listLevel: number,
  ): Promise<Array<Paragraph | Table>> {
    switch (node.type) {
      case 'heading': {
        const level = Number(node.attrs?.['level'] ?? 1);
        const headingMap: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
          1: HeadingLevel.HEADING_1,
          2: HeadingLevel.HEADING_2,
          3: HeadingLevel.HEADING_3,
          4: HeadingLevel.HEADING_4,
          5: HeadingLevel.HEADING_5,
          6: HeadingLevel.HEADING_6,
        };
        return [
          new Paragraph({
            heading: headingMap[level] ?? HeadingLevel.HEADING_1,
            alignment: this.mapAlignment(node.attrs?.['textAlign']),
            indent: this.mapIndent(node.attrs?.['indent']),
            children: await this.mapInlineNodesToDocx(node.content ?? []),
          }),
        ];
      }
      case 'paragraph': {
        return [
          new Paragraph({
            alignment: this.mapAlignment(node.attrs?.['textAlign']),
            indent: this.mapIndent(node.attrs?.['indent']),
            children: await this.mapInlineNodesToDocx(node.content ?? []),
          }),
        ];
      }
      case 'blockquote': {
        const out: Array<Paragraph | Table> = [];
        for (const child of node.content ?? []) {
          const runs = await this.mapInlineNodesToDocx(child.content ?? []);
          out.push(
            new Paragraph({
              indent: { left: convertInchesToTwip(0.5) },
              border: {
                left: { style: BorderStyle.SINGLE, size: 12, color: '94A3B8', space: 8 },
              },
              children: runs,
            }),
          );
        }
        return out;
      }
      case 'bulletList': {
        const out: Array<Paragraph | Table> = [];
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) {
            if (child.type === 'paragraph') {
              out.push(
                new Paragraph({
                  bullet: { level: Math.min(listLevel, 3) },
                  children: await this.mapInlineNodesToDocx(child.content ?? []),
                }),
              );
            } else {
              out.push(...(await this.mapBlockNodeToDocx(child, listLevel + 1)));
            }
          }
        }
        return out;
      }
      case 'orderedList': {
        const out: Array<Paragraph | Table> = [];
        for (const item of node.content ?? []) {
          for (const child of item.content ?? []) {
            if (child.type === 'paragraph') {
              out.push(
                new Paragraph({
                  numbering: {
                    reference: 'openedit-ordered-list',
                    level: Math.min(listLevel, 3),
                  },
                  children: await this.mapInlineNodesToDocx(child.content ?? []),
                }),
              );
            } else {
              out.push(...(await this.mapBlockNodeToDocx(child, listLevel + 1)));
            }
          }
        }
        return out;
      }
      case 'horizontalRule': {
        return [
          new Paragraph({
            border: {
              bottom: { style: BorderStyle.SINGLE, size: 6, color: 'CBD5E1', space: 1 },
            },
            children: [],
          }),
        ];
      }
      case 'pageBreak': {
        return [new Paragraph({ children: [new PageBreak()] })];
      }
      case 'image': {
        const imgRun = await this.buildImageRun(node.attrs);
        if (!imgRun) return [];
        return [
          new Paragraph({
            alignment: this.mapAlignment(node.attrs?.['align']),
            children: [imgRun],
          }),
        ];
      }
      case 'table': {
        const rows: TableRow[] = [];
        for (const rowNode of node.content ?? []) {
          if (rowNode.type !== 'tableRow') continue;
          const cells: TableCell[] = [];
          let isHeaderRow = false;
          for (const cellNode of rowNode.content ?? []) {
            if (cellNode.type === 'tableHeader') isHeaderRow = true;
            const cellChildren: Paragraph[] = [];
            for (const cBlock of cellNode.content ?? []) {
              const mapped = await this.mapBlockNodeToDocx(cBlock, 0);
              for (const m of mapped) {
                if (m instanceof Paragraph) cellChildren.push(m);
              }
            }
            const bgHex = this.cssColorToHex(cellNode.attrs?.['backgroundColor']);
            cells.push(
              new TableCell({
                columnSpan: Number(cellNode.attrs?.['colspan'] || 1),
                rowSpan: Number(cellNode.attrs?.['rowspan'] || 1),
                shading:
                  bgHex || cellNode.type === 'tableHeader'
                    ? {
                        type: ShadingType.CLEAR,
                        color: 'auto',
                        fill: bgHex || 'F1F5F9',
                      }
                    : undefined,
                children: cellChildren.length > 0 ? cellChildren : [new Paragraph('')],
              }),
            );
          }
          if (cells.length > 0) {
            rows.push(new TableRow({ tableHeader: isHeaderRow, children: cells }));
          }
        }
        if (rows.length === 0) return [];
        return [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows,
          }),
        ];
      }
      case 'codeBlock': {
        const text = (node.content ?? []).map((c) => c.text ?? '').join('');
        return [
          new Paragraph({
            shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'F1F5F9' },
            children: [new TextRun({ text, font: 'Courier New', size: 20 })],
          }),
        ];
      }
      default:
        return [];
    }
  }

  private async mapInlineNodesToDocx(
    nodes: JSONContent[],
  ): Promise<Array<TextRun | ExternalHyperlink | ImageRun>> {
    const runs: Array<TextRun | ExternalHyperlink | ImageRun> = [];
    for (const n of nodes) {
      if (n.type === 'hardBreak') {
        runs.push(new TextRun({ break: 1 }));
        continue;
      }
      if (n.type === 'image') {
        const imgRun = await this.buildImageRun(n.attrs);
        if (imgRun) runs.push(imgRun);
        continue;
      }
      if (n.type !== 'text' || !n.text) continue;

      const marks = n.marks ?? [];
      let bold = false;
      let italics = false;
      let underline = false;
      let strike = false;
      let superScript = false;
      let subScript = false;
      let color: string | undefined;
      let font: string | undefined;
      let sizeHalfPt: number | undefined;
      let shadingFill: string | undefined;
      let linkHref: string | null = null;

      for (const mark of marks) {
        if (mark.type === 'bold') bold = true;
        if (mark.type === 'italic') italics = true;
        if (mark.type === 'underline') underline = true;
        if (mark.type === 'strike') strike = true;
        if (mark.type === 'superscript') superScript = true;
        if (mark.type === 'subscript') subScript = true;
        if (mark.type === 'highlight') {
          shadingFill = this.cssColorToHex(mark.attrs?.['color']) || 'FEF08A';
        }
        if (mark.type === 'textStyle') {
          if (mark.attrs?.['color']) color = this.cssColorToHex(mark.attrs['color']);
          if (mark.attrs?.['fontFamily']) font = String(mark.attrs['fontFamily']);
          if (mark.attrs?.['fontSize']) {
            const px = Number.parseFloat(String(mark.attrs['fontSize']));
            if (Number.isFinite(px) && px > 0) {
              // Convert CSS px/pt approximately to half-points (1pt = 2 half-pts)
              const pt = String(mark.attrs['fontSize']).includes('px') ? px * 0.75 : px;
              sizeHalfPt = Math.round(pt * 2);
            }
          }
        }
        if (mark.type === 'link' && typeof mark.attrs?.['href'] === 'string') {
          linkHref = this.sanitizer.sanitizeLinkUrl(mark.attrs['href']);
        }
      }

      const textRun = new TextRun({
        text: n.text,
        bold,
        italics,
        underline: underline || linkHref ? { type: UnderlineType.SINGLE } : undefined,
        strike,
        superScript,
        subScript,
        color: color || (linkHref ? '1D4ED8' : undefined),
        font,
        size: sizeHalfPt,
        shading: shadingFill
          ? { type: ShadingType.CLEAR, color: 'auto', fill: shadingFill }
          : undefined,
      });

      if (linkHref) {
        runs.push(new ExternalHyperlink({ link: linkHref, children: [textRun] }));
      } else {
        runs.push(textRun);
      }
    }
    return runs;
  }

  private async buildImageRun(attrs?: Record<string, unknown>): Promise<ImageRun | null> {
    const src = typeof attrs?.['src'] === 'string' ? attrs['src'] : '';
    if (!src.startsWith('data:image/')) return null;

    try {
      const normalized = await this.normalizeImageDataUrl(src);
      const rawW = attrs?.['width'];
      let width = 360;
      if (typeof rawW === 'string') {
        const parsed = Number.parseInt(rawW, 10);
        if (Number.isFinite(parsed) && parsed > 20) {
          width = rawW.includes('%') ? Math.round((parsed / 100) * 520) : Math.min(540, parsed);
        }
      }
      const height = Math.round(width / Math.max(0.25, normalized.aspectRatio));
      return new ImageRun({
        data: normalized.bytes,
        transformation: { width, height },
        type: normalized.type,
        altText: {
          title: String(attrs?.['title'] || 'Document Image'),
          description: String(attrs?.['alt'] || 'Embedded image'),
          name: 'image',
        },
      });
    } catch {
      return null;
    }
  }

  private async normalizeImageDataUrl(dataUrl: string): Promise<{
    bytes: Uint8Array;
    type: 'png' | 'jpg';
    aspectRatio: number;
  }> {
    const isJpg = dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg');
    const isPng = dataUrl.startsWith('data:image/png');

    if (typeof document !== 'undefined' && typeof Image !== 'undefined' && !isPng && !isJpg) {
      // Convert WebP or GIF to PNG locally via browser canvas
      const converted = await new Promise<{ dataUrl: string; aspect: number }>(
        (resolve, reject) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth || 320;
            canvas.height = img.naturalHeight || 200;
            canvas.getContext('2d')?.drawImage(img, 0, 0);
            resolve({
              dataUrl: canvas.toDataURL('image/png'),
              aspect: canvas.width / Math.max(1, canvas.height),
            });
          };
          img.onerror = () => reject(new Error('Image decode failed'));
          img.src = dataUrl;
        },
      );
      return {
        bytes: this.dataUrlToBytes(converted.dataUrl),
        type: 'png',
        aspectRatio: converted.aspect,
      };
    }

    return {
      bytes: this.dataUrlToBytes(dataUrl),
      type: isJpg ? 'jpg' : 'png',
      aspectRatio: 1.6,
    };
  }

  /**
   * Local DOCX-to-PDF export using pdf-lib with selectable vector text,
   * page size/margins, headings, lists, tables, page breaks, and embedded images.
   */
  async exportToPdf(
    docJson: JSONContent,
    pageSettings: DocxPageSettings,
    title: string,
  ): Promise<Uint8Array> {
    const pdf = await PDFDocument.create();
    pdf.setTitle(title.replace(/\.(docx|pdf)$/i, ''));
    pdf.setProducer('OpenEdit Local DOCX-to-PDF Exporter');

    const regular = await pdf.embedFont(StandardFonts.Helvetica);
    const boldFont = await pdf.embedFont(StandardFonts.HelveticaBold);
    const italicFont = await pdf.embedFont(StandardFonts.HelveticaOblique);

    const dim = PAGE_SIZE_INCHES[pageSettings.pageSize];
    const isLandscape = pageSettings.orientation === 'landscape';
    const pageW = (isLandscape ? dim.height : dim.width) * 72;
    const pageH = (isLandscape ? dim.width : dim.height) * 72;
    const marginL = pageSettings.marginLeftIn * 72;
    const marginR = pageSettings.marginRightIn * 72;
    const marginT = pageSettings.marginTopIn * 72;
    const marginB = pageSettings.marginBottomIn * 72;
    const contentW = Math.max(120, pageW - marginL - marginR);

    let page = pdf.addPage([pageW, pageH]);
    let cursorY = pageH - marginT;
    let pageNum = 1;

    const drawHeaderFooter = () => {
      if (pageSettings.headerText) {
        page.drawText(this.toWinAnsiSafe(pageSettings.headerText), {
          x: marginL,
          y: pageH - Math.max(24, marginT * 0.5),
          size: 9,
          font: regular,
          color: rgb(0.4, 0.45, 0.52),
        });
      }
      const footer = pageSettings.footerText
        ? `${pageSettings.footerText}  ·  Page ${pageNum}`
        : `Page ${pageNum}`;
      page.drawText(this.toWinAnsiSafe(footer), {
        x: pageW / 2 - 30,
        y: Math.max(18, marginB * 0.45),
        size: 9,
        font: regular,
        color: rgb(0.4, 0.45, 0.52),
      });
    };

    const addNewPage = () => {
      drawHeaderFooter();
      page = pdf.addPage([pageW, pageH]);
      pageNum += 1;
      cursorY = pageH - marginT;
    };

    const ensureSpace = (neededPt: number) => {
      if (cursorY - neededPt < marginB) {
        addNewPage();
      }
    };

    const drawWrappedText = (
      text: string,
      opts: {
        size: number;
        bold?: boolean;
        italic?: boolean;
        indentPt?: number;
        prefix?: string;
        gapAfter?: number;
      },
    ) => {
      const font = opts.bold ? boldFont : opts.italic ? italicFont : regular;
      const lineH = opts.size * 1.38;
      const x = marginL + (opts.indentPt ?? 0);
      const maxW = Math.max(60, contentW - (opts.indentPt ?? 0));
      const fullText = this.toWinAnsiSafe((opts.prefix ?? '') + text);
      const words = fullText.split(/\s+/);
      let line = '';

      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, opts.size) > maxW && line) {
          ensureSpace(lineH);
          page.drawText(line, {
            x,
            y: cursorY - opts.size,
            size: opts.size,
            font,
            color: rgb(0.08, 0.1, 0.15),
          });
          cursorY -= lineH;
          line = word;
        } else {
          line = candidate;
        }
      }
      if (line) {
        ensureSpace(lineH);
        page.drawText(line, {
          x,
          y: cursorY - opts.size,
          size: opts.size,
          font,
          color: rgb(0.08, 0.1, 0.15),
        });
        cursorY -= lineH;
      }
      cursorY -= opts.gapAfter ?? 6;
    };

    const collectText = (n: JSONContent): string => {
      if (n.type === 'text') return n.text ?? '';
      return (n.content ?? []).map((c) => collectText(c)).join('');
    };

    const renderBlock = async (node: JSONContent, listDepth = 0) => {
      switch (node.type) {
        case 'heading': {
          const level = Number(node.attrs?.['level'] ?? 1);
          const size = level === 1 ? 20 : level === 2 ? 16 : level === 3 ? 13.5 : 12;
          cursorY -= 4;
          drawWrappedText(collectText(node), { size, bold: true, gapAfter: 8 });
          break;
        }
        case 'paragraph': {
          // Draw inline images inside paragraph if present
          for (const child of node.content ?? []) {
            if (child.type === 'image') {
              await renderBlock(child, listDepth);
            }
          }
          const txt = collectText(node).trim();
          if (txt) {
            const hasBold = (node.content ?? []).some((c) =>
              (c.marks ?? []).some((m) => m.type === 'bold'),
            );
            const indentPt = Number(node.attrs?.['indent'] || 0) * 24;
            drawWrappedText(txt, { size: 11, bold: hasBold && txt.length < 100, indentPt });
          } else {
            cursorY -= 8;
          }
          break;
        }
        case 'bulletList': {
          for (const item of node.content ?? []) {
            for (const c of item.content ?? []) {
              if (c.type === 'paragraph') {
                drawWrappedText(collectText(c), {
                  size: 11,
                  indentPt: 16 + listDepth * 16,
                  prefix: '• ',
                  gapAfter: 4,
                });
              } else {
                await renderBlock(c, listDepth + 1);
              }
            }
          }
          cursorY -= 4;
          break;
        }
        case 'orderedList': {
          let num = 1;
          for (const item of node.content ?? []) {
            for (const c of item.content ?? []) {
              if (c.type === 'paragraph') {
                drawWrappedText(collectText(c), {
                  size: 11,
                  indentPt: 16 + listDepth * 16,
                  prefix: `${num}. `,
                  gapAfter: 4,
                });
                num += 1;
              } else {
                await renderBlock(c, listDepth + 1);
              }
            }
          }
          cursorY -= 4;
          break;
        }
        case 'horizontalRule': {
          ensureSpace(14);
          page.drawLine({
            start: { x: marginL, y: cursorY - 6 },
            end: { x: pageW - marginR, y: cursorY - 6 },
            thickness: 1,
            color: rgb(0.8, 0.84, 0.88),
          });
          cursorY -= 16;
          break;
        }
        case 'pageBreak': {
          addNewPage();
          break;
        }
        case 'image': {
          const src = typeof node.attrs?.['src'] === 'string' ? node.attrs['src'] : '';
          if (src.startsWith('data:image/')) {
            try {
              const norm = await this.normalizeImageDataUrl(src);
              const img =
                norm.type === 'jpg'
                  ? await pdf.embedJpg(norm.bytes)
                  : await pdf.embedPng(norm.bytes);
              const drawW = Math.min(contentW, 280);
              const drawH = drawW / Math.max(0.25, img.width / Math.max(1, img.height));
              ensureSpace(drawH + 12);
              page.drawImage(img, { x: marginL, y: cursorY - drawH, width: drawW, height: drawH });
              cursorY -= drawH + 12;
            } catch {
              // Skip unreadable image gracefully
            }
          }
          break;
        }
        case 'table': {
          const rows = (node.content ?? []).filter((r) => r.type === 'tableRow');
          for (const row of rows) {
            const cells = row.content ?? [];
            const colCount = Math.max(1, cells.length);
            const colW = contentW / colCount;
            const rowH = 24;
            ensureSpace(rowH + 2);
            const isHeader = cells.some((c) => c.type === 'tableHeader');
            cells.forEach((cell, cIdx) => {
              const x = marginL + cIdx * colW;
              page.drawRectangle({
                x,
                y: cursorY - rowH,
                width: colW,
                height: rowH,
                borderColor: rgb(0.58, 0.64, 0.72),
                borderWidth: 0.8,
                color: isHeader ? rgb(0.94, 0.96, 0.98) : undefined,
              });
              const txt = this.toWinAnsiSafe(collectText(cell)).slice(0, Math.floor(colW / 5.5));
              page.drawText(txt, {
                x: x + 5,
                y: cursorY - 16,
                size: 9.5,
                font: isHeader ? boldFont : regular,
                color: rgb(0.08, 0.1, 0.15),
              });
            });
            cursorY -= rowH;
          }
          cursorY -= 10;
          break;
        }
      }
    };

    for (const block of docJson.content ?? []) {
      await renderBlock(block, 0);
    }

    drawHeaderFooter();
    return pdf.save();
  }

  /**
   * Produces a clean, sanitized, self-contained HTML file with zero scripts or external tracking.
   */
  exportToHtml(rawHtml: string, pageSettings: DocxPageSettings, title: string): Uint8Array {
    const cleanBody = this.sanitizer.sanitizeHtml(rawHtml);
    const safeTitle = title.replace(/[<>&"]/g, '');
    const doc = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${safeTitle}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; line-height: 1.6; color: #0f172a; background: #f8fafc; margin: 0; padding: 32px 16px; }
  main { max-width: 816px; margin: 0 auto; background: ${pageSettings.pageBackground}; padding: 48px 56px; box-shadow: 0 2px 12px rgba(0,0,0,0.08); border-radius: 6px; }
  table { border-collapse: collapse; width: 100%; margin: 16px 0; }
  th, td { border: 1px solid #94a3b8; padding: 8px 10px; text-align: left; }
  th { background: #f1f5f9; }
  img { max-width: 100%; height: auto; }
  .oe-page-break { border-top: 2px dashed #94a3b8; margin: 28px 0; page-break-after: always; }
</style>
</head>
<body>
<main>
${cleanBody}
</main>
</body>
</html>`;
    return new TextEncoder().encode(doc);
  }

  /**
   * Converts TipTap JSON AST into Markdown with extracted local image assets & fidelity warnings.
   */
  exportToMarkdown(docJson: JSONContent): MarkdownExportOutput {
    const images: Array<{ fileName: string; bytes: Uint8Array }> = [];
    const warnings = [
      'Markdown cannot preserve custom font families, exact text sizes, colors, page margins, or complex merged table cells.',
    ];
    const lines: string[] = [];

    const serializeInline = (nodes: JSONContent[]): string => {
      let out = '';
      for (const n of nodes) {
        if (n.type === 'hardBreak') {
          out += '  \n';
          continue;
        }
        if (n.type === 'image') {
          const src = typeof n.attrs?.['src'] === 'string' ? n.attrs['src'] : '';
          const alt = String(n.attrs?.['alt'] || 'image');
          if (src.startsWith('data:image/')) {
            const ext = src.includes('jpeg') ? 'jpg' : 'png';
            const imgName = `images/image-${images.length + 1}.${ext}`;
            images.push({ fileName: imgName, bytes: this.dataUrlToBytes(src) });
            out += `![${alt}](${imgName})`;
          }
          continue;
        }
        if (n.type !== 'text' || !n.text) continue;
        let chunk = n.text;
        const marks = n.marks ?? [];
        const hasBold = marks.some((m) => m.type === 'bold');
        const hasItalic = marks.some((m) => m.type === 'italic');
        const hasStrike = marks.some((m) => m.type === 'strike');
        const link = marks.find((m) => m.type === 'link');

        if (hasBold) chunk = `**${chunk}**`;
        if (hasItalic) chunk = `*${chunk}*`;
        if (hasStrike) chunk = `~~${chunk}~~`;
        if (link && typeof link.attrs?.['href'] === 'string') {
          const safe = this.sanitizer.sanitizeLinkUrl(link.attrs['href']);
          if (safe) chunk = `[${chunk}](${safe})`;
        }
        out += chunk;
      }
      return out;
    };

    const walkBlock = (node: JSONContent, indent = '') => {
      switch (node.type) {
        case 'heading': {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.['level'] || 1)));
          lines.push(`${'#'.repeat(level)} ${serializeInline(node.content ?? [])}`, '');
          break;
        }
        case 'paragraph': {
          lines.push(`${indent}${serializeInline(node.content ?? [])}`, '');
          break;
        }
        case 'bulletList': {
          for (const item of node.content ?? []) {
            for (const c of item.content ?? []) {
              if (c.type === 'paragraph') {
                lines.push(`${indent}- ${serializeInline(c.content ?? [])}`);
              } else {
                walkBlock(c, `${indent}  `);
              }
            }
          }
          lines.push('');
          break;
        }
        case 'orderedList': {
          let i = 1;
          for (const item of node.content ?? []) {
            for (const c of item.content ?? []) {
              if (c.type === 'paragraph') {
                lines.push(`${indent}${i}. ${serializeInline(c.content ?? [])}`);
                i += 1;
              } else {
                walkBlock(c, `${indent}   `);
              }
            }
          }
          lines.push('');
          break;
        }
        case 'horizontalRule':
        case 'pageBreak': {
          lines.push('---', '');
          break;
        }
        case 'image': {
          lines.push(serializeInline([node]), '');
          break;
        }
        case 'table': {
          const rows = (node.content ?? []).filter((r) => r.type === 'tableRow');
          rows.forEach((row, rIdx) => {
            const cells = (row.content ?? []).map((c) =>
              (c.content ?? [])
                .map((b) => serializeInline(b.content ?? []))
                .join(' ')
                .replace(/\|/g, '\\|')
                .trim(),
            );
            lines.push(`| ${cells.join(' | ')} |`);
            if (rIdx === 0) {
              lines.push(`| ${cells.map(() => '---').join(' | ')} |`);
            }
          });
          lines.push('');
          break;
        }
      }
    };

    for (const block of docJson.content ?? []) {
      walkBlock(block);
    }

    return {
      markdown:
        lines
          .join('\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim() + '\n',
      images,
      warnings,
    };
  }

  async exportMarkdownZip(docJson: JSONContent, baseName: string): Promise<Uint8Array> {
    const md = this.exportToMarkdown(docJson);
    const zip = new JSZip();
    zip.file(`${baseName}.md`, md.markdown);
    for (const img of md.images) {
      zip.file(img.fileName, img.bytes);
    }
    return zip.generateAsync({ type: 'uint8array' });
  }

  private mapAlignment(align: unknown) {
    switch (align) {
      case 'center':
        return AlignmentType.CENTER;
      case 'right':
        return AlignmentType.RIGHT;
      case 'justify':
        return AlignmentType.JUSTIFIED;
      default:
        return AlignmentType.LEFT;
    }
  }

  private mapIndent(indent: unknown) {
    const lvl = Number(indent || 0);
    if (!Number.isFinite(lvl) || lvl <= 0) return undefined;
    return { left: convertInchesToTwip(lvl * 0.4) };
  }

  private cssColorToHex(raw: unknown): string | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const s = raw.trim();
    if (s.startsWith('#')) {
      const hex = s.slice(1);
      return (
        hex.length === 3
          ? hex
              .split('')
              .map((c) => c + c)
              .join('')
          : hex
      )
        .slice(0, 6)
        .toUpperCase();
    }
    const rgbMatch = s.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
    if (rgbMatch) {
      return [rgbMatch[1], rgbMatch[2], rgbMatch[3]]
        .map((n) =>
          Math.max(0, Math.min(255, Number(n)))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('')
        .toUpperCase();
    }
    return undefined;
  }

  private toWinAnsiSafe(text: string): string {
    return Array.from(text || '')
      .map((ch) => (ch.charCodeAt(0) <= 0xff ? ch : ch === '•' ? '-' : '?'))
      .join('');
  }

  private dataUrlToBytes(dataUrl: string): Uint8Array {
    const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }
}
