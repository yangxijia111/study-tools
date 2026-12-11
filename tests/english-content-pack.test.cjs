'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createEnglishStore } = require('../desktop/english-store.cjs');

const packs = [
  { label: '共享桌面示例', filename: '20261211000000001_共享桌面示例.flashenglish.json', sourceUrl: '', requiredText: ['Mina', 'review tomorrow'] },
  { label: '窗边花盆示例', filename: '20261211000000002_窗边花盆示例.flashenglish.json', sourceUrl: '', requiredText: ['Leo', 'compare their drawings'] },
];
const readPack = (pack) => JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'content', 'english', pack.filename), 'utf8'));

for (const pack of packs) {
  test(`${pack.label}：来源、词句定位与 v2 导入保护用户数据`, async () => {
    const bundle = readPack(pack);
    assert.equal(bundle.format, 'study-tools/english-export');
    assert.equal(bundle.version, 2);
    assert.equal(bundle.articles.length, 1);
    const article = bundle.articles[0];
    const words = article.text.match(/[A-Za-z]+(?:[’'][A-Za-z]+)?(?:-[A-Za-z]+)*/g) ?? [];
    assert.ok(words.length >= 40 && words.length <= 100, `英语正文词数 ${words.length} 不在预期范围`);
    assert.match(article.author, /AI辅助/);
    assert.match(article.source, /本次新写/);
    assert.equal(article.link, pack.sourceUrl);
    for (const phrase of pack.requiredText) assert.ok(article.text.includes(phrase), `缺少来源或教学边界说明：${phrase}`);
    assert.equal(bundle.items.length, 5);
    assert.equal(bundle.translations.length, 1);
    assert.equal(bundle.suggests.length, 0);

    const ids = [...bundle.articles, ...bundle.items].map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length, '文章与词句编号必须唯一');
    for (const item of bundle.items) {
      assert.equal(item.context.articleId, article.id);
      assert.ok(Number.isInteger(item.context.start) && Number.isInteger(item.context.end));
      assert.ok(item.context.start >= 0 && item.context.end > item.context.start);
      assert.equal(article.text.slice(item.context.start, item.context.end), item.text);
      assert.ok(item.context.sentence.includes(item.text));
      assert.ok(article.text.includes(item.context.sentence), '卡片原句必须确实来自正文');
      assert.ok(item.meaning.trim(), '每张卡片必须有释义');
    }

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-content-pack-'));
    try {
      const store = createEnglishStore({ dataDir, moduleIds: ['english'] });
      const userArticle = await store.saveArticle({ title: 'My reading', text: 'A personal article.', author: 'Me', source: 'My notes', link: 'https://example.org/mine' });
      await store.saveProgress({ id: userArticle.id, offset: 0.63 });
      const userItem = await store.saveItem({ text: 'personal', context: { articleId: userArticle.id, start: 2, end: 10, sentence: 'A personal article.' } });
      const before = store.list();
      const beforeUserArticle = before.articles.find((item) => item.id === userArticle.id);
      const beforeUserItem = before.items.find((item) => item.id === userItem.id);

      const parsed = store.parseImport(structuredClone(bundle));
      assert.equal(parsed.preview.articles, 1);
      assert.equal(parsed.preview.items, 5);
      assert.equal(parsed.preview.articleConflicts, 0);
      assert.deepEqual(store.list(), before, '导入预览不能改变原有数据');
      await store.applyImport(parsed.bundle);

      const listed = store.list();
      assert.deepEqual(listed.articles.find((item) => item.id === userArticle.id), beforeUserArticle);
      assert.deepEqual(listed.items.find((item) => item.id === userItem.id), beforeUserItem);
      const imported = listed.articles.find((item) => item.id === article.id);
      assert.equal(imported.author, article.author);
      assert.equal(imported.source, article.source);
      assert.equal(imported.link, pack.sourceUrl);
      assert.equal(listed.articles.length, 2);
      assert.equal(listed.items.length, 6);
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  });
}

test('两篇原创英语包联合导入时编号不冲突、卡片各归原文', async () => {
  const bundles = packs.map(readPack);
  const ids = bundles.flatMap((bundle) => [...bundle.articles, ...bundle.items].map((item) => item.id));
  assert.equal(new Set(ids).size, ids.length, '内容包之间的文章和卡片编号也必须唯一');
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-content-packs-'));
  try {
    const store = createEnglishStore({ dataDir, moduleIds: ['english'] });
    const before = store.list();
    for (const bundle of bundles) {
      await store.applyImport(store.parseImport(structuredClone(bundle)).bundle);
    }
    const listed = store.list();
    assert.equal(listed.articles.length, before.articles.length + 2);
    assert.equal(listed.items.length, before.items.length + 10);
    for (const bundle of bundles) {
      const article = listed.articles.find((item) => item.id === bundle.articles[0].id);
      const cards = listed.items.filter((item) => item.context.articleId === article.id);
      assert.equal(cards.length, 5);
      for (const card of cards) assert.equal(article.text.slice(card.context.start, card.context.end), card.text);
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
