import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  PDFArray,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib';

test.describe('Phase 2 — Complete PDF Editor & Secure Redaction', () => {
  test('opens sample PDF, searches, annotates, fills AcroForm, reorders/rotates, undoes/redoes, and exports valid modified PDF', async ({
    page,
  }) => {
    await page.goto('/pdf');
    await page.getByTestId('pdf-open-sample-btn').click();

    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 3');
    await expect(page.getByTestId('pdf-thumb-0')).toBeVisible();

    // Search text
    await page.getByTestId('pdf-search-toggle-btn').click();
    await page.getByTestId('pdf-search-input').fill('Verification 2026');
    await page.getByTestId('pdf-search-run-btn').click();
    await expect(page.getByTestId('pdf-search-count')).toContainText('1 /');

    // Add text annotation on page 1
    await page.getByTestId('tool-text').click();
    const capture0 = page.getByTestId('pdf-page-capture-0');
    const box = await capture0.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + 120, box!.y + 120);
    await expect(page.getByTestId('pdf-prop-text')).toBeVisible();
    await page.getByTestId('pdf-prop-text').fill('Playwright Verified Note');

    // Fill AcroForm text field on Page 2
    const nameField = page.locator('[data-form-field="full_name"]');
    await nameField.scrollIntoViewIfNeeded();
    await nameField.fill('Jordan Taylor');

    // Rotate page 1 CW, then Undo & Redo
    await page.getByTestId('pdf-thumb-0').click();
    await page.getByTestId('pdf-rotate-cw-btn').click();
    await expect(page.getByTestId('pdf-thumb-0')).toContainText('90°');
    await page.getByTestId('pdf-undo-btn').click();
    await expect(page.getByTestId('pdf-thumb-0')).toContainText('0°');
    await page.getByTestId('pdf-redo-btn').click();
    await expect(page.getByTestId('pdf-thumb-0')).toContainText('90°');

    // Export normal PDF and inspect actual downloaded bytes!
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pdf-export-btn').click(),
    ]);

    const filePath = await download.path();
    expect(filePath).not.toBeNull();
    const downloadedBytes = fs.readFileSync(filePath!);
    const parsed = await PDFDocument.load(downloadedBytes);
    expect(parsed.getPageCount()).toBe(3);
    expect(parsed.getPage(0).getRotation().angle).toBe(90);
    expect(parsed.getForm().getTextField('full_name').getText()).toBe('Jordan Taylor');
  });

  test('SECURITY: True secure redaction permanently removes sensitive text, metadata, forms, and attachments', async ({
    page,
  }) => {
    await page.goto('/pdf');
    const fixturePath = path.resolve('test-fixtures', 'redaction-sentinel.pdf');
    await page.getByTestId('pdf-file-input').setInputFiles(fixturePath);
    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 1');

    // Search for secret sentinel and mark for redaction
    await page.getByTestId('pdf-search-toggle-btn').click();
    await page.getByTestId('pdf-search-input').fill('REDACT_SECRET_BODY_9941');
    await page.getByTestId('pdf-search-run-btn').click();
    await expect(page.getByTestId('pdf-search-count')).toContainText('1 /');
    await page.getByTestId('pdf-redact-all-matches-btn').click();

    // Open secure redaction export dialog and confirm
    await page.getByTestId('pdf-secure-redact-export-btn').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('confirm-secure-redact-btn').click(),
    ]);

    const outPath = await download.path();
    expect(outPath).not.toBeNull();
    const redactedBytes = fs.readFileSync(outPath!);

    // Independently verify downloaded redacted PDF structure and absence of all sentinels
    const parsed = await PDFDocument.load(redactedBytes);
    expect(parsed.getPageCount()).toBe(1);
    expect(parsed.getTitle() ?? '').toBe('');
    expect(parsed.getAuthor() ?? '').toBe('');
    expect(parsed.getForm().getFields().length).toBe(0);

    const rawText = new TextDecoder('latin1').decode(redactedBytes);
    expect(rawText).not.toContain('REDACT_SECRET_BODY_9941');
    expect(rawText).not.toContain('REDACT_SECRET_HIDDEN_6620');
    expect(rawText).not.toContain('REDACT_SECRET_META_7732');
    expect(rawText).not.toContain('REDACT_SECRET_FORM_5519');
    expect(rawText).not.toContain('REDACT_SECRET_ATTACH_3308');
  });

  test('direct inline PDF text editing modifies detected CV text in place and strips original text on export', async ({
    page,
  }) => {
    const cvDoc = await PDFDocument.create();
    const font = await cvDoc.embedFont(StandardFonts.Helvetica);
    const p = cvDoc.addPage([612, 792]);
    p.drawText('Alex Morgan - Resume', { x: 60, y: 720, size: 18, font });
    p.drawText('3 years experience in Angular', { x: 60, y: 680, size: 12, font });
    p.drawText('Open Source Maintainer', { x: 60, y: 650, size: 12, font });
    const cvBytes = await cvDoc.save();

    await page.goto('/pdf');
    await page.getByTestId('pdf-file-input').setInputFiles({
      name: 'alex-cv.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(cvBytes),
    });

    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 1');

    // Switch to Edit Text mode and click directly on the detected experience line
    await page.getByTestId('tool-edit-text').click();
    const expLine = page.locator(
      '[data-testid="pdf-inline-line"][data-line-text*="3 years experience"]',
    );
    await expect(expLine).toBeVisible();
    await expLine.click();

    // Edit directly in place like a normal document
    const inlineInput = page.getByTestId('pdf-inline-text-input');
    await expect(inlineInput).toBeVisible();
    await inlineInput.fill('6 years experience in Angular');
    await inlineInput.press('Enter');

    await expect(page.getByTestId('pdf-inline-text-display')).toContainText(
      '6 years experience in Angular',
    );

    // Export and verify the underlying PDF streams contain ONLY the updated text
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pdf-export-btn').click(),
    ]);
    const outPath = await download.path();
    expect(outPath).not.toBeNull();
    const exportedBytes = fs.readFileSync(outPath!);
    const parsed = await PDFDocument.load(exportedBytes);
    const outPage = parsed.getPage(0);
    const contents = parsed.context.lookup(outPage.node.get(PDFName.of('Contents')));
    const streams: PDFRawStream[] = [];
    if (contents instanceof PDFRawStream) {
      streams.push(contents);
    } else if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const s = parsed.context.lookup(contents.get(i));
        if (s instanceof PDFRawStream) streams.push(s);
      }
    }
    const decodedAll = streams
      .map((s) => Buffer.from(decodePDFRawStream(s).decode()).toString('latin1'))
      .join('\n')
      .replace(/<([0-9A-Fa-f]+)>/g, (_, hex: string) => {
        let out = '';
        for (let i = 0; i + 1 < hex.length; i += 2) {
          out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
        }
        return out;
      });

    expect(decodedAll).toContain('Alex Morgan - Resume');
    expect(decodedAll).toContain('Open Source Maintainer');
    expect(decodedAll).toContain('6 years experience in Angular');
    expect(decodedAll).not.toContain('3 years experience in Angular');
  });
});
