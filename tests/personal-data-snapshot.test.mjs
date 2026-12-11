import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  createPersonalDataSnapshot, parseSnapshotArguments, PersonalDataSnapshotError, TEXTBOOK_SPECS,
} from '../scripts/personal-data-snapshot.mjs';

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const script = path.join(project, 'scripts/personal-data-snapshot.mjs');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

function fixture(t) {
  const cache = path.join(project, '.cache');
  fs.mkdirSync(cache, { recursive: true });
  const root = fs.mkdtempSync(path.join(cache, 'personal-data-snapshot-'));
  const source = path.join(root, 'source'), textbooksSource = path.join(root, '教材只读源');
  const destination = path.join(root, 'package', '.study-tools-data');
  fs.mkdirSync(source); fs.mkdirSync(textbooksSource);
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const write = (base, file, content = '合成内容') => {
    const target = path.join(base, ...file.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  for (const book of TEXTBOOK_SPECS) {
    write(textbooksSource, book.file, `# 合成教材\n![合成插图](${book.images}/a1.png)\n`);
    write(textbooksSource, `${book.images}/a1.png`, Buffer.from([1, 2, 3, 4]));
  }
  write(source, 'assistant/settings.json', JSON.stringify({ schemaVersion: 3, assistantName: '合成助手', panelWidth: 570, memoryEnabled: true,
    providers: [{ id: 'fixture', type: 'compatible', label: '本地合成模型', baseUrl: 'http://localhost:1234/v1', encryptedKey: 'synthetic-encrypted', apiKey: 'synthetic-plain', access_token: 'synthetic-token', requiresKey: true }],
    connections: [{ id: 'fixture-model', providerId: 'fixture', maxTokens: 8192, contextWindow: 100000, reasoningMap: { high: { thinking: { budget_tokens: 16000 } } } }],
  }));
  write(source, 'assistant/history.json', '{"messages":[{"content":"讨论 apiKey 和 encryptedKey 字段名称","token":"历史文本必须保留"}]}');
  write(source, 'assistant/memory.json', '{"token":"合成记忆正文"}');
  const options = { source, destination, textbooksSource, offlineConfirmed: true };
  return { root, source, destination, textbooksSource, options, write, run: extra => createPersonalDataSnapshot({ ...options, ...extra }),
    read: file => fs.readFileSync(path.join(destination, ...file.split('/'))),
    manifest: () => JSON.parse(fs.readFileSync(path.join(root, 'package/data-manifest.json'), 'utf8')) };
}
async function rejectCode(operation, code) {
  await assert.rejects(operation, error => error instanceof PersonalDataSnapshotError && error.code === code);
}
function assertFailed(f, code) {
  const result = f.manifest();
  assert.equal(result.status, 'failed'); assert.equal(result.complete, false);
  assert.equal(result.error.code, code); assert.equal(result.completedAt, undefined);
  assert(!JSON.stringify(result).includes(f.root));
}

// 全部为工作区 .cache 合成夹具，不读取真实数据或外部教材。
test('完整保留持久化数据，仅清理配置副本，清单逐文件可独立验证', async t => {
  const f = fixture(t);
  const preserved = [
    'browser/Local Storage/leveldb/000001.log', 'browser/Local Storage/leveldb/MANIFEST-000001',
    'browser/IndexedDB/study_origin_0.indexeddb.leveldb/000003.ldb', 'browser/IndexedDB/study_origin_0.indexeddb.blob/1/2/3',
    'browser/Session Storage/000004.ldb', 'browser/Service Worker/CacheStorage/business-record', 'browser/Network/Cookies',
    'code/workbench.sqlite', 'code/workbench.sqlite-wal', 'code/workbench.sqlite-shm', 'code/workspaces/task/main.c',
    'notes/attachments/附件.png', 'notes/Cache/业务文件.json', 'english/english.json', 'politics/politics.json',
    'manual-backups/old/assistant/history.json', 'daily-backups/2026-12-01/data.sqlite', 'assistant/sessions/old.json',
    'Cache/业务资料', 'notes/LOCK', 'browser/IndexedDB/unusual-name.blob/LOCK',
  ];
  for (const file of preserved) f.write(f.source, file, Buffer.from(`保留:${file}`));
  const excluded = ['browser/Cache/Cache_Data/data_0', 'browser/Code Cache/js/index', 'browser/GPUCache/data_0',
    'browser/DawnCache/data', 'browser/Crashpad/reports/crash', 'browser/Default/Cache/data',
    'browser/Profile 1/Code Cache/js/data', 'browser/Partitions/task/GPUCache/data', 'browser/SingletonLock',
    'browser/Local Storage/leveldb/LOCK', 'browser/IndexedDB/study_origin_0.indexeddb.leveldb/LOCK'];
  for (const file of excluded) f.write(f.source, file, '可再生或进程锁');
  fs.mkdirSync(path.join(f.source, 'notes/empty'), { recursive: true });
  const originalSettings = fs.readFileSync(path.join(f.source, 'assistant/settings.json'));
  const result = await f.run();
  assert.equal(result.status, 'complete'); assert.equal(result.complete, true);
  assert.equal(result.version, 1); assert.equal(result.kind, 'study-tools-personal-data');
  assert.equal(result.dataDirectory, '.study-tools-data');
  assert.equal(result.sourceFingerprint, result.source.fingerprintBefore);
  assert.equal(result.source.fingerprintBefore, result.source.fingerprintAfter);
  for (const file of preserved) assert.deepEqual(f.read(file), fs.readFileSync(path.join(f.source, file)));
  for (const file of excluded) assert.equal(fs.existsSync(path.join(f.destination, file)), false, file);
  assert(fs.statSync(path.join(f.destination, 'notes/empty')).isDirectory());
  assert.deepEqual(fs.readFileSync(path.join(f.source, 'assistant/settings.json')), originalSettings);
  for (const file of ['assistant/history.json', 'assistant/memory.json']) assert.deepEqual(f.read(file), fs.readFileSync(path.join(f.source, file)));
  const settings = JSON.parse(f.read('assistant/settings.json'));
  assert.equal(settings.panelWidth, 570); assert.equal(settings.memoryEnabled, true);
  assert.equal(settings.providers[0].requiresKey, true); assert.equal(settings.providers[0].encryptedKey, undefined);
  assert.equal(settings.providers[0].apiKey, undefined); assert.equal(settings.providers[0].access_token, undefined);
  assert.equal(settings.connections[0].maxTokens, 8192);
  assert.equal(settings.connections[0].reasoningMap.high.thinking.budget_tokens, 16000);
  assert.equal(result.textbooksAdded.length, 4);
  assert(result.exclusions.every(item => ['regenerable-browser-cache', 'process-lock'].includes(item.reason)));
  for (const entry of result.files) {
    const bytes = f.read(entry.file);
    assert.equal(entry.size, bytes.length); assert.equal(entry.sha256, hash(bytes));
    assert(!path.isAbsolute(entry.file)); assert(!entry.file.includes('\\')); assert(!entry.file.split('/').includes('..'));
  }
  const publicMetadata = JSON.stringify(f.manifest());
  for (const sensitive of ['synthetic-encrypted', 'synthetic-plain', 'synthetic-token', '讨论 apiKey', f.root, f.textbooksSource]) assert(!publicMetadata.includes(sensitive));
  assert.deepEqual(result.changes[0].removedFields, ['providers[0].encryptedKey', 'providers[0].apiKey', 'providers[0].access_token']);
  assert.deepEqual(result, f.manifest());
});

test('清理旧版配置、迁移备份和模型备份，同时保留普通 token 计数与非配置历史', async t => {
  const f = fixture(t);
  const legacy = { model: 'fixture-model', encryptedKey: 'synthetic-old', api_key: 'synthetic-key', token: 'synthetic-token',
    maxTokens: 4096, inputTokens: 22, output_tokens: 33, tokenLimit: 7000, memoryEnabled: true,
    connections: [{ id: 'old', encryptedKey: 'synthetic-connection', refreshToken: 'synthetic-refresh', maxTokens: 0 }] };
  for (const file of ['assistant/settings-before-providers.json', 'assistant/model-config-backups/123.json', 'assistant/settings.json.next']) f.write(f.source, file, JSON.stringify(legacy));
  f.write(f.source, 'manual-backups/session.json', JSON.stringify({ encryptedKey: '正文中讨论字段名称', apiKey: '历史正文' }));
  const result = await f.run();
  assert.equal(result.changes.length, 4);
  for (const file of ['assistant/settings-before-providers.json', 'assistant/model-config-backups/123.json', 'assistant/settings.json.next']) {
    const clean = JSON.parse(f.read(file));
    assert.equal(clean.encryptedKey, undefined); assert.equal(clean.api_key, undefined); assert.equal(clean.token, undefined);
    assert.equal(clean.connections[0].encryptedKey, undefined); assert.equal(clean.connections[0].refreshToken, undefined);
    assert.equal(clean.maxTokens, 4096); assert.equal(clean.inputTokens, 22); assert.equal(clean.output_tokens, 33); assert.equal(clean.tokenLimit, 7000);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.source, file))), legacy);
  }
  assert.equal(JSON.parse(f.read('manual-backups/session.json')).apiKey, '历史正文');
});

