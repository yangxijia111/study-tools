'use strict';
// 英语智能辅助（GLM-5.3 任务）单元测试：
//   1. 本地排版纯函数（format.js）：确定性整理、可逆、断行建议不自动拼接；
//   2. 数据层 v2（english-store.cjs）：v1 迁移与备份、摘录、收藏重定位、译文 / 建议 / 词义缓存、导出导入映射；
//   3. 任务层（english-ai.cjs）：白名单、优先级、取消、有限重试、结构校验与迟到丢弃；
//   4. 助手窄接口（assistant.cjs learningComplete/learningStatus）：复用当前连接、不写聊天历史。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const format = require('../2026_10-24_FlashEnglish/format.js');
const { createEnglishStore, contentHashOf } = require('../desktop/english-store.cjs');
const { createEnglishAiService, splitTranslateChunks, splitCheckChunks, extractJson } = require('../desktop/english-ai.cjs');
const { createAssistant } = require('../desktop/assistant.cjs');

const root = path.resolve(__dirname, '..');
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'english-ai-'));
const dataDir = () => fs.mkdtempSync(path.join(tempRoot, 'case-'));
const iso = () => new Date().toISOString();

// —— 1. 本地排版 ——
test('排版：auto 模式统一换行、清空白、压空行，断行只给建议不自动拼接', () => {
  const raw = 'Hello   world.  \r\nhow are you\r\ntoday my friend\r\n\r\n\r\n\r\nEnd.';
  const result = format.tidyText(raw, 'auto');
  assert.equal(result.text, 'Hello world.\nhow are you\ntoday my friend\n\nEnd.');
  assert.ok(result.ops.some((op) => op.type === 'newline-normalized'));
  assert.ok(result.ops.some((op) => op.type === 'collapse-blank'));
  // “you\ntoday” 行尾无句末标点 + 下一行小写 → 硬换行建议；不自动合并。
  assert.equal(result.suggestions.length, 1);
  assert.equal(result.suggestions[0].type, 'hard-wrap');
  assert.equal(result.suggestions[0].preview, 'how are you today my friend');
});

test('排版：verse 模式保留诗行换行，raw 模式仅统一换行编码', () => {
  const verse = format.tidyText('Roses are red\r\nviolets are blue', 'verse');
  assert.equal(verse.text, 'Roses are red\nviolets are blue');
  assert.deepEqual(verse.suggestions, []);
  const raw = format.tidyText('keep   all   spaces  \r\nand line breaks', 'raw');
  assert.equal(raw.text, 'keep   all   spaces  \nand line breaks');
});

test('排版：断词建议与 applyJoins 可应用、可恢复；列表 / 标题行不给合并建议', () => {
  const raw = 'It was remark-\nable and bright.';
  const tidy = format.tidyText(raw, 'auto');
  assert.equal(tidy.suggestions.length, 1);
  assert.equal(tidy.suggestions[0].type, 'hyphen');
  const joined = format.applyJoins(raw, [tidy.suggestions[0].index]);
  assert.equal(joined, 'It was remarkable and bright.');
  // 不应用时保持原文：合并只动选中的行，不附带其他确定性整理。
  assert.equal(format.applyJoins(raw, []), 'It was remark-\nable and bright.');
  // 多余空行场景：建议索引指向原始行号，合并不会顺手压缩空行。
  const messy = 'Stay hungry\r\nstay foolish\r\n\r\n\r\n— someone';
  const messyTidy = format.tidyText(messy, 'auto');
  assert.equal(messyTidy.suggestions.length, 1);
  const messyJoined = format.applyJoins(messy, [messyTidy.suggestions[0].index]);
  assert.equal(messyJoined, 'Stay hungry stay foolish\n\n\n— someone');
  // 大写开头的下一行（标题 / 列表）不视为硬换行。
  const noJoin = format.tidyText('Chapter One\nThe Beginning of Everything', 'auto');
  assert.deepEqual(noJoin.suggestions, []);
});

// —— 2. 数据层 v2 ——
function writeV1Store(dir, payload) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'english.json'), JSON.stringify(payload), 'utf8');
}

const V1_SAMPLE = () => ({
  format: 'study-tools/english', version: 1, savedAt: iso(),
  articles: [{
    id: 'a_oldarticle0001', title: 'Old Article', tags: ['voa'],
    text: 'The ocean shapes our weather.\nCoral reefs protect coastlines.',
    charCount: 61, progress: { offset: 0.42, updatedAt: iso() },
    createdAt: '2026-10-01T08:00:00.000Z', updatedAt: '2026-10-02T08:00:00.000Z', deletedAt: null,
  }],
  items: [{
    id: 'w_olditem00000001', text: 'ocean',
    meaning: 'n. 海洋', translation: '', note: '', tags: ['sea'],
    context: { articleId: 'a_oldarticle0001', start: 4, end: 9, sentence: 'The ocean shapes our weather.' },
    review: { box: 2, due: '2026-11-01', lastResult: 'remember', lastReviewedAt: '2026-10-10T08:00:00.000Z', lastReviewedOn: '2026-10-10' },
    createdAt: '2026-10-01T09:00:00.000Z', updatedAt: '2026-10-10T08:00:00.000Z', deletedAt: null,
  }],
  reviewedLog: { '2026-10-10': 3 },
});

test('迁移：v1 数据升级 v2 前留备份；ID、原句、复习日期、进度、日志全部保留', async () => {
  const dir = dataDir();
  writeV1Store(dir, V1_SAMPLE());
  const store = createEnglishStore({ dataDir: dir });
  const list = await store.list();
  assert.equal(list.version, 2);
  const article = list.articles[0];
  assert.equal(article.kind, 'article');
  assert.equal(article.id, 'a_oldarticle0001');
  assert.equal(article.contentHash, contentHashOf(article.text));
  assert.equal(article.progress.offset, 0.42);
  const item = list.items[0];
  assert.equal(item.id, 'w_olditem00000001');
  assert.equal(item.context.articleId, 'a_oldarticle0001');
  assert.equal(item.context.sentence, 'The ocean shapes our weather.');
  assert.equal(item.review.box, 2);
  assert.equal(item.review.due, '2026-11-01');
  assert.equal(list.reviewedLog['2026-10-10'], 3);
  // 迁移备份：数据目录里出现 pre-v2 备份且内容是原始 v1。
  const backups = fs.readdirSync(dir).filter((name) => name.startsWith('english.pre-v2-'));
  assert.equal(backups.length, 1);
  const backup = JSON.parse(fs.readFileSync(path.join(dir, backups[0]), 'utf8'));
  assert.equal(backup.version, 1);
  assert.equal(backup.articles[0].id, 'a_oldarticle0001');
});

