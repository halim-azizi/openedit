import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import lighthouse from 'lighthouse';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const PORT = 4175;
const DEBUG_PORT = 9223;
const BASE_URL = `http://127.0.0.1:${PORT}`;

const server = spawn(process.execPath, [path.join(__dirname, 'serve-prod.mjs')], {
  env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
  stdio: ['ignore', 'pipe', 'pipe'],
});

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Preview server startup timed out')), 15_000);
  server.stdout.on('data', (chunk) => {
    if (String(chunk).includes('serving')) {
      clearTimeout(timer);
      resolve();
    }
  });
  server.on('error', reject);
});

const browser = await chromium.launch({
  headless: true,
  args: [
    `--remote-debugging-port=${DEBUG_PORT}`,
    '--no-sandbox',
    '--disable-gpu',
  ],
});

const routes = ['/', '/pdf', '/docx', '/pptx'];
const summary = {};

try {
  for (const route of routes) {
    const url = `${BASE_URL}${route}`;
    const runnerResult = await lighthouse(url, {
      port: DEBUG_PORT,
      output: 'json',
      logLevel: 'error',
      onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
      formFactor: 'desktop',
      screenEmulation: {
        mobile: false,
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        disabled: false,
      },
      throttlingMethod: 'provided',
    });

    const cats = runnerResult.lhr.categories;
    summary[route] = {
      performance: Math.round((cats.performance?.score ?? 0) * 100),
      accessibility: Math.round((cats.accessibility?.score ?? 0) * 100),
      bestPractices: Math.round((cats['best-practices']?.score ?? 0) * 100),
      seo: Math.round((cats.seo?.score ?? 0) * 100),
    };

    if (route === '/') {
      fs.writeFileSync(
        path.join(rootDir, 'lighthouse-report-home.json'),
        JSON.stringify(runnerResult.lhr, null, 2),
      );
    }
  }
} finally {
  await browser.close();
  server.kill();
}

console.log('=== LIGHTHOUSE SUMMARY ===');
console.log(JSON.stringify(summary, null, 2));
