// 跨模块恢复验收收尾（源码版，隔离目录，合成数据）：
//   三个任务量级各走一次真实导出→导入：每份备份恢复到全新隔离目录，
//   验证预览未写库、确认后 IndexedDB 主库逐条一致、附件哈希匹配；
//   并至少抽查一次「恢复后的笔记点击链接 → 打开英语词句本」。
// 用法：node scripts/chain-recovery-e2e.mjs [--scales=10,150,400]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, inside, modules, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (!buildsReady()) throw new Error('请先执行 npm run build。');
function argument(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}
const SCALES = (argument('scales', '10,150,400').split(',').map(Number)).filter((n) => n > 0);

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const executablePath = createRequire(path.join(benchDir, 'package.json'))('electron');

const runId = 'CR-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const runDir = inside('artifacts/chain-recovery', `${runId}-s${SCALES.join('-')}`);
const shots = path.join(runDir, 'shots');
fs.mkdirSync(shots, { recursive: true });
const profiles = new Map(); // label -> dir

const ARTICLE_TITLE = `链路恢复 ${runId} Ocean Carbon`;
const ARTICLE_TEXT = Array.from({ length: 5 }, () => [
  'The ocean stores heat and carbon, and scientists trace these flows every year.',
  'Coral reefs act as a carbon sink for the surrounding waters and shelter young fish.',
  'Cold currents carry nutrients upward and feed vast schools of small silver fish.',
  'Satellites record surface temperature along the drifting boundary of the gulf stream.',
  'Researchers publish their yearly measurements in open archives for every student.',
].join('\n\n')).join('\n\n');
const PHRASE = 'carbon sink';
const TASK_TITLE = '复习：carbon sink';
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const PLANNER_IMAGE_BASE64 = fs.readFileSync(inside('2026_8-3_TODOList/tests/fixtures/note-image.png')).toString('base64');
const dueIn = (days) => {
  const target = new Date();
  target.setDate(target.getDate() + days);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
};

const results = [];
const recoveryRecords = [];
const logs = [];
const pageErrors = [];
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
    console.error(`FAIL ${name}: ${String(err.message).slice(0, 300)}`);
    throw err;
  }
}

const metrics = { startedAt: new Date().toISOString(), runId, scales: SCALES, records: recoveryRecords, screenshots: [] };

async function saveShot(name) {
  try {
    const file = path.join(shots, `${Date.now()}-${name}.png`);
    if (application) {
      const anyPage = application.context().pages().find(Boolean);
      await anyPage?.screenshot({ path: file });
      metrics.screenshots.push(path.relative(runDir, file));
    }
  } catch { /* 截图失败不掩盖原始错误 */ }
}

