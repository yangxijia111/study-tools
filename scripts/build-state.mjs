import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { inside } from './lib.mjs';

const buildScripts = ['scripts/build.mjs', 'scripts/build-state.mjs'];
const themeFiles = ['suite-theme.js', 'suite-theme.d.ts'];
const programmingFiles = [...themeFiles, 'atmosphere.css', 'atmosphere.js'];
const moduleConfig = /^(?:index\.html|package(?:-lock)?\.json|pnpm-(?:lock\.yaml|workspace\.yaml)|tsconfig(?:\.[\w-]+)?\.json|(?:vite|electron|next|postcss|tailwind)[.\w-]*\.config\.\w+|\.env(?:\.[\w-]+)*|\.browserslistrc)$/;
const extraOutputs = {
  codebench: ['main/study-backend.js', 'main/backup-worker.js', 'preload/index.js'],
  math: ['space.html'],
  planner: ['app.js', 'style.css', 'desktop-backup.mjs', 'src/ui/workbench.css', 'src/ui/workbench.js', 'src/ui/workbench-transport.js'],
};

export function buildCacheDirectory() {
  return inside('.cache/workbench-build');
}

function statePath(item) {
  return inside(buildCacheDirectory(), `${item.id}.json`);
}

function filesBelow(directory) {
  if (!fs.existsSync(directory)) return [];
  const files = [];
  function visit(current) {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`构建路径不能包含链接：${file}`);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files.push(file);
    }
  }
  visit(directory);
  return files;
}

export function buildInputHash(item) {
  const files = buildScripts.map(file => inside(file));
  const sources = filesBelow(inside(item.directory, 'src'));
  if (item.id === 'planner') {
    files.push(inside('scripts/build-planner.mjs'));
    files.push(...['index.html', 'app.js', 'style.css', 'scripts/backup-paths.mjs'].map(file => inside(item.directory, file)));
    files.push(...sources.filter(file => /\.(?:js|css)$/.test(file)));
  } else {
    files.push(...sources, ...filesBelow(inside(item.directory, 'public')));
    files.push(...fs.readdirSync(inside(item.directory))
      .filter(file => moduleConfig.test(file)).map(file => inside(item.directory, file)));
    const shared = item.id === 'math' ? themeFiles : programmingFiles;
    files.push(...shared.map(file => inside('desktop/ui/design', file)));
  }
  const environment = Object.keys(process.env).filter(key => /^(?:VITE_|NEXT_PUBLIC_)|^(?:NODE_ENV|BROWSERSLIST_ENV|BROWSERSLIST_CONFIG)$/.test(key))
    .sort().map(key => [key, process.env[key]]);
  const hash = createHash('sha256');
  hash.update(JSON.stringify([item.id, item.directory, item.entry, process.version, process.platform, process.arch, environment]));
  for (const file of files.sort()) {
    if (!fs.existsSync(file)) continue;
    hash.update(JSON.stringify([file, createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
  }
  return hash.digest('hex');
}

export function buildOutputHash(item) {
  const output = inside(item.directory, 'out-suite');
  const required = [inside(item.directory, item.entry), ...(extraOutputs[item.id] ?? []).map(file => inside(output, file))];
  if (!required.every(file => fs.statSync(file, { throwIfNoEntry: false })?.isFile())) return null;
  // Include chunks and copied assets as well as entry points. File metadata
  // detects missing files and replacements without reading bundles on launch.
  const hash = createHash('sha256');
  for (const file of filesBelow(output).sort()) {
    const { size, mtimeMs } = fs.statSync(file);
    hash.update(JSON.stringify([path.relative(output, file), size, mtimeMs]));
  }
  return hash.digest('hex');
}

export function isBuildCurrent(item, input) {
  let state;
  try { state = JSON.parse(fs.readFileSync(statePath(item), 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return false;
    throw error;
  }
  return state?.input === input && typeof state.output === 'string' && buildOutputHash(item) === state.output;
}

export function invalidateBuild(item) {
  fs.rmSync(statePath(item), { force: true });
}

export function saveBuild(item, input, output) {
  const temporary = inside(buildCacheDirectory(), `${item.id}-${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify({ input, output }), { flag: 'wx' });
    fs.renameSync(temporary, statePath(item));
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}
