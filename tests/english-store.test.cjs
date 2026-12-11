'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const {
  createEnglishStore, registerEnglishBridge,
  BOX_INTERVALS, GRADES,
  localToday, addDays, scheduleReview, decodeTextFile,
} = require('../desktop/english-store.cjs');
const { createNotesStore } = require('../desktop/notes-store.cjs');

const ARTICLE = {
  title: 'The Ocean and Climate',
  text: 'The ocean shapes our weather.\n\nCoral reefs protect coastlines from storms.\n\nScientists measure salinity every year.',
  tags: ['VOA', '生态'],
};

function tempStore(overrides = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-store-'));
  const clock = { now: new Date('2026-10-24T10:00:00Z') };
  const store = createEnglishStore({ dataDir, moduleIds: ['english', 'notes', 'planner'], ...overrides,
    now: overrides.now ?? (() => clock.now) });
  return { dataDir, store, clock };
}

test('英语复习调度：间隔规则、本地日期边界全部可推算', () => {
  // 记得：box+1，到期 = 今天 + 间隔[box]（box1 的间隔是 2 天）
  const remembered = scheduleReview({ box: 0 }, 'remember', '2026-10-24');
  assert.equal(remembered.box, 1);
  assert.equal(remembered.due, '2026-10-26');
  assert.equal(remembered.lastResult, 'remember');
  assert.equal(remembered.lastReviewedOn, '2026-10-24');
  assert.ok(remembered.lastReviewedAt);
  const stepped = scheduleReview({ box: 3 }, 'remember', '2026-10-24');
  assert.equal(stepped.box, 4);
  assert.deepEqual(BOX_INTERVALS, [1, 2, 4, 7, 15, 30, 60, 120]);
  assert.equal(stepped.due, '2026-11-08'); // 间隔[4] = 15 天
  // 封顶：box 7 记得仍是 7，120 天后
  assert.equal(scheduleReview({ box: 7 }, 'remember', '2026-10-24').due, '2027-02-21');
  // 模糊：box 不变，保持当前间隔
  const fuzzy = scheduleReview({ box: 2 }, 'fuzzy', '2026-10-24');
  assert.equal(fuzzy.box, 2);
  assert.equal(fuzzy.due, '2026-10-28');
  // 忘记：box 归 0，明天再来
  const forgot = scheduleReview({ box: 6 }, 'forgot', '2026-10-24');
  assert.equal(forgot.box, 0);
  assert.equal(forgot.due, '2026-10-25');
  // 本地日期边界：跨月、跨年
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  // 本地时区的“今天”与非法反馈
  assert.match(localToday(new Date(2026, 9, 24, 0, 30)), /2026-10-24/);
  assert.throws(() => scheduleReview({ box: 0 }, '完美', '2026-10-24'), /未知的复习反馈/);
  assert.ok(GRADES.includes('fuzzy'));
});