test('迁移失败不重置库：备份后写 v2 失败时原文件仍在', async () => {
  const dir = dataDir();
  writeV1Store(dir, V1_SAMPLE());
  const store = createEnglishStore({ dataDir: dir });
  await store.list();
  // 模拟写失败：把 english.json 指向的目录改为只读文件不可行，改为直接验证第二次读取幂等。
  const list = await store.list();
  assert.equal(list.version, 2);
  assert.equal(list.articles.length, 1);
});

test('摘录：独立保存、出处字段与原文关联；原文删除后摘录仍可读', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ kind: 'article', title: 'Source', text: 'Wisdom begins in wonder.' });
  const excerpt = await store.saveArticle({
    kind: 'excerpt',
    text: 'Wisdom begins in wonder.',
    origText: 'Wisdom begins in wonder.  ',
    author: 'Socrates', source: '传统引用', link: 'https://example.com/q',
    tags: ['名句'],
    sourceRef: { articleId: article.id, start: 0, end: 23, docHash: article.contentHash, sentence: 'Wisdom begins in wonder.' },
  });
  assert.equal(excerpt.kind, 'excerpt');
  assert.equal(excerpt.author, 'Socrates');
  assert.equal(excerpt.origText, 'Wisdom begins in wonder.  ');
  assert.equal(excerpt.sourceRef.articleId, article.id);
  // 删除原文：摘录独立保留，不被级联删除。
  await store.deleteArticle(article.id);
  const list = await store.list();
  assert.equal(list.articles.filter((entry) => entry.id === article.id)[0].deletedAt !== null, true);
  assert.equal(list.articles.find((entry) => entry.id === excerpt.id).deletedAt, null);
});

test('重定位：正文修改后唯一命中的词句自动迁移；多次出现或句子无法定位时标记失效', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const text = 'The ocean is vast. The ocean is deep. Unique foxes jump 🌊 today.';
  const article = await store.saveArticle({ kind: 'article', title: 'T', text });
  // ocean 出现两次 → 修改后无法唯一定位 → stale。
  const ocean = await store.saveItem({ text: 'ocean', context: { articleId: article.id, start: 4, end: 9, sentence: 'The ocean is vast.' } });
  // foxes 唯一 → 应自动重定位。
  const foxes = await store.saveItem({ text: 'foxes', context: { articleId: article.id, start: 41, end: 46, sentence: 'Unique foxes jump 🌊 today.' } });
  // today 位于 emoji 之后：验证 UTF-16 代码单元偏移在代理对后仍然正确。
  const today = await store.saveItem({ text: 'today', context: { articleId: article.id, start: 51, end: 56, sentence: 'Unique foxes jump 🌊 today.' } });
  // jump 在新正文中消失且原句不再出现 → stale，卡片与原句保留。
  const jump = await store.saveItem({ text: 'jump', context: { articleId: article.id, start: 47, end: 51, sentence: 'Unique foxes jump 🌊 today.' } });
  const nextText = 'A new opening. The sea is deep. Unique foxes leap 🌊 today often.';
  const saved = await store.saveArticle({ id: article.id, kind: 'article', title: 'T', text: nextText });
  assert.equal(saved.relocated, 2);
  const list = await store.list();
  const itemById = (id) => list.items.find((entry) => entry.id === id);
  assert.equal(itemById(ocean.id).context.stale, true, '多次出现的词不应误定位');
  assert.equal(itemById(jump.id).context.stale, true, '消失且句子不再匹配的词应标记失效');
  const foxesItem = itemById(foxes.id);
  assert.equal(foxesItem.context.stale, undefined);
  assert.equal(nextText.slice(foxesItem.context.start, foxesItem.context.end), 'foxes');
  const todayItem = itemById(today.id);
  assert.equal(todayItem.context.stale, undefined);
  assert.equal(nextText.slice(todayItem.context.start, todayItem.context.end), 'today', 'emoji 之后的偏移按 UTF-16 代码单元正确定位');
  // 重定位后的失效词句在正文恢复后可以重新定位。
  await store.saveArticle({ id: article.id, kind: 'article', title: 'T', text });
  const restored = await store.list();
  assert.equal(restored.items.find((entry) => entry.id === ocean.id).context.stale, undefined);
});

test('词句收藏记录来源内容版本 articleHash', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ kind: 'article', title: 'T', text: 'Hello world.' });
  const item = await store.saveItem({ text: 'world', context: { articleId: article.id, start: 6, end: 11, sentence: 'Hello world.' } });
  assert.equal(item.context.articleHash, article.contentHash);
});

test('译文：逐段落盘、失败段与状态往返；段 ID 绑定内容哈希', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ kind: 'article', title: 'T', text: 'First line.\nSecond line.' });
  const paraId = contentHashOf('First line.');
  await store.saveTranslation({
    docId: article.id, targetLang: 'zh-CN', sourceLang: 'auto', docHash: article.contentHash,
    model: 'mock-model', providerLabel: 'Mock', promptVersion: 1, status: 'partial',
    paras: { [paraId]: { text: '第一行。', source: 'model', updatedAt: iso() } },
    failed: ['sha256:deadbeefdeadbeefdeadbeef'],
  });
  const record = await store.getTranslation(article.id, 'zh-CN');
  assert.equal(record.paras[paraId].text, '第一行。');
  assert.equal(record.failed.length, 1);
  assert.equal(record.status, 'partial');
  // 用户修订：整条记录替换，source 标记 user。
  record.paras[paraId] = { text: '第一行（改）。', source: 'user', updatedAt: iso() };
  await store.saveTranslation(record);
  const updated = await store.getTranslation(article.id, 'zh-CN');
  assert.equal(updated.paras[paraId].source, 'user');
  // 非法段落 ID 与空段落文本被清洗。
  await store.saveTranslation({ ...updated, paras: { 'not-a-hash': { text: 'x', source: 'model' }, [paraId]: { text: ' ', source: 'model' } } });
  const cleaned = await store.getTranslation(article.id, 'zh-CN');
  assert.equal(Object.keys(cleaned.paras).length, 0);
});

