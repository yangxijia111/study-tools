'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createNotesStore } = require('../desktop/notes-store.cjs');
const { createEnglishStore } = require('../desktop/english-store.cjs');
const { createWorkbenchLearningStore, MAX_STORE_BYTES } = require('../desktop/workbench-learning-store.cjs');
const { createWorkbenchLearningService, MAX_IMAGE_BYTES } = require('../desktop/workbench-learning-service.cjs');

const MODULES = [
  { id: 'notes', name: '随心记', shortcuts: [{ route: '/' }] },
  { id: 'english', name: '英语阅读', shortcuts: [{ route: '/read' }] },
  { id: 'planner', name: '学习计划', shortcuts: [{ route: '/today' }] },
];
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
const IMAGE_TOKEN = `fbimg_${'a'.repeat(32)}`;
const profile = () => ({ exam: '期末', subjects: ['数学', '英语'], chapter: '函数', minutes: 90, skipped: false });
const feedback = (patch = {}) => ({ goal: '完成练习', actual: '完成三题', impact: 'medium', includeContext: false, ...patch });

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workbench-learning-'));
  const notesStore = createNotesStore({ dataDir: path.join(root, 'notes'), moduleIds: MODULES.map(item => item.id) });
  const englishStore = createEnglishStore({ dataDir: path.join(root, 'english'), moduleIds: MODULES.map(item => item.id), now: () => new Date('2026-11-20T12:00:00Z') });
  const store = createWorkbenchLearningStore({ dataDir: path.join(root, 'learning'), moduleIds: MODULES.map(item => item.id) });
  const service = createWorkbenchLearningService({ store, notesStore, englishStore, modules: MODULES, version: '1.2.3', now: () => new Date('2026-11-20T12:00:00Z') });
  return { root, notesStore, englishStore, store, service };
}

const cleanup = root => fs.rmSync(root, { recursive: true, force: true });

test('学习档案、最近位置与反馈草稿原子串行持久化', async () => {
  const f = fixture();
  try {
    assert.deepEqual(f.store.get(), { profile: null, lastLocation: null, feedback: null });
    const saves = await Promise.all([
      f.store.saveProfile(profile()),
      f.store.rememberLocation({ moduleId: 'planner', route: '/today', label: '今日计划' }),
      f.store.saveFeedback(feedback()),
    ]);
    assert.equal(saves.length, 3);
    const stored = f.store.get();
    assert.deepEqual(stored.profile, profile());
    assert.equal(stored.lastLocation.moduleId, 'planner');
    assert.match(stored.lastLocation.updatedAt, /^\d{4}-/);
    assert.deepEqual(stored.feedback, feedback({ screenshotToken: null }));
    const reopened = createWorkbenchLearningStore({ dataDir: f.store.dataDirectory, moduleIds: MODULES.map(item => item.id) });
    assert.deepEqual(reopened.get(), stored);
    await reopened.drain();
    assert.ok(fs.statSync(path.join(f.store.dataDirectory, 'workbench-learning.json')).size <= MAX_STORE_BYTES);
  } finally { cleanup(f.root); }
});

test('档案、位置与反馈拒绝未知字段、越界输入及不安全路由', async () => {
  const f = fixture();
  try {
    assert.throws(() => f.service.saveProfile({ ...profile(), extra: true }), /不支持字段/);
    assert.throws(() => f.service.saveProfile({ ...profile(), minutes: 1441 }), /可用时间/);
    assert.throws(() => f.service.saveProfile({ ...profile(), subjects: Array(13).fill('科目') }), /科目须/);
    assert.throws(() => f.service.saveProfile({ ...profile(), subjects: ['数学', ' 数学 '] }), /科目须/);
    assert.throws(() => f.service.rememberLocation({ moduleId: 'planner', route: 'https://evil.test', label: '越界' }), /路由/);
    assert.throws(() => f.service.rememberLocation({ moduleId: 'planner', route: '//evil.test/path', label: '越界' }), /路由/);
    assert.throws(() => f.service.saveFeedback(feedback({ screenshotToken: '/etc/passwd' })), /截图令牌无效/);
    assert.throws(() => f.service.saveFeedback(feedback({ impact: '灾难性' })), /影响程度必须/);
    assert.throws(() => f.service.saveFeedback(feedback({ moduleId: 'unregistered' })), /学习模块无效/);
    assert.throws(() => f.service.saveFeedback(feedback({ goal: 'x'.repeat(4001) })), /字符以内/);
  } finally { cleanup(f.root); }
});

