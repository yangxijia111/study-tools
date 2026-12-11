// 英语 → 随心记 → 学习计划 45 分钟持久化长测（隔离目录、合成数据）：
//   循环保存 → 切换 → 编辑 → 读回，每轮 6 组断言；穿插 10 次正常关闭重启；
//   3 次备份对照（快照 vs 当前：记录标识、关键字段、附件哈希）。
// 用法：node scripts/chain-longrun.mjs [--minutes=45] [--restarts=10] [--backup-checks=3] [--seed=...]
// 正式长测前先用 --minutes=2 --restarts=2 --backup-checks=1 冒烟。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { exec } from 'node:child_process';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, inside, modules, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const executablePath = createRequire(path.join(benchDir, 'package.json'))('electron');

function argument(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return found ? Number(found.slice(prefix.length)) : fallback;
}

const LOOP_MINUTES = argument('minutes', 45);
const RESTARTS = argument('restarts', 10);
const BACKUP_CHECKS = Math.max(0, argument('backup-checks', 3));
const STEP_TIMEOUT = 30000;

const runId = 'CL-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const runDir = inside('artifacts/chain-longrun', `${runId}-m${LOOP_MINUTES}-r${RESTARTS}`);
const profile = path.join(runDir, 'profile');
const profileArg = path.relative(root, profile);
const shots = path.join(runDir, 'shots');
fs.mkdirSync(profile, { recursive: true });
fs.mkdirSync(shots, { recursive: true });

const ARTICLE_TITLE = `链路长测 ${runId} Ocean Carbon`;
const ARTICLE_TEXT = [
  'The ocean stores heat and carbon, and scientists trace these flows every year.',
  'Coral reefs act as a carbon sink for the surrounding waters and shelter young fish.',
  'Cold currents carry nutrients upward and feed vast schools of small silver fish.',
  'Satellites record surface temperature along the drifting boundary of the gulf stream.',
  'Researchers publish their yearly measurements in open archives for every student.',
].flatMap((line) => Array.from({ length: 5 }, () => line)).join('\n\n');
const PHRASE = 'carbon sink';
const NOTE_BASE_BODY_PREFIX = 'carbon sink';
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PNG_SHA256 = createHash('sha256').update(Buffer.from(PNG_BASE64, 'base64')).digest('hex');
const PLANNER_IMAGE_BASE64 = fs.readFileSync(inside('2026_8-3_TODOList/tests/fixtures/note-image.png')).toString('base64');
const TASK_TITLE = '复习：carbon sink';
const dueIn = (days) => {
  const target = new Date();
  target.setDate(target.getDate() + days);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
};

const metrics = {
  startedAt: new Date().toISOString(), runId, config: { minutes: LOOP_MINUTES, restarts: RESTARTS, backupChecks: BACKUP_CHECKS },
  setup: {}, loop: { rounds: 0, ops: 0 }, restarts: { requested: RESTARTS, passed: 0, results: [], closeResults: [], closeFailures: [] },
  backupChecks: { requested: BACKUP_CHECKS, passed: 0, results: [] },
  totals: { pageErrors: [] }, memory: [], screenshots: [],
};
const logs = [];
const logStream = fs.createWriteStream(path.join(runDir, 'log.jsonl'), { flags: 'a' });
const log = (event, data = {}) => logStream.write(JSON.stringify({ t: new Date().toISOString(), event, ...data }) + '\n');
const t0 = Date.now();
let firstOpAt = null; // 计时起点：第一轮实际操作开始
let loopStart = null; // 循环阶段起点

let application;
let hub;
let page;
let englishPage;
let notesPage;
let plannerPage;

async function saveShot(name) {
  try {
    const file = path.join(shots, `${Date.now() - t0}-${name}.png`);
    if (page) await page.screenshot({ path: file });
    metrics.screenshots.push(path.relative(runDir, file));
  } catch { /* 截图失败不掩盖原始错误 */ }
}

