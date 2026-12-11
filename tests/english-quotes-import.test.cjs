'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { spawn, spawnSync } = require('node:child_process');
const { once } = require('node:events');
const { createEnglishStore } = require('../desktop/english-store.cjs');
const { ROOT, loadPackage, planImport, runImport, parseWorkbenchProcesses, parseArgs } = require('../scripts/english-quotes-import.cjs');

const root = path.resolve(__dirname, '..');
const tmp = path.join(root, '.cache', 'tmp');
fs.mkdirSync(tmp, { recursive: true });
for (const name of ['TEMP', 'TMP', 'TMPDIR']) process.env[name] = tmp;
const hash = (value) => createHash('sha256').update(value).digest('hex');
const safeOutput = JSON.stringify([{ ProcessId: 123, Name: 'explorer.exe', CommandLine: null }]);
const stopped = { queryProcesses: () => parseWorkbenchProcesses(safeOutput) };

function fixtureRoot() {
  return fs.mkdtempSync(path.join(root, '.cache', 'english-quotes-import-test-'));
}

function makeArticle(index, overrides = {}) {
  const id = `quote_fake_${String(index).padStart(2, '0')}`;
  const text = `A verified practice quote ${index}.`;
  const translation = `已核验的练习名句${index}。`;
  return {
    id, kind: 'excerpt', title: `测试名句 ${index}`, text,
    origText: null, author: 'Test Author', source: 'Test Work', link: 'https://example.org/test',
    sourceRef: null, tags: ['测试'], createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:00:00.000Z', deletedAt: null,
    translation, ...overrides,
  };
}

function makePack(overrides = {}) {
  const articles = Array.from({ length: 50 }, (_, index) => makeArticle(index + 1, overrides[index + 1]));
  const translations = articles.map((article) => ({
    docId: article.id, targetLang: 'zh-CN', sourceLang: 'en', docHash: `sha256:${hash(article.text)}`,
    status: 'complete', failed: [], paras: {
      [`sha256:${hash(article.text.trim()).slice(0, 24)}`]: { text: article.translation, source: 'user', updatedAt: article.updatedAt },
    }, createdAt: article.createdAt, updatedAt: article.updatedAt,
  }));
  for (const article of articles) delete article.translation;
  return { format: 'study-tools/english-export', version: 2, exportedAt: '2026-12-04T00:00:00.000Z', articles, items: [], translations, suggests: [] };
}

function writePack(directory, pack = makePack()) {
  const file = path.join(directory, 'pack.json');
  fs.writeFileSync(file, `${JSON.stringify(pack, null, 2)}\n`);
  return file;
}

async function prepareFixture() {
  const directory = fixtureRoot();
  const store = createEnglishStore({ dataDir: directory, moduleIds: ['english', 'notes', 'planner'] });
  const article = await store.saveArticle({
    id: 'quote_fake_01', kind: 'excerpt', title: '已有摘录', text: 'A verified practice quote 1.',
    author: 'Old Author', source: 'Old Work', link: 'https://example.org/old', tags: ['旧'],
  });
  await store.saveItem({ text: 'existing word', meaning: '已有词句', context: { articleId: article.id, start: 0, end: 8, sentence: article.text } });
  await store.saveTranslation({ ...makePack().translations[0], paras: {
    [`sha256:${hash(article.text).slice(0, 24)}`]: { text: '保留手工译文。', source: 'user', updatedAt: article.updatedAt },
  } });
  await store.saveSuggests({ docId: article.id, model: 'existing-model', preApplyText: article.text,
    items: [{ id: 'old_suggest', category: 'grammar', original: 'practice quote', suggestion: 'practice quotation', reason: '保留旧建议', status: 'ignored' }],
  });
  await store.drain();
  const storeFile = path.join(directory, 'english.json');
  const raw = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  assert.equal(raw.translations.length, 1);
  assert.equal(raw.suggests[0].items.length, 1);
  raw.reviewedLog = { '2026-12-03': 2 };
  fs.writeFileSync(storeFile, `${JSON.stringify(raw, null, 1)}\n`);
  return { directory, storeFile };
}

function cleanup(directory) { fs.rmSync(directory, { recursive: true, force: true }); }
function options(directory, packPath) {
  return { packPath, dataDir: directory, backupDir: path.join(directory, 'backup'), apply: true };
}