test('损坏数据文件读取时报错且后续写入不覆盖原文件', async () => {
  const f = fixture();
  try {
    fs.mkdirSync(f.store.dataDirectory, { recursive: true });
    const file = path.join(f.store.dataDirectory, 'workbench-learning.json');
    fs.writeFileSync(file, '{broken-json', 'utf8');
    const original = fs.readFileSync(file);
    assert.throws(() => f.store.get(), /损坏，未覆盖原文件/);
    assert.throws(() => f.service.state(), /损坏，未覆盖原文件/);
    await assert.rejects(() => f.store.saveProfile(profile()), /损坏，未覆盖原文件/);
    assert.deepEqual(fs.readFileSync(file), original);
    fs.writeFileSync(file, 'x'.repeat(MAX_STORE_BYTES + 1));
    assert.throws(() => f.store.get(), /字节上限/);
  } finally { cleanup(f.root); }
});

test('只读投影不创建缺失库、不迁移英语旧库且不触发随心记清理', async () => {
  const f = fixture();
  try {
    const missingNotes = path.join(f.root, 'missing-notes');
    const projectionMissing = createNotesStore({ dataDir: missingNotes, moduleIds: ['notes'] });
    assert.deepEqual(projectionMissing.learningProjection(), []);
    assert.equal(fs.existsSync(missingNotes), false);
    const missingEnglish = createEnglishStore({ dataDir: path.join(f.root, 'missing-english'), moduleIds: ['english'] });
    assert.deepEqual(missingEnglish.learningProjection(), { articles: [], dueCount: 0, recentArticle: null });
    assert.equal(fs.existsSync(path.join(f.root, 'missing-english')), false);

    await f.notesStore.saveNote({ title: '线性代数笔记', body: '# 秩与线性方程组\n矩阵秩决定解的结构。', subject: '数学' });
    const notesFile = path.join(f.notesStore.dataDirectory, 'notes.json');
    const notesData = JSON.parse(fs.readFileSync(notesFile, 'utf8'));
    notesData.pendingCleanup = [{ noteId: 'n_pending', kind: 'note-dir' }];
    fs.writeFileSync(notesFile, JSON.stringify(notesData));
    const beforeNotes = fs.readFileSync(notesFile);
    const noteProjection = f.notesStore.learningProjection();
    assert.equal(noteProjection.length, 1);
    assert.equal(noteProjection[0].title, '线性代数笔记');
    assert.equal(JSON.parse(fs.readFileSync(notesFile, 'utf8')).pendingCleanup.length, 1);
    assert.deepEqual(fs.readFileSync(notesFile), beforeNotes);

    const englishFile = path.join(f.englishStore.dataDirectory, 'english.json');
    fs.mkdirSync(path.dirname(englishFile), { recursive: true });
    const v1 = { format: 'study-tools/english', version: 1, savedAt: null, articles: [], items: [], reviewedLog: {} };
    fs.writeFileSync(englishFile, JSON.stringify(v1));
    const beforeEnglish = fs.readFileSync(englishFile);
    assert.deepEqual(f.englishStore.learningProjection(), { articles: [], dueCount: 0, recentArticle: null });
    assert.deepEqual(fs.readFileSync(englishFile), beforeEnglish, '只读投影不执行 v1→v2 迁移');
  } finally { cleanup(f.root); }
});

test('聚合搜索返回稳定ID、受限路由与短摘要，不泄漏笔记或文章正文', async () => {
  const f = fixture();
  try {
    const privateNoteBody = `矩阵秩影响方程组解 ${'私密正文'.repeat(60)} 尾部检索词`;
    const note = await f.notesStore.saveNote({ title: '矩阵秩笔记', body: privateNoteBody, subject: '数学' });
    const longBody = `Matrix rank determines solutions. ${'private article body '.repeat(20)} finalneedle`;
    const article = await f.englishStore.saveArticle({ title: 'Algebra Notes', text: longBody, source: '课程讲义' });
    const results = f.service.search('矩阵秩');
    assert.equal(results.length, 1);
    assert.deepEqual(Object.keys(results[0]).sort(), ['id', 'moduleId', 'route', 'snippet', 'source', 'title', 'type']);
    const english = f.service.search('课程');
    assert.equal(english.length, 1);
    assert.equal(english[0].id, article.id);
    assert.equal(english[0].route, `/read?article=${encodeURIComponent(article.id)}`);
    assert.equal(english[0].moduleId, 'english');
    assert.ok(!JSON.stringify(english).includes(longBody));
    assert.ok(english[0].snippet.length <= 180);
    assert.equal(f.service.search('finalneedle')[0].snippet.includes('finalneedle'), true);
    assert.equal(f.service.search('  ').length, 0);
    assert.throws(() => f.service.search('x'.repeat(101)), /搜索词须/);
    assert.throws(() => f.service.search({ query: 'matrix' }), /搜索词须/);

    const notesResults = f.service.search('尾部检索词');
    assert.equal(notesResults.length, 1);
    assert.equal(notesResults[0].id, note.id);
    assert.equal(notesResults[0].route, `/?note=${encodeURIComponent(note.id)}`);
    assert.ok(notesResults[0].snippet.length <= 180);
    assert.ok(!JSON.stringify(notesResults).includes(privateNoteBody));
  } finally { cleanup(f.root); }
});

