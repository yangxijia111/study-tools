import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { root, inside, modules } from './lib.mjs';

// Update this module's bundle in the existing portable release. Keep other modules,
// desktop sources, runtime and user data byte-identical.
const directory = modules.find((module) => module.id === 'structures').directory;
const source = inside(directory, 'out-suite');
const destination = inside('release/StudyTools-win-x64/resources/app', directory, 'out-suite');
const artifacts = inside('artifacts/course-alignment-20261023');
if (!fs.existsSync(inside('release/StudyTools-win-x64/StudyTools.exe'))) throw new Error('Existing portable release required');
if (!fs.existsSync(path.join(source, 'index.html'))) throw new Error('Build the structures module first');
const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function files(directory) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = inside(path.relative(root, path.join(directory, entry.name)));
    if (entry.isSymbolicLink()) throw new Error(`No linked files: ${file}`);
    return entry.isDirectory() ? files(file) : [file];
  });
}
const protectedFiles = [
  ...files(inside('release/StudyTools-win-x64/resources/app/desktop')),
  ...modules.filter((module) => module.id !== 'structures').flatMap((module) => files(inside('release/StudyTools-win-x64/resources/app', module.directory, 'out-suite'))),
];
const protectedHashes = new Map(protectedFiles.map((file) => [file, hash(file)]));
const original = files(destination).map((file) => ({ path: path.relative(destination, file), sha256: hash(file) }));
const originalFile = inside('artifacts/course-alignment-20261023/release-before.json');
if (!fs.existsSync(originalFile)) fs.writeFileSync(originalFile, JSON.stringify(original, null, 2));
const copied = [];
for (const file of files(source)) {
  const relative = path.relative(source, file);
  const target = inside(path.relative(root, path.join(destination, relative)));
  if (fs.existsSync(target) && hash(file) === hash(target)) continue;
  if (fs.existsSync(target)) {
    const backup = inside('artifacts/course-alignment-20261023/release-baseline', relative);
    fs.mkdirSync(path.dirname(backup), { recursive: true });
    if (!fs.existsSync(backup)) fs.copyFileSync(target, backup);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(file, target);
  copied.push(relative);
}
for (const [file, before] of protectedHashes) if (hash(file) !== before) throw new Error(`Unexpected protected file change: ${file}`);
const verified = files(source).every((file) => hash(file) === hash(inside(path.relative(root, path.join(destination, path.relative(source, file))))));
if (!verified) throw new Error('Release bundle differs from source build');
fs.writeFileSync(path.join(artifacts, 'release-sync.json'), JSON.stringify({ updatedAt: new Date().toISOString(), module: directory, copied, sourceFilesVerified: files(source).length, protectedFilesUnchanged: protectedHashes.size, verified }, null, 2));
console.log(`Updated ${copied.length} bundle files; verified ${files(source).length}; ${protectedHashes.size} other release files unchanged.`);
