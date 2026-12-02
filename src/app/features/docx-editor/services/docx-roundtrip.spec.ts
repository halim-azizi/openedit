import { TestBed } from '@angular/core/testing';
import type { JSONContent } from '@tiptap/core';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { DEFAULT_DOCX_PAGE_SETTINGS } from '../models/docx.models';
import { DocxExportService } from './docx-export.service';
import { DocxImportService } from './docx-import.service';

const TINY_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('DOCX Import, Fidelity & Export Round-Trip Pipeline', () => {
  let importer: DocxImportService;
  let exporter: DocxExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    importer = TestBed.inject(DocxImportService);
    exporter = TestBed.inject(DocxExportService);
  });

  const sampleDocJson: JSONContent = {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'Quarterly Architecture Review' }],
      },
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Summary with ' },
          { type: 'text', text: 'bold emphasis', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' and ' },
          {
            type: 'text',
            text: 'external link',
            marks: [{ type: 'link', attrs: { href: 'https://example.org/spec' } }],
          },
        ],
      },
      {
        type: 'bulletList',
        content: [
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First milestone' }] }],
          },
          {
            type: 'listItem',
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second milestone' }] }],
          },
        ],
      },
      {
        type: 'table',
        content: [
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Metric' }] }],
              },
              {
                type: 'tableHeader',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Result' }] }],
              },
            ],
          },
          {
            type: 'tableRow',
            content: [
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Privacy' }] }],
              },
              {
                type: 'tableCell',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: '100% Local' }] }],
              },
            ],
          },
        ],
      },
      {
        type: 'image',
        attrs: { src: TINY_PNG_DATA_URL, alt: 'Diagram' },
      },
      { type: 'pageBreak' },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Content after manual page break.' }],
      },
    ],
  };

  it('exports editable DOCX, validates OOXML ZIP structure, and round-trips through importer', async () => {
    const docxBytes = await exporter.exportToDocx(
      sampleDocJson,
      DEFAULT_DOCX_PAGE_SETTINGS,
      'review.docx',
    );

    const zip = await JSZip.loadAsync(docxBytes);
    expect(zip.file('[Content_Types].xml')).not.toBeNull();
    expect(zip.file('word/document.xml')).not.toBeNull();
    const mediaFiles = Object.keys(zip.files).filter((f) => f.startsWith('word/media/'));
    expect(mediaFiles.length).toBeGreaterThan(0);

    // Reimport the exported DOCX
    const reimported = await importer.importDocx(
      docxBytes.buffer.slice(
        docxBytes.byteOffset,
        docxBytes.byteOffset + docxBytes.byteLength,
      ) as ArrayBuffer,
      'review.docx',
    );
    expect(reimported.html).toContain('Quarterly Architecture Review');
    expect(reimported.html).toContain('bold emphasis');
    expect(reimported.html).toContain('100% Local');
    expect(reimported.html).toContain('Content after manual page break.');
    expect(reimported.html).toContain('data:image/png');
  });

  it('detects unsupported OOXML structures accurately in the DOCX fidelity report', async () => {
    const zip = new JSZip();
    zip.file('[Content_Types].xml', '<Types/>');
    zip.file(
      'word/document.xml',
      '<w:document><w:body><w:p><w:ins><w:r><w:t>Track</w:t></w:r></w:ins></w:p><m:oMath/></w:body></w:document>',
    );
    zip.file('word/comments.xml', '<w:comments/>');
    zip.file('word/footnotes.xml', '<w:footnotes/>');
    zip.file('word/charts/chart1.xml', '<c:chartSpace/>');

    const report = importer.analyzeFidelity(
      zip,
      await zip.file('word/document.xml')!.async('string'),
      null,
      null,
      'complex.docx',
    );

    expect(report.hasCriticalLoss).toBe(true);
    const ids = report.items.map((i) => i.id);
    expect(ids).toContain('docx-tracked-changes');
    expect(ids).toContain('docx-comments');
    expect(ids).toContain('docx-notes');
    expect(ids).toContain('docx-charts');
    expect(ids).toContain('docx-equations');
  });

  it('exports valid multi-page PDF, sanitized HTML, and Markdown with image extraction', async () => {
    const pdfBytes = await exporter.exportToPdf(
      sampleDocJson,
      DEFAULT_DOCX_PAGE_SETTINGS,
      'review.docx',
    );
    const pdfDoc = await PDFDocument.load(pdfBytes);
    expect(pdfDoc.getPageCount()).toBe(2); // manual page break creates page 2

    const htmlBytes = exporter.exportToHtml(
      '<h1>Safe</h1><script>alert(1)</script><p>Body</p>',
      DEFAULT_DOCX_PAGE_SETTINGS,
      'review.docx',
    );
    const htmlStr = new TextDecoder().decode(htmlBytes);
    expect(htmlStr).toContain('<h1>Safe</h1>');
    expect(htmlStr).not.toContain('<script>');

    const md = exporter.exportToMarkdown(sampleDocJson);
    expect(md.markdown).toContain('# Quarterly Architecture Review');
    expect(md.markdown).toContain('**bold emphasis**');
    expect(md.markdown).toContain('| Metric | Result |');
    expect(md.images.length).toBe(1);
    expect(md.warnings.length).toBeGreaterThan(0);
  });
});