test('英语文章：新建、编辑、进度保存与恢复、软删除', async () => {
  const { dataDir, store, clock } = tempStore();
  try {
    const article = await store.saveArticle({ ...ARTICLE, author: 'Original learning adaptation', source: 'Verified source', link: 'https://example.org/source' });
    assert.match(article.id, /^a_/);
    assert.equal(article.author, 'Original learning adaptation');
    assert.equal(article.source, 'Verified source');
    assert.equal(article.link, 'https://example.org/source');
    assert.equal(article.charCount, ARTICLE.text.length);
    assert.deepEqual(article.tags, ['voa', '生态']);
    assert.equal(article.progress.offset, 0);
    // 空正文被拒绝
    await assert.rejects(() => store.saveArticle({ title: 'x', text: '   ' }), /正文不能为空/);
    // 进度保存
    clock.now = new Date('2026-10-24T10:05:00Z');
    const progress = await store.saveProgress({ id: article.id, offset: 0.42 });
    assert.equal(progress.progress.offset, 0.42);
    await assert.rejects(() => store.saveProgress({ id: article.id, offset: 1.5 }), /阅读进度无效/);
    // 编辑保留进度
    const updated = await store.saveArticle({ id: article.id, title: '更新标题', text: `${ARTICLE.text}\n\nOne more paragraph.`, tags: [], author: article.author, source: article.source, link: article.link });
    assert.equal(updated.progress.offset, 0.42);
    assert.equal(updated.title, '更新标题');
    assert.equal(updated.author, article.author);
    assert.equal(updated.source, article.source);
    assert.equal(updated.link, article.link);
    // 删除 → 回收站 → 恢复
    await store.deleteArticle(article.id, {});
    assert.ok(store.list().articles[0].deletedAt);
    const restored = await store.restoreEntry('article', article.id);
    assert.equal(restored.deletedAt, null);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语词句：收藏、去重提示、强制收藏、编辑、删除恢复与文章删除联动', async () => {
  const { dataDir, store } = tempStore();
  try {
    const article = await store.saveArticle(ARTICLE);
    const textStart = ARTICLE.text.indexOf('Coral reefs');
    const saved = await store.saveItem({
      text: 'Coral reefs', meaning: '珊瑚礁', tags: ['海洋'],
      context: { articleId: article.id, start: textStart, end: textStart + 11, sentence: 'Coral reefs protect coastlines from storms.' },
    });
    assert.match(saved.id, /^w_/);
    assert.equal(saved.review.due, '2026-10-24', '新建词句当天到期');
    assert.equal(saved.review.box, 0);
    // 同文章重复收藏 → 返回 duplicate，不落盘
    const again = await store.saveItem({
      text: 'coral REEFS', context: { articleId: article.id, start: textStart, end: textStart + 11 },
    });
    assert.equal(again.duplicate, true);
    assert.equal(again.existing.id, saved.id);
    assert.equal(store.list().items.length, 1);
    // force 后允许保留两条
    const forced = await store.saveItem({
      text: 'coral REEFS', context: { articleId: article.id, start: textStart, end: textStart + 11 }, force: true,
    });
    assert.match(forced.id, /^w_/);
    assert.equal(store.list().items.length, 2);
    // 编辑：不传语境时保留原定位
    const edited = await store.saveItem({ id: saved.id, text: 'Coral reefs', meaning: '珊瑚礁；珊瑚群岛', note: 'reef 也指暗礁' });
    assert.equal(edited.meaning, '珊瑚礁；珊瑚群岛');
    assert.equal(edited.context.start, textStart);
    // 文章必须存在
    await assert.rejects(() => store.saveItem({ text: 'x', context: { articleId: 'a_missing' } }), /文章不存在/);
    // 词句删除 → 恢复
    await store.deleteItem(forced.id);
    assert.ok(store.list().items.find((item) => item.id === forced.id).deletedAt);
    await store.restoreEntry('item', forced.id);
    assert.equal(store.list().items.find((item) => item.id === forced.id).deletedAt, null);
    // 删除文章 withItems：未删除词句一并入回收站
    await store.deleteArticle(article.id, { withItems: true });
    const after = store.list();
    assert.ok(after.articles[0].deletedAt);
    assert.ok(after.items.every((item) => item.deletedAt), 'withItems 应把词句一并移入回收站');
    // 彻底删除文章：连词句一起移除
    const purged = await store.purgeEntry('article', article.id);
    assert.equal(purged.items, 2);
    assert.equal(store.list().items.length, 0);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语复习：反馈推进、防重复点击幂等与每日统计', async () => {
  const { dataDir, store, clock } = tempStore();
  try {
    const article = await store.saveArticle(ARTICLE);
    const item = await store.saveItem({
      text: 'salinity', context: { articleId: article.id, start: 10, end: 18 },
    });
    // 记得 → box1，间隔 2 天后到期
    const first = await store.grade({ id: item.id, grade: 'remember' });
    assert.equal(first.repeated, false);
    assert.equal(first.review.box, 1);
    assert.equal(first.review.due, '2026-10-26');
    // 2 秒内重复反馈：幂等，不推进
    const repeated = await store.grade({ id: item.id, grade: 'remember' });
    assert.equal(repeated.repeated, true);
    assert.equal(repeated.review.box, 1);
    // 时间前进 3 秒后反馈有效；忘记 → 归 0
    clock.now = new Date('2026-10-24T10:00:03Z');
    const second = await store.grade({ id: item.id, grade: 'forgot' });
    assert.equal(second.repeated, false);
    assert.equal(second.review.box, 0);
    assert.equal(second.review.due, '2026-10-25');
    // 每日统计 + 持久化（重启后仍在）
    const listed = store.list();
    assert.equal(listed.reviewedLog['2026-10-24'], 2);
    const reopened = createEnglishStore({ dataDir, moduleIds: ['english'] });
    assert.equal(reopened.list().reviewedLog['2026-10-24'], 2);
    assert.equal(reopened.list().items[0].review.box, 0);
    // 回收站中的词句不能反馈
    await store.deleteItem(item.id);
    await assert.rejects(() => store.grade({ id: item.id, grade: 'remember' }), /不存在或已删除/);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语导出导入：先预览再合并、编号冲突生成副本、来源文章重映射', async () => {
  const source = tempStore();
  const target = tempStore();
  try {
    const article = await source.store.saveArticle(ARTICLE);
    await source.store.saveItem({
      text: 'salinity', meaning: '盐度', context: { articleId: article.id, start: 0, end: 8, sentence: 'Scientists measure salinity every year.' },
    });
    const bundle = source.store.buildExport();
    assert.equal(bundle.format, 'study-tools/english-export');
    assert.equal(bundle.articles.length, 1);
    assert.equal(bundle.items.length, 1);
    // 非法文件拒绝
    assert.throws(() => target.store.parseImport({ format: '别的软件' }), /不是有效的英语模块导出文件/);
    const parsed = target.store.parseImport(JSON.parse(JSON.stringify(bundle)));
    assert.equal(parsed.preview.articles, 1);
    assert.equal(parsed.preview.items, 1);
    assert.equal(parsed.preview.articleConflicts, 0);
    assert.equal(parsed.preview.orphanItems, 0);
    const applied = await target.store.applyImport(parsed.bundle);
    assert.deepEqual(applied, { articles: 1, items: 1, translations: 0 });
    const importedItem = target.store.list().items[0];
    const importedArticle = target.store.list().articles[0];
    assert.equal(importedItem.context.articleId, importedArticle.id, '词句应指向导入后的文章编号');
    // 再次导入：冲突 → 副本
    const again = target.store.parseImport(JSON.parse(JSON.stringify(bundle)));
    assert.equal(again.preview.articleConflicts, 1);
    assert.equal(again.preview.itemConflicts, 1);
    await target.store.applyImport(again.bundle);
    assert.equal(target.store.list().articles.length, 2);
    assert.equal(target.store.list().items.length, 2);
    // 复习状态随导出迁移
    const review = target.store.list().items[0].review;
    assert.ok(DATE_PATTERN_OK(review.due));
    // 悬空引用：指向不存在文章的词句导入后 articleId 置空
    const orphan = target.store.parseImport({
      format: 'study-tools/english-export', version: 1, exportedAt: '2026-10-24T00:00:00.000Z',
      articles: [],
      items: [{ id: 'w_orphan', text: 'drift', context: { articleId: 'a_nowhere', start: 0, end: 5 }, review: { box: 2 } }],
    });
    assert.equal(orphan.preview.orphanItems, 1);
    await target.store.applyImport(orphan.bundle);
    assert.equal(target.store.list().items.find((item) => item.text === 'drift').context.articleId, null);
  } finally {
    fs.rmSync(source.dataDir, { recursive: true, force: true });
    fs.rmSync(target.dataDir, { recursive: true, force: true });
  }
});

const DATE_PATTERN_OK = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);

test('英语文本文件解码：UTF-8、UTF-16LE 与 GB18030 自动识别', () => {
  const utf8 = Buffer.from('The ocean shapes weather. 海洋', 'utf8');
  assert.equal(decodeTextFile(utf8).encoding, 'utf-8');
  assert.equal(decodeTextFile(utf8).text, 'The ocean shapes weather. 海洋');
  // 带 BOM
  const withBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), utf8]);
  assert.equal(decodeTextFile(withBom).text, 'The ocean shapes weather. 海洋');
  // UTF-16LE with BOM
  const utf16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hello 海洋', 'utf16le')]);
  assert.equal(decodeTextFile(utf16).encoding, 'utf-16le');
  assert.equal(decodeTextFile(utf16).text, 'Hello 海洋');
  // GB18030（“中文”= D6 D0 CE C4），无有效 UTF-8 序列
  const gbk = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
  assert.equal(decodeTextFile(gbk).encoding, 'gb18030');
  assert.equal(decodeTextFile(gbk).text, '中文');
});

