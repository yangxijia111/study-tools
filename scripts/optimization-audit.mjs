import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { modules, root, inside } from './lib.mjs';

const hash = (filename) => createHash('sha256').update(fs.readFileSync(filename)).digest('hex');
const baseline = JSON.parse(fs.readFileSync(inside('artifacts/optimization/baseline/manifest.json'), 'utf8'));
const changed = [];
const missing = [];
for (const entry of baseline.files) {
  const source = inside(entry.path);
  if (!fs.existsSync(source)) missing.push(entry.path);
  else if (hash(source) !== entry.sha256) changed.push(entry.path);
}
const builds = [];
let synchronized = 0;
function walk(source, destination, module) {
  const info = fs.lstatSync(source);
  if (info.isSymbolicLink()) throw new Error(`Linked build input: ${source}`);
  inside(destination);
  if (info.isDirectory()) {
    for (const entry of fs.readdirSync(source)) walk(path.join(source, entry), path.join(destination, entry), module);
  } else {
    const sourceHash = hash(source);
    if ((!fs.existsSync(destination) || hash(destination) !== sourceHash) && process.argv.includes('--sync-builds')) {
      fs.mkdirSync(path.dirname(destination), { recursive: true });
      fs.copyFileSync(source, destination);
      synchronized++;
    }
    builds.push({ module, file: path.relative(root, source), sha256: sourceHash, packagedMatch: fs.existsSync(destination) && hash(destination) === sourceHash });
  }
}
for (const item of modules) walk(inside(item.directory, 'out-suite'), inside('release/StudyTools-win-x64/resources/app', item.directory, 'out-suite'), item.id);
const report = { date: new Date().toISOString(), baselineFiles: baseline.files.length, changed, missing, desktopUnchanged: !changed.some((filename) => filename.startsWith(`desktop${path.sep}`)), synchronized, builds };
fs.writeFileSync(inside('artifacts/optimization/source-audit.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ changed: changed.length, missing: missing.length, desktopUnchanged: report.desktopUnchanged, synchronized, buildFiles: builds.length, packagedMatches: builds.filter((item) => item.packagedMatch).length }));
if (missing.length || builds.some((entry) => !entry.packagedMatch)) process.exitCode = 1;
