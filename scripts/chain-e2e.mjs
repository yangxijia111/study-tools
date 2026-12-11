import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 英语阅读 → 随心记 → 学习计划 持久化与恢复验收（源码版，隔离目录，合成数据）：
//   阶段1 完整学习流程（F1–F7）：录入文章 → 划选收藏 → 复习一轮 → 存为随心记 → 编辑笔记 → 由笔记建任务 → 全链路对账。
//   阶段2 四类易丢数据场景（S1–S4）：快速切换 / 保存后立即重启 / 可控保存失败 / 导出导入到第二个干净目录。
// 每一步以 runId 可追踪：文章标题、词句、笔记、任务、附件全部落盘对账。
if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const executablePath = benchRequire('electron');

const runId = 'CE-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12) + '-' + Math.floor(Math.abs(Math.sin(Date.now()) * 900 + 100));
const reportDir = inside('artifacts/chain-e2e', runId);
const profileA = path.join(reportDir, 'profile-a');
const profileB = path.join(reportDir, 'profile-b');
const profileAArg = path.relative(root, profileA);
const profileBArg = path.relative(root, profileB);
for (const dir of [reportDir, profileA, profileB]) fs.mkdirSync(dir, { recursive: true });

const ARTICLE_TITLE = `链路验收 ${runId} Ocean Carbon`;
const ARTICLE_TEXT = [
  'The ocean stores heat and carbon, and scientists trace these flows every year.',
  'Coral reefs act as a carbon sink for the surrounding waters and shelter young fish.',
  'Cold currents carry nutrients upward and feed vast schools of small silver fish.',
  'Satellites record surface temperature along the drifting boundary of the gulf stream.',
  'Researchers publish their yearly measurements in open archives for every student.',
].flatMap((line) => Array.from({ length: 5 }, () => line)).join('\n\n');
const PHRASE = 'carbon sink';
const PHRASE_SENTENCE = 'Coral reefs act as a carbon sink for the surrounding waters and shelter young fish';
const NOTE_EDIT_MARKER = `（链路编辑 ${runId}）`;
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG_SHA256 = createHash('sha256').update(Buffer.from(PNG_BASE64, 'base64')).digest('hex');
const PLANNER_IMAGE_BASE64 = fs.readFileSync(inside('2026_8-3_TODOList/tests/fixtures/note-image.png')).toString('base64');
const TASK_TITLE = `复习：${PHRASE}`;
const dueIn = (days) => {
  const target = new Date();
  target.setDate(target.getDate() + days);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
};
const TASK_DUE = dueIn(1);

const results = [];
const logs = [];
const pageErrors = [];
const chain = { runId, articleId: null, itemId: null, noteId: null, taskId: null };

let application;
let hub;

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`, detail === undefined ? '' : JSON.stringify(detail));
    return detail;
  } catch (err) {
    results.push({ name, ok: false, error: err.stack });
    console.error(`FAIL ${name}: ${err.message}`);
    throw err;
  }
}

async function launch(profileArg) {
  const app = await _electron.launch({
    executablePath, args: [root, `--study-data=${profileArg}`], cwd: root, env: localEnv(), timeout: 30000,
  });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().on('page', (candidate) => {
    candidate.on('pageerror', (error) => pageErrors.push({ url: candidate.url(), message: error.message }));
    candidate.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${candidate.url()}] ${message.text()}`);
    });
  });
  return app;
}

// 页面残留的编辑态（如设置抽屉、输入草稿）会触发 planner 的保护性 beforeunload，
// 令优雅退出挂起；此时改走 app.exit(0)（调用方需保证关键数据已落盘并对账）。
async function closeApp(app = application) {
  if (!app) return;
  try {
    await Promise.race([
      app.close(),
      new Promise((resolve) => setTimeout(resolve, 15000)),
    ]);
    logs.push('[close] 优雅退出完成\n');
  } catch (error) {
    logs.push(`[close] 优雅退出异常：${error.message}，改用 app.exit(0)\n`);
    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
  }
}