test('英语学习摘要包含到期数与最近具体文章且不返回正文', async () => {
  const f = fixture();
  try {
    const article = await f.englishStore.saveArticle({ title: 'Recent reading', text: 'Do not disclose full source body.', source: 'Reader', });
    await f.englishStore.saveItem({ text: 'reviewable', context: { articleId: article.id, start: 0, end: 11 } });
    const snapshot = f.service.state();
    assert.equal(snapshot.overview.english.dueCount, 1);
    assert.equal(snapshot.overview.english.recentArticle.id, article.id);
    assert.equal(snapshot.overview.english.recentArticle.route, `/read?article=${article.id}`);
    assert.ok(!JSON.stringify(snapshot).includes('Do not disclose full source body'));
  } finally { cleanup(f.root); }
});

test('英语只读索引损坏时仍可重新读取和修改已保存的学习档案', async () => {
  const f = fixture();
  try {
    await f.service.saveProfile(profile());
    const reopened = createWorkbenchLearningStore({ dataDir: f.store.dataDirectory, moduleIds: MODULES.map(item => item.id) });
    assert.deepEqual(reopened.get().profile, profile());

    fs.mkdirSync(f.englishStore.dataDirectory, { recursive: true });
    const englishFile = path.join(f.englishStore.dataDirectory, 'english.json');
    const original = '{"format":';
    fs.writeFileSync(englishFile, original, 'utf8');
    const service = createWorkbenchLearningService({ store: reopened, englishStore: f.englishStore, modules: MODULES });
    const snapshot = service.state();
    assert.deepEqual(snapshot.profile, profile());
    assert.deepEqual(snapshot.overview.english, { dueCount: null, recentArticle: null });

    const updated = { ...profile(), minutes: 45 };
    await service.saveProfile(updated);
    assert.deepEqual(service.state().profile, updated);
    assert.throws(() => service.search('英语'), /英语.*只读索引读取失败/);
    assert.equal(fs.readFileSync(englishFile, 'utf8'), original);
  } finally { cleanup(f.root); }
});

test('反馈导出默认不含上下文或截图，只有主动提供且匹配的选择才附加', () => {
  const f = fixture();
  try {
    const withSelections = feedback({ includeContext: true, moduleId: 'english', screenshotToken: IMAGE_TOKEN });
    const clean = f.service.feedbackExport(withSelections);
    assert.equal(Object.hasOwn(clean, 'context'), false);
    assert.equal(Object.hasOwn(clean, 'screenshot'), false);
    assert.equal(Object.hasOwn(clean, 'moduleId'), false);
    const exported = f.service.feedbackExport(withSelections, {
      context: { moduleId: 'english', version: '1.2.3' },
      screenshot: { token: IMAGE_TOKEN, name: 'capture.png', mime: 'image/png', dataBase64: PNG.toString('base64') },
    });
    assert.deepEqual(exported.context, { moduleId: 'english', module: '英语阅读', version: '1.2.3' });
    assert.equal(exported.screenshot.mime, 'image/png');
    assert.equal(exported.screenshot.dataBase64, PNG.toString('base64'));
    assert.throws(() => f.service.feedbackExport(withSelections, { screenshot: { token: IMAGE_TOKEN, name: 'x.png', mime: 'image/png', dataBase64: JPEG.toString('base64') } }), /内容与 PNG\/JPEG 类型不匹配/);
    assert.throws(() => f.service.feedbackExport(withSelections, { screenshot: { token: 'fbimg_wrong', name: 'x.png', mime: 'image/png', dataBase64: PNG.toString('base64') } }), /令牌不匹配/);
    assert.throws(() => f.service.feedbackExport(withSelections, { context: { moduleId: 'english', version: '../../secret' } }), /版本无效/);
    const bigPng = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_BYTES)]);
    assert.throws(() => f.service.feedbackExport(withSelections, { screenshot: { token: IMAGE_TOKEN, name: 'x.png', mime: 'image/png', dataBase64: bigPng.toString('base64') } }), /超过 2 MB/);
  } finally { cleanup(f.root); }
});