test('自写摘录示例：2条、译文与多行段落键完整', () => {
  const pack = loadPackage(path.join(root, '2026_10-24_FlashEnglish', 'content', 'famous-quotes-v1.json'));
  assert.equal(pack.articles.length, 2);
  assert.equal(pack.translations.length, 2);
  for (const article of pack.articles) {
    const translation = pack.translations.find((entry) => entry.docId === article.id);
    const sourceLines = article.text.split('\n').filter((line) => line.trim());
    assert.equal(Object.keys(translation.paras).length, sourceLines.length);
    for (const line of sourceLines) assert.ok(translation.paras[`sha256:${hash(line.trim()).slice(0, 24)}`]?.text);
  }
});

test('预览与正式导入：只追加缺失项，保护非空旧译文、建议、文章、词句和复习日志', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const packFile = writePack(directory, makePack({ 2: { text: 'A verified practice quote 1.', translation: '已有首句。' } }));
    const planned = planImport({ packPath: packFile, dataDir: directory });
    assert.equal(planned.selected.length, 48);
    assert.equal(planned.skipped.length, 2);
    assert.equal(planned.conflicts.length, 0);
    assert.equal(planned.storeSha256, hash(fs.readFileSync(storeFile)));
    assert.equal(planned.packSha256, hash(fs.readFileSync(packFile)));
    const beforeBytes = fs.readFileSync(storeFile);
    const dry = await runImport({ packPath: packFile, dataDir: directory });
    assert.equal(dry.mode, 'dry-run');
    assert.deepEqual(fs.readFileSync(storeFile), beforeBytes);
    const validFile = writePack(directory);
    const before = JSON.parse(beforeBytes);
    const first = await runImport(options(directory, validFile), stopped);
    assert.equal(first.selected, 49);
    assert.equal(first.applied.articles, 49);
    assert.equal(first.afterCounts.articles, 50);
    assert.equal(first.afterCounts.excerpts, 50);
    assert.equal(first.afterCounts.items, 1);
    assert.equal(first.afterCounts.translations, 50);
    assert.equal(first.afterCounts.suggests, 1);
    assert.equal(first.afterCounts.reviewedDays, 1);
    assert.equal(hash(fs.readFileSync(first.backupPath)), hash(beforeBytes));
    const afterFirst = fs.readFileSync(storeFile);
    const after = JSON.parse(afterFirst);
    for (const key of ['articles', 'items', 'translations', 'suggests']) assert.deepEqual(after[key].slice(0, before[key].length), before[key]);
    assert.deepEqual(after.reviewedLog, before.reviewedLog);
    const second = await runImport(options(directory, validFile), stopped);
    assert.equal(second.selected, 0);
    assert.deepEqual(fs.readFileSync(storeFile), afterFirst);
    assert.equal(fs.existsSync(path.join(directory, '.english-quotes-import.lock')), false);
  } finally { cleanup(directory); }
});

test('坏包和固定编号冲突：在写入前原子拒绝', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const before = fs.readFileSync(storeFile);
    const invalid = makePack();
    invalid.translations[0].paras = {};
    await assert.rejects(() => runImport(options(directory, writePack(directory, invalid)), stopped), /分行不匹配/);
    assert.deepEqual(fs.readFileSync(storeFile), before);
    const conflict = makePack({ 1: { text: 'A different body.' } });
    await assert.rejects(() => runImport(options(directory, writePack(directory, conflict)), stopped), /固定编号已存在但正文不同/);
    assert.deepEqual(fs.readFileSync(storeFile), before);
    assert.equal(fs.existsSync(path.join(directory, '.english-quotes-import.lock')), false);
  } finally { cleanup(directory); }
});

