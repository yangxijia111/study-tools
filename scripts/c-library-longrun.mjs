// 学习资料库桌面长测（C 语言 + 数据结构）：
//   阶段A 正常桌面回归（独立数据目录）→ 阶段B 连续循环压测（默认 30 分钟，逐循环断言，含跨科检索/跳页/切换）
//   → 阶段C 多次关闭重启验证分科续读（默认 10 次）。
// 用法：node scripts/c-library-longrun.mjs [--minutes=30] [--restarts=10] [--seed=20261115]
// 全程记录操作数、耗时、页图加载失败、未捕获异常与进程内存趋势；失败时保存截图与日志。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { createRequire } from 'node:module';
import { root, benchDir, inside, modules, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { clickComputerModule } from './click-computer-module.mjs';

function argument(name, fallback) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return found ? Number(found.slice(prefix.length)) : fallback;
}

const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const executablePath = createRequire(path.join(benchDir, 'package.json'))('electron');

const LOOP_MINUTES = argument('minutes', 30);
const RESTARTS = argument('restarts', 10);
const SEED = argument('seed', 20261116);
const STEP_TIMEOUT = 30000;

const cSource = inside('.study-tools-data', 'c-library');
const dsSource = inside('artifacts', 'study-library-import', 'ds');
const cIndexSource = inside('artifacts', 'study-library-index', 'c-index.json');
const dsIndexSource = inside('artifacts', 'study-library-index', 'ds-index.json');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const runDir = inside('artifacts', 'c-library-longrun', `${runId}-m${LOOP_MINUTES}-r${RESTARTS}`);
const profile = path.join(runDir, 'profile');
const target = path.join(profile, 'c-library');
const shots = path.join(runDir, 'shots');
fs.mkdirSync(path.join(target, 'objects'), { recursive: true });
fs.mkdirSync(shots, { recursive: true });

const cCatalog = JSON.parse(fs.readFileSync(path.join(cSource, 'catalog.json'), 'utf8'));
const dsCatalog = JSON.parse(fs.readFileSync(path.join(dsSource, 'catalog.json'), 'utf8'));
const cIndex = JSON.parse(fs.readFileSync(cIndexSource, 'utf8'));
const dsIndex = JSON.parse(fs.readFileSync(dsIndexSource, 'utf8'));
const SUBJECTS = [
  { name: 'C 语言', catalog: cCatalog, index: cIndex },
  { name: '数据结构', catalog: dsCatalog, index: dsIndex },
];
const allEntries = SUBJECTS.flatMap((subject) => subject.index.entries.map((entry) => ({ ...entry, subject: subject.name })));
const expectedSummary = SUBJECTS.map((subject) =>
  subject.name + ' ' + subject.catalog.documents.length + ' 份 · ' +
  subject.catalog.documents.reduce((sum, doc) => sum + doc.pages.length, 0) + ' 页 · ' +
  subject.index.topics.length + ' 个专题').join('；');

// 播种完整资料：两科目录、索引与全部页图（对象按哈希共享，直接合并；独立数据目录，不写真实数据）
fs.copyFileSync(path.join(cSource, 'catalog.json'), path.join(target, 'catalog.json'));
fs.copyFileSync(path.join(dsSource, 'catalog.json'), path.join(target, 'catalog-ds.json'));
fs.copyFileSync(cIndexSource, path.join(target, 'index.json'));
fs.copyFileSync(dsIndexSource, path.join(target, 'index-ds.json'));
fs.cpSync(path.join(cSource, 'objects'), path.join(target, 'objects'), { recursive: true });
fs.cpSync(path.join(dsSource, 'objects'), path.join(target, 'objects'), { recursive: true });

// 可复现的伪随机（固定种子，失败可重放）
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(SEED);
const pick = (list) => list[Math.floor(rng() * list.length)];

const KEYWORDS = ['printf', 'scanf', 'switch', 'static', '递归', '冒泡', '指针', '补码', '逗号表达式',
  '结构体', 'strlen', 'do-while', '宏定义', '转义', '短路', '二维数组', '行指针', 'typedef', '共用体', '野指针',
  '顺序表', '单链表', '栈和队列', '哈夫曼', '邻接表', '折半查找', '散列表', '二叉排序树', '快速排序', '堆排序'];
const TYPE_CYCLE = ['讲解', '例题', '易错点', '全部'];
const SUBJECT_CYCLE = ['全部', 'C 语言', '数据结构'];
const SWITCH_MODULES = ['notes', 'english'];

