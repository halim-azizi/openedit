import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

test.describe('Phase 5 — True Offline PWA Verification (All 3 Editors)', () => {
  test('caches production app via Service Worker and runs PDF, DOCX, PPTX open/edit/export/autosave completely offline', async ({
    page,
    context,
  }) => {
    // 1. Visit Home online and wait for Service Worker registration
    await page.goto('/');
    await page.evaluate(async () => {
      if ('serviceWorker' in navigator) {
        await navigator.serviceWorker.ready;
      }
    });

    // Reload once so the active Service Worker controls the client
    await page.reload();
    await page.waitForFunction(() => Boolean(navigator.serviceWorker?.controller), {
      timeout: 20_000,
    });

    // Click "Prepare for offline use" and verify badge reports Ready for offline use
    await page.getByTestId('prepare-offline-btn').click();
    await expect(page.getByTestId('offline-status-badge')).toContainText('Ready for offline use', {
      timeout: 20_000,
    });

    // 2. Disconnect network completely!
    await context.setOffline(true);

    // 3. Reload application while 100% offline
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Edit PDF, Word, and PowerPoint files privately',
    );

    // 4. PDF open -> edit -> export OFFLINE
    await page.goto('/pdf');
    await page
      .getByTestId('pdf-file-input')
      .setInputFiles(path.resolve('public', 'assets', 'samples', 'sample-report.pdf'));
    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 3');
    await page.getByTestId('pdf-rotate-cw-btn').click();
    const [pdfDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pdf-export-btn').click(),
    ]);
    const pdfParsed = await PDFDocument.load(fs.readFileSync((await pdfDl.path())!));
    expect(pdfParsed.getPageCount()).toBe(3);
    expect(pdfParsed.getPage(0).getRotation().angle).toBe(90);

    // 5. DOCX open -> edit -> export -> autosave OFFLINE
    await page.goto('/docx');
    await page
      .getByTestId('docx-file-input')
      .setInputFiles(path.resolve('public', 'assets', 'samples', 'sample-document.docx'));
    await expect(page.locator('.oe-docx-prose')).toContainText('OpenEdit Sample Word Document');
    await page.getByTestId('docx-find-btn').click();
    await page.getByTestId('docx-find-input').fill('Local Browser');
    await page.getByTestId('docx-replace-input').fill('Offline Verified Edit');
    await page.getByTestId('docx-replace-all-btn').click();

    await expect(page.getByTestId('docx-save-status')).toContainText('Saved to this browser', {
      timeout: 10_000,
    });

    const [docxDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-docx-btn').click(),
    ]);
    const docxZip = await JSZip.loadAsync(fs.readFileSync((await docxDl.path())!));
    expect(await docxZip.file('word/document.xml')!.async('string')).toContain(
      'Offline Verified Edit',
    );

    // 6. PPTX open -> edit -> export OFFLINE
    await page.goto('/pptx');
    await page
      .getByTestId('pptx-file-input')
      .setInputFiles(path.resolve('public', 'assets', 'samples', 'sample-deck.pptx'));
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('Slide 1 of 3');
    await page.getByTestId('pptx-add-slide-btn').click();
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('of 4');
    const [pptxDl] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pptx-export-pptx-btn').click(),
    ]);
    const pptxZip = await JSZip.loadAsync(fs.readFileSync((await pptxDl.path())!));
    expect(pptxZip.file('ppt/slides/slide4.xml')).not.toBeNull();

    // 7. Reload offline and recover autosaved DOCX session
    await page.goto('/');
    await expect(page.getByTestId('recent-list')).toContainText('sample-document.docx');
    await context.setOffline(false);
  });
});