test('并发锁：跨进程共享锁阻止计划读取且不删除其他进程的锁', async () => {
  const { directory, storeFile } = await prepareFixture();
  const lockPath = path.join(directory, '.english-quotes-import.lock');
  const child = spawn(process.execPath, ['-e', `
    const fs = require('node:fs');
    const lock = process.argv[1];
    const fd = fs.openSync(lock, 'wx');
    fs.writeFileSync(fd, String(process.pid));
    process.on('message', () => { fs.closeSync(fd); fs.unlinkSync(lock); process.disconnect(); });
    process.send('locked');
    setTimeout(() => process.exit(2), 10000).unref();
  `, lockPath], { cwd: root, env: process.env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  try {
    await once(child, 'message');
    assert.notEqual(child.pid, process.pid);
    const owner = fs.readFileSync(lockPath, 'utf8');
    const before = fs.readFileSync(storeFile);
    // 不存在的导入包证明拒绝发生在计划读取之前。
    await assert.rejects(() => runImport(options(directory, path.join(directory, 'missing-pack.json')), stopped), /EEXIST/);
    assert.equal(fs.readFileSync(lockPath, 'utf8'), owner);
    assert.deepEqual(fs.readFileSync(storeFile), before);
    assert.equal(fs.existsSync(path.join(directory, 'backup')), false);
  } finally {
    const exited = once(child, 'exit');
    child.send('release');
    await exited;
    cleanup(directory);
  }
});

test('进程查询：空结果、畸形记录、查询失败和运行实例均拒绝写入', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const args = options(directory, writePack(directory));
    const before = fs.readFileSync(storeFile);
    for (const raw of ['', ' ', 'null', '[]', '{}', '{', '[null]', '[{"Name":"explorer.exe"}]', '[{"ProcessId":3,"Name":"electron.exe"}]']) {
      await assert.rejects(() => runImport(args, { queryProcesses: () => parseWorkbenchProcesses(raw) }), /查询结果(为空|无效)/);
      assert.deepEqual(fs.readFileSync(storeFile), before);
    }
    await assert.rejects(() => runImport(args, { queryProcesses: () => { throw new Error('无法查询工作台进程'); } }), /无法查询/);
    for (const processRow of [
      { ProcessId: 4, Name: 'electron.exe', CommandLine: null },
      { ProcessId: 5, Name: 'node.exe', CommandLine: `${ROOT}\\scripts\\start.mjs` },
      { ProcessId: 6, Name: 'StudyTools.exe', CommandLine: 'C:\\app' },
    ]) {
      await assert.rejects(() => runImport(args, { queryProcesses: () => parseWorkbenchProcesses(JSON.stringify(processRow)) }), /仍在运行/);
    }
    assert.deepEqual(fs.readFileSync(storeFile), before);
    assert.equal(fs.existsSync(args.backupDir), false);
    assert.deepEqual(parseWorkbenchProcesses(safeOutput), []);
    assert.throws(() => parseArgs(['--skipProcessCheck']), /未知参数/);
    assert.throws(() => parseArgs(['--skip-process-check']), /未知参数/);
    const cli = spawnSync(process.execPath, [path.join(root, 'scripts', 'english-quotes-import.cjs'), '--skipProcessCheck'], { cwd: root, env: process.env, encoding: 'utf8' });
    assert.equal(cli.status, 1);
    assert.match(cli.stderr, /未知参数/);
  } finally { cleanup(directory); }
});

test('计划快照：计划后字节漂移拒写，保留外部改动', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const args = options(directory, writePack(directory));
    const changed = Buffer.concat([fs.readFileSync(storeFile), Buffer.from(' \n')]);
    await assert.rejects(() => runImport(args, { queryProcesses: () => {
      assert.ok(fs.existsSync(path.join(directory, '.english-quotes-import.lock')));
      fs.writeFileSync(storeFile, changed);
      return [];
    } }), /快照已偏离导入计划/);
    assert.deepEqual(fs.readFileSync(storeFile), changed);
    assert.equal(fs.existsSync(args.backupDir), false);
  } finally { cleanup(directory); }
});

test('备份后快照漂移：错误包含备份路径，保留改动且不自动回滚', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const args = options(directory, writePack(directory));
    const before = fs.readFileSync(storeFile);
    const changed = Buffer.concat([before, Buffer.from(' \n')]);
    let calls = 0;
    let failure;
    await assert.rejects(() => runImport(args, { queryProcesses: () => {
      calls += 1;
      if (calls === 2) fs.writeFileSync(storeFile, changed);
      return [];
    } }), (error) => {
      failure = error;
      return /写入前数据已发生变化/.test(error.message);
    });
    assert.equal(calls, 2);
    assert.ok(fs.existsSync(failure.backupPath));
    assert.ok(failure.message.includes(failure.backupPath));
    assert.match(failure.message, /未自动回滚/);
    assert.deepEqual(fs.readFileSync(failure.backupPath), before);
    assert.deepEqual(fs.readFileSync(storeFile), changed);
    assert.equal(fs.existsSync(path.join(directory, '.english-quotes-import.lock')), false);
  } finally { cleanup(directory); }
});

test('备份后进程查询无效：拒写并报告可用备份', async () => {
  const { directory, storeFile } = await prepareFixture();
  try {
    const args = options(directory, writePack(directory));
    const before = fs.readFileSync(storeFile);
    let calls = 0;
    await assert.rejects(() => runImport(args, { queryProcesses: () => {
      calls += 1;
      return parseWorkbenchProcesses(calls === 1 ? safeOutput : '');
    } }), (error) => {
      assert.match(error.message, /查询结果为空/);
      assert.ok(error.message.includes(error.backupPath));
      assert.deepEqual(fs.readFileSync(error.backupPath), before);
      return true;
    });
    assert.equal(calls, 2);
    assert.deepEqual(fs.readFileSync(storeFile), before);
  } finally { cleanup(directory); }
});