for (const [name, invalid] of [
  ['语法错误', '{"apiKey":"synthetic-sensitive",'], ['非对象', '[]'], ['未知版本', '{"schemaVersion":99,"apiKey":"synthetic-sensitive"}'],
  ['错误供应商结构', '{"providers":"synthetic-sensitive"}'], ['错误连接结构', '{"connections":[null]}'],
]) test(`敏感配置${name}硬失败且不复制未知凭据`, async t => {
  const f = fixture(t);
  f.write(f.source, 'assistant/model-config-backups/bad.json', invalid);
  await rejectCode(f.run(), 'INVALID_SENSITIVE_CONFIG');
  assertFailed(f, 'INVALID_SENSITIVE_CONFIG');
  assert.deepEqual(fs.readdirSync(f.destination), []);
  assert(!JSON.stringify(f.manifest()).includes('synthetic-sensitive'));
});

test('缺少离线确认时零写入，已有目标或清单拒绝覆盖', async t => {
  const f = fixture(t);
  await rejectCode(f.run({ offlineConfirmed: false }), 'OFFLINE_CONFIRMATION_REQUIRED');
  assert.equal(fs.existsSync(path.dirname(f.destination)), false);
  fs.mkdirSync(f.destination, { recursive: true });
  f.write(f.destination, 'preserve.txt', '原副本');
  await rejectCode(f.run(), 'DESTINATION_EXISTS');
  assert.equal(f.read('preserve.txt').toString(), '原副本');
  fs.rmSync(f.destination, { recursive: true });
  f.write(path.dirname(f.destination), 'data-manifest.json', '既有清单');
  await rejectCode(f.run(), 'DESTINATION_EXISTS');
  assert.equal(fs.readFileSync(path.join(path.dirname(f.destination), 'data-manifest.json'), 'utf8'), '既有清单');
});

