import path from 'node:path';
import { expect, test } from '@playwright/test';

test.describe('Phase 5 — Network Privacy, Security Safeguards & 100-Page PDF Performance', () => {
  test('NETWORK PRIVACY: zero external requests and zero document uploads across all 3 editors', async ({
    page,
  }) => {
    const externalRequests: string[] = [];
    const mutatingRequests: string[] = [];

    page.on('request', (req) => {
      const url = req.url();
      if (url.startsWith('data:') || url.startsWith('blob:')) return;
      const parsed = new URL(url);
      if (parsed.hostname !== '127.0.0.1' && parsed.hostname !== 'localhost') {
        externalRequests.push(`${req.method()} ${url}`);
      }
      if (req.method() !== 'GET' && req.method() !== 'HEAD') {
        mutatingRequests.push(`${req.method()} ${url}`);
      }
    });

    // Open & export PDF
    await page.goto('/pdf');
    await page.getByTestId('pdf-open-sample-btn').click();
    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 3');
    await Promise.all([page.waitForEvent('download'), page.getByTestId('pdf-export-btn').click()]);

    // Open & export DOCX
    await page.goto('/docx');
    await page.getByTestId('docx-open-sample-btn').click();
    await expect(page.locator('.oe-docx-prose')).toContainText('OpenEdit Sample Word Document');
    await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('docx-export-docx-btn').click(),
    ]);

    // Open & export PPTX
    await page.goto('/pptx');
    await page.getByTestId('pptx-open-sample-btn').click();
    await expect(page.getByTestId('pptx-slide-indicator')).toContainText('Slide 1 of 3');
    await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('pptx-export-pptx-btn').click(),
    ]);

    expect(externalRequests).toEqual([]);
    expect(mutatingRequests).toEqual([]);
  });

  test('SECURITY: rejects corrupted PDF, invalid ZIP, path-traversal ZIP, and sanitizes malicious pasted HTML', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Corrupted PDF
    await page
      .getByTestId('home-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'corrupted.pdf'));
    await expect(page.getByRole('alert').last()).toContainText(/Unsupported file type/i);

    // 2. Invalid ZIP disguised as DOCX
    await page
      .getByTestId('home-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'invalid-zip.docx'));
    await expect(page.getByRole('alert').last()).toContainText(/Unsupported file type/i);

    // 3. Path traversal ZIP archive
    await page
      .getByTestId('home-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'path-traversal.docx'));
    await expect(page.getByRole('alert').last()).toContainText(/path traversal|unsafe/i);

    // 4. Malicious HTML paste into DOCX editor must never execute script
    await page.goto('/docx');
    await page.getByRole('button', { name: 'Blank Document' }).click();
    const prose = page.locator('.oe-docx-prose');
    await expect(prose).toBeVisible();
    await prose.click();

    await page.evaluate(() => {
      const target = document.querySelector('.oe-docx-prose')!;
      const maliciousHtml =
        '<p>SafeText</p><script>window.__xssExecuted = true;</script><img src="x" onerror="window.__xssExecuted = true">';
      const evt = new Event('paste', {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(evt, 'clipboardData', {
        value: {
          types: ['text/html', 'text/plain'],
          items: [],
          getData: (type: string) =>
            type === 'text/html' ? maliciousHtml : type === 'text/plain' ? 'SafeText' : '',
        },
      });
      target.dispatchEvent(evt);
    });

    const xssFlag = await page.evaluate(
      () => (window as unknown as { __xssExecuted?: boolean }).__xssExecuted,
    );
    expect(xssFlag).toBeUndefined();
    await expect(prose).toContainText('SafeText');
  });

  test('PERFORMANCE: virtualized 100-page PDF loads smoothly and finds needle on page 75', async ({
    page,
  }) => {
    await page.goto('/pdf');
    const start = Date.now();
    await page
      .getByTestId('pdf-file-input')
      .setInputFiles(path.resolve('test-fixtures', 'large-100-pages.pdf'));
    await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 100', {
      timeout: 20_000,
    });
    const loadMs = Date.now() - start;
    expect(loadMs).toBeLessThan(15_000);

    // Verify search finds text on page 75 across 100 pages
    await page.getByTestId('pdf-search-toggle-btn').click();
    await page.getByTestId('pdf-search-input').fill('NEEDLE_ON_PAGE_75_VERIFIED');
    await page.getByTestId('pdf-search-run-btn').click();
    await expect(page.getByTestId('pdf-search-count')).toContainText('1 / 1');
  });
});
