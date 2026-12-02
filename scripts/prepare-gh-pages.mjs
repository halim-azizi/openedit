import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '..', 'dist', 'openedit', 'browser');
const indexPath = path.join(outDir, 'index.html');
const notFoundPath = path.join(outDir, '404.html');
const noJekyllPath = path.join(outDir, '.nojekyll');

if (!fs.existsSync(indexPath)) {
  console.error(`Build output not found at ${indexPath}. Run ng build first.`);
  process.exit(1);
}

// Copy index.html to 404.html so direct refreshes on /pdf, /docx, /pptx resolve cleanly on GitHub Pages
fs.copyFileSync(indexPath, notFoundPath);
// Disable Jekyll processing so underscore/asset paths are served verbatim
fs.writeFileSync(noJekyllPath, '');

console.log(`Prepared GitHub Pages output in ${outDir} (404.html + .nojekyll created).`);