test('拒绝相对路径、显式穿越及源目标互相嵌套', async t => {
  const f = fixture(t);
  await rejectCode(f.run({ source: 'source' }), 'INVALID_ARGUMENT');
  await rejectCode(f.run({ source: `${f.source}${path.sep}..${path.sep}source` }), 'INVALID_ARGUMENT');
  await rejectCode(f.run({ destination: path.join(f.source, 'package/.study-tools-data') }), 'UNSAFE_PATH');
  await rejectCode(f.run({ destination: path.join(f.root, '.study-tools-data'), source: path.join(f.root, '.study-tools-data/source') }), 'UNSAFE_PATH');
  await rejectCode(f.run({ destination: path.join(f.root, 'package/arbitrary') }), 'UNSAFE_PATH');
  assert.equal(fs.existsSync(path.dirname(f.destination)), false);
});

for (const phase of ['source-inventoried', 'copied']) test(`在${phase}源变化硬失败并保留失败凭据`, async t => {
  const f = fixture(t);
  f.write(f.source, 'notes/record.txt', '原始合成内容');
  await rejectCode(f.run({ onProgress({ phase: current }) {
    if (current === phase) f.write(f.source, 'notes/record.txt', '变更合成内容');
  } }), 'SOURCE_CHANGED');
  assertFailed(f, 'SOURCE_CHANGED');
});