async function getModulePage(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = application.context().pages().find((p) => p.url().startsWith(`study://${id}/`));
    if (page) { await page.waitForLoadState('domcontentloaded'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面。页面：${application.context().pages().map((p) => p.url()).join(', ')}`);
}

async function openModule(hubPage, id) {
  const result = await hubPage.evaluate((moduleId) => window.studyTools.open(moduleId), id);
  assert.equal(result.ok, true);
  return getModulePage(id);
}

// —— 磁盘对账 ——
const engStore = (profile) => JSON.parse(fs.readFileSync(path.join(profile, 'english', 'english.json'), 'utf8'));
const notesStore = (profile) => {
  const file = path.join(profile, 'notes', 'notes.json');
  if (!fs.existsSync(file)) return { notes: [] };
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const plannerLatest = (profile) => {
  const file = path.join(profile, 'planner', 'backup', 'latest.json');
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
};
const attachmentFiles = (profile, noteId) => {
  const dir = path.join(profile, 'notes', 'attachments', noteId);
  return fs.existsSync(dir) ? fs.readdirSync(dir).map((name) => path.join(dir, name)) : [];
};

// —— 交互工具（复用既有 e2e 的成熟模式） ——
const selectInReader = (englishPage, needle, length) => englishPage.evaluate(({ needle: n, length: l }) => {
  const para = [...document.querySelectorAll('#reader-body .para')]
    .find((p) => p.textContent.includes(n));
  if (!para) return { found: false, text: '' };
  const paraText = para.textContent;
  const start = paraText.indexOf(n);
  const locate = (offset) => {
    let acc = 0;
    const walker = document.createTreeWalker(para, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const nodeLength = walker.currentNode.textContent.length;
      if (acc + nodeLength > offset) return [walker.currentNode, offset - acc];
      acc += nodeLength;
    }
    return [null, 0];
  };
  const [startNode, startOffset] = locate(start);
  const [endNode, endOffset] = locate(start + l);
  const selection = window.getSelection();
  const range = document.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  selection.removeAllRanges();
  selection.addRange(range);
  document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  return { found: Boolean(startNode && endNode), text: selection.toString() };
}, { needle, length });

const pasteImage = (page, name) => page.evaluate(({ b64, fileName }) => {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const file = new File([bytes], fileName, { type: 'image/png' });
  const data = new DataTransfer();
  data.items.add(file);
  document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, { b64: PNG_BASE64, fileName: name });

const plannerPasteImage = (plannerPage, target) => plannerPage.locator(target).evaluate((element, base64) => {
  const file = new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], '链路截图.png', { type: 'image/png' });
  const transfer = new DataTransfer();
  transfer.items.add(file);
  element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
}, PLANNER_IMAGE_BASE64);

async function pollStore(fn, predicate, timeout = 10000, label = '存储值') {
  await expect.poll(() => {
    try { return Boolean(predicate(fn())); } catch { return false; }
  }, { timeout, message: `${label} 未在超时内满足条件` }).toBe(true);
}

// ========== 阶段1：完整学习流程 ==========
async function phase1() {
  application = await launch(profileAArg);
  hub = await waitForBoot(application);
  await hub.waitForSelector('.module-card');

  await check(`F1 录入合成文章（${runId}）`, async () => {
    const english = await openModule(hub, 'english');
    await expect(english.locator('.article-item', { hasText: '示例文章' })).toBeVisible();
    await english.locator('#btn-new-article').click();
    await english.locator('#article-title').fill(ARTICLE_TITLE);
    await english.locator('#article-tags').fill('链路验收');
    await english.locator('#article-text').fill(ARTICLE_TEXT);
    await english.locator('#article-confirm').click();
    await expect(english.locator('#reader-title')).toHaveText(ARTICLE_TITLE);
    const store = engStore(profileA);
    assert.equal(store.articles.length, 2, '应含种子文章 + 链路文章');
    const article = store.articles.find((item) => item.title === ARTICLE_TITLE);
    assert.ok(article, '链路文章应落盘');
    chain.articleId = article.id;
    return { articleId: article.id, articles: store.articles.length };
  });

  await check('F2 划选收藏词句（原文关联：词句指向文章）', async () => {
    const english = await getModulePage('english');
    await expect(english.locator('#reader-title')).toHaveText(ARTICLE_TITLE);
    const picked = await selectInReader(english, PHRASE, PHRASE.length);
    assert.equal(picked.found, true);
    await english.locator('#select-button').click();
    await expect(english.locator('#dlg-item')).toBeVisible();
    assert.equal(await english.locator('#item-text').inputValue(), PHRASE);
    assert((await english.locator('#item-sentence').inputValue()).includes('carbon sink'), '原句应自动截取');
    await english.locator('#item-meaning').fill('碳汇');
    await english.locator('#item-tags').fill('链路验收');
    await english.locator('#item-confirm').click();
    await expect(english.locator('#dlg-item')).not.toBeVisible();
    await expect(english.locator('#tab-review #review-count')).toHaveText('1');
    const store = engStore(profileA);
    assert.equal(store.items.length, 1);
    const item = store.items[0];
    assert.equal(item.text, PHRASE);
    assert.equal(item.context.articleId, chain.articleId, '词句应关联链路文章');
    assert.equal(item.context.sentence, PHRASE_SENTENCE);
    chain.itemId = item.id;
    return { itemId: item.id, articleId: item.context.articleId };
  });

  await check('F3 完成一次复习（记得 → 盒 1，2 天后到期）', async () => {
    const english = await getModulePage('english');
    await english.locator('#tab-review').click();
    await expect(english.locator('#entry-due-num')).toHaveText('1');
    await english.locator('#entry-due').click();
    await expect(english.locator('#session-progress')).toHaveText('1 / 1');
    await english.locator('#btn-reveal').click();
    await expect(english.locator('#card-answer')).toContainText('碳汇');
    await english.locator('#grade-remember').click();
    await expect(english.locator('#review-done')).toBeVisible({ timeout: 8000 });
    await english.locator('#btn-done-back').click();
    const item = engStore(profileA).items[0];
    assert.equal(item.review.box, 1);
    assert.equal(item.review.lastResult, 'remember');
    assert.equal(item.review.due, dueIn(2), '记得后应 2 天后到期');
    chain.review = { box: item.review.box, due: item.review.due };
    return { box: item.review.box, due: item.review.due };
  });

  await check('F4 存为随心记（原文关联：来源与原句进入笔记）', async () => {
    const english = await getModulePage('english');
    await english.locator('#tab-vocab').click();
    await english.locator('.vocab-card', { hasText: PHRASE }).first()
      .getByRole('button', { name: '✎ 存为随心记' }).click();
    await expect(english.locator('#toast')).toContainText('已保存到随心记');
    const store = notesStore(profileA);
    assert.equal(store.notes.length, 1);
    const note = store.notes[0];
    assert.equal(note.title, PHRASE);
    assert.equal(note.subject, '英语');
    assert.equal(note.link.moduleId, 'english');
    assert.equal(note.link.route, '/vocab');
    assert(note.body.includes(`> ${PHRASE_SENTENCE}`), '原句应进入笔记正文');
    assert(note.body.includes(`《${ARTICLE_TITLE}》`), '来源文章应进入笔记正文');
    chain.noteId = note.id;
    return { noteId: note.id, link: note.link };
  });

  await check('F5 编辑笔记并粘贴图片附件', async () => {
    const notes = await openModule(hub, 'notes');
    await notes.locator('.note-item', { hasText: PHRASE }).click();
    await expect(notes.locator('#note-title')).toHaveValue(PHRASE);
    await pasteImage(notes, `链路附件-${runId}.png`);
    await expect(notes.locator('.attach-thumb', { hasText: `链路附件-${runId}.png` })).toBeVisible();
    await notes.locator('#note-body').fill(`${notesStore(profileA).notes[0].body}\n${NOTE_EDIT_MARKER}`);
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    const store = notesStore(profileA);
    const note = store.notes.find((item) => item.id === chain.noteId);
    assert(note.body.includes(NOTE_EDIT_MARKER), '编辑内容应落盘');
    assert.equal(note.attachments.length, 1, '附件记录应落盘');
    const files = attachmentFiles(profileA, chain.noteId);
    assert.equal(files.length, 1, '附件文件应写入磁盘');
    const digest = createHash('sha256').update(fs.readFileSync(files[0])).digest('hex');
    assert.equal(digest, PNG_SHA256, '附件字节应与原图一致');
    chain.attachmentSha256 = digest;
    return { attachment: path.basename(files[0]), sha256: digest };
  });

  await check('F6 由笔记创建学习计划任务（标题/截止日/优先级）', async () => {
    const notes = await getModulePage('notes');
    await notes.getByRole('button', { name: '＋ 添加复习任务' }).click();
    await expect(notes.locator('#dlg-review')).toBeVisible();
    await expect(notes.locator('#review-title')).toHaveValue(TASK_TITLE);
    await notes.locator('#review-priority').selectOption('2');
    await notes.locator('#review-due').fill(TASK_DUE);
    await notes.locator('#review-confirm').click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('planner');
    const planner = await getModulePage('planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    // 持久化对账：任务应写入备份快照（带截止日的任务按产品规则不进收件箱，进日程/矩阵视图）。
    await pollStore(() => plannerLatest(profileA)?.tasks.find((item) => item.title === TASK_TITLE), Boolean, 20000, '任务落盘');
    const task = plannerLatest(profileA).tasks.find((item) => item.title === TASK_TITLE);
    assert.equal(task.dueDate, TASK_DUE);
    assert.equal(task.priority, 2);
    assert.equal(task.status, 'active', '新建任务应为未完成状态');
    chain.taskId = task.id;
    // UI 核对：矩阵视图渲染该任务；点开详情补充备注与图片附件（计划侧附件随导出恢复）。
    await hub.evaluate(() => window.studyTools.open('planner', '/matrix'));
    await expect.poll(() => planner.evaluate((title) => document.body.innerText.includes(title), TASK_TITLE), { timeout: 10000 }).toBe(true);
    // 点击包含任务标题的最小元素（最内层），让点击事件冒泡到任务卡片处理器。
    await planner.evaluate((title) => {
      const card = [...document.querySelectorAll('button, div, span')]
        .filter((el) => (el.textContent || '').includes(title))
        .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0];
      card.click();
    }, TASK_TITLE);
    await expect(planner.locator('#detail-overlay')).toBeVisible();
    await planner.locator('#detail-notes').fill(`链路验收任务备注 ${runId}`);
    await plannerPasteImage(planner, '#detail-notes');
    await expect(planner.locator('#task-note-images .note-image-item')).toHaveCount(1);
    await planner.locator('#btn-save-detail').click();
    await expect(planner.locator('#detail-overlay')).not.toBeVisible();
    await pollStore(() => plannerLatest(profileA).tasks.find((item) => item.id === chain.taskId).noteImages.length, (value) => value === 1, 15000, '计划侧附件落盘');
    return { taskId: chain.taskId, dueDate: TASK_DUE, noteImages: 1 };
  });

  await check('F7 全链路对账（记录标识、数量、关键字段、复习状态）', async () => {
    const english = engStore(profileA);
    const notes = notesStore(profileA);
    const latest = plannerLatest(profileA);
    const article = english.articles.find((item) => item.id === chain.articleId);
    const item = english.items.find((entry) => entry.id === chain.itemId);
    const note = notes.notes.find((entry) => entry.id === chain.noteId);
    const task = latest.tasks.find((entry) => entry.id === chain.taskId);
    assert.ok(article && item && note && task, '四类记录都应存在');
    assert.equal(item.context.articleId, chain.articleId);
    assert.equal(item.review.box, 1);
    assert.equal(note.link.moduleId, 'english');
    assert.equal(task.title, TASK_TITLE);
    await english_module_ui_review_status(latest);
    return {
      runId, articleId: chain.articleId, itemId: chain.itemId,
      noteId: chain.noteId, taskId: chain.taskId,
      counts: { articles: english.articles.length, items: english.items.length, notes: notes.notes.length, tasks: latest.tasks.length },
    };
  });

  async function english_module_ui_review_status() {
    const english = await openModule(hub, 'english');
    await english.locator('#tab-vocab').click();
    const card = english.locator('.vocab-card', { hasText: PHRASE }).first();
    await expect(card).toContainText(chain.review.due, '词句卡应显示复习到期日');
  }
}

// ========== 阶段2：四类易丢数据场景 ==========
async function phase2() {
  // —— S1 编辑后快速切换模块再回来 ——
  await check('S1 编辑后快速切换模块，草稿与已保存内容都保留', async () => {
    const english = await openModule(hub, 'english');
    await english.locator('#tab-read').click();
    await english.locator('.article-item', { hasText: ARTICLE_TITLE }).click();
    await english.waitForTimeout(300);
    await english.evaluate(() => {
      const body = document.querySelector('#reader-body');
      body.scrollTop = body.scrollHeight;
      body.dispatchEvent(new Event('scroll'));
    });
    // 快速切走（隐藏触发落盘 flush），先确认进度已保存，再切回核对恢复位置。
    await hub.evaluate(() => window.studyTools.open('planner'));
    await pollStore(() => engStore(profileA).articles.find((item) => item.id === chain.articleId).progress.offset, (value) => value > 0.9, 10000, '阅读进度');
    await hub.evaluate(() => window.studyTools.open('english'));
    await english.waitForTimeout(600);
    assert((await english.evaluate(() => document.querySelector('#reader-body').scrollTop)) > 0, '阅读位置应恢复');
    // 笔记：填入草稿后立即切走
    const notes = await openModule(hub, 'notes');
    await notes.locator('.note-item', { hasText: PHRASE }).click();
    const draftBody = `${NOTE_EDIT_MARKER}\n（快速切换草稿 ${runId}）`;
    await notes.locator('#note-body').fill(draftBody);
    await hub.evaluate(() => window.studyTools.open('english'));
    await hub.evaluate(() => window.studyTools.open('notes'));
    await expect(notes.locator('#note-body')).toHaveValue(draftBody, { timeout: 8000 });
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    const note = notesStore(profileA).notes.find((item) => item.id === chain.noteId);
    assert(note.body.includes('（快速切换草稿'), '草稿应已保存落盘');
    return { progressRestored: true, draftSaved: true };
  });

  // —— S2 界面确认保存后立即正常关闭，重启核对 ——
  await check('S2 确认保存后立即关闭重启，五类记录完整恢复', async () => {
    const notes = await getModulePage('notes');
    await notes.getByRole('button', { name: '保存', exact: true }).click();
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    const before = {
      english: engStore(profileA), notes: notesStore(profileA), planner: plannerLatest(profileA),
    };
    await closeApp();
    application = await launch(profileAArg);
    hub = await waitForBoot(application);
    const english = await openModule(hub, 'english');
    await english.locator('.article-item', { hasText: ARTICLE_TITLE }).first().click();
    await english.waitForTimeout(400);
    assert((await english.evaluate(() => document.querySelector('#reader-body').scrollTop)) > 0, '重启后阅读位置应恢复');
    await english.locator('#tab-vocab').click();
    await expect(english.locator('.vocab-card', { hasText: PHRASE })).toHaveCount(1);
    const item = engStore(profileA).items.find((entry) => entry.id === chain.itemId);
    assert.equal(item.review.box, before.english.items.find((entry) => entry.id === chain.itemId).review.box, '复习盒层应保留');
    assert.equal(item.review.due, before.english.items.find((entry) => entry.id === chain.itemId).review.due);
    const notes2 = await openModule(hub, 'notes');
    await notes2.locator('.note-item', { hasText: PHRASE }).click();
    await expect(notes2.locator('#note-title')).toHaveValue(PHRASE);
    assert((await notes2.locator('#note-body').inputValue()).includes('（快速切换草稿'), '笔记正文应恢复');
    const thumb = notes2.locator('.attach-thumb img').first();
    await expect.poll(async () => thumb.evaluate((img) => img.naturalWidth), { timeout: 10000 }).toBeGreaterThan(0);
    assert.equal(await notes2.locator('#link-module').inputValue(), 'english', '原文关联应随笔记恢复');
    const planner = await openModule(hub, 'planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const task = (await planner.evaluate(async () => JSON.parse(await DB.currentRaw()))).tasks
      .find((entry) => entry.id === chain.taskId);
    assert.ok(task, '任务应随重启恢复');
    assert.equal(task.dueDate, TASK_DUE);
    assert.equal(task.noteImages.length, 1, '任务图片应恢复');
    return { restarted: true, ledger: { articleId: chain.articleId, itemId: chain.itemId, noteId: chain.noteId, taskId: chain.taskId } };
  });

  // —— S3 可控保存失败：界面提示 → 恢复写入 → 重试 → 核对记录与数量 ——
  await check('S3 可控保存失败：随心记横幅重试 + 英语进度提示', async () => {
    const notesFile = path.join(profileA, 'notes', 'notes.json');
    const englishFile = path.join(profileA, 'english', 'english.json');
    // 3a. 随心记写入失败
    const notes = await openModule(hub, 'notes');
    await notes.locator('.note-item', { hasText: PHRASE }).click();
    fs.chmodSync(notesFile, 0o444);
    try {
      await notes.locator('#note-title').fill(`${PHRASE}（失败重试 ${runId}）`);
      await expect(notes.locator('#save-status')).toHaveText(/保存失败/, { timeout: 8000 });
      await expect(notes.locator('#save-banner')).toBeVisible();
      assert((await notes.locator('#note-body').inputValue()).includes('快速切换草稿'), '正文草稿应保留');
      assert.equal(await notes.locator('.attach-thumb').count(), 1, '附件不应消失');
    } finally {
      fs.chmodSync(notesFile, 0o666);
    }
    await notes.getByRole('button', { name: '重试保存' }).click();
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    const notesAfter = notesStore(profileA);
    assert.equal(notesAfter.notes.length, 1, '重试不应产生重复笔记');
    assert(notesAfter.notes[0].title.includes('失败重试'), '重试后的标题应落盘');
    // 3b. 英语阅读进度写入失败
    const english = await openModule(hub, 'english');
    await english.locator('#tab-read').click();
    await english.locator('.article-item', { hasText: ARTICLE_TITLE }).click();
    await english.waitForTimeout(300);
    fs.chmodSync(englishFile, 0o444);
    try {
      await english.evaluate(() => {
        const body = document.querySelector('#reader-body');
        body.scrollTop = 0;
        body.dispatchEvent(new Event('scroll'));
      });
      await expect(english.locator('#toast')).toContainText('阅读进度保存失败', { timeout: 8000 });
    } finally {
      fs.chmodSync(englishFile, 0o666);
    }
    await english.evaluate(() => {
      const body = document.querySelector('#reader-body');
      body.scrollTop = body.scrollHeight;
      body.dispatchEvent(new Event('scroll'));
    });
    await pollStore(() => engStore(profileA).articles.find((item) => item.id === chain.articleId).progress.offset, (value) => value > 0.9, 10000, '恢复后的阅读进度');
    // 3c. 最终数量核对
    const englishStore2 = engStore(profileA);
    assert.equal(englishStore2.articles.length, 2);
    assert.equal(englishStore2.items.length, 1);
    assert.equal(notesStore(profileA).notes.length, 1);
    assert.equal(plannerLatest(profileA).tasks.length, 1);
    return { notesRetried: true, englishProgressRetried: true };
  });

  // —— S4 导出导入到第二个干净目录 ——
  await check('S4 导出导入：预览不写库，确认后按模块规则恢复', async () => {
    // 4a. 在 A 导出三个模块
    const exportEnglish = path.join(reportDir, 'english-export.flashenglish.json');
    const exportNotes = path.join(reportDir, 'notes-export.studynotes.json');
    // electron evaluate 的对象参数注入不可靠，两个路径用“|”拼接为单个字符串传递（与既有 e2e 同一口径）。
    await application.evaluate(({ dialog }, joined) => {
      const queue = joined.split('|');
      dialog.showSaveDialog = async (_win, options) =>
        options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePath: queue.shift() };
      dialog.showOpenDialog = async () => ({ canceled: true });
    }, `${exportEnglish}|${exportNotes}`);
    const english = await openModule(hub, 'english');
    await english.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportEnglish) ? fs.statSync(exportEnglish).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    const notes = await openModule(hub, 'notes');
    await notes.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportNotes) ? fs.statSync(exportNotes).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    const planner = await openModule(hub, 'planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    // 导出按钮位于设置抽屉内，先打开设置。
    await planner.locator('#btn-open-settings').click();
    await expect(planner.locator('#settings-overlay')).toBeVisible();
    await planner.locator('#btn-export').click();
    let lastExport = null;
    await expect.poll(async () => {
      lastExport = await hub.evaluate(() => window.studyTools.getState().then((state) => state.lastExport));
      return Boolean(lastExport && fs.existsSync(lastExport));
    }, { timeout: 15000, message: '计划导出应写入导出目录' }).toBe(true);
    // 设置抽屉打开时产品的 beforeunload 会保护性阻止退出，导出完成后关闭抽屉再继续。
    await planner.locator('#btn-close-settings').click();
    await expect(planner.locator('#settings-overlay')).toBeHidden();
    const plannerBundle = JSON.parse(fs.readFileSync(lastExport, 'utf8'));
    const notesBundle = JSON.parse(fs.readFileSync(exportNotes, 'utf8'));
    const englishBundle = JSON.parse(fs.readFileSync(exportEnglish, 'utf8'));
    assert.equal(notesBundle.format, 'study-tools/notes-export');
    const exportedNote = notesBundle.notes.find((item) => item.title.startsWith(PHRASE));
    assert(exportedNote.attachments?.length === 1, '笔记导出应携带图片附件');
    await closeApp();

    // 4b. 启动第二个干净目录 B，验证预览不写库
    application = await launch(profileBArg);
    hub = await waitForBoot(application);
    // 种子文章在英语页面首次加载时写入，先打开模块等种子落盘，再做基线对账。
    const englishB = await openModule(hub, 'english');
    await expect(englishB.locator('.article-item', { hasText: '示例文章' })).toBeVisible({ timeout: 15000 });
    await pollStore(() => { try { return engStore(profileB).articles.length; } catch { return 0; } }, (value) => value === 1, 15000, 'B 种子文章落盘');
    const beforeB = {
      englishArticles: engStore(profileB).articles.length,
      notesCount: notesStore(profileB).notes.length,
    };
    assert.equal(beforeB.englishArticles, 1, 'B 应只有种子文章');
    assert.equal(beforeB.notesCount, 0, 'B 应没有笔记');
    // 英语导入：预览阶段不写库
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async (_win, options) =>
        options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePaths: [filePath] };
    }, exportEnglish);
    await englishB.locator('#btn-import').click();
    await expect(englishB.locator('#dlg-import')).toBeVisible();
    await expect(englishB.locator('#import-summary')).toContainText('2 篇文章');
    await expect(englishB.locator('#import-summary')).toContainText('新副本');
    assert.equal(engStore(profileB).articles.length, beforeB.englishArticles, '预览阶段不应写库');
    await englishB.locator('#import-confirm').click();
    await expect(englishB.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    const englishBAfter = engStore(profileB);
    assert.equal(englishBAfter.articles.length, 3, '1 种子 + 2 副本');
    assert.equal(englishBAfter.items.length, 1, '词句副本 ×1（A 仅收藏一条）');
    const seedId = engStore(profileB).articles[0].id;
    const importedArticle = englishBAfter.articles.find((item) => item.title === ARTICLE_TITLE);
    assert.ok(importedArticle, '副本文章应存在');
    // 干净目标目录无 id 冲突：导入按产品规则保留原 id（冲突时才生成新 id）。
    assert.equal(importedArticle.id, chain.articleId, '干净目录应保留原文章 id');
    const importedItem = englishBAfter.items.find((item) => item.text === PHRASE);
    assert.ok(importedItem, '词句副本应存在');
    assert.equal(importedItem.context.articleId, importedArticle.id, '副本词句应重映射到副本文章（原文关联恢复）');
    assert.equal(importedItem.review.box, 1, '复习状态应随副本保留');
    assert.equal(importedItem.review.due, chain.review.due);
    // 笔记导入：预览不写库，确认后新副本 + 附件恢复
    const notesB = await openModule(hub, 'notes');
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, exportNotes);
    await notesB.locator('#btn-import').click();
    await expect(notesB.locator('#dlg-import')).toBeVisible();
    await expect(notesB.locator('#import-summary')).toContainText('共 1 条笔记');
    await expect(notesB.locator('#import-summary')).toContainText('1 条带图片');
    assert.equal(notesStore(profileB).notes.length, beforeB.notesCount, '预览阶段不应写库');
    await notesB.locator('#import-confirm').click();
    await expect(notesB.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    const notesBAfter = notesStore(profileB);
    assert.equal(notesBAfter.notes.length, 1);
    const noteCopy = notesBAfter.notes[0];
    assert.equal(noteCopy.id, chain.noteId, '干净目录应保留原笔记 id');
    assert(noteCopy.body.includes('（快速切换草稿'), '副本正文应完整');
    assert.equal(noteCopy.link.moduleId, 'english', '跨模块关联应随副本保留');
    assert.equal(noteCopy.link.route, '/vocab');
    const filesB = attachmentFiles(profileB, noteCopy.id);
    assert.equal(filesB.length, 1, '副本附件文件应写入 B');
    const digestB = createHash('sha256').update(fs.readFileSync(filesB[0])).digest('hex');
    assert.equal(digestB, chain.attachmentSha256, '附件字节应与原文件一致');
    await notesB.locator('.note-item', { hasText: PHRASE }).first().click();
    const thumbB = notesB.locator('.attach-thumb img').first();
    await expect.poll(async () => thumbB.evaluate((img) => img.naturalWidth), { timeout: 10000 }).toBeGreaterThan(0);
    // 计划导入：预览取消不写库；确认后整体替换
    const plannerB = await openModule(hub, 'planner');
    await plannerB.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const tasksBefore = await plannerB.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks.length);
    assert.equal(tasksBefore, 0, 'B 初始无任务');
    let previewText = '';
    plannerB.once('dialog', async (dialogEvent) => { previewText = dialogEvent.message(); await dialogEvent.dismiss(); });
    await plannerB.locator('#import-file-input').setInputFiles(lastExport);
    await expect.poll(() => previewText).toContain('导入预览');
    assert.equal(await plannerB.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks.length), 0, '取消预览不应写库');
    let confirmText = '';
    plannerB.once('dialog', async (dialogEvent) => { confirmText = dialogEvent.message(); await dialogEvent.accept(); });
    await plannerB.locator('#import-file-input').setInputFiles(lastExport);
    // 导入替换期间 currentRaw 可能瞬时为空，轮询谓词在 Node 侧兜住异常重试。
    await expect.poll(async () => {
      try { return (await plannerB.evaluate(async () => JSON.parse(await DB.currentRaw()))).tasks?.length; } catch { return undefined; }
    }, { timeout: 15000 }).toBe(1);
    assert.equal(confirmText.includes('确认导入'), true, `导入确认弹窗文案异常：${confirmText}`);
    const plannerBData = await plannerB.evaluate(async () => JSON.parse(await DB.currentRaw()));
    const taskCopy = plannerBData.tasks.find((item) => item.title === TASK_TITLE);
    assert.ok(taskCopy, '任务副本应存在');
    assert.equal(taskCopy.dueDate, TASK_DUE);
    assert.equal(taskCopy.priority, 2);
    assert.deepEqual(taskCopy.noteImages.length, 1, '计划侧图片应随导入恢复');
    await expect.poll(() => plannerLatest(profileB)?.tasks.length, { timeout: 15000 }).toBe(1);
    // 跨模块引用恢复单独记录
    const crossModule = {
      noteToEnglish: { moduleId: noteCopy.link.moduleId, route: noteCopy.link.route, resolvable: noteCopy.link.moduleId === 'english' },
      itemToArticle: { articleId: importedItem.context.articleId, resolvable: importedItem.context.articleId === importedArticle.id },
      taskToNote: { carryLink: false, note: '计划任务只带标题/优先级/截止日，不携带笔记 id，恢复后无需重连' },
    };
    assert.equal(crossModule.noteToEnglish.resolvable, true);
    assert.equal(crossModule.itemToArticle.resolvable, true);
    return {
      exports: { english: englishBundle.articles.length, notes: notesBundle.notes.length, planner: plannerBundle.tasks.length },
      copies: { englishArticles: englishBAfter.articles.length, notes: notesBAfter.notes.length, tasks: plannerBData.tasks.length },
      crossModule,
    };
  });

  await check('S5 运行期间无未捕获页面异常', async () => {
    assert.deepEqual(pageErrors, [], `页面异常：${JSON.stringify(pageErrors)}`);
    return { pageErrors: 0 };
  });
}

// ========== 主流程 ==========
try {
  await phase1();
  await phase2();
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  if (application) {
    await closeApp();
  }
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({
    date: new Date().toISOString(), runId, chain, results, pageErrors,
  }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
  const passed = results.filter((item) => item.ok).length;
  console.log(`${passed}/${results.length} checks passed${process.exitCode ? '（存在失败）' : ''}`);
  console.log(`证据目录: ${reportDir}`);
}
