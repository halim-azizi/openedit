import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

test.describe('Phase 4 — Complete PowerPoint (PPTX) Editor & Presenter Mode', () => {
  test('opens sample PPTX, edits object text/geometry/rotation, adds/reorders slide, edits notes, presents, undoes/redoes, and exports valid PPTX & PDF', async ({
    page,
  }) => {
    await page.goto('/pptx');
    await page.getByTestId('pptx-open-sample-btn').click();

    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('Slide 1 of 3');

    // Select first text object via accessible object list and edit inline
    await page.getByTestId('pptx-obj-item-0').click();
    await page.getByTestId('pptx-edit-text-inline-btn').click();
    const inlineEditor = page.getByTestId('pptx-inline-text-editor');
    await expect(inlineEditor).toBeVisible();
    await inlineEditor.fill('Updated Live Slide Headline');
    await inlineEditor.blur();

    // Rotate & move numerically
    await page.getByTestId('pptx-prop-rot').fill('10');
    await page.getByTestId('pptx-prop-x').fill('1.2');

    // Edit speaker notes
    await page.getByTestId('pptx-notes-textarea').fill('Verified E2E Presenter Notes 2026');

    // Add a new slide (becomes 4 slides), Undo (back to 3), Redo (back to 4)
    await page.getByTestId('pptx-add-slide-btn').click();
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('of 4');
    await page.getByTestId('pptx-undo-btn').click();
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('of 3');
    await page.getByTestId('pptx-redo-btn').click();
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('of 4');

    // Enter Presentation Mode, advance slide, exit
    await page.getByTestId('pptx-slide-thumb-0').click();
    await page.getByTestId('pptx-present-btn').click();
    await expect(page.getByTestId('pptx-presenter-overlay')).toBeVisible();
    await expect(page.getByTestId('pptx-presenter-counter')).toContainText('1 / 4');
    await page.keyboard.press('ArrowRight');
    await expect(page.getByTestId('pptx-presenter-counter')).toContainText('2 / 4');
    await page.getByTestId('pptx-exit-present-btn').click();
    await expect(page.getByTestId('pptx-presenter-overlay')).not.toBeVisible();

    // Export editable PPTX and verify actual XML contents inside downloaded ZIP
    const [pptxDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pptx-export-pptx-btn').click(),
    ]);
    const pptxPath = await pptxDownload.path();
    const zip = await JSZip.loadAsync(fs.readFileSync(pptxPath!));
    const slide1Xml = await zip.file('ppt/slides/slide1.xml')!.async('string');
    expect(slide1Xml).toContain('Updated Live Slide Headline');
    const notesFile = Object.keys(zip.files).find((k) => k.includes('notesSlides/notesSlide1.xml'));
    expect(notesFile).toBeDefined();
    expect(await zip.file(notesFile!)!.async('string')).toContain(
      'Verified E2E Presenter Notes 2026',
    );

    // Export PPTX to PDF and verify 4 pages (1 per slide)
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pptx-export-pdf-btn').click(),
    ]);
    const pdfDoc = await PDFDocument.load(fs.readFileSync((await pdfDownload.path())!));
    expect(pdfDoc.getPageCount()).toBe(4);
  });

  test('detects complex PPTX fidelity warnings for animations, transitions, and charts', async ({
    page,
  }) => {
    await page.goto('/pptx');
    await page
      .getByTestId('pptx-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'complex-fidelity.pptx'));
    await expect(page.getByTestId('pptx-fidelity-btn')).toBeVisible();
    await page.getByTestId('pptx-fidelity-btn').click();
    await expect(page.locator('.feature-name', { hasText: /Slide Animations/i })).toBeVisible();
    await expect(page.locator('.feature-name', { hasText: /Slide Transitions/i })).toBeVisible();
    await expect(page.locator('.feature-name', { hasText: /Native Charts/i })).toBeVisible();
  });
});
