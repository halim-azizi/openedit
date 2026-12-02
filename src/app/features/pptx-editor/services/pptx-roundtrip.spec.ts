import { TestBed } from '@angular/core/testing';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { PresentationModel } from '../models/pptx.models';
import {
  alignSlideObjects,
  distributeSlideObjects,
  emuToInches,
  inchesToEmu,
  ooxmlAngleToDegrees,
  snapInches,
} from '../utilities/pptx-units';
import { PptxExportService } from './pptx-export.service';
import { PptxImportService } from './pptx-import.service';

const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('PPTX Units, Import, Fidelity & Export Round-Trip Pipeline', () => {
  let importer: PptxImportService;
  let exporter: PptxExportService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    importer = TestBed.inject(PptxImportService);
    exporter = TestBed.inject(PptxExportService);
  });

  it('converts EMU, angles, snapping, alignment, and distribution accurately', () => {
    expect(emuToInches(914400)).toBe(1);
    expect(inchesToEmu(10)).toBe(9144000);
    expect(ooxmlAngleToDegrees(2700000)).toBe(45);
    expect(snapInches(1.14, 0.25)).toBe(1.25);

    const objs = [
      {
        id: 'a',
        kind: 'rect' as const,
        name: 'A',
        xIn: 1,
        yIn: 1,
        wIn: 1,
        hIn: 1,
        rotation: 0,
        zIndex: 1,
        opacity: 1,
        locked: false,
      },
      {
        id: 'b',
        kind: 'rect' as const,
        name: 'B',
        xIn: 4,
        yIn: 2,
        wIn: 2,
        hIn: 1,
        rotation: 0,
        zIndex: 2,
        opacity: 1,
        locked: false,
      },
      {
        id: 'c',
        kind: 'rect' as const,
        name: 'C',
        xIn: 7,
        yIn: 3,
        wIn: 1,
        hIn: 1,
        rotation: 0,
        zIndex: 3,
        opacity: 1,
        locked: false,
      },
    ];
    const aligned = alignSlideObjects(objs, new Set(['a', 'b']), 'left', 10, 5.625);
    expect(aligned[1].xIn).toBe(1);

    const distributed = distributeSlideObjects(
      [objs[0], { ...objs[1], xIn: 2 }, objs[2]],
      new Set(['a', 'b', 'c']),
      'horizontal',
    );
    expect(distributed[1].xIn).toBe(4);
  });

  it('exports editable PPTX, validates OOXML package, and round-trips slides, rotation, images, and speaker notes', async () => {
    const model: PresentationModel = {
      title: 'Architecture Deck',
      slideWidthIn: 10,
      slideHeightIn: 5.625,
      slides: [
        {
          id: 's1',
          backgroundColor: '#0f172a',
          notes: 'Speaker note on slide one verified.',
          objects: [
            {
              id: 't1',
              kind: 'text',
              name: 'Title',
              xIn: 0.8,
              yIn: 1.2,
              wIn: 8.4,
              hIn: 1.0,
              rotation: 0,
              zIndex: 1,
              opacity: 1,
              locked: false,
              text: 'OpenEdit Round-Trip Slide',
              fontFamily: 'Arial',
              fontSizePt: 32,
              bold: true,
              color: '#ffffff',
              align: 'center',
            },
            {
              id: 'r1',
              kind: 'rect',
              name: 'Rotated Box',
              xIn: 1.0,
              yIn: 3.0,
              wIn: 2.4,
              hIn: 1.2,
              rotation: 15,
              zIndex: 2,
              opacity: 1,
              locked: false,
              fillColor: '#1d4ed8',
              strokeColor: '#ffffff',
              strokeWidthPt: 1.5,
            },
            {
              id: 'img1',
              kind: 'image',
              name: 'Sample Img',
              xIn: 5.5,
              yIn: 2.8,
              wIn: 2.5,
              hIn: 1.5,
              rotation: 0,
              zIndex: 3,
              opacity: 1,
              locked: false,
              dataUrl: TINY_PNG,
              mimeType: 'image/png',
            },
          ],
        },
        {
          id: 's2',
          backgroundColor: '#ffffff',
          notes: 'Second slide note.',
          objects: [
            {
              id: 't2',
              kind: 'text',
              name: 'Slide 2 Heading',
              xIn: 0.6,
              yIn: 0.6,
              wIn: 8,
              hIn: 1,
              rotation: 0,
              zIndex: 1,
              opacity: 1,
              locked: false,
              text: 'Second Slide Content',
              fontSizePt: 24,
              color: '#0f172a',
            },
          ],
        },
      ],
    };

    const pptxBytes = await exporter.exportToPptx(model);
    const zip = await JSZip.loadAsync(pptxBytes);
    expect(zip.file('ppt/presentation.xml')).not.toBeNull();
    expect(zip.file('ppt/slides/slide1.xml')).not.toBeNull();
    expect(zip.file('ppt/slides/slide2.xml')).not.toBeNull();

    // Reimport through our OOXML importer
    const reimported = await importer.importPptx(
      pptxBytes.buffer.slice(
        pptxBytes.byteOffset,
        pptxBytes.byteOffset + pptxBytes.byteLength,
      ) as ArrayBuffer,
      'deck.pptx',
    );

    expect(reimported.presentation.slides.length).toBe(2);
    const s1 = reimported.presentation.slides[0];
    expect(s1.notes).toContain('Speaker note on slide one verified.');
    expect(s1.objects.some((o) => o.text?.includes('OpenEdit Round-Trip Slide'))).toBe(true);
    expect(s1.objects.some((o) => o.kind === 'image')).toBe(true);
    expect(s1.objects.some((o) => Math.abs(o.rotation - 15) < 1)).toBe(true);

    // Export to PDF and verify one slide per PDF page
    const pdfBytes = await exporter.exportToPdf(model);
    const pdfDoc = await PDFDocument.load(pdfBytes);
    expect(pdfDoc.getPageCount()).toBe(2);
  });

  it('detects unsupported animations, transitions, and charts in PPTX fidelity report', async () => {
    const baseBytes = await exporter.exportToPptx({
      title: 'Test',
      slideWidthIn: 10,
      slideHeightIn: 5.625,
      slides: [{ id: 's1', backgroundColor: '#ffffff', objects: [], notes: '' }],
    });
    const zip = await JSZip.loadAsync(baseBytes);
    const slide1 = await zip.file('ppt/slides/slide1.xml')!.async('string');
    zip.file(
      'ppt/slides/slide1.xml',
      slide1.replace('</p:sld>', '<p:transition/><p:timing/></p:sld>'),
    );
    zip.file('ppt/charts/chart1.xml', '<c:chartSpace/>');
    const complexBytes = await zip.generateAsync({ type: 'arraybuffer' });

    const imported = await importer.importPptx(complexBytes, 'complex.pptx');
    expect(imported.fidelityReport.hasCriticalLoss).toBe(true);
    const ids = imported.fidelityReport.items.map((i) => i.id);
    expect(ids).toContain('pptx-animations');
    expect(ids).toContain('pptx-transitions');
    expect(ids).toContain('pptx-charts');
  });
});
