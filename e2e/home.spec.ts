import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Phase 1 — OpenEdit Foundation & Home', () => {
  test('loads Home page with branding, navigation, theme switching, and zero critical a11y issues', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/OpenEdit/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Edit PDF, Word, and PowerPoint files privately',
    );

    // Check theme switching
    const html = page.locator('html');
    const toggleBtn = page.getByTestId('theme-toggle-btn');
    await toggleBtn.click();
    const afterFirst = await html.getAttribute('data-theme');
    await toggleBtn.click();
    const afterSecond = await html.getAttribute('data-theme');
    expect([afterFirst, afterSecond]).toContain('dark');

    // Run axe-core accessibility check on Home
    const axeResults = await new AxeBuilder({ page }).analyze();
    const serious = axeResults.violations.filter(
      (v) => v.impact === 'critical' || v.impact === 'serious',
    );
    expect(serious).toEqual([]);
  });

  test('shows clear error when opening an unsupported file', async ({ page }) => {
    await page.goto('/');
    const fileInput = page.getByTestId('home-file-input');
    await fileInput.setInputFiles({
      name: 'legacy.doc',
      mimeType: 'application/msword',
      buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0x00, 0x00]),
    });

    await expect(page.getByRole('alert')).toContainText(/Unsupported file format/i);
  });

  test('navigates to Privacy and Help pages cleanly', async ({ page }) => {
    await page.goto('/privacy');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Privacy');

    await page.goto('/help');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('User Guide');
  });
});