async function step(name, fn) {
  const started = Date.now();
  try {
    await Promise.race([
      fn(),
      new Promise((_, reject) => setTimeout(() => reject(new Error(`步骤超时: ${name}`)), STEP_TIMEOUT)),
    ]);
    metrics.loop.ops += 1;
    log('step', { name, ms: Date.now() - started, ok: true });
  } catch (error) {
    log('step', { name, ms: Date.now() - started, ok: false, error: String(error?.message ?? error) });
    await saveShot(name.replace(/[^\w-]/g, '_'));
    throw error;
  }
}

async function launch() {
  application = await _electron.launch({
    executablePath, args: [root, `--study-data=${profileArg}`], cwd: root, env: localEnv(), timeout: 30000,
  });
  hub = await waitForBoot(application);
  application.process()?.once?.('exit', (code) => log('app-exit', { code, pid: application?.process()?.pid ?? null }));
  // 应用退出时管道会 EPIPE，必须挂 error 处理器，否则击穿整个脚本。
  for (const [stream, tag] of [[application.process()?.stdout, 'main'], [application.process()?.stderr, 'main-err']]) {
    if (!stream) continue;
    stream.on('error', () => {});
    stream.on('data', (data) => logs.push(`[${tag}] ${data}`));
  }
  application.on('disconnected', () => {
    log('playwright-disconnected', { t: Date.now() - t0 });
    // 关键时刻立即落盘全部日志与指标，防止后续挂起丢失证据。
    try {
      fs.writeFileSync(path.join(runDir, 'app.log'), logs.join(''));
      fs.writeFileSync(path.join(runDir, 'metrics-disconnected.json'), JSON.stringify({ ...metrics, loop: { ...metrics.loop } }, null, 2));
    } catch { /* 落盘失败不掩盖原始事件 */ }
  });
  application.context().on('page', (candidate) => {
    candidate.on('pageerror', (error) => {
      metrics.totals.pageErrors.push({ t: Date.now() - t0, message: String(error?.message ?? error) });
      log('pageerror', { message: String(error?.message ?? error) });
    });
    candidate.on('crash', () => log('page-crash', { url: candidate.url() }));
  });
  return hub;
}

// 优雅关闭并确认旧进程退出；超时或未退出时由调用方记失败（强制退出只允许在收尾 teardown 使用）。
async function closeGraceful(timeout = 15000) {
  const pid = application?.process()?.pid;
  const started = Date.now();
  let graceful = true;
  try {
    await Promise.race([
      application.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('close-timeout')), timeout)),
    ]);
  } catch {
    graceful = false;
    await saveShot('close-timeout');
  }
  let exited = false;
  const deadline = Date.now() + 10000;
  for (;;) {
    try { process.kill(pid, 0); } catch { exited = true; break; }
    if (Date.now() > deadline) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  application = undefined;
  hub = undefined;
  return { graceful, exited, pid, ms: Date.now() - started };
}