test('源新增和删除文件都会使前后指纹不一致', async t => {
  for (const action of ['add', 'delete']) {
    const f = fixture(t);
    f.write(f.source, 'notes/record.txt', '合成内容');
    await rejectCode(f.run({ onProgress({ phase }) {
      if (phase === 'copied') {
        if (action === 'add') f.write(f.source, 'notes/new.txt', '新增');
        else fs.unlinkSync(path.join(f.source, 'notes/record.txt'));
      }
    } }), 'SOURCE_CHANGED');
    assertFailed(f, 'SOURCE_CHANGED');
  }
});

test('复制后目标被修改或增加文件不能宣称成功', async t => {
  const f = fixture(t);
  await rejectCode(f.run({ onProgress({ phase }) {
    if (phase === 'copied') f.write(f.destination, 'unexpected.json', '{"test":true}');
  } }), 'DESTINATION_MISMATCH');
  assertFailed(f, 'DESTINATION_MISMATCH');
});

function directoryLinkOrSkip(t, target, link) {
  try { fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) { t.skip('当前系统不允许创建合成链接'); return false; } throw error; }
  return true;
}
for (const scope of ['business', 'cache', 'source-root', 'destination-parent']) test(`拒绝${scope}符号链接或目录联接`, async t => {
  const f = fixture(t);
  let extra = {};
  if (scope === 'business' || scope === 'cache') {
    const relative = scope === 'business' ? 'notes/external' : 'browser/Cache';
    const link = path.join(f.source, relative); fs.mkdirSync(path.dirname(link), { recursive: true });
    if (!directoryLinkOrSkip(t, f.textbooksSource, link)) return;
  } else {
    const link = path.join(f.root, 'linked');
    if (!directoryLinkOrSkip(t, scope === 'source-root' ? f.source : f.textbooksSource, link)) return;
    extra = scope === 'source-root' ? { source: link } : { destination: path.join(link, '.study-tools-data') };
  }
  await rejectCode(f.run(extra), 'UNSAFE_PATH');
  if (scope === 'business' || scope === 'cache') assertFailed(f, 'UNSAFE_PATH');
});

test('已有教材与插图优先，外部源仅补缺，禁止复制未引用外部素材', async t => {
  const f = fixture(t), [first, second] = TEXTBOOK_SPECS;
  f.write(f.source, `politics/textbooks/${first.file}`, `# 本地优先\n![图片](${first.images}/a1.png)`);
  f.write(f.source, `politics/textbooks/${first.images}/a1.png`, '本地优先图片');
  f.write(f.textbooksSource, `${first.images}/unreferenced.png`, '不应拷贝');
  f.write(f.textbooksSource, 'not-allowlisted.md', '不应拷贝');
  const result = await f.run();
  assert.equal(f.read(`politics/textbooks/${first.images}/a1.png`).toString(), '本地优先图片');
  assert.equal(result.textbooksAdded.length, 2);
  assert(result.textbooksAdded.every(entry => entry.file.includes(second.file) || entry.file.includes(second.images)));
  assert.equal(fs.existsSync(path.join(f.destination, `politics/textbooks/${first.images}/unreferenced.png`)), false);
  assert.equal(fs.existsSync(path.join(f.destination, 'politics/textbooks/not-allowlisted.md')), false);
});

test('数据源已包含两本教材及全部插图时无需外部教材源', async t => {
  const f = fixture(t);
  for (const book of TEXTBOOK_SPECS) {
    for (const file of [book.file, `${book.images}/a1.png`]) f.write(f.source, `politics/textbooks/${file}`, fs.readFileSync(path.join(f.textbooksSource, file)));
  }
  const result = await f.run({ textbooksSource: undefined });
  assert.equal(result.textbooksAdded.length, 0);
  assert(result.textbooks.books.every(book => book.origin === 'data-source'));
});

test('缺少教材源或引用图片时失败，错误日志不包含绝对外部路径', async t => {
  const f = fixture(t);
  await rejectCode(f.run({ textbooksSource: undefined }), 'TEXTBOOK_SOURCE_REQUIRED');
  assertFailed(f, 'TEXTBOOK_SOURCE_REQUIRED');
  const another = fixture(t);
  fs.unlinkSync(path.join(another.textbooksSource, TEXTBOOK_SPECS[0].images, 'a1.png'));
  await rejectCode(another.run(), 'INVALID_TEXTBOOK_REFERENCE');
  assertFailed(another, 'INVALID_TEXTBOOK_REFERENCE');
});

