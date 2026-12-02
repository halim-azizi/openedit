import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb, degrees } from 'pdf-lib';
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  WidthType,
  ImageRun,
  ExternalHyperlink,
  PageBreak,
} from 'docx';
import PptxGenJS from 'pptxgenjs';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const samplesDir = path.join(rootDir, 'public', 'assets', 'samples');
const fixturesDir = path.join(rootDir, 'test-fixtures');

fs.mkdirSync(samplesDir, { recursive: true });
fs.mkdirSync(fixturesDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createChartIllustrationPng(width = 240, height = 120) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const i = row + 1 + x * 4;
      let r = 241,
        g = 245,
        b = 249,
        a = 255;
      if (x < 4 || x >= width - 4 || y < 4 || y >= height - 4) {
        r = 203;
        g = 213;
        b = 225;
      } else if (x >= 28 && x <= 68 && y >= 55 && y <= 105) {
        r = 29;
        g = 78;
        b = 216;
      } else if (x >= 96 && x <= 136 && y >= 32 && y <= 105) {
        r = 15;
        g = 118;
        b = 110;
      } else if (x >= 164 && x <= 204 && y >= 18 && y <= 105) {
        r = 217;
        g = 119;
        b = 6;
      }
      raw[i] = r;
      raw[i + 1] = g;
      raw[i + 2] = b;
      raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', zlib.deflateSync(raw)),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

const samplePng = createChartIllustrationPng();

async function generateSamplePdf() {
  const pdf = await PDFDocument.create();
  pdf.setTitle('OpenEdit Sample Report');
  pdf.setAuthor('OpenEdit Project');
  pdf.setSubject('Multi-page sample PDF with AcroForms and searchable text');
  pdf.setCreator('OpenEdit Generator');

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const img = await pdf.embedPng(samplePng);

  // Page 1
  const p1 = pdf.addPage([612, 792]);
  p1.drawText('OpenEdit Sample Document', {
    x: 50,
    y: 730,
    size: 24,
    font: bold,
    color: rgb(0.11, 0.31, 0.85),
  });
  p1.drawText('Privacy-First Local PDF Editing Demonstration', {
    x: 50,
    y: 702,
    size: 13,
    font,
    color: rgb(0.28, 0.33, 0.41),
  });
  p1.drawText(
    'This multi-page sample PDF was generated locally for testing OpenEdit features:',
    { x: 50, y: 660, size: 11, font, color: rgb(0.06, 0.09, 0.16) },
  );
  p1.drawText('- Highlight, underline, strikethrough, and annotate selectable text.', {
    x: 64,
    y: 638,
    size: 11,
    font,
  });
  p1.drawText('- Fill interactive AcroForm fields on Page 2 and preserve them on export.', {
    x: 64,
    y: 620,
    size: 11,
    font,
  });
  p1.drawText('- Test Cover-and-Replace or True Secure Redaction on sensitive text below.', {
    x: 64,
    y: 602,
    size: 11,
    font,
  });
  p1.drawText('Searchable Token: OpenEdit Local Processing Verification 2026', {
    x: 50,
    y: 560,
    size: 12,
    font: bold,
    color: rgb(0.06, 0.46, 0.43),
  });
  p1.drawText('Sample Sensitive Line for Redaction Practice: ACCOUNT-9876-5432-DEMO', {
    x: 50,
    y: 525,
    size: 11,
    font,
    color: rgb(0.72, 0.11, 0.11),
  });
  p1.drawImage(img, { x: 50, y: 360, width: 240, height: 120 });
  p1.drawText('Figure 1: Locally generated illustration', {
    x: 50,
    y: 342,
    size: 10,
    font,
    color: rgb(0.4, 0.45, 0.52),
  });
  p1.drawText('Page 1 of 3', { x: 280, y: 32, size: 10, font, color: rgb(0.4, 0.45, 0.52) });

  // Page 2 with AcroForm fields
  const p2 = pdf.addPage([612, 792]);
  p2.drawText('Interactive AcroForm Sample (Page 2)', {
    x: 50,
    y: 730,
    size: 20,
    font: bold,
    color: rgb(0.11, 0.31, 0.85),
  });
  const form = pdf.getForm();

  p2.drawText('Full Name:', { x: 50, y: 682, size: 11, font: bold });
  const nameField = form.createTextField('full_name');
  nameField.setText('Alex Rivera');
  nameField.addToPage(p2, { x: 160, y: 672, width: 260, height: 24 });

  p2.drawText('Department:', { x: 50, y: 636, size: 11, font: bold });
  const deptDropdown = form.createDropdown('department');
  deptDropdown.addOptions(['Engineering', 'Design', 'Operations', 'Legal']);
  deptDropdown.select('Engineering');
  deptDropdown.addToPage(p2, { x: 160, y: 626, width: 200, height: 24 });

  p2.drawText('Confirm local-only handling:', { x: 50, y: 588, size: 11, font: bold });
  const agreeBox = form.createCheckBox('agree_terms');
  agreeBox.check();
  agreeBox.addToPage(p2, { x: 230, y: 582, width: 18, height: 18 });

  p2.drawText('Review Notes:', { x: 50, y: 540, size: 11, font: bold });
  const notesField = form.createTextField('notes');
  notesField.enableMultiline();
  notesField.setText('Editable multiline form field.');
  notesField.addToPage(p2, { x: 50, y: 455, width: 420, height: 74 });

  p2.drawText('Page 2 of 3', { x: 280, y: 32, size: 10, font, color: rgb(0.4, 0.45, 0.52) });

  // Page 3
  const p3 = pdf.addPage([612, 792]);
  p3.drawText('Appendix & Page Organization (Page 3)', {
    x: 50,
    y: 730,
    size: 20,
    font: bold,
    color: rgb(0.11, 0.31, 0.85),
  });
  p3.drawText(
    'Try reordering this page, rotating it 90 degrees, or extracting it into a standalone PDF.',
    { x: 50, y: 685, size: 11, font },
  );
  p3.drawText('Page 3 of 3', { x: 280, y: 32, size: 10, font, color: rgb(0.4, 0.45, 0.52) });

  const bytes = await pdf.save();
  fs.writeFileSync(path.join(samplesDir, 'sample-report.pdf'), bytes);
}

async function generateSampleDocx() {
  const doc = new Document({
    creator: 'OpenEdit',
    title: 'OpenEdit Sample Word Document',
    description: 'Sample DOCX containing headings, lists, table, image, link, and page break.',
    sections: [
      {
        children: [
          new Paragraph({
            text: 'OpenEdit Sample Word Document',
            heading: HeadingLevel.HEADING_1,
          }),
          new Paragraph({
            children: [
              new TextRun('OpenEdit edits '),
              new TextRun({ text: 'bold', bold: true }),
              new TextRun(', '),
              new TextRun({ text: 'italic', italics: true }),
              new TextRun(', and '),
              new TextRun({ text: 'underlined', underline: {} }),
              new TextRun(' text locally in your browser without uploading files.'),
            ],
          }),
          new Paragraph({
            text: 'Key Capabilities',
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph({
            text: 'Full rich-text editing with undo/redo and find & replace',
            bullet: { level: 0 },
          }),
          new Paragraph({
            text: 'Editable tables, embedded images, and safe hyperlinks',
            bullet: { level: 0 },
          }),
          new Paragraph({
            text: 'Honest OOXML fidelity reporting before export',
            bullet: { level: 0 },
          }),
          new Paragraph({
            children: [
              new TextRun('Reference link: '),
              new ExternalHyperlink({
                link: 'https://example.org/openedit',
                children: [
                  new TextRun({
                    text: 'OpenEdit Documentation Example',
                    style: 'Hyperlink',
                  }),
                ],
              }),
            ],
          }),
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            rows: [
              new TableRow({
                tableHeader: true,
                children: [
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Format', bold: true })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Processing', bold: true })] })] }),
                  new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: 'Status', bold: true })] })] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('PDF')] }),
                  new TableCell({ children: [new Paragraph('Local Browser')] }),
                  new TableCell({ children: [new Paragraph('Supported')] }),
                ],
              }),
              new TableRow({
                children: [
                  new TableCell({ children: [new Paragraph('DOCX / PPTX')] }),
                  new TableCell({ children: [new Paragraph('Local Browser')] }),
                  new TableCell({ children: [new Paragraph('Supported')] }),
                ],
              }),
            ],
          }),
          new Paragraph({
            children: [
              new ImageRun({
                data: samplePng,
                transformation: { width: 220, height: 110 },
                type: 'png',
              }),
            ],
          }),
          new Paragraph({ children: [new PageBreak()] }),
          new Paragraph({
            text: 'Page 2 — Export & Round-Trip Verification',
            heading: HeadingLevel.HEADING_2,
          }),
          new Paragraph(
            'This second page confirms manual page break import and export across DOCX, PDF, HTML, and Markdown formats.',
          ),
        ],
      },
    ],
  });

  const buffer = await Packer.toBuffer(doc);
  fs.writeFileSync(path.join(samplesDir, 'sample-document.docx'), buffer);
}

