import { expect, test } from '@playwright/test';

test.describe('Phase 5 — Persistence, Recovery & Privacy Controls', () => {
  test('autosaves edits to IndexedDB, recovers after reload, and wipes cleanly via Privacy page', async ({
    page,
  }) => {
    await page.goto('/docx');
    await page.getByTestId('docx-open-sample-btn').click();
    const prose = page.locator('.oe-docx-prose');
    await expect(prose).toContainText('OpenEdit Sample Word Document');

    // Make a real edit via Find & Replace
    await page.getByTestId('docx-find-btn').click();
    await page.getByTestId('docx-find-input').fill('Local Browser');
    await page.getByTestId('docx-replace-input').fill('Persisted Recovery Marker 2026');
    await page.getByTestId('docx-replace-all-btn').click();
    await expect(prose).toContainText('Persisted Recovery Marker 2026');

    // Wait deterministically for local IndexedDB autosave completion of our new edit
    await expect(page.getByTestId('docx-save-status')).toContainText('Unsaved changes');
    await expect(page.getByTestId('docx-save-status')).toContainText('Saved to this browser', {
      timeout: 10_000,
    });

    // Reload browser and navigate to Home to recover
    await page.goto('/');
    const recentList = page.getByTestId('recent-list');
    await expect(recentList).toBeVisible();
    await expect(recentList).toContainText('sample-document.docx');

    // Click Resume and verify our edit survived reload
    await recentList.getByRole('button', { name: 'Resume' }).first().click();
    await expect(page).toHaveURL(/\/docx/);
    await expect(page.locator('.oe-docx-prose')).toContainText('Persisted Recovery Marker 2026');

    // Clear all local document data on /privacy
    await page.goto('/privacy');
    await expect(page.getByTestId('privacy-session-count')).not.toHaveText('0');
    await page.getByTestId('privacy-clear-all-btn').click();
    await expect(page.getByTestId('privacy-session-count')).toHaveText('0');

    // Verify Home no longer lists cleared sessions
    await page.goto('/');
    await expect(page.getByTestId('recent-empty')).toBeVisible();
  });
});
