import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { modules, root, inside } from './lib.mjs';

const target = inside('artifacts/optimization/baseline');
if (fs.existsSync(path.join(target, 'manifest.json'))) throw new Error('Baseline already exists; preserving it.');
const manifest = [];
function collect(source) {
  const info = fs.lstatSync(source);
  if (info.isSymbolicLink()) throw new Error(`Linked source: ${source}`);
  if (info.isDirectory()) {
    for (const entry of fs.readdirSync(source)) collect(path.join(source, entry));
  } else {
    const relative = path.relative(root, source);
    const destination = inside(target, relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(source, destination);
    manifest.push({ path: relative, sha256: createHash('sha256').update(fs.readFileSync(source)).digest('hex') });
  }
}
for (const item of modules) collect(inside(item.directory, 'src'));
for (const name of ['desktop', 'package.json', 'README.md']) collect(inside(name));
fs.writeFileSync(path.join(target, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), files: manifest }, null, 2));
console.log(`Preserved ${manifest.length} source files in ${target}`);