test('英语种子文章：全新数据目录自动播种，删除后不复活', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'english-seed-'));
  try {
    const seed = require('../desktop/english-seed.cjs');
    assert.ok(seed[0].text.includes('notice board'), '原创示例文章正文应已内置');
    assert.ok(seed[0].text.includes('kindergarten') && seed[0].text.includes('towers'), '示例应保留原形和词形还原的词卡演示');
    const store = createEnglishStore({ dataDir, moduleIds: ['english'], seedArticles: seed });
    const listed = store.list();
    assert.equal(listed.articles.length, 1);
    assert.equal(listed.articles[0].id, 'a_sample_kindergarten');
    assert.equal(listed.articles[0].charCount, seed[0].text.length);
    assert.equal(listed.items.length, 0, '种子只含文章，不含词句');
    // 用户把示例文章移入回收站并彻底删除后，重启（重建 store）不应复活。
    await store.deleteArticle('a_sample_kindergarten', {});
    await store.purgeEntry('article', 'a_sample_kindergarten');
    const reopened = createEnglishStore({ dataDir, moduleIds: ['english'], seedArticles: seed });
    assert.equal(reopened.list().articles.length, 0, '彻底删除后不应重新播种');
    // 不传种子的存储保持空列表（测试与既有行为兼容）。
    const empty = createEnglishStore({ dataDir: path.join(dataDir, 'plain'), moduleIds: ['english'] });
    assert.equal(empty.list().articles.length, 0);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语桥接：仅信任英语页面；词句存随心记、复习任务走学习计划确认流', async () => {
  const { dataDir, store } = tempStore();
  const handlers = new Map();
  const trusted = { valid: true };
  const manifest = [
    { id: 'english', name: '英语阅读', subject: '英语', shortcuts: [{ label: '阅读文章', route: '/read' }] },
    { id: 'notes', name: '随心记', subject: '学习管理', kind: 'tool', shortcuts: [] },
  ];
  const notesStore = createNotesStore({ dataDir: path.join(dataDir, 'notes'), moduleIds: ['english'] });
  let plannerDraft = null;
  let opened = null;
  const dialog = {
    showSaveDialog: async (_window, _options) => ({ canceled: false, filePath: path.join(dataDir, 'export.flashenglish.json') }),
    showOpenDialog: async (_window, { title }) => {
      if (title === '导入文章文件') {
        const file = path.join(dataDir, 'sample.txt');
        fs.writeFileSync(file, Buffer.from([0xd6, 0xd0, 0xce, 0xc4]));
        return { canceled: false, filePaths: [file] };
      }
      return { canceled: false, filePaths: [path.join(dataDir, 'export.flashenglish.json')] };
    },
  };
  registerEnglishBridge({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    store, dialog, manifest, notesStore,
    isTrusted: (event) => event === trusted,
    createPlannerTask: async (draft) => { plannerDraft = draft; return { ok: true, id: 't1' }; },
    openModule: (id, route) => { opened = { id, route }; return { ok: true }; },
    getWindow: () => null,
  });
  try {
    await assert.rejects(async () => handlers.get('english:list')({}), /不可信/);
    const article = await handlers.get('english:save-article')(trusted, ARTICLE);
    const listed = await handlers.get('english:list')(trusted);
    assert.equal(listed.articles.length, 1);
    assert.equal(listed.today, '2026-10-24');

    // 词句 → 随心记（主进程直调笔记存储，subject 固定英语）
    const savedNote = await handlers.get('english:save-note')(trusted, {
      title: 'salinity — 盐度', body: '> Scientists measure salinity every year.', tags: ['#生词', '海洋'],
      link: { moduleId: 'english', route: '/vocab', label: '词句本 · salinity' },
    });
    assert.equal(savedNote.ok, true);
    const notesListed = notesStore.list();
    assert.equal(notesListed.notes.length, 1);
    assert.equal(notesListed.notes[0].subject, '英语');
    assert.deepEqual(notesListed.notes[0].tags, ['生词', '海洋']);
    assert.equal(notesListed.notes[0].link.moduleId, 'english');
    await assert.rejects(async () => handlers.get('english:save-note')(trusted, { title: '  ' }), /标题/);

    // 复习任务：桥接层校验后交给学习计划创建流程
    await assert.rejects(async () => handlers.get('english:add-review-task')(trusted, { title: 'x', priority: 9 }), /优先级/);
    const task = await handlers.get('english:add-review-task')(trusted, { title: '复习：英语到期词句 3 个', priority: 2, dueDate: '2026-10-26', tags: ['英语'] });
    assert.deepEqual(task, { ok: true, id: 't1' });
    assert.deepEqual(plannerDraft, { title: '复习：英语到期词句 3 个', priority: 2, dueDate: '2026-10-26', tags: ['英语'], isQuick: false });

    // 模块跳转校验
    await handlers.get('english:open-module')(trusted, 'notes', '/');
    assert.deepEqual(opened, { id: 'notes', route: '/' });
    await assert.rejects(async () => handlers.get('english:open-module')(trusted, '未知', undefined), /未知的学习模块/);

    // TXT 文件导入：GBK 解码、大小与空文件检查
    const picked = await handlers.get('english:pick-text-file')(trusted);
    assert.equal(picked.encoding, 'gb18030');
    assert.equal(picked.text, '中文');
    // 导出 → 导入预览 → 无令牌确认被拒
    const exported = await handlers.get('english:export')(trusted);
    assert.equal(exported.canceled, false);
    const preview = await handlers.get('english:import-pick')(trusted);
    assert.equal(preview.articles, 1);
    await assert.rejects(async () => handlers.get('english:import-confirm')(trusted, '错误令牌'), /失效/);
    const imported = await handlers.get('english:import-confirm')(trusted, preview.token);
    assert.deepEqual(imported, { articles: 1, items: 0, translations: 0 });
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

async function staleCardFixture() {
  const fixture = tempStore();
  const article = await fixture.store.saveArticle({ title: '定位测试', text: 'Ocean water is blue.' });
  const item = await fixture.store.saveItem({
    text: 'Ocean', meaning: '海洋',
    context: { articleId: article.id, start: 0, end: 5, sentence: article.text },
  });
  await fixture.store.grade({ id: item.id, grade: 'remember' });
  await fixture.store.saveArticle({ id: article.id, title: article.title, text: 'River water is clear.' });
  assert.equal(fixture.store.list().items[0].context.stale, true, '夹具先产生真实的定位失效');
  return { ...fixture, article, item };
}

test('英语定位回归：仅改失效词卡释义不解锁旧偏移，显式有效重定位才恢复', async () => {
  const { dataDir, store, article, item } = await staleCardFixture();
  try {
    const before = store.list().items[0];
    await store.saveItem({ id: item.id, text: item.text, meaning: '更新后的海洋释义' });
    const edited = store.list().items[0];
    assert.equal(edited.context.stale, true, '仅改释义不能恢复指向 River 的旧偏移');
    assert.deepEqual(edited.review, before.review, '编辑不能改变复习排期');
    assert.equal(edited.context.articleHash, before.context.articleHash);
    const reopened = createEnglishStore({ dataDir });
    assert.equal(reopened.list().items[0].context.stale, true, '失效保护必须落盘');
    const relocated = await store.saveItem({
      id: item.id, text: 'River', meaning: '河流',
      context: { articleId: article.id, start: 0, end: 5, sentence: 'River water is clear.' },
    });
    assert.equal(relocated.context.stale, undefined, '用户明确修正为有效范围后允许恢复');
    assert.deepEqual(relocated.review, before.review);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语定位回归：备份往返保留失效标记和复习状态，不误解锁原文定位', async () => {
  const source = await staleCardFixture();
  const target = tempStore();
  try {
    const before = source.store.list().items[0];
    const exported = source.store.buildExport();
    assert.equal(exported.items[0].context.stale, true);
    await target.store.applyImport(target.store.parseImport(exported).bundle);
    const imported = createEnglishStore({ dataDir: target.dataDir }).list().items[0];
    assert.equal(imported.context.stale, true, '导入不能把失效定位当作有效定位');
    assert.deepEqual(imported.review, before.review);
    assert.equal(imported.context.articleHash, before.context.articleHash);
  } finally {
    fs.rmSync(source.dataDir, { recursive: true, force: true });
    fs.rmSync(target.dataDir, { recursive: true, force: true });
  }
});

test('英语导入回归：冲突副本的摘录来源按完整映射指向导入原文', async () => {
  const source = tempStore();
  const target = tempStore();
  try {
    const original = await source.store.saveArticle({ id: 'a_original', title: '导入来源', text: 'Ocean water is blue.' });
    await source.store.saveArticle({
      id: 'a_excerpt', kind: 'excerpt', title: '导入摘录', text: 'Ocean water',
      sourceRef: { articleId: original.id, start: 0, end: 11, docHash: original.contentHash, sentence: original.text },
    });
    await target.store.saveArticle({ id: original.id, title: '用户原文', text: 'Different user text.' });
    const exported = source.store.buildExport();
    exported.articles.reverse(); // 摘录先于来源，映射也必须完整。
    await target.store.applyImport(target.store.parseImport(exported).bundle);
    const listed = target.store.list();
    const imported = listed.articles.find(entry => entry.title === original.title);
    const excerpt = listed.articles.find(entry => entry.id === 'a_excerpt');
    assert.equal(excerpt.sourceRef.articleId, imported.id, '摘录不能误指向用户已有同编号文章');
    assert.equal(excerpt.sourceRef.docHash, imported.contentHash);
    assert.equal(listed.articles.find(entry => entry.id === original.id).text, 'Different user text.');
  } finally {
    fs.rmSync(source.dataDir, { recursive: true, force: true });
    fs.rmSync(target.dataDir, { recursive: true, force: true });
  }
});

test('英语恢复回归：同删除时间的其他文章词卡不随当前文章恢复', async () => {
  const { dataDir, store } = tempStore();
  try {
    const a = await store.saveArticle({ title: '来源甲', text: 'Alpha.' });
    const b = await store.saveArticle({ title: '来源乙', text: 'Bravo.' });
    const cardA = await store.saveItem({ text: 'Alpha', context: { articleId: a.id, start: 0, end: 5 } });
    const cardB = await store.saveItem({ text: 'Bravo', context: { articleId: b.id, start: 0, end: 5 } });
    await store.deleteArticle(a.id, { withItems: true });
    await store.deleteItem(cardB.id);
    const restored = await store.restoreEntry('article', a.id);
    const listed = store.list();
    assert.equal(listed.items.find(entry => entry.id === cardA.id).deletedAt, null);
    assert.ok(listed.items.find(entry => entry.id === cardB.id).deletedAt, '其他文章的独立删除必须保留');
    assert.equal(restored.items, 1, '仅计入真实随当前文章恢复的卡片');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语恢复回归：同篇同时间独立删除的词卡不随文章恢复', async () => {
  const { dataDir, store } = tempStore();
  try {
    const article = await store.saveArticle({ title: '同篇来源', text: 'Alpha Bravo.' });
    const independent = await store.saveItem({ text: 'Alpha', context: { articleId: article.id, start: 0, end: 5 } });
    const cascade = await store.saveItem({ text: 'Bravo', context: { articleId: article.id, start: 6, end: 11 } });
    await store.deleteItem(independent.id);
    await store.deleteArticle(article.id, { withItems: true });
    const restored = await store.restoreEntry('article', article.id);
    const listed = store.list();
    assert.ok(listed.items.find(entry => entry.id === independent.id).deletedAt, '同篇独立删除不等于级联删除');
    assert.equal(listed.items.find(entry => entry.id === cascade.id).deletedAt, null);
    assert.equal(restored.items, 1);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语恢复回归：旧无级联标记记录不猜测恢复，仍可手动恢复词卡', async () => {
  const { dataDir, store } = tempStore();
  try {
    const article = await store.saveArticle({ title: '旧格式来源', text: 'Legacy card.' });
    const item = await store.saveItem({ text: 'Legacy', context: { articleId: article.id, start: 0, end: 6 } });
    await store.deleteArticle(article.id, { withItems: true });
    const file = path.join(dataDir, 'english.json');
    const legacy = JSON.parse(fs.readFileSync(file, 'utf8'));
    delete legacy.items[0].deletedWithArticleAt;
    fs.writeFileSync(file, JSON.stringify(legacy)); // 仅构造隔离旧格式夹具。
    const reopened = createEnglishStore({ dataDir });
    const restored = await reopened.restoreEntry('article', article.id);
    assert.ok(reopened.list().items[0].deletedAt, '缺少可靠级联归属时保守留在回收站');
    assert.equal(restored.items, 0);
    await reopened.restoreEntry('item', item.id);
    assert.equal(reopened.list().items[0].deletedAt, null, '旧卡片可继续单独恢复');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语恢复回归：级联后再次明确删除的词卡不自动恢复', async () => {
  const { dataDir, store } = tempStore();
  try {
    const article = await store.saveArticle({ title: '明确删除来源', text: 'Alpha.' });
    const item = await store.saveItem({ text: 'Alpha', context: { articleId: article.id, start: 0, end: 5 } });
    await store.deleteArticle(article.id, { withItems: true });
    await store.deleteItem(item.id);
    await store.restoreEntry('article', article.id);
    assert.ok(store.list().items[0].deletedAt, '独立删除必须撤销旧级联归属');
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});

test('英语导入回归：确认时重新分配冲突 ID，学习操作不覆盖预览后产生的用户状态', async () => {
  const { dataDir, store } = tempStore();
  try {
    const parsed = store.parseImport({
      format: 'study-tools/english-export', version: 2,
      articles: [
        { id: 'a_pending_excerpt', kind: 'excerpt', title: '导入摘录', text: 'Imported', sourceRef: { articleId: 'a_pending', start: 0, end: 8 } },
        { id: 'a_pending', title: '导入文章', text: 'Imported text.' },
      ],
      items: [{ id: 'w_pending', text: 'Imported', context: { articleId: 'a_pending', start: 0, end: 8 }, review: { box: 2, due: '2026-10-28' } }],
      translations: [{ docId: 'a_pending', targetLang: 'zh-CN', paras: { 'sha256:abc': { text: '导入的译文' } } }],
      suggests: [{ docId: 'a_pending', items: [{ category: 'grammar', original: 'Imported', suggestion: 'Revised', reason: '测试建议' }] }],
    });
    const pendingBefore = structuredClone(parsed.bundle);
    const user = await store.saveArticle({ id: 'a_pending', title: '用户原文', text: 'User text.' });
    await store.saveProgress({ id: user.id, offset: 0.73 });
    const userCard = await store.saveItem({ id: 'w_pending', text: 'User', context: { articleId: user.id, start: 0, end: 4 } });
    await store.grade({ id: userCard.id, grade: 'remember' });
    const userReview = store.list().items.find(entry => entry.id === userCard.id).review;
    await store.applyImport(parsed.bundle);
    let listed = store.list();
    const imported = listed.articles.find(entry => entry.title === '导入文章');
    await store.saveProgress({ id: imported.id, offset: 0.2 });
    listed = store.list();
    assert.equal(listed.articles.find(entry => entry.title === '用户原文').progress.offset, 0.73,
      '导入后的学习操作不能写到用户已有文章');
    assert.equal(new Set(listed.articles.map(entry => entry.id)).size, listed.articles.length);
    assert.equal(new Set(listed.items.map(entry => entry.id)).size, listed.items.length);
    const importedCard = listed.items.find(entry => entry.text === 'Imported');
    assert.equal(importedCard.context.articleId, imported.id);
    assert.equal(listed.articles.find(entry => entry.kind === 'excerpt').sourceRef.articleId, imported.id);
    assert.equal(listed.translations[0].docId, imported.id);
    assert.equal(listed.suggests[0].docId, imported.id);
    await store.grade({ id: importedCard.id, grade: 'forgot' });
    assert.deepEqual(store.list().items.find(entry => entry.id === userCard.id).review, userReview);
    assert.deepEqual(parsed.bundle, pendingBefore, '合并不能修改待确认包，失败重试和内置包缓存保持安全');
    const reopened = createEnglishStore({ dataDir }).list();
    assert.equal(reopened.articles.find(entry => entry.id === user.id).progress.offset, 0.73);
  } finally { fs.rmSync(dataDir, { recursive: true, force: true }); }
});