async function generateSamplePptx() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = 'OpenEdit Sample Presentation';
  pptx.author = 'OpenEdit Project';

  const s1 = pptx.addSlide();
  s1.background = { color: '0F172A' };
  s1.addText('OpenEdit Sample Presentation', {
    x: 0.7,
    y: 1.6,
    w: 8.6,
    h: 1.1,
    fontSize: 34,
    bold: true,
    color: 'FFFFFF',
  });
  s1.addText('Private, Browser-Based Slide Editing & Presentation Mode', {
    x: 0.7,
    y: 2.8,
    w: 8.6,
    h: 0.7,
    fontSize: 18,
    color: '93C5FD',
  });
  s1.addShape('roundRect', {
    x: 0.7,
    y: 3.9,
    w: 2.6,
    h: 0.55,
    fill: { color: '1D4ED8' },
    line: { color: '60A5FA', width: 1 },
  });
  s1.addNotes('Welcome audience and explain that OpenEdit runs 100% locally in the browser.');

  const s2 = pptx.addSlide();
  s2.background = { color: 'F8FAFC' };
  s2.addText('Interactive Canvas Objects', {
    x: 0.6,
    y: 0.4,
    w: 8.8,
    h: 0.7,
    fontSize: 26,
    bold: true,
    color: '0F172A',
  });
  s2.addText(
    'Double-click this text box to edit inline. Drag, resize, or rotate any element on the slide.',
    {
      x: 0.6,
      y: 1.3,
      w: 4.5,
      h: 1.6,
      fontSize: 16,
      color: '334155',
    },
  );
  s2.addShape('rect', {
    x: 0.6,
    y: 3.3,
    w: 2.5,
    h: 1.3,
    rotate: 12,
    fill: { color: '0F766E' },
    line: { color: '0F172A', width: 1.5 },
  });
  s2.addImage({
    data: `data:image/png;base64,${samplePng.toString('base64')}`,
    x: 5.5,
    y: 1.4,
    w: 3.6,
    h: 1.8,
  });
  s2.addNotes('Demonstrate inline text editing, rotation, alignment guides, and image resize.');

  const s3 = pptx.addSlide();
  s3.background = { color: 'EFF6FF' };
  s3.addText('Export Anywhere — Zero Lock-In', {
    x: 0.7,
    y: 0.8,
    w: 8.6,
    h: 0.8,
    fontSize: 28,
    bold: true,
    color: '1E3A8A',
  });
  s3.addText('Export editable .pptx decks or one-slide-per-page .pdf handouts offline.', {
    x: 0.7,
    y: 1.9,
    w: 8.2,
    h: 1.0,
    fontSize: 18,
    color: '1E293B',
  });
  s3.addNotes('Final slide speaker notes verified during PPTX round-trip tests.');

  const out = await pptx.write({ outputType: 'nodebuffer' });
  fs.writeFileSync(path.join(samplesDir, 'sample-deck.pptx'), out);
}