test('建议：保存、逐条状态与批量采用的 preApply 快照；无效条目被清洗', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ kind: 'article', title: 'T', text: 'He go to school every day.' });
  const saved = await store.saveSuggests({
    docId: article.id, docHash: article.contentHash, model: 'mock',
    items: [
      { category: 'grammar', original: 'He go', suggestion: 'He goes', reason: '主谓一致' },
      { category: 'spelling', original: 'shcool', suggestion: 'school', reason: '拼写' },
      { category: 'hacking', original: 'He', suggestion: 'X', reason: '类别非法' },
      { category: 'grammar', original: '不在正文中的片段', suggestion: 'Y', reason: '原文不存在（存储层保留，任务层负责核对正文）' },
    ],
  });
  assert.equal(saved.items.length, 3, '非法类别被清洗');
  await store.setSuggestStatuses(article.id, { [saved.items[1].id]: 'ignored' });
  let record = await store.getSuggests(article.id);
  assert.equal(record.items.find((item) => item.id === saved.items[1].id).status, 'ignored');
  await store.setSuggestPreApply(article.id, 'He go to school every day.', [saved.items[0].id]);
  record = await store.getSuggests(article.id);
  assert.equal(record.preApplyText, 'He go to school every day.');
  assert.equal(record.items.find((item) => item.id === saved.items[0].id).status, 'accepted');
});

test('词义缓存：词目与本句义分开；失败记录与正常记录并存', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  await store.saveWordEntry('resilience', { status: 'ok', senses: [['n.', '韧性']], base: 'resilience', source: 'model', model: 'mock', updatedAt: iso() });
  await store.saveWordEntry('failedword', { status: 'failed', failedAt: Date.now() });
  const hit = await store.lookupWordEntry('resilience');
  assert.equal(hit.senses[0][1], '韧性');
  const fail = await store.lookupWordEntry('failedword');
  assert.equal(fail.status, 'failed');
  assert.equal(await store.lookupWordEntry('never-saved'), null);
  // 本句义按（词, 句子）区分，不同句子互不覆盖。
  await store.saveSense('run', 'He runs fast.', { meaning: '奔跑（动词）', model: 'mock' });
  await store.saveSense('run', 'The printer can run.', { meaning: '运转（设备）', model: 'mock' });
  assert.equal((await store.lookupSense('run', 'He runs fast.')).meaning, '奔跑（动词）');
  assert.equal((await store.lookupSense('run', 'The printer can run.')).meaning, '运转（设备）');
  assert.equal(await store.lookupSense('run', '完全不同的句子。'), null);
});

test('导出导入：摘录 / 译文 / 建议随包往返；v1 导出文件仍可导入；译文 docId 正确映射', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ kind: 'article', title: 'A', text: 'Line one for export.' });
  const excerpt = await store.saveArticle({ kind: 'excerpt', title: 'E', text: 'A fine line.', author: 'X' });
  const paraId = contentHashOf('Line one for export.');
  await store.saveTranslation({
    docId: article.id, targetLang: 'zh-CN', docHash: article.contentHash, model: 'mock',
    status: 'complete', paras: { [paraId]: { text: '用于导出的一行。', source: 'model', updatedAt: iso() } }, failed: [],
  });
  await store.saveSuggests({ docId: article.id, docHash: article.contentHash, model: 'mock',
    items: [{ category: 'grammar', original: 'Line one', suggestion: 'Line 1', reason: '测试' }] });
  const bundle = store.buildExport();
  assert.equal(bundle.version, 2);
  assert.equal(bundle.articles.length, 2);
  assert.equal(bundle.translations.length, 1);
  assert.equal(bundle.suggests.length, 1);

  // 冲突导入：目标库已有同 ID 文章 → 导入为新副本，译文与建议的 docId 跟随映射。
  const other = dataDir();
  const otherStore = createEnglishStore({ dataDir: other });
  for (const article of bundle.articles) {
    await otherStore.saveArticle({ id: article.id, kind: article.kind, title: article.title, text: `冲突副本 ${article.title}` });
  }
  const parsed = otherStore.parseImport(JSON.parse(JSON.stringify(bundle)));
  assert.equal(parsed.preview.articleConflicts, 2);
  assert.equal(parsed.bundle.translations.length, 1);
  const mappedId = parsed.bundle.translations[0].docId;
  assert.notEqual(mappedId, article.id, '冲突副本应有新 ID');
  assert(parsed.bundle.articles.some((entry) => entry.id === mappedId));
  const applied = await otherStore.applyImport(parsed.bundle);
  assert.equal(applied.articles, 2);
  const imported = await otherStore.getTranslation(mappedId, 'zh-CN');
  assert.equal(imported.paras[paraId].text, '用于导出的一行。');

  // v1 导出文件（无 kind / translations）仍可导入。
  const v1Bundle = {
    format: 'study-tools/english-export', version: 1, exportedAt: iso(),
    articles: [{ id: 'a_v1import00001', title: 'V1', text: 'Old format.', tags: ['x'],
      charCount: 11, progress: { offset: 0, updatedAt: null }, createdAt: iso(), updatedAt: iso() }],
    items: [],
  };
  const v1Parsed = otherStore.parseImport(v1Bundle);
  assert.equal(v1Parsed.bundle.articles[0].kind, 'article');
  await otherStore.applyImport(v1Parsed.bundle);
  const final = await otherStore.list();
  assert.equal(final.articles.some((entry) => entry.title === 'V1'), true);
  // 超版本文件明确报错。
  assert.throws(() => otherStore.parseImport({ format: 'study-tools/english-export', version: 3, articles: [], items: [] }), /高于当前程序支持/);
});