const metrics = {
  startedAt: new Date().toISOString(), seed: SEED,
  regression: { steps: 0, ok: null }, loop: { requestedMinutes: LOOP_MINUTES, actualMinutes: null, iterations: 0, ops: 0 },
  restarts: { requested: RESTARTS, passed: 0, results: [] },
  totals: { ops: 0, webpFailures: 0, pageErrors: [], imageErrorSeen: 0 },
  memory: [], screenshots: [],
};
const logStream = fs.createWriteStream(path.join(runDir, 'log.jsonl'), { flags: 'a' });
const log = (event, data = {}) => logStream.write(JSON.stringify({ t: new Date().toISOString(), event, ...data }) + '\n');

let application;
let page;
let hub;
const t0 = Date.now();

async function saveShot(name) {
  try {
    const file = path.join(shots, `${Date.now() - t0}-${name}.png`);
    await page?.screenshot({ path: file });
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
    metrics.totals.ops += 1;
    log('step', { name, ms: Date.now() - started, ok: true });
  } catch (error) {
    log('step', { name, ms: Date.now() - started, ok: false, error: String(error?.message ?? error) });
    await saveShot('step-fail');
    throw error;
  }
}

async function launch() {
  application = await _electron.launch({
    executablePath, args: [root, '--study-data=' + path.relative(root, profile)],
    cwd: root, env: localEnv(), timeout: 30000,
  });
  hub = await waitForBoot(application);
  application.process()?.once?.('exit', (code) => log('app-exit', { code }));
  await clickComputerModule(application, hub, expect, 'c-library');
  const findPage = () => application.context().pages().find((item) => item.url().startsWith('study://c-library/'));
  await expect.poll(() => Boolean(findPage()), { timeout: 15000 }).toBe(true);
  page = findPage();
  page.on('pageerror', (error) => {
    metrics.totals.pageErrors.push({ t: Date.now() - t0, message: String(error?.message ?? error) });
    log('pageerror', { message: String(error?.message ?? error) });
  });
  page.on('response', (response) => {
    if (response.url().includes('/library-data/objects/') && response.status() >= 400) {
      metrics.totals.webpFailures += 1;
      log('webp-fail', { url: response.url(), status: response.status() });
    }
  });
  return page;
}

async function closeApp() {
  try { await application?.close(); } catch { /* 已退出 */ }
  application = undefined;
}

async function sheetReady() {
  await expect.poll(() => page.locator('#sheet').evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 15000 }).toBe(true);
}

async function gotoPage(value) {
  await page.locator('#page').fill(String(value));
  await page.locator('#page').press('Tab');
  await sheetReady();
}

// 文档身份 = 学科::文件名；阅读器标题为「学科 · 文件名」
function labelOf(key) {
  const at = key.indexOf('::');
  return key.slice(0, at) + ' · ' + key.slice(at + 2);
}

async function showSubject(subject) {
  await page.locator(`#subject-tabs .subject-tab[data-subject="${subject}"]`).click();
}

async function searchAndOpen(keyword) {
  await page.locator('#tab-catalog').click();
  await showSubject('全部'); // 关键词横跨两科，统一从全部视图检索
  await page.locator('#search').fill(keyword);
  // 关键词可能命中多页，断言至少出现一个页级检索结果
  const first = page.locator('#results .entry[data-page]').first();
  await expect(first, `「${keyword}」应有页级检索结果`).toBeVisible({ timeout: 15000 });
  const doc = await first.getAttribute('data-document');
  const num = Number(await first.getAttribute('data-page'));
  await first.click();
  await sheetReady();
  await expect(page.locator('#document-name')).toHaveText(labelOf(doc));
  await expect(page.locator('#page')).toHaveValue(String(num));
  return { doc, page: num };
}

async function topicFlow(iteration) {
  const activeType = TYPE_CYCLE[iteration % TYPE_CYCLE.length];
  const candidates = allEntries.filter((entry) => activeType === '全部' || entry.type === activeType);
  const topicId = pick([...new Set(candidates.map((entry) => entry.topic))]);
  const expected = candidates.filter((entry) => entry.topic === topicId).length;
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-results')).toBeVisible();
  await page.locator('#type-filter .type-chip[data-type="' + activeType + '"]').click();
  await page.locator('#topic-select').selectOption(topicId);
  await expect(page.locator('#topic-results .entry')).toHaveCount(expected);
  if (expected > 0) {
    const entry = page.locator('#topic-results .entry').nth(Math.floor(rng() * expected));
    const doc = await entry.getAttribute('data-document');
    const num = Number(await entry.getAttribute('data-page'));
    await entry.click();
    await sheetReady();
    await expect(page.locator('#document-name')).toHaveText(labelOf(doc));
    await expect(page.locator('#page')).toHaveValue(String(num));
  }
  return { activeType, topicId, expected };
}