for (const reference of ['../outside.png', '毛概插图/../outside.png', '毛概插图/%2e%2e/outside.png',
  '毛概插图/%252e%252e.png', '毛概插图/非哈希.png', '习概插图/a1.png', 'C:/private.png', 'https://example.invalid/a.png', '毛概插图/a1.png?key=value']) {
  test(`教材非法插图引用被拒绝：${reference}`, async t => {
    const f = fixture(t);
    f.write(f.textbooksSource, TEXTBOOK_SPECS[0].file, `# 合成教材\n![图片](${reference})`);
    await rejectCode(f.run(), 'INVALID_TEXTBOOK_REFERENCE');
    assertFailed(f, 'INVALID_TEXTBOOK_REFERENCE');
  });
}

test('教材支持引用式图片和 HTML 图片，所有引用均校验', async t => {
  const f = fixture(t), book = TEXTBOOK_SPECS[0];
  f.write(f.textbooksSource, book.file, `# 合成教材\n![图片][image]\n[image]: ${book.images}/a1.png "图题"\n<img src="${book.images}/b2.webp">`);
  f.write(f.textbooksSource, `${book.images}/b2.webp`, '合成图');
  const result = await f.run();
  assert.equal(result.textbooksAdded.length, 5);
  assert.equal(result.textbooks.books[0].images, 2);
});

test('拒绝教材图片目录联接，不能越界读取', async t => {
  const f = fixture(t), book = TEXTBOOK_SPECS[0];
  fs.rmSync(path.join(f.textbooksSource, book.images), { recursive: true });
  const outside = path.join(f.root, 'outside'); fs.mkdirSync(outside); f.write(outside, 'a1.png', '不可读取');
  if (!directoryLinkOrSkip(t, outside, path.join(f.textbooksSource, book.images))) return;
  await rejectCode(f.run(), 'UNSAFE_PATH');
  assertFailed(f, 'UNSAFE_PATH');
});

test('教材源在拷贝后变化硬失败，教材源从未被工具写入', async t => {
  const f = fixture(t), book = TEXTBOOK_SPECS[0];
  const before = fs.readFileSync(path.join(f.textbooksSource, book.file));
  await rejectCode(f.run({ onProgress({ phase }) {
    if (phase === 'copied') f.write(f.textbooksSource, `${book.images}/a1.png`, '注入并发变动');
  } }), 'TEXTBOOK_CHANGED');
  assertFailed(f, 'TEXTBOOK_CHANGED');
  assert.deepEqual(fs.readFileSync(path.join(f.textbooksSource, book.file)), before);
});

test('CLI 参数必填且不接受重复、未知参数或虚假的停机确认', () => {
  assert.deepEqual(parseSnapshotArguments(['--source', '/source', '--destination', '/package/.study-tools-data', '--offline-confirmed']),
    { source: '/source', destination: '/package/.study-tools-data', offlineConfirmed: true });
  for (const args of [[], ['--source'], ['--source', 'x', '--destination', 'y', '--unknown'],
    ['--source', 'x', '--source', 'z', '--destination', 'y'], ['--source', 'x', '--destination', 'y', '--offline-confirmed=false']]) {
    assert.throws(() => parseSnapshotArguments(args), error => error.code === 'INVALID_ARGUMENT');
  }
});

test('CLI 成功只输出计数；失败退出非零且无路径、正文或密钥泄漏', t => {
  const f = fixture(t);
  const success = spawnSync(process.execPath, [script, '--source', f.source, '--destination', f.destination,
    '--textbooks-source', f.textbooksSource, '--offline-confirmed'], { cwd: project, encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.equal(success.status, 0, success.stderr);
  assert.equal(JSON.parse(success.stdout).status, 'complete');
  assert.equal(success.stderr, ''); assert(!success.stdout.includes(f.root)); assert(!success.stdout.includes('synthetic'));
  const failed = spawnSync(process.execPath, [script, '--source', f.source, '--destination', f.destination, '--offline-confirmed'],
    { cwd: project, encoding: 'utf8', timeout: 15000, windowsHide: true });
  assert.equal(failed.status, 1); assert.equal(JSON.parse(failed.stderr).code, 'DESTINATION_EXISTS');
  assert.equal(failed.stdout, ''); assert(!failed.stderr.includes(f.root));
});
