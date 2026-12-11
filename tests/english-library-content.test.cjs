'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');
const root = path.resolve(__dirname, '..');
const output = '2026_10-24_FlashEnglish/content/reading-library.js';
const builder = 'scripts/build-english-library.mjs';
const library = require(path.join(root, output));
const specifications = [
  { id: 'sample-shared-desk', file: '20261211000000001_共享桌面示例.flashenglish.json' },
  { id: 'sample-window-pot', file: '20261211000000002_窗边花盆示例.flashenglish.json' },
];
const readPack = entry => JSON.parse(fs.readFileSync(path.join(root, 'content/english', entry.file), 'utf8'));
const hash = text => createHash('sha256').update(text).digest('hex');
for (const specification of specifications) {
  test(`${specification.id}：v2示例正文、来源、中文译文与UTF-16卡片定位兼容`, () => {
    const pack = readPack(specification);
    assert.equal(pack.format, 'study-tools/english-export');
    assert.equal(pack.version, 2);
    assert.equal(pack.articles.length, 1);
    assert.equal(pack.items.length, 5);
    assert.equal(pack.translations.length, 1);
    assert.deepEqual(pack.suggests, []);
    const article = pack.articles[0];
    assert.equal(article.kind, 'article');
    assert.ok(article.tags.includes('示例'));
    assert.match(article.source, /本次新写/);
    assert.equal(article.link, '', '自写内容不伪造外部来源链接');
    assert.match(article.author, /AI辅助/);
    assert.deepEqual(article.progress, { offset: 0 });
    const words = article.text.match(/[A-Za-z]+/g) ?? [];
    assert.ok(words.length >= 40 && words.length <= 100, '短阅读应保持示例规模');
    for (const item of pack.items) {
      assert.equal(item.context.articleId, article.id);
      const { start, end, sentence } = item.context;
      assert.ok(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start);
      assert.equal(article.text.slice(start, end), item.text);
      assert.ok(item.meaning.trim() && item.note.trim());
      assert.ok(article.text.includes(sentence));
      const sentenceStart = article.text.indexOf(sentence);
      assert.ok(sentenceStart <= start && sentenceStart + sentence.length >= end);
      assert.deepEqual(item.review, { box: 0 });
    }
    const translation = pack.translations[0];
    assert.equal(translation.docId, article.id);
    assert.equal(translation.docHash, `sha256:${hash(article.text)}`);
    assert.equal(translation.status, 'complete');
    assert.match(translation.paras[`sha256:${hash(article.text.trim()).slice(0, 24)}`].text, /[\u4e00-\u9fff]/);
  });
}
test('公开目录恰含2包2篇10卡2译文；无旧内容包，生成目录与JSON完全一致', () => {
  assert.equal(library.length, 2);
  assert.deepEqual(fs.readdirSync(path.join(root, 'content/english')).filter(name => name.endsWith('.flashenglish.json')).sort(), specifications.map(entry => entry.file).sort());
  const ids = [];
  for (const entry of library) {
    const spec = specifications.find(spec => spec.id === entry.id);
    assert.ok(spec);
    assert.deepEqual(entry.pack, readPack(spec));
    assert.equal(entry.title, entry.pack.articles[0].title);
    assert.match(entry.summary, /示例.*教学估计/);
    ids.push(entry.id, ...entry.pack.articles.map(value => value.id), ...entry.pack.items.map(value => value.id));
  }
  assert.equal(new Set(ids).size, ids.length);
});
test('离线UMD与Node提供相同示例目录，无网络依赖', () => {
  const browser = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(root, output), 'utf8'), browser, { timeout: 1000 });
  assert.deepEqual(JSON.parse(JSON.stringify(browser.window.FE_READING_LIBRARY)), library);
});
test('重复构建确定性与--check只读行为保留', async () => {
  const { loadReadingLibrary, renderReadingLibrary } = await import(pathToFileURL(path.join(root, builder)).href);
  const expected = renderReadingLibrary(await loadReadingLibrary());
  assert.equal(expected, renderReadingLibrary(await loadReadingLibrary()));
  assert.equal(expected, fs.readFileSync(path.join(root, output), 'utf8'));
  const result = spawnSync(process.execPath, [path.join(root, builder), '--check'], { encoding: 'utf8', timeout: 20000 });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(expected, fs.readFileSync(path.join(root, output), 'utf8'));
});
test('构建拒绝带用户进度、复习状态、错切片、重复ID和缺失译文的包', async () => {
  const { validatePack } = await import(pathToFileURL(path.join(root, builder)).href);
  const mutations = [
    pack => { pack.articles[0].progress.offset = 0.5; },
    pack => { pack.items[0].review.box = 2; },
    pack => { pack.items[0].context.end += 1; },
    pack => { pack.items[1].id = pack.items[0].id; },
    pack => { pack.translations[0].paras = {}; },
  ];
  for (const mutate of mutations) {
    const pack = readPack(specifications[0]);
    mutate(pack);
    assert.throws(() => validatePack(pack, '合成坏包'), /进度|状态|定位|重复|译文/);
  }
});
test('--check拒绝过期与缺失产物且不替用户生成；坏包失败不产生目录', () => {
  const cache = path.join(root, '.cache');
  fs.mkdirSync(cache, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(cache, 'sample-library-test-'));
  try {
    for (const relative of [builder, output, ...specifications.map(entry => path.join('content/english', entry.file))]) {
      fs.mkdirSync(path.dirname(path.join(fixture, relative)), { recursive: true });
      fs.copyFileSync(path.join(root, relative), path.join(fixture, relative));
    }
    const run = () => spawnSync(process.execPath, [path.join(fixture, builder), '--check'], { encoding: 'utf8', timeout: 20000 });
    fs.appendFileSync(path.join(fixture, output), '\n// 过期夹具\n');
    const before = fs.readFileSync(path.join(fixture, output));
    assert.equal(run().status, 1);
    assert.deepEqual(fs.readFileSync(path.join(fixture, output)), before);
    fs.unlinkSync(path.join(fixture, output));
    assert.equal(run().status, 1);
    assert.equal(fs.existsSync(path.join(fixture, output)), false);
    const malformed = readPack(specifications[0]);
    malformed.items[0].context.start = -1;
    fs.writeFileSync(path.join(fixture, 'content/english', specifications[0].file), JSON.stringify(malformed));
    const failed = spawnSync(process.execPath, [path.join(fixture, builder)], { encoding: 'utf8', timeout: 20000 });
    assert.equal(failed.status, 1);
    assert.equal(fs.existsSync(path.join(fixture, output)), false);
  } finally { fs.rmSync(fixture, { recursive: true, force: true }); }
});