async function pagingFlow() {
  const max = Number(await page.locator('#page').evaluate((input) => input.max));
  const value = Number(await page.locator('#page').inputValue());
  if (value < max) {
    await page.locator('#next').click();
    await sheetReady();
    await expect(page.locator('#page')).toHaveValue(String(value + 1));
  } else {
    await page.locator('#previous').click();
    await sheetReady();
    await expect(page.locator('#page')).toHaveValue(String(value - 1));
  }
  await gotoPage(rng() < 0.5 ? 1 : max);
}

async function zoomFlow() {
  await page.locator('#zoom').click();
  await expect(page.locator('#viewport')).toHaveClass(/zoomed/);
  await page.locator('#zoom').click();
  await expect(page.locator('#viewport')).not.toHaveClass(/zoomed/);
}

// 跨科切换：在全部/C 语言/数据结构之间切换，目录条目数与当前阅读文档都要保持一致
async function subjectSwitchFlow(iteration) {
  const subject = SUBJECT_CYCLE[iteration % SUBJECT_CYCLE.length];
  const beforeDoc = await page.locator('#document-name').textContent();
  const expectedCount = subject === '全部'
    ? cCatalog.documents.length + dsCatalog.documents.length
    : (subject === 'C 语言' ? cCatalog : dsCatalog).documents.length;
  await page.locator('#tab-catalog').click(); // 先回目录视图，清空检索才会重渲染完整列表
  await page.locator('#search').fill('');
  await showSubject(subject);
  await expect(page.locator('#results .entry')).toHaveCount(expectedCount);
  await expect(page.locator('#document-name')).toHaveText(beforeDoc);
}

async function moduleSwitchFlow(iteration) {
  const target = SWITCH_MODULES[iteration % SWITCH_MODULES.length];
  const beforeDoc = await page.locator('#document-name').textContent();
  await hub.locator(`[data-module="${target}"]`).click();
  await expect.poll(() => application.context().pages()
    .some((item) => item.url().startsWith(`study://${target}/`)), { timeout: 15000 }).toBe(true);
  await clickComputerModule(application, hub, expect, 'c-library');
  await expect(page.locator('#summary')).toHaveText(expectedSummary);
  await expect(page.locator('#document-name')).toHaveText(beforeDoc);
}

// 进程内存趋势（每 30 秒采样主进程工作集，采样失败忽略）
const memoryTimer = setInterval(() => {
  try {
    const pid = application?.process?.()?.pid;
    if (!pid) return;
    exec(`powershell -NoProfile -Command "(Get-Process -Id ${pid}).WorkingSet64"`, { timeout: 10000 }, (err, stdout) => {
      const ws = err ? null : Number(String(stdout).trim()) || null;
      if (ws) {
        metrics.memory.push({ t: Date.now() - t0, ws });
        if (metrics.memory.length > 500) metrics.memory.splice(0, metrics.memory.length - 500);
      }
    });
  } catch { /* 忽略采样失败 */ }
}, 30000);