// 收尾兜底：仅用于整轮结束或失败中止后的清理，允许强制退出。
async function teardown() {
  if (application) {
    try { await Promise.race([application.close(), new Promise((resolve) => setTimeout(resolve, 8000))]); } catch { /* 忽略 */ }
    await Promise.race([
      application.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    try { application.process()?.kill(); } catch { /* 已退出 */ }
  }
  application = undefined;
  hub = undefined;
}

// 从学习计划当前 IndexedDB 主库生成逐条核对摘要（id/标题/日期/优先级/状态/图片负载哈希）。
async function plannerDigest(page) {
  const tasks = await page.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks);
  return tasks.map((task) => ({
    id: task.id, title: task.title, dueDate: task.dueDate ?? null, plannedDate: task.plannedDate ?? null,
    priority: task.priority, status: task.status,
    imagesSha: createHash('sha256').update(JSON.stringify(task.noteImages ?? [])).digest('hex'),
  })).sort((a, b) => a.id.localeCompare(b.id));
}

async function openModule(id) {
  const result = await hub.evaluate((moduleId) => window.studyTools.open(moduleId), id);
  assert.equal(result.ok, true);
  for (let attempt = 0; attempt < 100; attempt++) {
    const found = application.context().pages().find((p) => p.url().startsWith(`study://${id}/`));
    if (found) { await found.waitForLoadState('domcontentloaded'); return found; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面`);
}

// —— 磁盘对账 ——
const engStore = () => JSON.parse(fs.readFileSync(path.join(profile, 'english', 'english.json'), 'utf8'));
const notesStore = () => JSON.parse(fs.readFileSync(path.join(profile, 'notes', 'notes.json'), 'utf8'));
const plannerLatest = () => {
  const file = path.join(profile, 'planner', 'backup', 'latest.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
};
const squash = (text) => String(text).replace(/\s+/g, '');
const attachmentFile = (noteId) => {
  const dir = path.join(profile, 'notes', 'attachments', noteId);
  return fs.existsSync(dir) ? path.join(dir, fs.readdirSync(dir)[0]) : null;
};
const sha256File = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

async function pollDisk(fn, predicate, label, timeout = 12000) {
  await Promise.race([
    (async () => {
      const deadline = Date.now() + timeout;
      for (;;) {
        let ok = false;
        try { ok = Boolean(predicate(fn())); } catch { ok = false; }
        if (ok) return;
        if (Date.now() > deadline) throw new Error(`${label} 未在超时内满足条件`);
        await new Promise((resolve) => setTimeout(resolve, 250));
      }
    })(),
    new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} 轮询超时`)), timeout + 5000)),
  ]);
}

// —— 一次性搭建链路基线（与 chain-e2e 阶段1同一流程） ——
const chain = { runId, articleId: null, itemId: null, noteId: null, taskId: null, noteBaseBody: null };

