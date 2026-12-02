import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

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
});
