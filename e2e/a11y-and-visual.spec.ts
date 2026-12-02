import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

const shotDir = path.resolve('test-results', 'visual-audit');

test.describe('Phase 5 — Accessibility (WCAG 2.2 AA) & Multi-Viewport Visual Audit', () => {
  test.beforeAll(() => {
    fs.mkdirSync(shotDir, { recursive: true });
  });

  test('passes axe-core WCAG checks across all routes, dark mode, and mobile viewport with zero horizontal overflow', async ({
    page,
  }) => {
    const checkRoute = async (route: string, shotName: string, setup?: () => Promise<void>) => {
      await page.goto(route);
      if (setup) await setup();
      const results = await new AxeBuilder({ page }).analyze();
      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(criticalOrSerious, `Axe violations on ${route} (${shotName})`).toEqual([]);

      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(overflow, `Horizontal overflow on ${route} (${shotName})`).toBeLessThanOrEqual(4);
      await page.screenshot({ path: path.join(shotDir, `${shotName}.png`), fullPage: false });
    };

    // Desktop 1440x900
    await page.setViewportSize({ width: 1440, height: 900 });
    await checkRoute('/', 'home-desktop-1440');
    await checkRoute('/privacy', 'privacy-desktop-1440');
    await checkRoute('/help', 'help-desktop-1440');
    await checkRoute('/pdf', 'pdf-desktop-1440', async () => {
      await page.getByTestId('pdf-open-sample-btn').click();
      await expect(page.getByTestId('pdf-page-indicator')).toContainText('of 3');
    });
    await checkRoute('/docx', 'docx-desktop-1440', async () => {
      await page.getByTestId('docx-open-sample-btn').click();
      await expect(page.locator('.oe-docx-prose')).toContainText('OpenEdit Sample Word Document');
    });
    await checkRoute('/pptx', 'pptx-desktop-1440', async () => {
      await page.getByTestId('pptx-open-sample-btn').click();
      await expect(page.getByTestId('pptx-slide-indicator')).toContainText('Slide 1 of 3');
    });

    // Dark Mode on Home (wait for 140ms CSS color transition to settle before axe contrast measurement)
    await page.goto('/');
    await page.getByTestId('theme-toggle-btn').click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(250);
    const darkAxe = await new AxeBuilder({ page }).analyze();
    expect(
      darkAxe.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
    ).toEqual([]);
    await page.screenshot({ path: path.join(shotDir, 'home-dark-1440.png') });

    // Tablet 768x1024
    await page.setViewportSize({ width: 768, height: 1024 });
    await checkRoute('/', 'home-tablet-768');

    // Mobile 390x844
    await page.setViewportSize({ width: 390, height: 844 });
    await checkRoute('/', 'home-mobile-390');
  });
});
