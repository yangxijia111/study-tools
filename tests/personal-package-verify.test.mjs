import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { verifyPersonalPackage, parseVerificationArgs } from '../scripts/personal-package-verify.mjs';
import { collectRuntimeFiles } from '../scripts/runtime-manifest.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const script = path.join(root, 'scripts/personal-package-verify.mjs');
const hash = (value) => createHash('sha256').update(value).digest('hex');
const bookNames = ['毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md', '习近平新时代中国特色社会主义思想概论全文.md'];
function fixture(t) {
  const cache = path.join(root, '.cache', 'qa-verification');
  fs.mkdirSync(cache, { recursive: true });
  const temp = fs.mkdtempSync(path.join(cache, 'personal-package-'));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const portableDir = path.join(temp, 'portable');
  const app = path.join(portableDir, 'resources/app');
  const data = path.join(portableDir, '.study-tools-data');
  const write = (base, name, value) => {
    const file = path.join(base, ...name.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value);
  };
  const modules = JSON.parse(fs.readFileSync(path.join(root, 'modules.json'), 'utf8'));
  for (const module of modules) write(app, `${module.directory}/${module.entry}`, '<main>模块入口</main>');
  for (const relative of ['english.html', 'c/index.html', 'data-structures/index.html', 'data-structures/practice.html']) write(app, `mini-games/${relative}`, '<main>游戏</main>');
  write(app, '2026_9-11_Math-Visualizer/mathviz-codex-docs/out-suite/space.html', '<main>数学空间</main>');
  write(app, 'modules.json', JSON.stringify(modules));
  for (const file of ['package.json', 'desktop/main.cjs', ...['better-sqlite3', 'zod', 'pyright'].map((name) => `2026_9-21_CuinCodeBench/node_modules/${name}/package.json`)]) write(app, file, '{}');
  write(portableDir, 'StudyTools.exe', '便携运行程序夹具');
  for (const [index, book] of bookNames.entries()) {
    const images = index === 0 ? '毛概插图' : '习概插图';
    write(data, `politics/textbooks/${book}`, `# 教材夹具\n![插图](${images}/abc.png)\n`);
    write(data, `politics/textbooks/${images}/abc.png`, '图片夹具');
  }
  for (const [index, name] of ['catalog.json', 'catalog-ds.json'].entries()) {
    const object = String(index + 1).repeat(64);
    write(data, `c-library/${name}`, JSON.stringify({ version: 2, documents: [{ name: '私人标题不应进入证据', object, pages: ['私人正文不应进入证据'] }] }));
    write(data, `c-library/objects/${object}/1.webp`, '页图夹具');
  }
  write(data, 'codebench/cuincodebench.db', '');
  const db = new DatabaseSync(path.join(data, 'codebench/cuincodebench.db'));
  db.exec('CREATE TABLE sample (value TEXT); INSERT INTO sample VALUES (\'PRIVATE_DATABASE_TEXT\');');
  db.close();
  const entries = (directory, withSize) => collectRuntimeFiles(directory).map((file) => {
    const bytes = fs.readFileSync(path.join(directory, ...file.split('/')));
    return { file, ...(withSize ? { size: bytes.length } : {}), sha256: hash(bytes) };
  });
  const dataManifest = path.join(portableDir, 'data-manifest.json');
  const refreshApp = () => write(portableDir, 'release-manifest.json', JSON.stringify({ files: entries(app, false) }));
  const refreshData = (overrides = {}) => write(portableDir, 'data-manifest.json', JSON.stringify({
    version: 1, kind: 'study-tools-personal-data', status: 'complete', complete: true, dataDirectory: '.study-tools-data',
    sourceFingerprint: 'a'.repeat(64), source: { files: 9, bytes: 1, fingerprintBefore: 'a'.repeat(64), fingerprintAfter: 'a'.repeat(64) },
    files: entries(data, true), changes: [], textbooksAdded: [], exclusions: [], ...overrides,
  }));
  refreshApp(); refreshData();
  return { temp, portableDir, app, data, dataManifest, modules, write, refreshApp, refreshData, run: () => verifyPersonalPackage({ portableDir, dataManifest }) };
}
const failed = (result, name) => result.checks.find((item) => item.name === name)?.ok === false;
function inventory(root) {
  return collectRuntimeFiles(root).map((name) => [name, hash(fs.readFileSync(path.join(root, name)))]);
}

test('11 模块、清单、教材页图与 SQLite 均只读通过，证据不包含私人文本', async (t) => {
  const f = fixture(t);
  const before = inventory(f.portableDir);
  const result = await f.run();
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.checks.find((item) => item.name === 'application-manifest').modules, 11);
  assert.equal(result.checks.find((item) => item.name === 'sqlite-integrity').databases, 1);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_DATABASE_TEXT|私人标题|私人正文|政治|abc\.png/);
  assert.deepEqual(inventory(f.portableDir), before, '验证不得新增、更改或删除便携包及数据文件');
  assert.notEqual((await f.run()).runId, result.runId, '每次验收必须产生新的 runId');
});

test('应用文件篡改及未列入清单的运行文件都阻断', async (t) => {
  const f = fixture(t);
  f.write(f.app, 'desktop/main.cjs', '篡改');
  assert(failed(await f.run(), 'application-manifest'));
  f.refreshApp();
  f.write(f.app, 'extra.js', '未登记');
  assert(failed(await f.run(), 'application-manifest'));
});