function persistMetrics(ok, error = null) {
  clearInterval(memoryTimer);
  metrics.finishedAt = new Date().toISOString();
  metrics.elapsedMinutes = Number(((Date.now() - t0) / 60000).toFixed(2));
  metrics.ok = ok;
  if (error) metrics.error = String(error?.stack ?? error);
  fs.writeFileSync(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n', 'utf8');
  logStream.end();
}

// —— 阶段A：正常桌面回归 ——
async function regression() {
  await step('打开资料库', async () => {
    await expect(page.locator('#summary')).toHaveText(expectedSummary);
    await expect(page.locator('#tab-topics')).toBeEnabled();
  });
  await step('关键词检索并打开', () => searchAndOpen(pick(KEYWORDS)));
  await step('专题筛选与跳转', () => topicFlow(0));
  await step('翻页与页码边界', () => pagingFlow());
  await step('放大切换', () => zoomFlow());
  await step('跨学科切换', () => subjectSwitchFlow(0));
  await step('切换工作台模块', () => moduleSwitchFlow(0));
  await step('关闭并重启续读', async () => {
    const doc = await page.locator('#document-name').textContent();
    const num = await page.locator('#page').inputValue();
    await closeApp();
    await launch();
    await expect(page.locator('#document-name')).toHaveText(doc);
    await expect(page.locator('#page')).toHaveValue(num);
    await sheetReady();
    metrics.restarts.results.push({ round: 'regression', doc, page: num, ok: true });
    metrics.restarts.passed += 1;
  });
  metrics.regression.steps = metrics.totals.ops;
  metrics.regression.ok = true;
}

// —— 阶段B：连续循环压测 ——
async function loop(durationMs) {
  const deadline = Date.now() + durationMs;
  let iteration = 0;
  while (Date.now() < deadline) {
    const started = Date.now();
    try {
      await step(`检索并打开 #${iteration}`, () => searchAndOpen(pick(KEYWORDS)));
      await step(`专题筛选跳转 #${iteration}`, () => topicFlow(iteration));
      await step(`翻页与边界 #${iteration}`, () => pagingFlow());
      await step(`放大切换 #${iteration}`, () => zoomFlow());
      await step(`跨学科切换 #${iteration}`, () => subjectSwitchFlow(iteration));
      await step(`切换工作台模块 #${iteration}`, () => moduleSwitchFlow(iteration));
      metrics.loop.iterations = iteration + 1;
      metrics.loop.ops = metrics.totals.ops - metrics.regression.steps;
      log('iteration', { iteration, ms: Date.now() - started });
    } catch (error) {
      metrics.loop.actualMinutes = Number(((Date.now() - (deadline - durationMs)) / 60000).toFixed(2));
      throw error;
    }
    iteration += 1;
  }
  metrics.loop.actualMinutes = Number((durationMs / 60000).toFixed(2));
}

// —— 阶段C：关闭重启续读（两科混合）——
async function restartCycles() {
  const docs = SUBJECTS.flatMap((subject) => subject.catalog.documents
    .filter((doc) => doc.pages.some(Boolean))
    .map((doc) => ({ ...doc, subject: subject.name })));
  for (let round = 1; round <= RESTARTS; round += 1) {
    const doc = docs[Math.floor(rng() * docs.length)];
    const key = doc.subject + '::' + doc.name;
    const target = Math.max(1, Math.round(rng() * doc.pages.length));
    await step(`第 ${round} 次重启前导航`, async () => {
      await page.locator('#tab-catalog').click();
      await showSubject(doc.subject);
      await page.locator('#search').fill(doc.name);
      await page.locator('#results .entry').first().click();
      await sheetReady();
      await gotoPage(target);
    });
    await step(`第 ${round} 次关闭重启`, async () => {
      await closeApp();
      await launch();
      await sheetReady();
      // 分科续读：重启后从目录打开该学科文档，应沿用其保存页码（首科学科直接恢复阅读位置）
      await page.locator('#tab-catalog').click();
      await showSubject(doc.subject);
      await page.locator('#search').fill(doc.name);
      await page.locator('#results .entry').first().click();
      await sheetReady();
      await expect(page.locator('#document-name')).toHaveText(labelOf(key));
      await expect(page.locator('#page')).toHaveValue(String(target));
    });
    metrics.restarts.results.push({ round, subject: doc.subject, doc: doc.name, page: target, ok: true });
    metrics.restarts.passed += 1;
    log('restart', { round, subject: doc.subject, doc: doc.name, page: target, ok: true });
  }
}

let loopPromise;
const watchdog = setTimeout(() => {
  void saveShot('watchdog');
  persistMetrics(false, '全局看门狗超时，长测被强制终止');
  logStream.end();
  application?.close?.()?.catch(() => {});
  setTimeout(() => process.exit(1), 2000);
}, (LOOP_MINUTES * 60 + RESTARTS * 45 + 600) * 1000);

try {
  await step('启动应用', async () => { await launch(); });
  await regression();
  const loopStarted = Date.now();
  loopPromise = loop(LOOP_MINUTES * 60 * 1000);
  await loopPromise;
  log('loop-done', { minutes: LOOP_MINUTES, iterations: metrics.loop.iterations });
  await restartCycles();
  clearTimeout(watchdog);
  await closeApp(); // 不关闭会挂住 Playwright 连接，脚本无法退出
  persistMetrics(true);
  console.log(JSON.stringify({
    ok: true, runDir: path.relative(process.cwd(), runDir),
    regressionSteps: metrics.regression.steps,
    loopMinutes: metrics.loop.actualMinutes, iterations: metrics.loop.iterations,
    totalOps: metrics.totals.ops, restartsPassed: `${metrics.restarts.passed}/${RESTARTS}`,
    webpFailures: metrics.totals.webpFailures, pageErrors: metrics.totals.pageErrors.length,
    memorySamples: metrics.memory.length,
  }));
} catch (error) {
  clearTimeout(watchdog);
  await saveShot('final-fail');
  await closeApp();
  persistMetrics(false, error);
  console.error(JSON.stringify({
    ok: false, runDir: path.relative(process.cwd(), runDir),
    error: String(error?.message ?? error),
    iterations: metrics.loop.iterations, totalOps: metrics.totals.ops,
    restartsPassed: metrics.restarts.passed, screenshots: metrics.screenshots,
  }));
  process.exitCode = 1;
}
