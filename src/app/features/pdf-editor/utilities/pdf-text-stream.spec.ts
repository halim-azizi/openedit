import { stripTextOperatorsFromStream } from './pdf-text-stream';

describe('pdf-text-stream utilities', () => {
  it('strips matching Tj and TJ operators while preserving positioning and neighboring lines', () => {
    const stream = [
      'BT',
      '/F1 12 Tf',
      '1 0 0 1 50 700 Tm',
      '(Senior Software Engineer) Tj',
      '0 -20 Td',
      '[(3 years ) -15 (experience)] TJ',
      '0 -20 Td',
      '(Angular and TypeScript) Tj',
      'ET',
    ].join('\n');

    const result = stripTextOperatorsFromStream(stream, [
      {
        id: 'line_exp',
        pdfBox: {
          x: 50,
          y: 677,
          width: 120,
          height: 14,
          baselineY: 680,
          fontSizePt: 12,
        },
      },
    ]);

    expect(result.modified).toBe(true);
    expect(result.matchedIds.has('line_exp')).toBe(true);
    expect(result.updatedText).toContain('(Senior Software Engineer) Tj');
    expect(result.updatedText).not.toContain('3 years');
    expect(result.updatedText).not.toContain('experience');
    // Positioning operator 0 -20 Td must remain intact so the third line does not shift
    expect(result.updatedText).toContain('0 -20 Td');
    expect(result.updatedText).toContain('(Angular and TypeScript) Tj');
  });

  it('tracks q/Q and cm CTM transformations accurately', () => {
    const stream = [
      'q',
      '1 0 0 1 100 500 cm',
      'BT',
      '/F1 14 Tf',
      '1 0 0 1 20 30 Tm',
      '(Target Line) Tj',
      'ET',
      'Q',
      'BT',
      '1 0 0 1 20 30 Tm',
      '(Unrelated Bottom Line) Tj',
      'ET',
    ].join('\n');

    const result = stripTextOperatorsFromStream(stream, [
      {
        id: 'ctm_hit',
        pdfBox: {
          x: 120,
          y: 526,
          width: 80,
          height: 16,
          baselineY: 530,
          fontSizePt: 14,
        },
      },
    ]);

    expect(result.modified).toBe(true);
    expect(result.updatedText).not.toContain('Target Line');
    expect(result.updatedText).toContain('(Unrelated Bottom Line) Tj');
  });

  it('aborts safely without mutating streams containing inline binary images (BI)', () => {
    const stream = 'BT 1 0 0 1 50 700 Tm (Hello) Tj ET BI /W 1 /H 1 ID x EI';
    const result = stripTextOperatorsFromStream(stream, [
      {
        id: 't1',
        pdfBox: { x: 50, y: 697, width: 40, height: 14, baselineY: 700, fontSizePt: 12 },
      },
    ]);
    expect(result.modified).toBe(false);
    expect(result.updatedText).toBe(stream);
  });
});