async function launch(label) {
  const profileDir = path.join(runDir, 'profile-' + label);
  profiles.set(label, profileDir);
  fs.mkdirSync(profileDir, { recursive: true });
  application = await _electron.launch({
    executablePath, args: [root, `--study-data=${path.relative(root, profileDir)}`], cwd: root, env: localEnv(), timeout: 30000,
  });
  application.process().stdout?.on('data', (data) => logs.push(data.toString()));
  application.process().stderr?.on('data', (data) => logs.push(data.toString()));
  application.context().on('page', (candidate) => {
    candidate.on('pageerror', (error) => pageErrors.push({ url: candidate.url(), message: error.message }));
    candidate.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${candidate.url()}] ${message.text()}`);
    });
  });
  hub = await waitForBoot(application);
  return hub;
}

// 优雅关闭；超时视为失败（强制退出只允许在最终收尾使用）。
async function closeApp(label, timeout = 15000) {
  if (!application) return { graceful: true, ms: 0 };
  const pid = application.process()?.pid;
  const started = Date.now();
  let graceful = true;
  try {
    await Promise.race([
      application.close(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('close-timeout')), timeout)),
    ]);
  } catch {
    graceful = false;
    await saveShot(`close-timeout-${label}`);
  }
  if (!graceful) {
    logs.push(`[close] ${label} 优雅关闭超时，按失败记录后强制退出收尾\n`);
    await application.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
  }
  // 确认旧进程已退出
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

async function getModulePage(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = application.context().pages().find((p) => p.url().startsWith(`study://${id}/`));
    if (page) { await page.waitForLoadState('domcontentloaded'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面`);
}

async function openModule(hubPage, id, route) {
  const result = await hubPage.evaluate(({ moduleId, route: r }) => window.studyTools.open(moduleId, r), { moduleId: id, route });
  assert.equal(result.ok, true, `打开模块 ${id} 失败：${result.message ?? ''}`);
  return getModulePage(id);
}

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const squash = (text) => String(text).replace(/\s+/g, '');
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const plannerData = (page) => page.evaluate(async () => JSON.parse(await DB.currentRaw()));
const plannerDataSafe = (page) => page.evaluate(async () => {
  try { return JSON.parse(await DB.currentRaw()); } catch { return null; }
});

function mockSaveDialog(paths) {
  return application.evaluate(({ dialog }, joined) => {
    const queue = joined.split('|');
    dialog.showSaveDialog = async (_win, options) =>
      options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePath: queue.shift() };
    dialog.showOpenDialog = async () => ({ canceled: true });
  }, paths.join('|'));
}
function mockOpenDialog(filePath) {
  return application.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async (_win, options) =>
      options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePaths: [file] };
  }, filePath);
}

// 主库逐条核对：按 id 对齐，核对标题/截止日/计划日/优先级/状态/图片负载哈希。
function tasksDigest(tasks) {
  return tasks.map((task) => ({
    id: task.id, title: task.title, dueDate: task.dueDate ?? null, plannedDate: task.plannedDate ?? null,
    priority: task.priority, status: task.status,
    imagesSha: sha256(JSON.stringify(task.noteImages ?? [])),
  }));
}
function verifyTasksAgainst(expectedTasks, actualTasks, label) {
  const actualById = new Map(actualTasks.map((task) => [task.id, task]));
  assert.equal(actualTasks.length, expectedTasks.length, `[${label}] 任务数量应一致`);
  const expectedDigest = tasksDigest(expectedTasks);
  const actualDigest = tasksDigest(actualTasks);
  const actualMap = new Map(actualDigest.map((item) => [item.id, item]));
  for (const item of expectedDigest) {
    const match = actualMap.get(item.id);
    assert.ok(match, `[${label}] 任务 ${item.id} 应存在于主库`);
    assert.deepEqual(match, item, `[${label}] 任务 ${item.id} 关键字段/图片应逐条一致`);
  }
  return { count: actualTasks.length, matched: expectedDigest.length, imagesSha: sha256(JSON.stringify(expectedDigest)) };
}

async function pollLabel(fn, predicate, label, timeout = 20000) {
  const deadline = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try { ok = Boolean(predicate(fn())); } catch { ok = false; }
    if (ok) return;
    if (Date.now() > deadline) throw new Error(`${label} 未在超时内满足条件`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}

// —— Part 0：基础数据（真实界面操作产出模板与导出包） ——
async function buildBase() {
  const exportEnglish = path.join(runDir, 'english-export.flashenglish.json');
  const exportNotes = path.join(runDir, 'notes-export.studynotes.json');
  await check('P0 基础数据：文章→收藏→存随心记→附件→任务→三份导出', async () => {
    await launch('base');
    const english = await openModule(hub, 'english');
    await english.waitForSelector('#root .fe-app', { state: 'attached', timeout: 30000 });
    try {
      await expect(english.locator('.article-item').first()).toBeVisible({ timeout: 15000 });
    } catch {
      await english.reload();
      await expect(english.locator('.article-item').first()).toBeVisible({ timeout: 20000 });
    }
    await english.waitForTimeout(300);
    await english.locator('#btn-new-article').click();
    await english.locator('#article-title').fill(ARTICLE_TITLE);
    await english.locator('#article-text').fill(ARTICLE_TEXT);
    await english.locator('#article-confirm').click();
    await english.waitForSelector('#reader-title');
    const picked = await english.evaluate(({ needle, length }) => {
      const para = [...document.querySelectorAll('#reader-body .para')].find((p) => p.textContent.includes(needle));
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
    await english.locator('#select-button').click();
    await english.waitForSelector('#dlg-item', { state: 'visible' });
    await english.locator('#item-meaning').fill('碳汇');
    await english.locator('#item-confirm').click();
    await english.locator('#tab-vocab').click();
    await english.waitForSelector('.vocab-card', { timeout: 10000 });
    await english.locator('.vocab-card', { hasText: PHRASE }).first()
      .getByRole('button', { name: '✎ 存为随心记' }).click();
    await english.waitForSelector('#toast', { state: 'visible', timeout: 8000 });
    const baseDir = profiles.get('base');
    await pollLabel(() => {
      const file = path.join(baseDir, 'notes', 'notes.json');
      return fs.existsSync(file) ? readJSON(file).notes.length : 0;
    }, (value) => value === 1, '笔记落盘');
    const notes = await openModule(hub, 'notes');
    await notes.locator('.note-item', { hasText: PHRASE }).click();
    await notes.evaluate(({ b64 }) => {
      const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
      const file = new File([bytes], '恢复验收附件.png', { type: 'image/png' });
      const data = new DataTransfer();
      data.items.add(file);
      document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    }, { b64: PNG_BASE64 });
    await notes.locator('#note-body').fill(`${readJSON(path.join(baseDir, 'notes', 'notes.json')).notes[0].body}\n（恢复验收编辑 ${runId}）`);
    await notes.waitForFunction(() => {
      const el = document.querySelector('#save-status');
      return el && el.textContent.includes('已保存');
    }, { timeout: 12000 });
    // 由笔记创建任务（截止日明天），再在计划侧补充图片附件。
    await notes.getByRole('button', { name: '＋ 添加复习任务' }).click();
    await notes.waitForSelector('#dlg-review', { state: 'visible' });
    await notes.locator('#review-priority').selectOption('2');
    await notes.locator('#review-due').fill(dueIn(1));
    await notes.locator('#review-confirm').click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('planner');
    const planner = await getModulePage('planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    await hub.evaluate(() => window.studyTools.open('planner', '/matrix'));
    await planner.waitForTimeout(700);
    await planner.evaluate((title) => {
      const card = [...document.querySelectorAll('button, div, span')]
        .filter((el) => (el.textContent || '').includes(title))
        .sort((a, b) => (a.textContent || '').length - (b.textContent || '').length)[0];
      card.click();
    }, TASK_TITLE);
    await planner.waitForSelector('#detail-overlay', { state: 'visible', timeout: 8000 });
    await planner.locator('#detail-notes').fill(`恢复验收任务备注 ${runId}`);
    await planner.locator('#detail-notes').evaluate((element, base64) => {
      const file = new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], '恢复截图.png', { type: 'image/png' });
      const transfer = new DataTransfer();
      transfer.items.add(file);
      element.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer }));
    }, PLANNER_IMAGE_BASE64);
    await planner.waitForSelector('#task-note-images .note-image-item', { timeout: 8000 });
    await planner.locator('#btn-save-detail').click();
    await planner.waitForSelector('#detail-overlay', { state: 'hidden', timeout: 8000 });
    // 三份导出
    await mockSaveDialog([exportEnglish, exportNotes]);
    await hub.evaluate(() => window.studyTools.open('english'));
    await english.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportEnglish) ? fs.statSync(exportEnglish).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    await hub.evaluate(() => window.studyTools.open('notes'));
    await notes.getByRole('button', { name: '导出', exact: true }).click();
    await expect.poll(() => fs.existsSync(exportNotes) ? fs.statSync(exportNotes).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    await hub.evaluate(() => window.studyTools.open('planner'));
    await planner.locator('#btn-open-settings').click();
    await expect(planner.locator('#settings-overlay')).toBeVisible();
    await planner.locator('#btn-export').click();
    let plannerExport = null;
    await expect.poll(async () => {
      plannerExport = await hub.evaluate(() => window.studyTools.getState().then((state) => state.lastExport));
      return Boolean(plannerExport && fs.existsSync(plannerExport));
    }, { timeout: 15000, message: '计划导出应写入导出目录' }).toBe(true);
    // 把真实导出复制为固定路径模板，供三量级合成备份克隆。
    fs.copyFileSync(plannerExport, path.join(runDir, 'planner-template-export.json'));
    await planner.locator('#btn-close-settings').click();
    await expect(planner.locator('#settings-overlay')).toBeHidden();
    const closeResult = await closeApp('base');
    assert.equal(closeResult.graceful, true, '基础目录关闭应优雅退出');
  });
  return { exportEnglish: path.join(runDir, 'english-export.flashenglish.json'), exportNotes: path.join(runDir, 'notes-export.studynotes.json'), plannerExport: path.join(runDir, 'planner-template-export.json') };
}

// —— Part 1：三量级导出导入 ——
function makeFixture(templateExport, count, label) {
  const template = templateExport.tasks[0];
  const baseTime = new Date().toISOString();
  const tasks = Array.from({ length: count }, (_, i) => ({
    ...structuredClone(template),
    id: `fx${count}t${String(i).padStart(4, '0')}`,
    title: `量级${count} 任务 ${i + 1}/${count}`,
    createdAt: baseTime,
    order: i,
    dueDate: i % 3 === 0 ? dueIn((i % 7) + 1) : null,
    plannedDate: i % 3 === 0 ? dueIn((i % 7) + 1) : null,
    status: 'active',
    noteImages: [2, Math.floor(count / 2), count - 1].includes(i) ? structuredClone(template.noteImages) : [],
    subtasks: [],
  }));
  return { ...structuredClone(templateExport), tasks, deadlines: [], reminders: [] };
}

async function runScale(count, bundles) {
  const record = { scale: count, steps: {} };
  await check(`S${count}-src 生成量级数据：导入合成备份并核对主库`, async () => {
    await launch(`scale${count}-src`);
    const planner = await openModule(hub, 'planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const fixtureFile = bundles.fixtureFile;
    const before = (await plannerDataSafe(planner))?.tasks?.length ?? 0;
    assert.equal(before, 0, 'src 目录初始无任务');
    // 预览不写库
    let previewText = '';
    planner.once('dialog', async (dialogEvent) => { previewText = dialogEvent.message(); await dialogEvent.dismiss(); });
    await planner.locator('#import-file-input').setInputFiles(fixtureFile);
    await expect.poll(() => previewText).toContain('导入预览');
    assert.equal((await plannerDataSafe(planner))?.tasks?.length ?? 0, 0, '取消预览不应写库');
    planner.once('dialog', async (dialogEvent) => { await dialogEvent.accept(); });
    await planner.locator('#import-file-input').setInputFiles(fixtureFile);
    await expect.poll(async () => {
      try { return (await plannerDataSafe(planner))?.tasks?.length; } catch { return undefined; }
    }, { timeout: 30000 }).toBe(count);
    const imported = await plannerData(planner);
    record.steps.srcImport = verifyTasksAgainst(bundles.fixture.tasks, imported.tasks, `scale${count}-src`);
    assert.ok((await plannerData(planner)).tasks.some((task) => (task.noteImages ?? []).length > 0), '带图任务应导入');
    const closeResult = await closeApp(`scale${count}-src`);
    assert.equal(closeResult.graceful && closeResult.exited, true, 'src 关闭应优雅退出且进程确认退出');
    record.steps.srcClose = closeResult;
  });

  await check(`S${count}-dst 备份恢复：导出→全新目录导入→主库逐条一致`, async () => {
    // 在 src 目录导出
    await launch(`scale${count}-src`);
    const plannerSrc = await openModule(hub, 'planner');
    await plannerSrc.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const exportFile = path.join(runDir, `planner-export-${count}.json`);
    await plannerSrc.locator('#btn-open-settings').click();
    await expect(plannerSrc.locator('#settings-overlay')).toBeVisible();
    await plannerSrc.locator('#btn-export').click();
    // planner 导出直接写入导出目录并更新 state.lastExport，不走保存对话框。
    let lastExport = null;
    await expect.poll(async () => {
      lastExport = await hub.evaluate(() => window.studyTools.getState().then((state) => state.lastExport));
      return Boolean(lastExport && fs.existsSync(lastExport));
    }, { timeout: 20000, message: '计划导出应写入导出目录' }).toBe(true);
    fs.copyFileSync(lastExport, exportFile);
    await plannerSrc.locator('#btn-close-settings').click();
    await expect(plannerSrc.locator('#settings-overlay')).toBeHidden();
    const srcTasks = (await plannerData(plannerSrc)).tasks;
    await closeApp(`scale${count}-src`);
    // 全新隔离目录导入
    await launch(`scale${count}-dst`);
    const plannerDst = await openModule(hub, 'planner');
    await plannerDst.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    const before = (await plannerDataSafe(plannerDst))?.tasks?.length ?? 0;
    assert.equal(before, 0, 'dst 目录初始无任务');
    let previewText = '';
    plannerDst.once('dialog', async (dialogEvent) => { previewText = dialogEvent.message(); await dialogEvent.dismiss(); });
    await plannerDst.locator('#import-file-input').setInputFiles(exportFile);
    await expect.poll(() => previewText).toContain('导入预览');
    assert.equal((await plannerDataSafe(plannerDst))?.tasks?.length ?? 0, 0, '预览阶段不应写库');
    plannerDst.once('dialog', async (dialogEvent) => { await dialogEvent.accept(); });
    await plannerDst.locator('#import-file-input').setInputFiles(exportFile);
    await expect.poll(async () => {
      try { return (await plannerDataSafe(plannerDst))?.tasks?.length; } catch { return undefined; }
    }, { timeout: 30000 }).toBe(count);
    const restored = await plannerData(plannerDst);
    record.steps.dstRestore = verifyTasksAgainst(srcTasks, restored.tasks, `scale${count}-dst`);
    const imageTasksSrc = srcTasks.filter((task) => (task.noteImages ?? []).length > 0);
    for (const task of imageTasksSrc) {
      const match = restored.tasks.find((item) => item.id === task.id);
      assert.deepEqual(match.noteImages, task.noteImages, `[scale${count}-dst] 图片附件字节应逐张一致`);
    }
    await closeApp(`scale${count}-dst`);
    record.steps.dstClose = { done: true };
  });
  return record;
}

// —— Part 2：恢复后的笔记点击链接，打开英语词句本 ——
async function linkSpotCheck(bundles) {
  await check('LINK 恢复后的笔记点击链接打开英语词句本', async () => {
    // 在最后一个 dst 目录导入英语与笔记数据（英语种子已在首次启动写入）。
    const lastLabel = `scale${SCALES[SCALES.length - 1]}-dst`;
    const lastDir = profiles.get(lastLabel);
    await launch(lastLabel);
    const english = await openModule(hub, 'english');
    await mockOpenDialog(bundles.exportEnglish);
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('2 篇文章');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await pollLabel(() => {
      const file = path.join(lastDir, 'english', 'english.json');
      return fs.existsSync(file) ? readJSON(file).items.length : 0;
    }, (value) => value === 1, '英语词句副本落盘');
    const notes = await openModule(hub, 'notes');
    await mockOpenDialog(bundles.exportNotes);
    await notes.getByRole('button', { name: '导入', exact: true }).click();
    await expect(notes.locator('#dlg-import')).toBeVisible();
    await expect(notes.locator('#import-summary')).toContainText('共 1 条笔记');
    await notes.locator('#import-confirm').click();
    await expect(notes.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await pollLabel(() => {
      const file = path.join(lastDir, 'notes', 'notes.json');
      return fs.existsSync(file) ? readJSON(file).notes.length : 0;
    }, (value) => value === 1, '笔记副本落盘');
    const note = readJSON(path.join(lastDir, 'notes', 'notes.json')).notes[0];
    assert.equal(note.link.moduleId, 'english', '跨模块关联应保留');
    await notes.locator('.note-item', { hasText: PHRASE }).first().click();
    // 点击恢复后笔记的链接，打开英语词句本
    await notes.getByRole('button', { name: '↗ 打开' }).click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('english');
    const englishPage = await getModulePage('english');
    await englishPage.locator('#tab-vocab').click();
    await expect(englishPage.locator('.vocab-card', { hasText: PHRASE }).first()).toBeVisible({ timeout: 10000 });
    await englishPage.screenshot({ path: path.join(runDir, 'link-spot-check.png') });
    metrics.screenshots.push('link-spot-check.png');
    await closeApp('link-spot-check');
    recoveryRecords.push({ label: 'link-spot-check', opened: 'english', view: 'vocab', phraseVisible: true });
  });
}

try {
  const bundles = await buildBase();
  const plannerTemplate = readJSON(bundles.plannerExport);
  assert.ok(plannerTemplate.tasks?.length >= 1, '模板导出应至少包含一条真实任务');
  for (const count of SCALES) {
    const fixture = makeFixture(plannerTemplate, count, runId);
    const fixtureFile = path.join(runDir, `fixture-${count}.json`);
    fs.writeFileSync(fixtureFile, JSON.stringify(fixture));
    await runScale(count, { fixture, fixtureFile }).then((record) => recoveryRecords.push(record));
  }
  await linkSpotCheck(bundles);
  await check('FIN 无未捕获页面异常', async () => {
    assert.deepEqual(pageErrors, [], `页面异常：${JSON.stringify(pageErrors)}`);
    return { pageErrors: 0 };
  });
  metrics.ok = true;
} catch (error) {
  metrics.ok = false;
  metrics.error = String(error?.stack ?? error).slice(0, 1500);
  console.error(error);
  process.exitCode = 1;
} finally {
  try { await closeApp('final-teardown', 8000); } catch { /* 收尾兜底 */ }
  if (application) {
    await Promise.race([
      application.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
    try { application.process()?.kill(); } catch { /* 进程已退出 */ }
  }
  metrics.finishedAt = new Date().toISOString();
  metrics.pageErrors = pageErrors;
  fs.writeFileSync(path.join(runDir, 'results.json'), JSON.stringify({ date: new Date().toISOString(), runId, results, recoveryRecords, metrics }, null, 2));
  fs.writeFileSync(path.join(runDir, 'recovery-records.json'), JSON.stringify(recoveryRecords, null, 2));
  fs.writeFileSync(path.join(runDir, 'app.log'), logs.join(''));
  const passed = results.filter((item) => item.ok).length;
  console.log(`${passed}/${results.length} checks passed`);
  console.log(JSON.stringify({ ok: metrics.ok, runDir: path.relative(process.cwd(), runDir), records: recoveryRecords }));
}

