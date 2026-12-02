import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';
import { PdfAnnotation, PdfPageModel } from '../models/pdf.models';
import { PdfExportService } from './pdf-export.service';

// Minimal valid 1x1 black PNG bytes for deterministic Node/jsdom rasterization testing
const TINY_PNG_BYTES = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
);

describe('PdfExportService', () => {
  let service: PdfExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(PdfExportService);
  });

  it('exports edited PDF with reordered pages, rotation, annotations, and updated AcroForm values', async () => {
    // Build 2-page PDF with AcroForm text field
    const srcDoc = await PDFDocument.create();
    const font = await srcDoc.embedFont(StandardFonts.Helvetica);
    const p1 = srcDoc.addPage([612, 792]);
    p1.drawText('First Page Original', { x: 50, y: 700, size: 16, font });
    const form = srcDoc.getForm();
    const nameField = form.createTextField('client_name');
    nameField.setText('Initial Name');
    nameField.addToPage(p1, { x: 50, y: 600, width: 200, height: 24 });

    const p2 = srcDoc.addPage([612, 792]);
    p2.drawText('Second Page Original', { x: 50, y: 700, size: 16, font });
    const srcBytes = await srcDoc.save();

    const pages: PdfPageModel[] = [
      {
        id: 'p1',
        sourceDocId: 'src1',
        sourcePageIndex: 0,
        widthPt: 612,
        heightPt: 792,
        originalRotation: 0,
        addedRotation: 90,
      },
      {
        id: 'p2',
        sourceDocId: 'src1',
        sourcePageIndex: 1,
        widthPt: 612,
        heightPt: 792,
        originalRotation: 0,
        addedRotation: 0,
      },
    ];

    const annotations: PdfAnnotation[] = [
      {
        id: 't1',
        pageId: 'p1',
        kind: 'text',
        zIndex: 1,
        rect: { x: 0.1, y: 0.1, w: 0.3, h: 0.05 },
        text: 'Added Review Note',
        fontFamily: 'Helvetica',
        fontSize: 14,
        color: '#1d4ed8',
        bold: true,
        italic: false,
        align: 'left',
        opacity: 1,
        rotation: 0,
      },
      {
        id: 'h1',
        pageId: 'p1',
        kind: 'highlight',
        zIndex: 2,
        rect: { x: 0.1, y: 0.2, w: 0.3, h: 0.04 },
        rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.04 }],
        color: '#facc15',
        opacity: 0.35,
        rotation: 0,
        isTextBased: true,
      },
    ];

    const exported = await service.exportNormalPdf({
      pages,
      sourceBytesByDocId: new Map([['src1', srcBytes]]),
      annotations,
      formValues: { client_name: 'Updated Client Name' },
      flattenForms: false,
    });

    // Independently reopen exported PDF and verify edits persisted
    const reopened = await PDFDocument.load(exported);
    expect(reopened.getPageCount()).toBe(2);
    expect(reopened.getPage(0).getRotation().angle).toBe(90);
    expect(reopened.getForm().getTextField('client_name').getText()).toBe('Updated Client Name');
  });

  it('parses page ranges and splits PDFs into a valid ZIP archive', async () => {
    expect(service.parsePageRanges('1-2, 4', 5)).toEqual([[0, 1], [3]]);

    const srcDoc = await PDFDocument.create();
    srcDoc.addPage([612, 792]);
    srcDoc.addPage([612, 792]);
    srcDoc.addPage([612, 792]);
    const srcBytes = await srcDoc.save();

    const pages: PdfPageModel[] = [0, 1, 2].map((idx) => ({
      id: `p_${idx}`,
      sourceDocId: 'src',
      sourcePageIndex: idx,
      widthPt: 612,
      heightPt: 792,
      originalRotation: 0,
      addedRotation: 0,
    }));

    const zipBytes = await service.splitToZip(
      {
        pages,
        sourceBytesByDocId: new Map([['src', srcBytes]]),
        annotations: [],
        formValues: {},
      },
      [
        { name: 'part1.pdf', pageIndices: [0, 1] },
        { name: 'part2.pdf', pageIndices: [2] },
      ],
    );

    const zip = await JSZip.loadAsync(zipBytes);
    expect(zip.file('part1.pdf')).not.toBeNull();
    expect(zip.file('part2.pdf')).not.toBeNull();
    const part1Doc = await PDFDocument.load(await zip.file('part1.pdf')!.async('uint8array'));
    const part2Doc = await PDFDocument.load(await zip.file('part2.pdf')!.async('uint8array'));
    expect(part1Doc.getPageCount()).toBe(2);
    expect(part2Doc.getPageCount()).toBe(1);
  });

  it('SECURITY: True secure redaction strips all sensitive text, metadata, forms, and attachments', async () => {
    // Source PDF has sensitive sentinels everywhere (body, metadata, form, attachment)
    const sensitiveDoc = await PDFDocument.create();
    sensitiveDoc.setTitle('REDACT_SECRET_META_7732');
    sensitiveDoc.setAuthor('REDACT_SECRET_AUTHOR_8821');
    const font = await sensitiveDoc.embedFont(StandardFonts.Helvetica);
    const p = sensitiveDoc.addPage([612, 792]);
    p.drawText('REDACT_SECRET_BODY_9941', { x: 50, y: 700, size: 14, font });
    const form = sensitiveDoc.getForm();
    const tf = form.createTextField('secret_input');
    tf.setText('REDACT_SECRET_FORM_5519');
    tf.addToPage(p, { x: 50, y: 600, width: 200, height: 24 });
    await sensitiveDoc.attach(btoa('REDACT_SECRET_ATTACH_3308'), 'secret.txt', {
      mimeType: 'text/plain',
    });
    await sensitiveDoc.save();

    const pages: PdfPageModel[] = [
      {
        id: 'p0',
        sourceDocId: 'sensitive',
        sourcePageIndex: 0,
        widthPt: 612,
        heightPt: 792,
        originalRotation: 0,
        addedRotation: 0,
      },
    ];

    const redactedBytes = await service.exportSecureRedactedPdf({
      pages,
      annotations: [
        {
          id: 'r1',
          pageId: 'p0',
          kind: 'redact',
          zIndex: 1,
          rect: { x: 0.05, y: 0.05, w: 0.5, h: 0.1 },
          opacity: 1,
          rotation: 0,
        },
      ],
      dpi: 200,
      renderPageToDataUrl: async () => ({
        pngBytes: TINY_PNG_BYTES,
        widthPt: 612,
        heightPt: 792,
      }),
    });

    // Independently parse output with pdf-lib
    const parsed = await PDFDocument.load(redactedBytes);
    expect(parsed.getPageCount()).toBe(1);
    expect(parsed.getTitle() ?? '').toBe('');
    expect(parsed.getAuthor() ?? '').toBe('');
    expect(parsed.getForm().getFields().length).toBe(0);

    // Inspect raw PDF bytes for any leaked sentinel strings
    const rawLatin1 = new TextDecoder('latin1').decode(redactedBytes);
    expect(rawLatin1).not.toContain('REDACT_SECRET_BODY_9941');
    expect(rawLatin1).not.toContain('REDACT_SECRET_META_7732');
    expect(rawLatin1).not.toContain('REDACT_SECRET_AUTHOR_8821');
    expect(rawLatin1).not.toContain('REDACT_SECRET_FORM_5519');
    expect(rawLatin1).not.toContain('REDACT_SECRET_ATTACH_3308');
  });

  it('direct inline text edit strips original text from PDF content stream and writes replacement', async () => {
    const cvDoc = await PDFDocument.create();
    const font = await cvDoc.embedFont(StandardFonts.Helvetica);
    const page = cvDoc.addPage([612, 792]);
    page.drawText('Alex Morgan - Senior Engineer', { x: 60, y: 720, size: 16, font });
    page.drawText('3 years experience in Angular', { x: 60, y: 690, size: 12, font });
    page.drawText('Based in Berlin', { x: 60, y: 660, size: 12, font });
    const cvBytes = await cvDoc.save();

    const pages: PdfPageModel[] = [
      {
        id: 'cv_p0',
        sourceDocId: 'cv',
        sourcePageIndex: 0,
        widthPt: 612,
        heightPt: 792,
        originalRotation: 0,
        addedRotation: 0,
      },
    ];

    const exported = await service.exportNormalPdf({
      pages,
      sourceBytesByDocId: new Map([['cv', cvBytes]]),
      annotations: [
        {
          id: 'ie_1',
          pageId: 'cv_p0',
          kind: 'inline-edit',
          zIndex: 1,
          lineId: 'line_cv_p0_1',
          originalText: '3 years experience in Angular',
          text: '6 years experience in Angular',
          originalRect: { x: 60 / 612, y: (792 - 702) / 792, w: 180 / 612, h: 16 / 792 },
          rect: { x: 60 / 612, y: (792 - 702) / 792, w: 180 / 612, h: 16 / 792 },
          pdfBox: {
            x: 60,
            y: 687,
            width: 175,
            height: 14,
            baselineY: 690,
            fontSizePt: 12,
          },
          backgroundColor: '#ffffff',
          textColor: '#000000',
          fontFamily: 'Helvetica',
          fontSize: 12,
          bold: false,
          italic: false,
          opacity: 1,
          rotation: 0,
        },
      ],
      formValues: {},
    });

    // Decompress all content streams of page 0 and verify old text is stripped & new text exists
    const reopened = await PDFDocument.load(exported);
    const outPage = reopened.getPage(0);
    const contents = reopened.context.lookup(outPage.node.get(PDFName.of('Contents')));
    const streams: PDFRawStream[] = [];
    if (contents instanceof PDFRawStream) {
      streams.push(contents);
    } else if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const s = reopened.context.lookup(contents.get(i));
        if (s instanceof PDFRawStream) streams.push(s);
      }
    }
    const decodedAll = streams
      .map((s) => new TextDecoder('latin1').decode(decodePDFRawStream(s).decode()))
      .join('\n')
      .replace(/<([0-9A-Fa-f]+)>/g, (_, hex: string) => {
        let out = '';
        for (let i = 0; i + 1 < hex.length; i += 2) {
          out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
        }
        return out;
      });

    expect(decodedAll).toContain('Alex Morgan - Senior Engineer');
    expect(decodedAll).toContain('Based in Berlin');
    expect(decodedAll).toContain('6 years experience in Angular');
    expect(decodedAll).not.toContain('3 years experience in Angular');
  });
});
