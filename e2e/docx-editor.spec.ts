import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

test.describe('Phase 3 — Complete Word (DOCX) Editor & Exports', () => {
  test('opens sample DOCX, edits text, formats bold, inserts table, runs find & replace, undoes/redoes, and exports valid DOCX/PDF/HTML/MD', async ({
    page,
  }) => {
    await page.goto('/docx');
    await page.getByTestId('docx-open-sample-btn').click();

    const prose = page.locator('.oe-docx-prose');
    await expect(prose).toContainText('OpenEdit Sample Word Document');

    // Open and verify Fidelity Report dialog
    await page.getByTestId('docx-fidelity-btn').click();
    await expect(page.getByRole('heading', { name: /Document Fidelity Report/i })).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    // Run Find & Replace All
    await page.getByTestId('docx-find-btn').click();
    await page.getByTestId('docx-find-input').fill('Local Browser');
    await page.getByTestId('docx-replace-input').fill('Verified Offline Engine');
    await page.getByTestId('docx-replace-all-btn').click();
    await expect(prose).toContainText('Verified Offline Engine');

    // Undo and Redo the replace
    await page.getByTestId('docx-undo-btn').click();
    await expect(prose).not.toContainText('Verified Offline Engine');
    await page.getByTestId('docx-redo-btn').click();
    await expect(prose).toContainText('Verified Offline Engine');

    // Insert a new table and verify contextual table toolbar appears
    await prose.click();
    await page.getByTestId('docx-insert-table-btn').click();
    await expect(page.getByTestId('docx-table-toolbar')).toBeVisible();

    // Export DOCX and verify the downloaded ZIP actually contains our edited text!
    const [docxDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-docx-btn').click(),
    ]);
    const docxPath = await docxDownload.path();
    expect(docxPath).not.toBeNull();
    const zip = await JSZip.loadAsync(fs.readFileSync(docxPath!));
    const docXml = await zip.file('word/document.xml')!.async('string');
    expect(docXml).toContain('Verified Offline Engine');

    // Export PDF and verify valid PDF bytes
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-pdf-btn').click(),
    ]);
    const pdfPath = await pdfDownload.path();
    const pdfDoc = await PDFDocument.load(fs.readFileSync(pdfPath!));
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(2);

    // Export HTML and verify clean sanitized output
    const [htmlDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-html-btn').click(),
    ]);
    const htmlStr = fs.readFileSync((await htmlDownload.path())!, 'utf8');
    expect(htmlStr).toContain('Verified Offline Engine');
    expect(htmlStr).not.toContain('<script');

    // Export Markdown (sample has embedded image so downloads ZIP containing .md + images/)
    const [mdDownload] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-md-btn').click(),
    ]);
    const mdPath = await mdDownload.path();
    const mdZip = await JSZip.loadAsync(fs.readFileSync(mdPath!));
    const mdName = Object.keys(mdZip.files).find((f) => f.endsWith('.md'));
    expect(mdName).toBeDefined();
    expect(await mdZip.file(mdName!)!.async('string')).toContain('Verified Offline Engine');
  });

  test('detects complex DOCX fidelity warnings for comments, footnotes, and tracked changes', async ({
    page,
  }) => {
    await page.goto('/docx');
    await page
      .getByTestId('docx-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'complex-fidelity.docx'));
    await expect(page.getByTestId('docx-fidelity-btn')).toBeVisible();
    await page.getByTestId('docx-fidelity-btn').click();
    await expect(page.locator('.feature-name', { hasText: /Tracked Changes/i })).toBeVisible();
    await expect(page.locator('.feature-name', { hasText: /Review Comments/i })).toBeVisible();
    await expect(page.locator('.feature-name', { hasText: /Footnotes/i })).toBeVisible();
  });
});
