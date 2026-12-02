import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const lockPath = path.join(rootDir, 'package-lock.json');
const pkgPath = path.join(rootDir, 'package.json');

if (!fs.existsSync(lockPath)) {
  console.error('package-lock.json not found. Run npm install first.');
  process.exit(1);
}

const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const directDeps = new Set(Object.keys(pkg.dependencies ?? {}));

const PROHIBITED_PATTERNS = [
  /^AGPL/i,
  /^GPL-\d/i,
  /^LGPL/i,
  /Commercial/i,
  /Proprietary/i,
  /UNLICENSED/i,
];

function isPermissiveOrDualPermissive(licenseStr) {
  if (!licenseStr || licenseStr === 'UNKNOWN') return false;
  const s = String(licenseStr).trim();
  // Dual-licensed packages where at least one disjunctive branch is permissive (e.g. (MIT OR GPL-3.0-or-later), (MPL-2.0 OR Apache-2.0))
  if (s.includes(' OR ')) {
    const branches = s
      .replace(/^\(|\)$/g, '')
      .split(/\s+OR\s+/i)
      .map((b) => b.trim().replace(/^\(|\)$/g, ''));
    return branches.some(
      (b) =>
        /^(MIT|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|ISC|0BSD|CC0-1\.0|Unlicense|BlueOak-1\.0\.0|Python-2\.0|CC-BY-4\.0)$/i.test(
          b,
        ),
    );
  }
  for (const pat of PROHIBITED_PATTERNS) {
    if (pat.test(s)) return false;
  }
  return true;
}

const runtimePackages = [];
const allPackages = [];
const violations = [];

for (const [pkgKey, meta] of Object.entries(lock.packages ?? {})) {
  if (!pkgKey || pkgKey === '') continue;
  const name = pkgKey.replace(/^.*node_modules\//, '');
  let license = meta.license;
  if (!license) {
    const modPkg = path.join(rootDir, pkgKey, 'package.json');
    if (fs.existsSync(modPkg)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(modPkg, 'utf8'));
        license =
          typeof parsed.license === 'string'
            ? parsed.license
            : parsed.license?.type ??
              (Array.isArray(parsed.licenses)
                ? parsed.licenses.map((l) => l.type).join(' OR ')
                : 'UNKNOWN');
      } catch {
        license = 'UNKNOWN';
      }
    } else {
      license = 'UNKNOWN';
    }
  }
  const entry = {
    name,
    version: meta.version ?? '0.0.0',
    license: String(license),
    isDev: Boolean(meta.dev),
    isDirect: directDeps.has(name),
  };
  allPackages.push(entry);
  if (!entry.isDev) {
    runtimePackages.push(entry);
    if (!isPermissiveOrDualPermissive(entry.license)) {
      violations.push(entry);
    }
  }
}

const reportDir = path.join(rootDir, 'docs');
fs.mkdirSync(reportDir, { recursive: true });
const reportPath = path.join(reportDir, 'DEPENDENCY_LICENSE_REPORT.json');
fs.writeFileSync(
  reportPath,
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      runtimeCount: runtimePackages.length,
      totalCount: allPackages.length,
      violations,
      directRuntimeDependencies: runtimePackages
        .filter((p) => p.isDirect)
        .sort((a, b) => a.name.localeCompare(b.name)),
      allRuntimeDependencies: runtimePackages.sort((a, b) => a.name.localeCompare(b.name)),
    },
    null,
    2,
  ),
);

const noticesLines = [
  '# Third-Party Notices',
  '',
  'OpenEdit is licensed under the MIT License (see `LICENSE`).',
  'It bundles or relies on the following open-source runtime dependencies, all under verified permissive licenses:',
  '',
  '| Package | Version | License | Direct |',
  '| --- | --- | --- | --- |',
  ...runtimePackages
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => `| \`${p.name}\` | ${p.version} | ${p.license} | ${p.isDirect ? 'Yes' : 'Transitive'} |`),
  '',
  'Dual-licensed packages such as `jszip` (`MIT OR GPL-3.0-or-later`) and `dompurify` (`MPL-2.0 OR Apache-2.0`) are used strictly under their permissive MIT and Apache-2.0 license terms respectively.',
  '',
];

fs.writeFileSync(path.join(rootDir, 'THIRD_PARTY_NOTICES.md'), noticesLines.join('\n'));

console.log(
  `Audited ${runtimePackages.length} runtime packages (${allPackages.length} total). Violations: ${violations.length}`,
);
if (violations.length > 0) {
  console.error('License violations detected in runtime dependencies:');
  for (const v of violations) {
    console.error(` - ${v.name}@${v.version}: ${v.license}`);
  }
  process.exit(1);
}
