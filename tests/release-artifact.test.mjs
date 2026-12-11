import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inspectReleaseArtifact } from '../scripts/release-artifact.mjs';

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
const moduleList = JSON.stringify([{ id: 'planner', directory: 'planner', entry: 'index.html' }]);
const requiredAppFiles = [
  'package.json', 'modules.json', 'desktop/main.cjs', 'planner/index.html',
  '2026_9-21_CuinCodeBench/node_modules/better-sqlite3/package.json',
  '2026_9-21_CuinCodeBench/node_modules/zod/package.json',
  '2026_9-21_CuinCodeBench/node_modules/pyright/package.json',
];

function fixture() {
  const directory = path.resolve('release/custom-portable');
  const app = path.join(directory, 'resources/app');
  const manifestFile = path.join(directory, 'release-manifest.json');
  const files = new Map([
    [path.join(directory, 'StudyTools.exe'), Buffer.from('electron')],
    ...requiredAppFiles.map((name) => [path.join(app, ...name.split('/')), Buffer.from(name === 'modules.json' ? moduleList : name)]),
    [path.join(app, '2026_9-21_CuinCodeBench/node_modules/zod/index.js'), Buffer.from('zod runtime')],
  ]);
  let entries = [...files.keys()].filter((file) => file.startsWith(app + path.sep)).map((file) => ({
    file: path.relative(app, file).split(path.sep).join('/'), sha256: hash(files.get(file)),
  }));
  const directories = new Set([directory, path.join(directory, 'resources'), app]);
  const addFile = (name, bytes) => {
    const file = path.join(app, ...name.split('/'));
    files.set(file, Buffer.from(bytes));
    let current = path.dirname(file);
    while (current.startsWith(app)) { directories.add(current); if (current === app) break; current = path.dirname(current); }
    return file;
  };
  for (const file of files.keys()) {
    if (!file.startsWith(app + path.sep)) continue;
    let current = path.dirname(file);
    while (current.startsWith(app)) { directories.add(current); if (current === app) break; current = path.dirname(current); }
  }
  const io = {
    readFileSync(file) {
      if (file === manifestFile) return Buffer.from(JSON.stringify({ files: entries }));
      if (!files.has(file)) throw new Error(`ENOENT: ${file}`);
      return files.get(file);
    },
    realpathSync(file) {
      if (directories.has(file) || files.has(file)) return file;
      throw new Error(`ENOENT: ${file}`);
    },
    statSync(file) { return { isFile: () => files.has(file) }; },
    readdirSync(directoryPath) {
      const prefix = directoryPath.endsWith(path.sep) ? directoryPath : directoryPath + path.sep;
      const names = new Set();
      for (const candidate of [...directories, ...files.keys()]) {
        if (!candidate.startsWith(prefix)) continue;
        const tail = candidate.slice(prefix.length);
        if (!tail) continue;
        names.add(tail.split(path.sep)[0]);
      }
      return [...names].map((name) => {
        const full = path.join(directoryPath, name);
        return { name, isDirectory: () => directories.has(full), isFile: () => files.has(full) };
      });
    },
  };
  const setEntries = (value) => { entries = value; };
  const appFile = (name) => path.join(app, ...name.split('/'));
  return { directory, app, files, io, entries: () => entries, setEntries, appFile, addFile };
}

test('核验 package、模块入口及运行依赖，且逐文件 hash 与目录清单一致', () => {
  const f = fixture();
  const before = inspectReleaseArtifact(f.directory, f.io);
  assert.equal(before.ok, true, before.reasons.join('; '));
  assert.equal(before.exeSha256, hash('electron'));
  const dependency = f.appFile('2026_9-21_CuinCodeBench/node_modules/zod/index.js');
  f.files.set(dependency, Buffer.from('modified runtime dependency'));
  const after = inspectReleaseArtifact(f.directory, f.io);
  assert.equal(after.ok, false);
  assert.match(after.reasons.join(), /SHA-256 不一致/);
});

test('拒绝 manifest 漏掉实际存在的 package 或依赖文件', () => {
  const f = fixture();
  for (const omitted of ['package.json', '2026_9-21_CuinCodeBench/node_modules/zod/package.json']) {
    f.setEntries(f.entries().filter((entry) => entry.file !== omitted));
    const result = inspectReleaseArtifact(f.directory, f.io);
    assert.equal(result.ok, false);
    assert.match(result.reasons.join(), /缺少运行必需文件/);
  }
});

test('拒绝 manifest 未覆盖的运行目录文件', () => {
  const f = fixture();
  f.addFile('untracked/runtime.js', 'extra');
  const result = inspectReleaseArtifact(f.directory, f.io);
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(), /未验证.*untracked\/runtime.js/);
});

test('拒绝清单中的运行文件在 app 目录中缺失', () => {
  const f = fixture();
  f.files.delete(f.appFile('package.json'));
  const result = inspectReleaseArtifact(f.directory, f.io);
  assert.equal(result.ok, false);
});

for (const name of ['../outside.js', '/outside.js', 'C:/outside.js', 'desktop\\main.cjs', '//server/app', 'desktop/../main.cjs', 'desktop//main.cjs', 'desktop/./main.cjs', '']) {
  test(`拒绝危险清单路径 ${JSON.stringify(name)}`, () => {
    const f = fixture(); f.setEntries([{ file: name, sha256: hash('application') }]);
    const result = inspectReleaseArtifact(f.directory, f.io);
    assert.equal(result.ok, false);
    assert.match(result.reasons.join(), /路径不安全/);
  });
}

test('拒绝通过链接指向应用目录之外的文件', () => {
  const f = fixture();
  const target = f.appFile('desktop/main.cjs');
  const original = f.io.realpathSync;
  f.io.realpathSync = (file) => file === target ? path.resolve('outside/main.cjs') : original(file);
  assert.match(inspectReleaseArtifact(f.directory, f.io).reasons.join(), /路径越界/);
});

test('拒绝整个应用目录链接到发布目录之外', () => {
  const f = fixture();
  const original = f.io.realpathSync;
  f.io.realpathSync = (file) => file === f.app ? path.resolve('outside/app') : original(file);
  assert.match(inspectReleaseArtifact(f.directory, f.io).reasons.join(), /目录路径越界/);
});