async function generateFixtures() {
  // 1. Redaction security test PDF with sentinels in body, metadata, form, and attachment
  const secPdf = await PDFDocument.create();
  secPdf.setTitle('REDACT_SECRET_META_7732');
  secPdf.setAuthor('REDACT_SECRET_AUTHOR_8821');
  secPdf.setSubject('REDACT_SECRET_SUBJECT_4410');
  const font = await secPdf.embedFont(StandardFonts.Helvetica);
  const page = secPdf.addPage([612, 792]);
  page.drawText('Public Header Line', { x: 50, y: 730, size: 16, font });
  page.drawText('REDACT_SECRET_BODY_9941', { x: 50, y: 660, size: 14, font });
  // Hidden off-white text
  page.drawText('REDACT_SECRET_HIDDEN_6620', {
    x: 50,
    y: 620,
    size: 10,
    font,
    color: rgb(0.99, 0.99, 0.99),
  });
  const form = secPdf.getForm();
  const tf = form.createTextField('secret_field');
  tf.setText('REDACT_SECRET_FORM_5519');
  tf.addToPage(page, { x: 50, y: 540, width: 250, height: 24 });
  await secPdf.attach(
    new TextEncoder().encode('REDACT_SECRET_ATTACH_3308'),
    'secret-attachment.txt',
    { mimeType: 'text/plain', description: 'Sensitive embedded attachment' },
  );
  fs.writeFileSync(path.join(fixturesDir, 'redaction-sentinel.pdf'), await secPdf.save());

  // 2. Rotated PDF pages
  const rotPdf = await PDFDocument.create();
  const rFont = await rotPdf.embedFont(StandardFonts.HelveticaBold);
  [0, 90, 180].forEach((angle, idx) => {
    const p = rotPdf.addPage([612, 792]);
    p.setRotation(degrees(angle));
    p.drawText(`Rotated Page ${idx + 1} (${angle} deg)`, { x: 80, y: 400, size: 22, font: rFont });
  });
  fs.writeFileSync(path.join(fixturesDir, 'rotated-pages.pdf'), await rotPdf.save());

  // 3. Large 100-page PDF
  const largePdf = await PDFDocument.create();
  const lFont = await largePdf.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 100; i++) {
    const p = largePdf.addPage([612, 792]);
    p.drawText(`Large Virtualization Test — Page ${i} of 100`, {
      x: 50,
      y: 720,
      size: 16,
      font: lFont,
    });
    if (i === 75) {
      p.drawText('NEEDLE_ON_PAGE_75_VERIFIED', { x: 50, y: 650, size: 14, font: lFont });
    }
  }
  fs.writeFileSync(path.join(fixturesDir, 'large-100-pages.pdf'), await largePdf.save());

  // 4. Corrupted files
  fs.writeFileSync(path.join(fixturesDir, 'corrupted.pdf'), Buffer.from('NOT A PDF FILE 12345'));
  fs.writeFileSync(path.join(fixturesDir, 'invalid-zip.docx'), Buffer.from('NOT A ZIP ARCHIVE'));

  // 5. Path traversal malicious ZIP fixture
  const badZip = new JSZip();
  badZip.file('[Content_Types].xml', '<Types/>');
  badZip.file('word/document.xml', '<w:document/>');
  badZip.file('../escape.txt', 'malicious');
  fs.writeFileSync(
    path.join(fixturesDir, 'path-traversal.docx'),
    await badZip.generateAsync({ type: 'nodebuffer' }),
  );

  // 6. Complex DOCX fidelity fixture (footnotes, comments, tracked changes)
  const complexDocxBuf = fs.readFileSync(path.join(samplesDir, 'sample-document.docx'));
  const docxZip = await JSZip.loadAsync(complexDocxBuf);
  const docXml = await docxZip.file('word/document.xml').async('string');
  docxZip.file(
    'word/document.xml',
    docXml.replace(
      '</w:body>',
      '<w:p><w:ins w:id="1" w:author="Reviewer"><w:r><w:t>Tracked insertion</w:t></w:r></w:ins></w:p></w:body>',
    ),
  );
  docxZip.file('word/comments.xml', '<w:comments><w:comment w:id="1"><w:p><w:r><w:t>Review comment</w:t></w:r></w:p></w:comment></w:comments>');
  docxZip.file('word/footnotes.xml', '<w:footnotes><w:footnote w:id="1"><w:p><w:r><w:t>Footnote 1</w:t></w:r></w:p></w:footnote></w:footnotes>');
  fs.writeFileSync(
    path.join(fixturesDir, 'complex-fidelity.docx'),
    await docxZip.generateAsync({ type: 'nodebuffer' }),
  );

  // 7. Complex PPTX fidelity fixture (transitions, animations, chart)
  const complexPptxBuf = fs.readFileSync(path.join(samplesDir, 'sample-deck.pptx'));
  const pptxZip = await JSZip.loadAsync(complexPptxBuf);
  const slide1Xml = await pptxZip.file('ppt/slides/slide1.xml').async('string');
  pptxZip.file(
    'ppt/slides/slide1.xml',
    slide1Xml.replace('</p:sld>', '<p:transition/><p:timing/></p:sld>'),
  );
  pptxZip.file('ppt/charts/chart1.xml', '<c:chartSpace/>');
  fs.writeFileSync(
    path.join(fixturesDir, 'complex-fidelity.pptx'),
    await pptxZip.generateAsync({ type: 'nodebuffer' }),
  );
}

await generateSamplePdf();
await generateSampleDocx();
await generateSamplePptx();
await generateFixtures();
console.log('Generated all sample documents in public/assets/samples/ and fixtures in test-fixtures/');