test('反馈保留旧草稿，支持分类与选填详情，只有导出要求填写内容', async () => {
  const f = fixture();
  try {
    await f.store.saveFeedback(feedback());
    assert.deepEqual(f.service.state().feedback, feedback({ screenshotToken: null }));

    const draft = feedback({ goal: '', actual: '', category: 'problem', summary: '切换工具时界面卡住', steps: '打开模块\n点击反馈' });
    await f.service.saveFeedback(draft);
    assert.deepEqual(f.service.state().feedback, { ...draft, screenshotToken: null });
    assert.throws(() => f.service.feedbackExport(draft), /请填写反馈内容后再导出/);
    const exported = f.service.feedbackExport({ ...draft, actual: '界面停在原处且无响应' });
    assert.equal(exported.category, draft.category);
    assert.equal(exported.summary, draft.summary);
    assert.equal(exported.steps, draft.steps);
    assert.equal(exported.goal, '');

    assert.throws(() => f.service.saveFeedback({ ...draft, category: 'invalid' }), /反馈类型无效/);
    assert.throws(() => f.service.saveFeedback({ ...draft, summary: '含\n换行' }), /单行文本/);
    assert.throws(() => f.service.saveFeedback({ ...draft, steps: 'x'.repeat(4001) }), /复现步骤.*字符以内/);
    assert.throws(() => f.service.saveFeedback({ ...draft, steps: '中'.repeat(4000), actual: '文'.repeat(4000) }), /总计不能超过/);
  } finally { cleanup(f.root); }
});

test('搜索数量固定封顶且反馈输入总字符数受限', async () => {
  const f = fixture();
  try {
    for (let index = 0; index < 22; index++) await f.notesStore.saveNote({ title: `universal ${index}`, body: 'common searchable body', subject: 'all' });
    assert.equal(f.service.search('universal').length, 20);
    assert.throws(() => f.service.saveFeedback(feedback({ goal: '中'.repeat(4000), actual: '文'.repeat(4000), impact: 'medium' })), /总计不能超过/);
  } finally { cleanup(f.root); }
});

test('首页位置与未列入快捷入口的已注册内部页面可以保存', async () => {
  const f = fixture();
  try {
    await f.store.rememberLocation({ moduleId: 'english', label: '存储默认入口' });
    assert.equal(f.store.get().lastLocation.route, '/');
    await f.service.rememberLocation({ moduleId: 'english', label: '英语入口' });
    assert.equal(f.store.get().lastLocation.route, '/');
    await f.service.rememberLocation({ moduleId: 'planner', route: '/deadlines?view=month', label: '计划截止日' });
    assert.equal(f.store.get().lastLocation.route, '/deadlines?view=month');
  } finally { cleanup(f.root); }
});

test('写入改名失败保留旧快照、清理临时文件且串行队列可继续', async () => {
  const f = fixture();
  const originalRename = fs.renameSync;
  try {
    await f.store.saveProfile(profile());
    const file = path.join(f.store.dataDirectory, 'workbench-learning.json');
    const before = fs.readFileSync(file);
    fs.renameSync = (from, to) => {
      if (to === file) throw new Error('模拟改名失败');
      return originalRename(from, to);
    };
    await assert.rejects(() => f.store.saveFeedback(feedback()), /保存失败.*模拟改名失败/);
    fs.renameSync = originalRename;
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(fs.readdirSync(f.store.dataDirectory).filter(name => name.endsWith('.tmp')).length, 0);
    await f.store.saveFeedback(feedback());
    assert.equal(f.store.get().feedback.actual, '完成三题');
    await f.store.drain();
  } finally { fs.renameSync = originalRename; cleanup(f.root); }
});