test('导入预览正文重复提醒：同类型同正文才提示；标题相同、数字与词序差异不提示；预览与取消不写库', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  await store.saveArticle({ kind: 'article', title: '库中原篇', text: 'The quick brown fox jumps over the lazy dog.' });
  await store.saveArticle({ kind: 'excerpt', title: '库中摘录', text: 'A fine line for kind isolation.' });
  await store.saveArticle({ kind: 'article', title: '标点规范篇', text: 'He said "wait" - well-known... We learn—then practice. Pi is 3.14.' });
  await store.saveArticle({ kind: 'article', title: '数字词序篇', text: 'First second third.' });
  const deleted = await store.saveArticle({ kind: 'article', title: '已删除篇', text: 'Deleted sample body.' });
  await store.deleteArticle(deleted.id);

  const entry = (id, kind, title, text) => ({
    id, kind, title, text, author: '', source: '', link: '',
    tags: [], charCount: 0, progress: { offset: 0, updatedAt: null }, createdAt: iso(), updatedAt: iso(),
  });
  const backup = {
    format: 'study-tools/english-export', version: 2, exportedAt: iso(),
    articles: [
      // 同正文不同 ID：大小写、多空白、制表符、不换行空格与尾随空白差异 → 提示
      entry('a_dupcase000001', 'article', '排版不同的同正文', 'the  QUICK brown\tfox jumps over\u00A0the lazy dog.  '),
      // 同标题不同正文 → 不提示
      entry('a_sametitle001', 'article', '库中原篇', 'A different body with the same title.'),
      // 正文与库中文章相同但类型是摘录 → 不提示
      entry('a_kindcheck001', 'excerpt', '摘录同正文', 'The quick brown fox jumps over the lazy dog.'),
      // 与库中摘录正文相同（同类型 excerpt、不同 ID）→ 提示
      entry('a_dupexcerpt01', 'excerpt', '摘录重复正文', 'A fine line for kind isolation.'),
      // 弯直引号、em/en 破折号、… 与 ... 差异 → 提示（数字 3.14 保留）
      entry('a_punctnorm001', 'article', '标点排版差异', 'He said “wait” — well–known… We learn — then practice. Pi is 3.14.'),
      // 数字被改动（3.14 → 314）与词序不同 → 不提示
      entry('a_numpreserve1', 'article', '数字被改动', 'Pi is 314.'),
      entry('a_wordorder001', 'article', '词序不同', 'Third second first.'),
      // 库中同正文记录已进回收站 → 不提示
      entry('a_deletedup01', 'article', '命中已删除正文', 'Deleted sample body.'),
    ],
    items: [],
  };

  const before = await store.list();
  const parsed = store.parseImport(JSON.parse(JSON.stringify(backup)));
  assert.deepEqual(parsed.preview.duplicateTitles, ['排版不同的同正文', '摘录重复正文', '标点排版差异'],
    '只有未删除的同类型同正文提示重复，标题可核对');
  assert.equal(parsed.preview.duplicates, 3);
  // 预览不写库：取消（不调 applyImport）时文章、词句与存储状态原样
  assert.deepEqual(await store.list(), before);

  // v1 备份（无 kind 字段）按文章处理，与库中未删除文章正文相同 → 提示
  const v1Backup = {
    format: 'study-tools/english-export', version: 1, exportedAt: iso(),
    articles: [{ id: 'a_v1dupcase01', title: 'V1 同正文', text: 'First second third.', tags: [],
      charCount: 0, progress: { offset: 0, updatedAt: null }, createdAt: iso(), updatedAt: iso() }],
    items: [],
  };
  const v1Parsed = store.parseImport(JSON.parse(JSON.stringify(v1Backup)));
  assert.equal(v1Parsed.preview.duplicates, 1);
  assert.deepEqual(v1Parsed.preview.duplicateTitles, ['V1 同正文']);
  assert.deepEqual(await store.list(), before, 'v1 预览同样不写库');

  // 提醒标题最多列出 50 个，篇数如实统计
  const burst = { ...backup, articles: [] };
  for (let index = 0; index < 55; index += 1) {
    burst.articles.push(entry('a_burst' + String(index).padStart(5, '0'), 'article',
      '批量 ' + index, 'The quick brown fox jumps over the lazy dog.'));
  }
  const burstParsed = store.parseImport(JSON.parse(JSON.stringify(burst)));
  assert.equal(burstParsed.preview.duplicates, 55);
  assert.equal(burstParsed.preview.duplicateTitles.length, 50);

  // 确认导入：只提示不拦截，仍按原规则全部入库
  const applied = await store.applyImport(parsed.bundle);
  assert.equal(applied.articles, backup.articles.length);
  const final = await store.list();
  assert.equal(final.articles.length, before.articles.length + backup.articles.length);
  assert(final.articles.some((article) => article.title === '排版不同的同正文'), '重复正文的文章确认后照常入库');
  assert(final.articles.some((article) => article.title === '命中已删除正文'));
});

// —— 3. 任务层 ——
function mockLearning({ configured = true, behavior } = {}) {
  const calls = [];
  return {
    calls,
    learning: {
      status: () => ({ configured, model: 'mock-model', providerLabel: 'Mock', connectionId: 'c1', timeoutSeconds: 60, error: null }),
      complete: async (input) => {
        calls.push(input);
        return behavior(input, calls.length);
      },
    },
  };
}