test('缺失小游戏子入口即使重算发布清单仍阻断', async (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.app, 'mini-games/data-structures/practice.html'));
  f.refreshApp();
  assert(failed(await f.run(), 'application-manifest'));
});

test('缺少第 11 模块即使重算发布清单仍阻断', async (t) => {
  const f = fixture(t);
  f.write(f.app, 'modules.json', JSON.stringify(f.modules.slice(0, 10)));
  f.refreshApp();
  assert(failed(await f.run(), 'application-manifest'));
});

test('数据哈希、字节数和精确文件集均参与验收', async (t) => {
  const f = fixture(t);
  f.write(f.data, 'c-library/objects/' + '1'.repeat(64) + '/1.webp', '破坏');
  assert(failed(await f.run(), 'data-manifest'));
  f.refreshData();
  const manifest = JSON.parse(fs.readFileSync(f.dataManifest, 'utf8'));
  manifest.files[0].size++;
  fs.writeFileSync(f.dataManifest, JSON.stringify(manifest));
  assert(failed(await f.run(), 'data-manifest'));
  f.refreshData();
  f.write(f.data, '未登记数据.txt', 'PRIVATE_SECRET_CREDENTIAL');
  const result = await f.run();
  assert(failed(result, 'data-manifest'));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SECRET|未登记数据/);
});

test('失败快照、源指纹变化与目录穿越均不得通过', async (t) => {
  const f = fixture(t);
  f.refreshData({ status: 'failed', complete: false, error: { message: 'PRIVATE_SECRET_CREDENTIAL' } });
  assert(failed(await f.run(), 'data-manifest'));
  f.refreshData({ sourceFingerprint: 'b'.repeat(64) });
  assert(failed(await f.run(), 'data-manifest'));
  f.refreshData({ files: [{ file: '../outside', size: 0, sha256: hash('') }] });
  const result = await f.run();
  assert(failed(result, 'data-manifest'));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_SECRET|outside/);
});

test('Windows 大小写路径重复不得冒充两份数据', async (t) => {
  const f = fixture(t);
  const manifest = JSON.parse(fs.readFileSync(f.dataManifest, 'utf8'));
  manifest.files.push({ ...manifest.files[0], file: manifest.files[0].file.toUpperCase() });
  fs.writeFileSync(f.dataManifest, JSON.stringify(manifest));
  assert(failed(await f.run(), 'data-manifest'));
});

test('教材或资料页图缺失即使重算数据清单仍阻断', async (t) => {
  const f = fixture(t);
  fs.unlinkSync(path.join(f.data, 'politics/textbooks/毛概插图/abc.png'));
  fs.unlinkSync(path.join(f.data, `c-library/objects/${'1'.repeat(64)}/1.webp`));
  f.refreshData();
  const result = await f.run();
  assert(failed(result, 'textbook-references'));
  assert(failed(result, 'library-page-references'));
});

test('坏 SQLite 即使哈希正确仍由完整性检查阻断且不输出正文', async (t) => {
  const f = fixture(t);
  f.write(f.data, 'codebench/cuincodebench.db', 'PRIVATE_DATABASE_CREDENTIAL');
  f.refreshData();
  const result = await f.run();
  assert(failed(result, 'sqlite-integrity'));
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_DATABASE_CREDENTIAL/);
});

test('WAL 数据与无扩展名 SQLite 一并检查，候选包副文件保持不变', async (t) => {
  const f = fixture(t);
  const walDb = new DatabaseSync(path.join(f.data, 'codebench/cuincodebench.db'));
  walDb.exec('PRAGMA journal_mode=WAL; INSERT INTO sample VALUES (\'WAL_PRIVATE_TEXT\');');
  f.write(f.data, 'browser/Default/History', '');
  const browserDb = new DatabaseSync(path.join(f.data, 'browser/Default/History'));
  browserDb.exec('CREATE TABLE sample (value TEXT);');
  browserDb.close();
  try {
    f.refreshData();
    const before = inventory(f.portableDir);
    const result = await f.run();
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.checks.find((item) => item.name === 'sqlite-integrity').databases, 2);
    assert.deepEqual(inventory(f.portableDir), before, '原 WAL、SHM 及数据库字节必须保持不变');
    assert.doesNotMatch(JSON.stringify(result), /WAL_PRIVATE_TEXT|History/);
  } finally { walDb.close(); }
});

test('CLI 接受分隔及等号参数，证据只写包外工作区并拒绝复用旧结果', (t) => {
  const f = fixture(t);
  const output = path.join(f.temp, 'evidence.json');
  const args = [`--portable-dir=${f.portableDir}`, '--data-manifest', f.dataManifest, `--output=${output}`];
  assert.deepEqual(parseVerificationArgs(args), { portableDir: f.portableDir, dataManifest: f.dataManifest, output });
  const child = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(child.status, 0, child.stderr + child.stdout);
  const before = fs.readFileSync(output);
  assert.equal(JSON.parse(before).ok, true);
  assert.doesNotMatch(child.stdout + child.stderr, /私人标题|PRIVATE_DATABASE_TEXT/);
  const second = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', windowsHide: true });
  assert.equal(second.status, 1);
  assert.deepEqual(fs.readFileSync(output), before);
  assert.throws(() => parseVerificationArgs([...args.slice(0, -1), `--output=${path.join(f.portableDir, 'evidence.json')}`]), /UNSAFE_OUTPUT/);
  assert.throws(() => parseVerificationArgs(['--unknown=anything']), /INVALID_ARGUMENT/);
});