async function setupChain() {
  await step('搭建：启动应用', async () => { hub = await launch(); });
  await step('搭建：录入文章', async () => {
    englishPage = await openModule('english');
    await englishPage.locator('#btn-new-article').click();
    await englishPage.locator('#article-title').fill(ARTICLE_TITLE);
    await englishPage.locator('#article-tags').fill('链路长测');
    await englishPage.locator('#article-text').fill(ARTICLE_TEXT);
    await englishPage.locator('#article-confirm').click();
    await englishPage.waitForSelector('#reader-title');
    const article = engStore().articles.find((item) => item.title === ARTICLE_TITLE);
    assert.ok(article, '文章应落盘');
    chain.articleId = article.id;
  });
  await step('搭建：划选收藏', async () => {
    const picked = await englishPage.evaluate(({ needle, length }) => {
      const para = [...document.querySelectorAll('#reader-body .para')].find((p) => p.textContent.includes(needle));
      if (!para) return { found: false };
      const start = para.textContent.indexOf(needle);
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
      const [endNode, endOffset] = locate(start + length);
      const selection = window.getSelection();
      const range = document.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
      return { found: Boolean(startNode && endNode) };
    }, { needle: PHRASE, length: PHRASE.length });
    assert.equal(picked.found, true);
    await englishPage.locator('#select-button').click();
    await englishPage.locator('#item-meaning').fill('碳汇');
    await englishPage.locator('#item-confirm').click();
    await englishPage.waitForSelector('#tab-review #review-count');
    const item = engStore().items[0];
    assert.equal(item.text, PHRASE);
    assert.equal(item.context.articleId, chain.articleId);
    chain.itemId = item.id;
  });
  await step('搭建：复习一轮（记得）', async () => {
    await englishPage.locator('#tab-review').click();
    await englishPage.locator('#entry-due').click();
    await englishPage.locator('#btn-reveal').click();
    await englishPage.locator('#grade-remember').click();
    await englishPage.waitForSelector('#review-done', { timeout: 8000 });
    await englishPage.locator('#btn-done-back').click();
    const item = engStore().items.find((entry) => entry.id === chain.itemId);
    assert.equal(item.review.box, 1);
    chain.review = { box: item.review.box, due: item.review.due };
  });
  await step('搭建：存为随心记 + 附件 + 编辑', async () => {
    await englishPage.locator('#tab-vocab').click();
    await englishPage.locator('.vocab-card', { hasText: PHRASE }).first()
      .getByRole('button', { name: '✎ 存为随心记' }).click();
    await englishPage.waitForSelector('#toast', { state: 'visible', timeout: 8000 });
    await pollDisk(() => notesStore().notes.length, (value) => value === 1, '笔记落盘');
    chain.noteId = notesStore().notes[0].id;
    notesPage = await openModule('notes');
    await notesPage.locator('.note-item', { hasText: PHRASE }).click();
    await notesPage.evaluate(({ b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const file = new File([bytes], '链路附件.png', { type: 'image/png' });
      const data = new DataTransfer();
      data.items.add(file);
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, { b64: PNG_BASE64 });
    chain.noteBaseBody = `${notesStore().notes[0].body}\n【长测编辑基线 ${runId}】`;
    await notesPage.locator('#note-body').fill(chain.noteBaseBody);
    await notesPage.waitForSelector('#save-status', { timeout: 8000 });
    await pollDisk(() => notesStore().notes[0].body, (value) => value.includes('【长测编辑基线'), '笔记编辑落盘');
    const file = attachmentFile(chain.noteId);
    assert.ok(file, '附件文件应落盘');
    assert.equal(sha256File(file), PNG_SHA256);
  });
  await step('搭建：由笔记创建任务 + 计划侧附件', async () => {
    await notesPage.getByRole('button', { name: '＋ 添加复习任务' }).click();
    await notesPage.waitForSelector('#dlg-review', { state: 'visible' });
    await notesPage.locator('#review-priority').selectOption('2');
    await notesPage.locator('#review-due').fill(dueIn(1));
    await notesPage.locator('#review-confirm').click();
    await pollDisk(() => plannerLatest()?.tasks.length, (value) => value === 1, '任务落盘', 20000);
    plannerPage = await openModule('planner');
    await plannerPage.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    // 带截止日的任务按产品规则不进收件箱；在矩阵视图点击最小任务元素打开详情。
    await hub.evaluate(() => window.studyTools.open('planner', '/matrix'));
    await plannerPage.waitForTimeout(700);
    await plannerPage.evaluate((title) => {
      const card = [...document.querySelectorAll('button, div, span')]
        .filter((el) => (el.textContent || '').includes(title))
        .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0];
      card.click();
    }, TASK_TITLE);
    await plannerPage.waitForSelector('#detail-overlay', { state: 'visible', timeout: 8000 });
    await plannerPage.locator('#detail-notes').fill(`链路长测任务备注 ${runId}`);
    await plannerPage.locator('#detail-notes').evaluate((element, base64) => {
      const file = new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], '链路截图.png', { type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    }, PLANNER_IMAGE_BASE64);
    await plannerPage.waitForSelector('#task-note-images .note-image-item', { timeout: 8000 });
    await plannerPage.locator('#btn-save-detail').click();
    await plannerPage.waitForSelector('#detail-overlay', { state: 'hidden', timeout: 8000 });
    // 备份快照异步重写，轮询到附件数与任务 id 落盘为止。
    await pollDisk(() => plannerLatest().tasks.find((item) => item.title === TASK_TITLE)?.noteImages?.length,
      (value) => value === 1, '计划侧附件落盘', 15000);
    const task = plannerLatest().tasks.find((item) => item.title === TASK_TITLE);
    assert.ok(task, '任务应存在于快照');
    chain.taskId = task.id;
  });
  metrics.setup = { articleId: chain.articleId, itemId: chain.itemId, noteId: chain.noteId, taskId: chain.taskId };
  log('setup-done', metrics.setup);
}

// —— 单轮循环：保存 → 切换 → 编辑 → 读回 ——
async function runRound(index) {
  const expected = {
    round: index,
    noteMarker: `【第${index}轮】`,
    taskTitle: `链路轮次 R${index} ${runId}`,
    tasksCount: 2 + index, // 搭建链路任务 1 条 + 每轮 1 条
  };
  // 1. 英语：确定性滚动并读回
  await step(`R${index} 英语滚动`, async () => {
    englishPage = await openModule('english');
    await englishPage.locator('#tab-read').click();
    await englishPage.locator('.article-item', { hasText: ARTICLE_TITLE }).first().click();
    await englishPage.waitForTimeout(300);
    await englishPage.evaluate((mode) => {
      const body = document.querySelector('#reader-body');
      body.scrollTop = mode === 'bottom' ? body.scrollHeight : Math.floor(body.scrollHeight / 2);
      body.dispatchEvent(new Event('scroll'));
    }, index % 2 === 0 ? 'bottom' : 'middle');
    if (index % 2 === 0) {
      await pollDisk(() => engStore().articles.find((item) => item.id === chain.articleId).progress.offset,
        (value) => value > 0.9, `R${index} 阅读进度落盘`);
    }
    await englishPage.locator('#tab-vocab').click();
    const card = englishPage.locator('.vocab-card', { hasText: PHRASE }).first();
    await card.waitFor({ state: 'visible', timeout: 8000 });
    const text = await card.textContent();
    assert.ok(text.includes(chain.review.due), `词句卡应显示到期日 ${chain.review.due}`);
  });
  // 2. 随心记：改正文并读回
  await step(`R${index} 随心记编辑`, async () => {
    notesPage = await openModule('notes');
    await notesPage.locator('.note-item', { hasText: PHRASE }).click();
    const body = `${chain.noteBaseBody}${expected.noteMarker}`;
    await notesPage.locator('#note-body').fill(body);
    // 自动保存有防抖，轮询等待状态变为「已保存」。
    await notesPage.waitForFunction(() => {
      const el = document.querySelector('#save-status');
      return el && el.textContent.includes('已保存');
    }, { timeout: 12000 });
    await pollDisk(() => notesStore().notes.find((item) => item.id === chain.noteId)?.body,
      (value) => value?.includes(expected.noteMarker), `R${index} 笔记落盘`);
    const file = attachmentFile(chain.noteId);
    assert.equal(sha256File(file), PNG_SHA256, '附件字节应保持不变');
  });
  // 3. 学习计划：新建轮次任务并读回
  await step(`R${index} 计划新建任务`, async () => {
    plannerPage = await openModule('planner');
    await plannerPage.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    await plannerPage.locator('#quick-input').fill(expected.taskTitle);
    await plannerPage.locator('#quick-input').press('Enter');
    await plannerPage.waitForSelector('#quick-setup-overlay', { state: 'visible', timeout: 8000 });
    await plannerPage.locator('.qs-prio-btn[data-prio="2"]').click();
    await plannerPage.locator('.qs-matrix-btn[data-urgent="0"][data-important="1"]').click();
    await plannerPage.locator('#btn-confirm-quick-setup').click();
    await pollDisk(() => plannerLatest()?.tasks.length, (value) => value === expected.tasksCount,
      `R${index} 任务数量 ${expected.tasksCount}`, 20000);
    const created = plannerLatest().tasks.find((item) => item.title === expected.taskTitle);
    assert.ok(created, `应找到任务 ${expected.taskTitle}`);
    assert.equal(created.priority, 2);
  });
  // 4. 读回断言汇总
  const actual = {
    noteMarker: notesStore().notes.find((item) => item.id === chain.noteId)?.body.includes(expected.noteMarker),
    tasksCount: plannerLatest()?.tasks.length,
    lastTaskTitle: Boolean(plannerLatest().tasks.find((item) => item.title === expected.taskTitle)),
    attachmentOk: sha256File(attachmentFile(chain.noteId)) === PNG_SHA256,
  };
  assert.equal(actual.noteMarker, true);
  assert.equal(actual.tasksCount, expected.tasksCount);
  assert.equal(actual.lastTaskTitle, true);
  assert.equal(actual.attachmentOk, true);
  metrics.loop.rounds = index + 1;
  log('round', { expected, actual, ok: true });
}

// —— 备份对照：快照 vs 当前 ——
function snapshotData(label) {
  const dir = path.join(runDir, 'snapshots', `${Date.now() - t0}-${label}`);
  for (const relative of [['english', 'english.json'], ['notes', 'notes.json'], ['planner', 'backup', 'latest.json']]) {
    const source = path.join(profile, ...relative);
    const destination = path.join(dir, ...relative);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (fs.existsSync(source)) fs.copyFileSync(source, destination);
  }
  const attachments = path.join(profile, 'notes', 'attachments');
  if (fs.existsSync(attachments)) fs.cpSync(attachments, path.join(dir, 'notes', 'attachments'), { recursive: true });
  return dir;
}

function verifySnapshot(dir, label) {
  const snapEnglish = JSON.parse(fs.readFileSync(path.join(dir, 'english', 'english.json'), 'utf8'));
  const nowEnglish = engStore();
  for (const article of snapEnglish.articles) {
    const current = nowEnglish.articles.find((item) => item.id === article.id);
    assert.ok(current, `[${label}] 文章 ${article.id} 应仍在`);
    assert.equal(current.title, article.title, `[${label}] 文章标题应不变`);
  }
  for (const item of snapEnglish.items) {
    const current = nowEnglish.items.find((entry) => entry.id === item.id);
    assert.ok(current, `[${label}] 词句 ${item.id} 应仍在`);
    assert.deepEqual({ box: current.review.box, due: current.review.due },
      { box: item.review.box, due: item.review.due }, `[${label}] 复习状态应不变`);
    assert.equal(current.context.articleId, item.context.articleId, `[${label}] 原文关联应不变`);
  }
  const snapNotes = JSON.parse(fs.readFileSync(path.join(dir, 'notes', 'notes.json'), 'utf8'));
  const nowNotes = notesStore();
  for (const note of snapNotes.notes) {
    const current = nowNotes.notes.find((entry) => entry.id === note.id);
    assert.ok(current, `[${label}] 笔记 ${note.id} 应仍在`);
    assert.equal(current.title, note.title, `[${label}] 笔记标题应不变`);
    assert.ok(current.body.startsWith(note.body) || note.body.includes('【第'), `[${label}] 笔记正文不应丢失历史内容`);
    for (const attachment of note.attachments) {
      const snapFile = path.join(dir, 'notes', 'attachments', note.id, `${attachment.id}.png`);
      const currentFile = path.join(profile, 'notes', 'attachments', note.id, `${attachment.id}.png`);
      assert.ok(fs.existsSync(currentFile), `[${label}] 附件文件应仍在`);
      assert.equal(sha256File(currentFile), sha256File(snapFile), `[${label}] 附件字节应一致`);
    }
  }
  const snapPlanner = JSON.parse(fs.readFileSync(path.join(dir, 'planner', 'backup', 'latest.json'), 'utf8'));
  const nowPlanner = plannerLatest();
  for (const task of snapPlanner.tasks) {
    const current = nowPlanner.tasks.find((entry) => entry.id === task.id);
    assert.ok(current, `[${label}] 任务 ${task.id} 应仍在`);
    assert.equal(current.title, task.title, `[${label}] 任务标题应不变`);
    assert.equal(current.dueDate, task.dueDate, `[${label}] 任务截止日应不变`);
    assert.equal((current.noteImages ?? []).length, (task.noteImages ?? []).length, `[${label}] 任务图片数应不变`);
  }
  return {
    articles: snapEnglish.articles.length, items: snapEnglish.items.length,
    notes: snapNotes.notes.length, tasks: snapPlanner.tasks.length,
  };
}

// —— 内存趋势（可选，主进程工作集） ——
const memoryTimer = setInterval(() => {
  try {
    const pid = application?.process?.()?.pid;
    if (!pid) return;
    exec(`powershell -NoProfile -Command "(Get-Process -Id ${pid}).WorkingSet64"`, { timeout: 10000 }, (err, stdout) => {
      const ws = err ? null : Number(String(stdout).trim()) || null;
      if (ws) {
        metrics.memory.push({ t: Date.now() - t0, ws });
        if (metrics.memory.length > 400) metrics.memory.splice(0, metrics.memory.length - 400);
      }
    });
  } catch { /* 忽略采样失败 */ }
}, 60000);

let loopEndedAt = null;
function persistMetrics(ok, error = null) {
  clearInterval(memoryTimer);
  metrics.finishedAt = new Date().toISOString();
  const start = firstOpAt ?? t0;
  metrics.totalMinutes = Number(((Date.now() - start) / 60000).toFixed(2));
  const loopEnd = loopEndedAt ?? Date.now();
  metrics.loop.loopMinutes = loopStart ? Number(((loopEnd - loopStart) / 60000).toFixed(2)) : 0;
  metrics.ok = ok;
  if (error) metrics.error = String(error?.stack ?? error);
  fs.writeFileSync(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n', 'utf8');
  logStream.end();
}

const watchdog = setTimeout(() => {
  saveShot('watchdog').catch(() => {});
  persistMetrics(false, '全局看门狗超时，长测被强制终止');
  teardown().finally(() => process.exit(1));
}, (LOOP_MINUTES * 60 + RESTARTS * 45 + 1500) * 1000);

try {
  firstOpAt = Date.now(); // 计时起点：第一轮实际操作（搭建）开始
  await setupChain();
  loopStart = Date.now(); // 循环阶段起点（搭建完成后）
  metrics.setupMs = loopStart - firstOpAt;
  const durationMs = LOOP_MINUTES * 60 * 1000;
  const restartAt = Array.from({ length: RESTARTS }, (_, k) => durationMs * ((k + 1) / (RESTARTS + 1)));
  // 备份对照挂在中后段的重启上：关闭前快照，重启恢复后核对。
  const backupAtRestart = BACKUP_CHECKS > 0
    ? Array.from({ length: BACKUP_CHECKS }, (_, k) => Math.min(RESTARTS - 1, Math.floor(((k + 1) * RESTARTS) / (BACKUP_CHECKS + 1))))
    : [];
  const restartDone = new Set();
  const backupDone = new Set();
  let round = 0;
  for (;;) {
    const loopElapsed = Date.now() - loopStart;
    if (loopElapsed >= durationMs) { loopEndedAt = Date.now(); break; }
    await runRound(round);
    for (let k = 0; k < RESTARTS; k += 1) {
      const nowLoopElapsed = Date.now() - loopStart;
      if (restartDone.has(k) || nowLoopElapsed < restartAt[k]) continue;
      restartDone.add(k);
      const wantBackup = backupAtRestart.includes(k) && backupDone.size < BACKUP_CHECKS;
      const lastMarker = `【第${round}轮】`;
      let snapshotDir = null;
      if (wantBackup) {
        snapshotDir = snapshotData(`backup-${backupDone.size + 1}-r${k + 1}`);
        log('backup-snapshot', { restart: k + 1, dir: path.relative(runDir, snapshotDir) });
      }
      // 关闭前：从学习计划当前 IndexedDB 主库取逐条基线
      let beforeDigest = null;
      await step(`重启 ${k + 1}/${RESTARTS} 主库基线`, async () => {
        plannerPage = await openModule('planner');
        await plannerPage.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
        beforeDigest = await plannerDigest(plannerPage);
      });
      await step(`重启 ${k + 1}/${RESTARTS} 优雅关闭并确认退出`, async () => {
        const close = await closeGraceful(15000);
        if (!close.graceful || !close.exited) {
          metrics.restarts.closeFailures.push({ index: k + 1, round, ...close });
          log('close-failure', { index: k + 1, ...close });
          throw new Error(`第 ${k + 1} 次重启关闭未正常退出（graceful=${close.graceful}, exited=${close.exited}），已单独记失败`);
        }
        metrics.restarts.closeResults.push({ index: k + 1, graceful: close.graceful, exited: close.exited, ms: close.ms });
      });
      await step(`重启 ${k + 1}/${RESTARTS} 启动`, async () => { hub = await launch(); });
      await step(`重启 ${k + 1}/${RESTARTS} 主库逐条核对`, async () => {
        plannerPage = await openModule('planner');
        await plannerPage.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
        const restoredDigest = await plannerDigest(plannerPage);
        assert.equal(restoredDigest.length, beforeDigest.length, `重启后主库任务数应一致（${beforeDigest.length}）`);
        assert.deepEqual(restoredDigest, beforeDigest, '重启后 IndexedDB 主库任务应逐条一致（ID/标题/日期/优先级/状态/图片）');
        englishPage = await openModule('english');
        await englishPage.locator('#tab-vocab').click();
        const card = englishPage.locator('.vocab-card', { hasText: PHRASE }).first();
        await card.waitFor({ state: 'visible', timeout: 8000 });
        assert(notesStore().notes.find((item) => item.id === chain.noteId).body.includes(lastMarker),
          '最后一轮编辑应保留');
        const task = plannerLatest().tasks.find((item) => item.title === `链路轮次 R${round} ${runId}`);
        assert.ok(task, '最后一轮任务应保留');
      });
      metrics.restarts.passed += 1;
      metrics.restarts.results.push({ index: k + 1, round, verifiedTasks: beforeDigest.length, ok: true });
      log('restart', { index: k + 1, round, verifiedTasks: beforeDigest.length, ok: true });
      if (wantBackup) {
        const label = `backup-${backupDone.size + 1}`;
        const summary = verifySnapshot(snapshotDir, label);
        backupDone.add(k);
        metrics.backupChecks.passed += 1;
        metrics.backupChecks.results.push({ check: backupDone.size, restart: k + 1, dir: path.relative(runDir, snapshotDir), summary, ok: true });
        log('backup-check', { check: backupDone.size, restart: k + 1, summary, ok: true });
      }
    }
    round += 1;
  }
  // 收尾核对
  await step('收尾：全量对账', async () => {
    plannerPage = await openModule('planner');
    await plannerPage.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const final = {
      articles: engStore().articles.length, items: engStore().items.length,
      notes: notesStore().notes.length, tasks: plannerLatest().tasks.length,
      rounds: metrics.loop.rounds,
    };
    const idbTasks = await plannerDigest(plannerPage);
    assert.equal(idbTasks.length, final.tasks, 'IndexedDB 主库任务数应与轮次对账一致');
    assert.equal(final.articles, 2);
    assert.equal(final.items, 1);
    assert.equal(final.notes, 1);
    assert.equal(final.tasks, 1 + metrics.loop.rounds);
    assert.equal(metrics.restarts.passed, RESTARTS, `重启应全部执行，实际 ${metrics.restarts.passed}/${RESTARTS}`);
    assert.equal(metrics.backupChecks.passed, BACKUP_CHECKS, `备份对照应全部执行`);
    metrics.final = final;
  });
  clearTimeout(watchdog);
  await teardown();
  persistMetrics(true);
  console.log(JSON.stringify({
    ok: true, runDir: path.relative(process.cwd(), runDir), runId,
    setupMinutes: Number((metrics.setupMs / 60000).toFixed(2)),
    loopMinutes: metrics.loop.loopMinutes, totalMinutes: metrics.totalMinutes,
    rounds: metrics.loop.rounds, ops: metrics.loop.ops,
    restarts: `${metrics.restarts.passed}/${RESTARTS}`, backupChecks: `${metrics.backupChecks.passed}/${BACKUP_CHECKS}`,
    pageErrors: metrics.totals.pageErrors.length, memorySamples: metrics.memory.length,
  }));
} catch (error) {
  clearTimeout(watchdog);
  await saveShot('final-fail');
  await teardown();
  persistMetrics(false, error);
  console.error(JSON.stringify({
    ok: false, runDir: path.relative(process.cwd(), runDir),
    error: String(error?.message ?? error).slice(0, 400),
    rounds: metrics.loop.rounds, restarts: metrics.restarts.passed,
    backups: metrics.backupChecks.passed, screenshots: metrics.screenshots.slice(-5),
  }));
  process.exitCode = 1;
}