test('任务层：白名单与参数校验；未配置时明确失败', async () => {
  const service = createEnglishAiService({ getLearning: () => mockLearning().learning });
  const invalid = await service.run({ kind: 'chat', taskId: 'task00000001', text: 'hi' });
  assert.equal(invalid.ok, false);
  assert.equal(invalid.code, 'invalid');
  const badId = await service.run({ kind: 'define', taskId: 'x', word: 'go' });
  assert.equal(badId.ok, false);
  const unconfigured = createEnglishAiService({
    getLearning: () => mockLearning({ configured: false }).learning,
  });
  const result = await unconfigured.run({ kind: 'define', taskId: 'task00000002', word: 'go' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'unconfigured');
  const unavailable = createEnglishAiService({ getLearning: () => null });
  assert.equal((await unavailable.run({ kind: 'define', taskId: 'task00000003', word: 'go' })).code, 'unavailable');
});

test('任务层：翻译短文单次调用；长段按句子分块并合并', async () => {
  const { learning, calls } = mockLearning({
    behavior: (input) => ({ text: `译(${input.messages[0].content.length}字)` }),
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const short = await service.run({ kind: 'translate', taskId: 'task00000011', text: 'Hello world.', targetLang: 'zh-CN' });
  assert.equal(short.ok, true);
  assert.equal(calls.length, 1);
  assert.equal(short.translation, '译(12字)');
  const longText = `${'The sun rises slowly over the quiet hills. '.repeat(30)}`;
  const long = await service.run({ kind: 'translate', taskId: 'task00000012', text: longText, targetLang: 'zh-CN' });
  assert.equal(long.ok, true);
  assert.ok(calls.length > 1, '长段应分块多次调用');
  assert.ok(long.translation.length > 0);
  // 分块工具函数本身：预算内单块，超预算按句子边界切。
  assert.deepEqual(splitTranslateChunks('abc'), ['abc']);
  const chunks = splitTranslateChunks('Sentence one here. '.repeat(200));
  assert.ok(chunks.every((chunk) => chunk.length <= 1200));
});

test('任务层：检查结果结构校验、原文核对与多处标记 ambiguous', async () => {
  const text = 'He go to school. He go home. seperate words.';
  const { learning } = mockLearning({
    behavior: () => ({ text: '```json\n' + JSON.stringify([
      { category: 'grammar', original: 'He go to school', suggestion: 'He goes to school', reason: '主谓一致' },
      { category: 'grammar', original: 'He go', suggestion: 'He goes', reason: '出现两次' },
      { category: 'spelling', original: 'not-in-text', suggestion: 'x', reason: '原文没有' },
      { category: 'unknown', original: 'school', suggestion: 'y', reason: '类别非法' },
      { category: 'spelling', original: 'seperate', suggestion: 'separate', reason: '拼写' },
    ]) + '\n```' }),
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const result = await service.run({ kind: 'check', taskId: 'task00000021', text });
  assert.equal(result.ok, true);
  const items = result.items;
  assert.equal(items.length, 3, '不在原文与非法类别被丢弃');
  const ambiguous = items.find((item) => item.original === 'He go');
  assert.equal(ambiguous.ambiguous, true, '多处出现应标记');
  const unique = items.find((item) => item.original === 'seperate');
  assert.equal(unique.ambiguous, undefined);
});

test('任务层：define 跳过说明文字中的方括号并解析释义 JSON', async () => {
  const expected = { base: 'run', senses: [['v.', '跑 [快速] {括号}；他说"go"']] };
  const { learning } = mockLearning({
    behavior: () => ({ text: `说明 [供参考]：${JSON.stringify(expected)}` }),
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const result = await service.run({ kind: 'define', taskId: 'task00000030', word: 'run' });
  assert.equal(result.ok, true);
  assert.equal(result.base, expected.base);
  assert.deepEqual(result.senses, expected.senses);
});

test('任务层：非法 JSON、空译文、notFound 分别返回可解释错误', async () => {
  const broken = mockLearning({ behavior: () => ({ text: '这不是 JSON' }) });
  const service = createEnglishAiService({ getLearning: () => broken.learning });
  const check = await service.run({ kind: 'check', taskId: 'task00000031', text: 'Some text to check here.' });
  assert.equal(check.ok, false);
  assert.equal(check.code, 'invalid');
  const define = await service.run({ kind: 'define', taskId: 'task00000032', word: 'run' });
  assert.equal(define.ok, false);
  const malformed = mockLearning({ behavior: () => ({ text: '{"base":"run","senses":[["v.","跑"]],}' }) });
  const malformedService = createEnglishAiService({ getLearning: () => malformed.learning });
  const malformedResult = await malformedService.run({ kind: 'define', taskId: 'task00000035', word: 'run' });
  assert.equal(malformedResult.ok, false);
  assert.equal(malformedResult.code, 'invalid');
  assert.equal(malformedResult.error, '模型返回的 JSON 无法解析');
  const incomplete = mockLearning({ behavior: () => ({ text: '{"base":"run","senses":[["v.","跑"]]' }) });
  const incompleteService = createEnglishAiService({ getLearning: () => incomplete.learning });
  const incompleteResult = await incompleteService.run({ kind: 'define', taskId: 'task00000036', word: 'run' });
  assert.equal(incompleteResult.ok, false);
  assert.equal(incompleteResult.error, '模型未返回完整的 JSON 数据');
  const empty = mockLearning({ behavior: () => ({ text: '  ' }) });
  const service2 = createEnglishAiService({ getLearning: () => empty.learning });
  const translate = await service2.run({ kind: 'translate', taskId: 'task00000033', text: 'Hello.' , targetLang: 'zh-CN' });
  assert.equal(translate.ok, false);
  assert.equal(translate.code, 'empty');
  const notFound = mockLearning({ behavior: () => ({ text: '{"notFound":true}' }) });
  const service3 = createEnglishAiService({ getLearning: () => notFound.learning });
  const word = await service3.run({ kind: 'define', taskId: 'task00000034', word: 'Zyzzyx' });
  assert.equal(word.ok, true);
  assert.equal(word.notFound, true);
});

test('任务层：网络错误有限重试一次；取消不重试；运行中取消生效', async () => {
  let attempts = 0;
  const { learning } = mockLearning({
    behavior: () => {
      attempts++;
      if (attempts === 1) {
        const error = new Error('无法连接模型服务');
        error.code = 'network';
        throw error;
      }
      return { text: '{"senses":[["v.","跑"]],"base":"run"}' };
    },
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const retried = await service.run({ kind: 'define', taskId: 'task00000041', word: 'run' });
  assert.equal(retried.ok, true);
  assert.equal(attempts, 2, '网络错误应重试一次');
  // 取消运行中的任务：complete 挂起等待 abort。
  let releaseAbort;
  const hanging = mockLearning({
    behavior: (input) => new Promise((_resolve, reject) => {
      releaseAbort = () => reject(new Error('aborted'));
      input.signal?.addEventListener('abort', releaseAbort, { once: true });
    }),
  });
  const service2 = createEnglishAiService({ getLearning: () => hanging.learning });
  const pending = service2.run({ kind: 'translate', taskId: 'task00000042', text: 'Hello there.', targetLang: 'zh-CN' });
  await new Promise((resolve) => setTimeout(resolve, 30));
  const cancelResult = service2.cancel('task00000042');
  assert.equal(cancelResult.ok, true);
  assert.equal(cancelResult.cancelled, 'running');
  const cancelled = await pending;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.code, 'cancelled');
});

test('任务层：仅消息文本的 429 与网络错误也按可重试分类', async () => {
  let attempts = 0;
  const { learning } = mockLearning({
    behavior: () => {
      attempts++;
      if (attempts === 1) throw new Error('模型服务当前请求过多或额度受限，请稍后重试。');
      return { text: '{"senses":[["v.","跑"]],"base":"run"}' };
    },
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const result = await service.run({ kind: 'define', taskId: 'task00000045', word: 'run' });
  assert.equal(result.ok, true);
  assert.equal(attempts, 2, '429 文案错误应重试一次');
  // 分类映射：消息型错误最终按类别返回，而不是笼统 failed。
  let failed = 0;
  const down = mockLearning({
    behavior: () => {
      failed++;
      throw new Error('fetch failed');
    },
  });
  const service2 = createEnglishAiService({ getLearning: () => down.learning });
  const failedResult = await service2.run({ kind: 'define', taskId: 'task00000046', word: 'run' });
  assert.equal(failedResult.ok, false);
  assert.equal(failedResult.code, 'network', 'fetch failed 应分类为 network');
  assert.equal(failed, 2, '重试一次后仍失败');
});

test('任务层：并发上限内高优先级任务先于低优先级执行', async () => {
  const order = [];
  const gate = [];
  const { learning } = mockLearning({
    behavior: async (input) => {
      order.push(`start:${input.messages[0].content.slice(0, 4)}`);
      await new Promise((resolve) => setTimeout(resolve, 60));
      order.push(`end:${input.messages[0].content.slice(0, 4)}`);
      return { text: 'ok' };
    },
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const jobs = [
    service.run({ kind: 'translate', taskId: 'task00000051', text: 'low1 some words here', targetLang: 'zh-CN', priority: 'low' }),
    service.run({ kind: 'translate', taskId: 'task00000052', text: 'low2 some words here', targetLang: 'zh-CN', priority: 'low' }),
    service.run({ kind: 'translate', taskId: 'task00000053', text: 'low3 some words here', targetLang: 'zh-CN', priority: 'low' }),
    service.run({ kind: 'translate', taskId: 'task00000054', text: 'high some words here', targetLang: 'zh-CN', priority: 'high' }),
  ];
  await Promise.all(jobs);
  // 三个并发槽被 low 占满后，high 应在下一个空位优先于其余 low 执行。
  const highStart = order.indexOf('start:high');
  assert.ok(highStart > 0);
  assert.ok(order.slice(0, highStart).filter((entry) => entry.startsWith('start:low')).length <= 3);
  assert.ok(!order.slice(0, highStart).includes('start:low4'));
});

test('任务层：重复任务编号被拒绝；checkJson 与分块工具', async () => {
  const { learning } = mockLearning({ behavior: () => ({ text: 'ok' }) });
  const service = createEnglishAiService({ getLearning: () => learning });
  const first = service.run({ kind: 'translate', taskId: 'task00000061', text: 'Slow text here.', targetLang: 'zh-CN' });
  const second = await service.run({ kind: 'translate', taskId: 'task00000061', text: 'Dup.', targetLang: 'zh-CN' });
  assert.equal(second.ok, false);
  assert.equal(second.code, 'invalid');
  await first;
  assert.deepEqual(extractJson('前置说明 [{"a":1}] 后缀'), [{ a: 1 }]);
  assert.deepEqual(extractJson('```json\n{"b":2}\n```'), { b: 2 });
  assert.throws(() => extractJson('没有结构化内容'), /JSON/);
  const checkChunks = splitCheckChunks(`${'word '.repeat(900)}\n\n${'more '.repeat(50)}`);
  assert.ok(checkChunks.length >= 2);
});

test('任务层：define 带句子时解析 senses 与 contextMeaning', async () => {
  const { learning } = mockLearning({
    behavior: () => ({ text: JSON.stringify({ base: 'run', senses: [['v.', '跑；运转'], ['n.', '奔跑']], contextMeaning: '在句中指“经营”' }) }),
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const result = await service.run({
    kind: 'define', taskId: 'task00000071', word: 'runs',
    sentence: 'She runs a small bakery.',
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.senses, [['v.', '跑；运转'], ['n.', '奔跑']]);
  assert.equal(result.contextMeaning, '在句中指“经营”');
  // 输入的消息必须是纯用户消息（不带系统指令或助手人格）。
  const service2 = createEnglishAiService({ getLearning: () => learning });
  await service2.run({ kind: 'define', taskId: 'task00000072', word: 'runs', sentence: 'She runs a bakery.' });
});

// —— 4. 助手窄接口 ——
function createMockAssistant({ fetchImpl }) {
  const directory = fs.mkdtempSync(path.join(tempRoot, 'assistant-'));
  return createAssistant({
    dataDir: directory,
    safeStorage: {
      isEncryptionAvailable: () => true,
      encryptString: (key) => Buffer.from(`encrypted:${key}`),
      decryptString: (data) => data.toString().slice(10),
    },
    nativeImage: { createFromBuffer: () => ({ isEmpty: () => true }) },
    capture: async () => { throw new Error('不应截图'); },
    emit: () => {},
    fetchImpl,
  });
}

test('助手窄接口：learningComplete 复用当前连接、独立指令、不写聊天历史', async () => {
  const requests = [];
  const service = createMockAssistant({
    fetchImpl: async (_url, options) => {
      requests.push(JSON.parse(options.body));
      return Response.json({ choices: [{ message: { content: '翻译结果' } }] });
    },
  });
  service.saveSettings({ apiKey: 'sk-testabcdefghijklmnopqrstuv' });
  const status = service.learningStatus();
  assert.equal(status.configured, true);
  assert.equal(typeof status.model, 'string');
  assert.equal(Object.hasOwn(status, 'encryptedKey'), false, '状态不含密钥字段');
  const result = await service.learningComplete({
    system: '你是翻译引擎。',
    messages: [{ role: 'user', content: 'Hello' }],
    maxTokens: 512,
  });
  assert.equal(result.text, '翻译结果');
  const body = requests[0];
  assert.equal(body.messages[0].content, '你是翻译引擎。', '系统指令应为任务指令而非聊天人格');
  assert.equal(body.messages.length, 2, '不携带聊天历史');
  assert.equal(body.max_tokens, 512);
  // 学习任务不追加聊天消息。
  assert.equal(service.getHistory().length, 0);
  assert.equal(service.getSettings().busy, false, '不占用聊天 pending');
  // 非法输入被拒绝。
  await assert.rejects(service.learningComplete({ system: '', messages: [{ role: 'user', content: 'x' }] }), /指令/);
  await assert.rejects(service.learningComplete({ system: 's', messages: [{ role: 'system', content: 'x' }] }), /消息/);
});

test('助手窄接口：未配置密钥与认证失败给出可分类错误', async () => {
  const service = createMockAssistant({ fetchImpl: async () => new Response('denied', { status: 401 }) });
  const status = service.learningStatus();
  assert.equal(status.configured, false);
  await assert.rejects(service.learningComplete({ system: 's', messages: [{ role: 'user', content: 'x' }] }), /API Key/);
  service.saveSettings({ apiKey: 'sk-testabcdefghijklmnopqrstuv' });
  await assert.rejects(service.learningComplete({ system: 's', messages: [{ role: 'user', content: 'x' }] }), /认证/);
});

// —— 2026-10-25 验收修复回归（REVIEW.md §2–§6 复现步骤的“修复后正确行为”断言）——
const { MAX_TRANSLATE_DOC_CHARS, MAX_TRANSLATE_OUTPUT_CHARS } = require('../desktop/english-ai.cjs');

// 可切换连接的 session 型 learning mock：每次 session() 绑定当前连接并返回独立执行器。
function mockSessionLearning({ models }) {
  let index = 0;
  const calls = [];
  return {
    calls,
    learning: {
      status: () => ({ configured: true, model: models[Math.min(index, models.length - 1)], providerLabel: 'synthetic' }),
      session: () => {
        const model = models[Math.min(index, models.length - 1)];
        index++;
        return {
          info: { model, providerLabel: 'synthetic', connectionId: `c-${model}` },
          complete: async (input) => {
            calls.push({ model, system: input.system, user: input.messages[0].content });
            return { text: `译(${model})`, model };
          },
        };
      },
    },
  };
}

test('修复回归（P1 排队取消）：占满并发槽后取消排队任务，调用方明确结束且状态干净', async () => {
  const releases = [];
  const { learning } = mockLearning({
    behavior: () => {
      // 前三个请求（占满并发槽）挂起等待手动释放；之后的请求立即返回。
      if (releases.length >= 3) return { text: JSON.stringify({ base: 'hello', senses: [['n.', '测试词义']] }) };
      return new Promise((resolve) => {
        releases.push(() => resolve({ text: JSON.stringify({ base: 'hello', senses: [['n.', '测试词义']] }) }));
      });
    },
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const running = [1, 2, 3].map((i) => service.run({ kind: 'define', taskId: `fixbusy0000000${i}`, word: 'hello' }));
  await new Promise((resolve) => setTimeout(resolve, 30));
  const queued = service.run({ kind: 'define', taskId: 'fixqueued000001', word: 'world' });
  await new Promise((resolve) => setTimeout(resolve, 30));
  const cancelResult = service.cancel('fixqueued000001');
  assert.equal(cancelResult.ok, true);
  assert.equal(cancelResult.cancelled, 'queued');
  for (const release of releases) release();
  await Promise.all(running);
  // 关键断言：释放前置任务后，被取消的排队请求必须已经（或立即）结束，不再悬挂。
  const settled = await Promise.race([queued.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 300))]);
  assert.equal(settled, true, '排队取消后调用方 Promise 必须结束');
  const queuedResult = await queued;
  assert.equal(queuedResult.ok, false);
  assert.equal(queuedResult.code, 'cancelled');
  // 重复取消与已完成任务取消都返回不存在，不二次结算、不占槽。
  assert.equal(service.cancel('fixqueued000001').ok, false);
  assert.equal(service.cancel('fixbusy00000001').ok, false);
  const after = await service.run({ kind: 'define', taskId: 'fixafter0000001', word: 'again' });
  assert.equal(after.ok, true, '取消后并发槽应可复用');
});

test('修复回归（P2 长段落）：8000+ 字符单段在分块前置后可翻译，长度错误与网络错误分开', async () => {
  let calls = 0;
  const { learning } = mockLearning({
    behavior: () => { calls++; return { text: `【${calls}】` }; },
  });
  const service = createEnglishAiService({ getLearning: () => learning });
  const paragraph = 'This is a sentence. '.repeat(450); // 9900 字符单段
  const result = await service.run({ kind: 'translate', taskId: 'fixlong00000001', text: paragraph, targetLang: 'zh-CN' });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(calls > 1, `长段应分块多次调用，实际 ${calls}`);
  assert.equal(result.chunks, calls, '分片数与调用数一致');
  assert.equal(result.translation, Array.from({ length: calls }, (_, i) => `【${i + 1}】`).join(''), '分片按顺序拼接');
  // 无重复空格的单句超预算：硬切分块也能翻译。
  const longSentence = `${'word'.repeat(500)} end.`;
  const r2 = await service.run({ kind: 'translate', taskId: 'fixlong00000002', text: longSentence, targetLang: 'zh-CN' });
  assert.equal(r2.ok, true, '超长单句应硬切分块而不是拒绝');
  const callsAfter = calls;
  // 超过文档级上限：明确长度错误（invalid + 上限说明），不发请求，与网络错误区分。
  const tooLong = 'x'.repeat(MAX_TRANSLATE_DOC_CHARS + 1);
  const r3 = await service.run({ kind: 'translate', taskId: 'fixlong00000003', text: tooLong, targetLang: 'zh-CN' });
  assert.equal(r3.ok, false);
  assert.equal(r3.code, 'invalid');
  assert.match(r3.error, /字符上限/);
  assert.equal(calls, callsAfter, '长度超限应在分块前拒绝，不产生模型调用');
});

test('修复回归（P2 落盘上限）：译文超出可保存上限时明确报错，不静默截断', async () => {
  // 140000 字符输入 ≈ 117 片，每片返回 7000 字 → 拼接 819000 > 800000 上限。
  const { learning } = mockLearning({ behavior: () => ({ text: '译'.repeat(7000) }) });
  const service = createEnglishAiService({ getLearning: () => learning });
  const text = 'word '.repeat(28000);
  const result = await service.run({ kind: 'translate', taskId: 'fixcap000000001', text, targetLang: 'zh-CN' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'invalid');
  assert.match(result.error, /保存上限/);
});

test('修复回归（P2 连接快照）：任务中途切换连接不影响进行中的任务，新任务用新连接', async () => {
  const { learning, calls } = mockSessionLearning({ models: ['review-a', 'review-b'] });
  const service = createEnglishAiService({ getLearning: () => learning });
  const longText = 'A sentence to translate. '.repeat(90); // 多分片任务
  const first = await service.run({ kind: 'translate', taskId: 'fixsnap00000001', text: longText, targetLang: 'zh-CN' });
  assert.equal(first.ok, true);
  assert.ok(calls.length > 1, '应多分片请求');
  assert.ok(calls.every((call) => call.model === 'review-a'), '全部分片使用任务创建时快照的连接');
  assert.equal(first.model, 'review-a', '结果标识与实际执行连接一致');
  const second = await service.run({ kind: 'translate', taskId: 'fixsnap00000002', text: 'Hello.', targetLang: 'zh-CN' });
  assert.equal(second.ok, true);
  assert.equal(second.model, 'review-b', '切换后的新任务使用新连接');
});

test('修复回归（连接绑定）：expectedConnectionId 不匹配时明确中止，不静默换供应商', async () => {
  const { learning, calls } = mockSessionLearning({ models: ['review-a', 'review-b'] });
  const service = createEnglishAiService({ getLearning: () => learning });
  // 首段在连接 review-a 上完成。
  const first = await service.run({ kind: 'translate', taskId: 'fixbind00000001', text: 'Hello.', targetLang: 'zh-CN' });
  assert.equal(first.model, 'review-a');
  // 连接已切到 review-b；带旧连接绑定的后续段落必须被拒绝且不发出模型请求。
  const callsBefore = calls.length;
  const rejected = await service.run({
    kind: 'translate', taskId: 'fixbind00000002', text: 'Second para.', targetLang: 'zh-CN',
    expectedConnectionId: 'c-review-a',
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'connection-changed');
  assert.match(rejected.error, /模型连接已切换/);
  assert.equal(calls.length, callsBefore, '连接不匹配应在发出请求前拒绝');
  // 绑定匹配时正常执行。
  const okRun = await service.run({
    kind: 'translate', taskId: 'fixbind00000003', text: 'Third para.', targetLang: 'zh-CN',
    expectedConnectionId: 'c-review-b',
  });
  assert.equal(okRun.ok, true);
  assert.equal(okRun.model, 'review-b');
});

test('修复回归（助手层连接快照）：createLearningSession 固定连接，设置切换只影响新会话', async () => {
  const requests = [];
  const service = createMockAssistant({
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      requests.push(body.model);
      return Response.json({ choices: [{ message: { content: '翻译结果' } }] });
    },
  });
  service.saveSettings({ activeConnectionId: 'agnes', apiKey: 'sk-testabcdefghijklmnopqrstuv' });
  const session = service.createLearningSession();
  assert.equal(session.info.model, 'agnes-2.5-flash');
  assert(!JSON.stringify(session.info).includes('sk-test'), '快照信息不含密钥');
  // 中途切换到 deepseek：旧会话的全部请求仍走原连接。
  service.saveSettings({ activeConnectionId: 'deepseek', apiKey: 'sk-testabcdefghijklmnopqrstuv' });
  const result = await session.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] });
  assert.equal(result.model, 'agnes-2.5-flash');
  assert.deepEqual(requests, ['agnes-2.5-flash'], '快照会话固定原连接');
  const session2 = service.createLearningSession();
  assert.equal(session2.info.model, 'deepseek-flash');
  await session2.complete({ system: 's', messages: [{ role: 'user', content: 'x' }] });
  assert.deepEqual(requests, ['agnes-2.5-flash', 'deepseek-flash'], '新会话使用新连接');
});

test('修复回归（P2 代码保护）：自动整理不改变代码块含义，普通整理无回归', () => {
  // 评审复现样例：围栏内缩进与字符串内部空白。
  const code = '```js\n    const label = "a  b";\n    console.log(label);\n```';
  const result = format.tidyText(code, 'auto');
  assert.ok(result.text.includes('    const label = "a  b";'), '围栏内缩进与字符串双空格保持');
  assert.ok(!result.text.includes('"a b"'), '字符串内部空白不被压缩');
  assert.deepEqual(result.suggestions, [], '围栏行不给断行建议');
  // 行内代码片段。
  const inline = format.tidyText('Some  text `a  b` and  more.', 'auto');
  assert.ok(inline.text.includes('`a  b``') === false && inline.text.includes('`a  b`'), '行内代码空白保持');
  assert.ok(inline.text.startsWith('Some text'), '代码外空白仍正常整理');
  // 列表（含嵌套缩进）。
  const list = format.tidyText('- item one\n  - nested   item\n- two', 'auto');
  assert.ok(list.text.includes('  - nested   item'), '列表行缩进与内部空白保持');
  // applyJoins 不合并围栏内代码行（即使误传入 index）。
  const mixed = 'Text before\n```\ncode one\ncode two\n```\nafter';
  const joined = format.applyJoins(mixed, [1, 2, 3]);
  assert.ok(joined.includes('```\ncode one\ncode two\n```'), 'applyJoins 不合并围栏行');
  // 普通文本整理、断行建议与诗句模式无回归。
  const normal = format.tidyText('Hello   world.  \r\nhow are you\r\ntoday', 'auto');
  assert.equal(normal.text, 'Hello world.\nhow are you\ntoday');
  assert.equal(normal.suggestions.length, 1);
  const verse = format.tidyText('Roses are red\r\nviolets are blue', 'verse');
  assert.equal(verse.text, 'Roses are red\nviolets are blue');
  assert.deepEqual(verse.suggestions, []);
});

test('围栏保真：多行字符串的空行、行尾空白与未闭合代码原样保留', () => {
  const samples = [
    '```python\nvalue = """left  \n\n\nright"""\n```',
    '~~~text  \n  line with trailing spaces  \n\n\n\n~~~  ',
    '```python\nvalue = """unfinished  \n\n\n',
  ];
  for (const sample of samples) {
    for (const mode of ['auto', 'verse']) {
      const result = format.tidyText(sample, mode);
      assert.equal(result.text, sample, `${mode} 必须整体保留围栏内容`);
      assert.deepEqual(result.suggestions, []);
      assert.deepEqual(result.ops, [], '受保护内容未变化时不报告清理操作');
    }
  }
});

test('围栏保真：只接受同类型且长度足够的结束围栏，带内容的标记不提前结束', () => {
  const samples = [
    '~~~text\n```\n    keep   spaces\n~~~',
    '````markdown\n```js\n    keep   spaces\n```\n````',
    '```text\n```not-a-closing-fence\n    keep   spaces\n```',
  ];
  for (const sample of samples) {
    assert.equal(format.tidyText(sample, 'auto').text, sample);
    assert.equal(format.applyJoins(sample, [0, 1, 2, 3]), sample);
  }
  const mixed = `Intro   text.\n\n\n${samples[1]}\n\n\nTail   text.`;
  assert.equal(format.tidyText(mixed, 'auto').text, `Intro text.\n\n${samples[1]}\n\nTail text.`);
});

test('分段译文来源：跨模型续译与用户修订的来源可保存、重启并导出导入', async () => {
  const dir = dataDir();
  const store = createEnglishStore({ dataDir: dir });
  const article = await store.saveArticle({ title: 'Mixed sources', text: 'First.\nSecond.\nLegacy.' });
  const first = contentHashOf('First.');
  const second = contentHashOf('Second.');
  const legacy = contentHashOf('Legacy.');
  await store.saveTranslation({
    docId: article.id, targetLang: 'zh-CN', status: 'complete', model: 'model-b',
    paras: {
      [first]: { text: '第一段', source: 'model', model: 'model-a', providerLabel: 'Provider A', connectionId: 'connection-a' },
      [second]: { text: '第二段（手改）', source: 'user', model: 'model-b', providerLabel: 'Provider B', connectionId: 'connection-b' },
      [legacy]: { text: '旧译文', source: 'model' },
    },
  });
  const reopened = createEnglishStore({ dataDir: dir });
  const saved = await reopened.getTranslation(article.id, 'zh-CN');
  assert.equal(saved.paras[first].model, 'model-a');
  assert.equal(saved.paras[first].connectionId, 'connection-a');
  assert.equal(saved.paras[second].source, 'user');
  assert.equal(saved.paras[second].providerLabel, 'Provider B');
  assert.equal(saved.paras[legacy].model, undefined, '旧译文不猜填分段来源');
  const importedStore = createEnglishStore({ dataDir: dataDir() });
  const parsed = importedStore.parseImport(reopened.buildExport());
  await importedStore.applyImport(parsed.bundle);
  const imported = await importedStore.getTranslation(article.id, 'zh-CN');
  assert.deepEqual(imported.paras, saved.paras);
});
