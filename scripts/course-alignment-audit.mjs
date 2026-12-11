import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inside } from './lib.mjs';

const artifacts = inside('artifacts/course-alignment-20261023');
const source = inside('2026_9-21_CuinCStructLab/src');
const baseline = inside('artifacts/course-alignment-20261023/baseline/src');
const hash = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const walk = (directory) => fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const file = path.join(directory, entry.name);
  if (entry.isSymbolicLink()) throw new Error(`Unexpected link: ${file}`);
  return entry.isDirectory() ? walk(file) : [file];
});
const originals = walk(baseline);
const changed = [];
const missing = [];
for (const file of originals) {
  const relative = path.relative(baseline, file);
  const current = path.join(source, relative);
  if (!fs.existsSync(current)) missing.push(relative);
  else if (hash(file) !== hash(current)) changed.push(relative);
}
const added = walk(source).map((file) => path.relative(source, file)).filter((file) => !fs.existsSync(path.join(baseline, file)));
const manifest = JSON.parse(fs.readFileSync(path.join(artifacts, 'notes/manifest.json'), 'utf8'));
// External user PDFs are read only: compare their current bytes to extraction time.
const pdfs = manifest.map((note) => ({ file: note.source, pages: note.pageCount, sha256: hash(note.source), unchanged: hash(note.source) === note.sha256 }));
const sourceChecks = JSON.parse(fs.readFileSync(path.join(artifacts, 'source/results.json'), 'utf8'));
const packagedChecks = JSON.parse(fs.readFileSync(path.join(artifacts, 'packaged/results.json'), 'utf8'));
const build = inside('2026_9-21_CuinCStructLab/out-suite');
const release = inside('release/StudyTools-win-x64/resources/app/2026_9-21_CuinCStructLab/out-suite');
const bundles = walk(build).map((file) => ({ file: path.relative(build, file), packagedMatch: hash(file) === hash(path.join(release, path.relative(build, file))) }));
const report = {
  date: new Date().toISOString(), baselineSourceFiles: originals.length, changed, added, missing,
  sourceFilesUnchanged: originals.length - changed.length - missing.length,
  pdfs, totalPages: pdfs.reduce((sum, note) => sum + note.pages, 0),
  source: { passed: sourceChecks.checks.filter((check) => check.ok).length, total: sourceChecks.checks.length, errors: sourceChecks.errors },
  packaged: { passed: packagedChecks.checks.filter((check) => check.ok).length, total: packagedChecks.checks.length, errors: packagedChecks.errors },
  bundles,
  releaseSync: JSON.parse(fs.readFileSync(path.join(artifacts, 'release-sync.json'), 'utf8')),
};
fs.writeFileSync(path.join(artifacts, 'audit.json'), JSON.stringify(report, null, 2));
if (missing.length || pdfs.some((note) => !note.unchanged) || bundles.some((bundle) => !bundle.packagedMatch) || report.source.passed !== report.source.total || report.packaged.passed !== report.packaged.total || report.source.errors.length || report.packaged.errors.length) throw new Error('Course alignment audit failed');
console.log(JSON.stringify({ pdfsUnchanged: pdfs.length, pages: report.totalPages, baselineSourceFiles: originals.length, changed: changed.length, added: added.length, missing: missing.length, sourceChecks: `${report.source.passed}/${report.source.total}`, packagedChecks: `${report.packaged.passed}/${report.packaged.total}`, packagedBundleMatches: bundles.length, otherReleaseFilesUnchanged: report.releaseSync.protectedFilesUnchanged }));