// 守住固定上限与测试 fixture 的 PNG/JPEG 样例不是随意 base64 的边界。
test('反馈截图字节与 MIME 上限常量稳定', () => {
  assert.equal(MAX_IMAGE_BYTES, 2 * 1024 * 1024);
  assert.equal(PNG.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(JPEG[0], 0xff);
  assert.equal(FEEDBACK_LIMITS_UNDER_TEST(), 24000);
});

test('学习投影在读取正文前拒绝文件总字节超限', () => {
  const f = fixture();
  const originalRead = fs.readSync;
  try {
    const entries = [
      [f.notesStore, 'notes.json', 32 * 1024 * 1024],
      [f.englishStore, 'english.json', 64 * 1024 * 1024],
    ];
    for (const [store, name, maxBytes] of entries) {
      fs.mkdirSync(store.dataDirectory, { recursive: true });
      const file = path.join(store.dataDirectory, name);
      const descriptor = fs.openSync(file, 'w');
      try { fs.ftruncateSync(descriptor, maxBytes + 1); }
      finally { fs.closeSync(descriptor); }
      let reads = 0;
      fs.readSync = (...args) => { reads++; return originalRead(...args); };
      assert.throws(() => store.learningProjection('match'), /字节上限/);
      fs.readSync = originalRead;
      assert.equal(reads, 0, '超限必须在分配正文和读取文件前拒绝');
      assert.equal(fs.statSync(file).size, maxBytes + 1, '超限文件保持原样');
    }
  } finally { fs.readSync = originalRead; cleanup(f.root); }
});

test('学习投影明确拒绝超过原存储最大元数据数量的快照', () => {
  const f = fixture();
  try {
    fs.mkdirSync(f.notesStore.dataDirectory, { recursive: true });
    fs.writeFileSync(path.join(f.notesStore.dataDirectory, 'notes.json'), JSON.stringify({ format: 'study-tools/notes', notes: Array(5001).fill(null) }));
    assert.throws(() => f.notesStore.learningProjection('match'), /5000.*扫描上限/);
    fs.mkdirSync(f.englishStore.dataDirectory, { recursive: true });
    const englishFile = path.join(f.englishStore.dataDirectory, 'english.json');
    fs.writeFileSync(englishFile, JSON.stringify({ format: 'study-tools/english', articles: Array(2001).fill(null), items: [] }));
    assert.throws(() => f.englishStore.learningProjection(), /扫描上限/);
    fs.writeFileSync(englishFile, JSON.stringify({ format: 'study-tools/english', articles: [], items: Array(20001).fill(null) }));
    assert.throws(() => f.englishStore.learningProjection(), /扫描上限/);
  } finally { cleanup(f.root); }
});

test('学习投影命中20条即停止正文扫描，英语概览只处理元数据', () => {
  const f = fixture();
  try {
    const notes = Array.from({ length: 20 }, (_, index) => ({ id: `n_hit_${index}`, title: 'match', body: '摘要', updatedAt: '2026-11-19T00:00:00.000Z' }));
    notes.push({ id: 'n_sentinel', title: '后续正文哨兵', body: 'x'.repeat(200001) });
    fs.mkdirSync(f.notesStore.dataDirectory, { recursive: true });
    const notesFile = path.join(f.notesStore.dataDirectory, 'notes.json');
    fs.writeFileSync(notesFile, JSON.stringify({ format: 'study-tools/notes', notes }));
    assert.equal(f.notesStore.learningProjection('match').length, 20);
    assert.throws(() => f.notesStore.learningProjection('不存在的查询'), /正文超过字符上限/, '未达结果上限时应扫描到哨兵');

    const articles = notes.slice(0, 20).map((note, index) => ({ ...note, id: `a_hit_${index}`, text: '摘要' }));
    articles.push({ id: 'a_sentinel', title: '最近文章', text: 'x'.repeat(400001), updatedAt: '2026-11-20T00:00:00.000Z' });
    fs.mkdirSync(f.englishStore.dataDirectory, { recursive: true });
    const englishFile = path.join(f.englishStore.dataDirectory, 'english.json');
    fs.writeFileSync(englishFile, JSON.stringify({ format: 'study-tools/english', articles, items: [{ review: { due: '2026-11-20' } }] }));
    const before = fs.statSync(englishFile);
    assert.equal(f.englishStore.learningProjection('match').articles.length, 20);
    assert.throws(() => f.englishStore.learningProjection('不存在的查询'), /正文超过字符上限/);
    const overview = f.service.state().overview.english;
    assert.equal(overview.dueCount, 1);
    assert.equal(overview.recentArticle.id, 'a_sentinel');
    assert.equal(Object.hasOwn(overview.recentArticle, 'summary'), false);
    const after = fs.statSync(englishFile);
    assert.equal(after.mtimeMs, before.mtimeMs);
    assert.equal(after.size, before.size);
  } finally { cleanup(f.root); }
});

function FEEDBACK_LIMITS_UNDER_TEST() {
  return require('../desktop/workbench-learning-store.cjs').FEEDBACK_LIMITS.totalBytes;
}
