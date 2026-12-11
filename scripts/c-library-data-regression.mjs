// 学习资料库「资料变更」桌面回归（隔离资料目录，绝不写真实 .study-tools-data）：
//   S1 同名 PDF 替换内容 → S2 增删资料 → S3 索引缺失 → S4 单条索引损坏 → S5 重建后恢复 → S6 跨科同名替换互不影响。
// 重点断言：旧索引不会把读者带到内容不符的页；两科目录与正文检索始终可用。
// 用法：node scripts/c-library-data-regression.mjs [--only=S1]（--only 供复现单场景）
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, inside, modules, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { clickComputerModule } from './click-computer-module.mjs';

function argument(name, fallback = null) {
  const prefix = `--${name}=`;
  const found = process.argv.slice(2).find((item) => item.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const ONLY = argument('only');
const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const executablePath = createRequire(path.join(benchDir, 'package.json'))('electron');

const cSource = inside('.study-tools-data', 'c-library');
const dsSource = inside('artifacts', 'study-library-import', 'ds');
const cIndexSource = inside('artifacts', 'study-library-index', 'c-index.json');
const dsIndexSource = inside('artifacts', 'study-library-index', 'ds-index.json');
const runDir = inside('artifacts', 'c-library-data-regression', new Date().toISOString().replace(/[:.]/g, '-'));
const profile = path.join(runDir, 'profile');
const target = path.join(profile, 'c-library');
const shots = path.join(runDir, 'shots');
fs.mkdirSync(path.join(target, 'objects'), { recursive: true });
fs.mkdirSync(shots, { recursive: true });

const catalogPath = path.join(target, 'catalog.json');
const indexPath = path.join(target, 'index.json');
const dsCatalogPath = path.join(target, 'catalog-ds.json');
const dsIndexPath = path.join(target, 'index-ds.json');
const relCatalog = path.relative(root, catalogPath);
const relIndex = path.relative(root, indexPath);
const relDsCatalog = path.relative(root, dsCatalogPath);
const relDsIndex = path.relative(root, dsIndexPath);

// 播种完整隔离资料：两科目录、索引与全部页图（对象按哈希共享，直接合并）
fs.copyFileSync(path.join(cSource, 'catalog.json'), catalogPath);
fs.copyFileSync(path.join(dsSource, 'catalog.json'), dsCatalogPath);
fs.copyFileSync(cIndexSource, indexPath);
fs.copyFileSync(dsIndexSource, dsIndexPath);
fs.cpSync(path.join(cSource, 'objects'), path.join(target, 'objects'), { recursive: true });
fs.cpSync(path.join(dsSource, 'objects'), path.join(target, 'objects'), { recursive: true });

// 恢复原始播种资料（S1/S2 破坏后，S4/S5 需要干净目录才能重建）
function restoreSeed() {
  fs.copyFileSync(path.join(cSource, 'catalog.json'), catalogPath);
  fs.copyFileSync(path.join(dsSource, 'catalog.json'), dsCatalogPath);
  fs.copyFileSync(cIndexSource, indexPath);
  fs.copyFileSync(dsIndexSource, dsIndexPath);
}

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJSON = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
const squash = (text) => String(text).replace(/\s+/g, '');
const pageBody = (text) => String(text)
  .replace(/公众号：像素时光机[\s\S]*?强哥计算机/g, ' ')
  .replace(/第\s*\d+\s*页共\s*\d+\s*页/g, ' ');

// 镜像阅读器 analyzeIndex 的过滤规则，计算各场景下某学科专题视图应有的条目/主题/隐藏数
function expectedView(catalog, index) {
  const byName = new Map(catalog.documents.map((doc) => [doc.name, doc]));
  const meta = index.documents ?? {};
  const changedDocs = new Set();
  for (const doc of byName.values()) {
    const reg = meta[doc.name];
    if (reg && (reg.object !== doc.object || reg.pages !== doc.pages.length)) changedDocs.add(doc.name);
  }
  let dropped = 0;
  const survivors = [];
  for (const raw of index.entries ?? []) {
    const doc = byName.get(raw?.file);
    if (!doc) { dropped += 1; continue; }
    if (changedDocs.has(raw.file)) { dropped += 1; continue; }
    if (!Number.isInteger(raw.page) || raw.page < 1 || raw.page > doc.pages.length) { dropped += 1; continue; }
    const body = squash(pageBody(doc.pages[raw.page - 1] ?? ''));
    if (!body.includes(squash(raw.quote).replace(/……$/, ''))) { dropped += 1; continue; }
    survivors.push(raw);
  }
  const used = new Set(survivors.map((entry) => entry.topic));
  const topics = (index.topics ?? []).filter((topic) => topic && used.has(topic.id));
  return { survivors, entries: survivors.length, topics: topics.length, dropped, changedDocs: [...changedDocs] };
}

// 阅读器 summary 口径：按学科依次拼接，资料坏标注不可用；索引缺失或条目全失效时不显示专题数
function summaryText() {
  const parts = [];
  for (const [catalogFile, indexFile, label] of [
    [catalogPath, indexPath, 'C 语言'],
    [dsCatalogPath, dsIndexPath, '数据结构'],
  ]) {
    if (!fs.existsSync(catalogFile)) { parts.push(label + '不可用'); continue; }
    const catalog = readJSON(catalogFile);
    const pages = catalog.documents.reduce((sum, doc) => sum + doc.pages.length, 0);
    const exp = fs.existsSync(indexFile) ? expectedView(catalog, readJSON(indexFile)) : null;
    parts.push(label + ' ' + catalog.documents.length + ' 份 · ' + pages + ' 页' +
      (exp && exp.entries ? ' · ' + exp.topics + ' 个专题' : ''));
  }
  return parts.join('；');
}

const metrics = { startedAt: new Date().toISOString(), scenarios: [], totals: { steps: 0 } };
const logStream = fs.createWriteStream(path.join(runDir, 'log.jsonl'), { flags: 'a' });
const log = (event, data = {}) => logStream.write(JSON.stringify({ t: new Date().toISOString(), event, ...data }) + '\n');
const t0 = Date.now();
let application;
let page;

async function saveShot(name) {
  try {
    const file = path.join(shots, `${Date.now() - t0}-${name}.png`);
    if (page) await page.screenshot({ path: file });
    metrics.screenshots ??= [];
    metrics.screenshots.push(path.relative(runDir, file));
  } catch { /* 截图失败不掩盖原始错误 */ }
}

async function openApp() {
  application = await _electron.launch({
    executablePath, args: [root, '--study-data=' + path.relative(root, profile)],
    cwd: root, env: localEnv(), timeout: 30000,
  });
  const hub = await waitForBoot(application);
  await clickComputerModule(application, hub, expect, 'c-library');
  const findPage = () => application.context().pages().find((item) => item.url().startsWith('study://c-library/'));
  await expect.poll(() => Boolean(findPage()), { timeout: 15000 }).toBe(true);
  page = findPage();
  page.on('pageerror', (error) => log('pageerror', { message: String(error?.message ?? error) }));
  return page;
}

async function closeApp() {
  try { await application?.close(); } catch { /* 已退出 */ }
  application = undefined;
}

async function sheetReady() {
  await expect.poll(() => page.locator('#sheet').evaluate((img) => img.complete && img.naturalWidth > 0), { timeout: 15000 }).toBe(true);
}

// 页图加载会让阅读区高度变化、侧栏布局位移；交互前先等它就绪，避免 Playwright 稳定性检查偶发超时。
async function layoutSettled() {
  await sheetReady().catch(() => {});
  await page.waitForTimeout(250);
}

// 点击专题条目并核对：学科·文件名、页码、页图与摘录都在
async function clickTopicEntry(entry, subject) {
  await layoutSettled();
  const loc = page.locator(`#topic-results .entry[data-document="${subject}::${entry.file}"][data-page="${entry.page}"]`).first();
  await expect(loc, `条目应可见：${subject} ${entry.file} 第 ${entry.page} 页`).toBeVisible({ timeout: 15000 });
  await loc.click();
  await expect(page.locator('#document-name')).toHaveText(subject + ' · ' + entry.file);
  await expect(page.locator('#page')).toHaveValue(String(entry.page));
  await sheetReady();
  const text = await page.locator('#page-text').textContent();
  assert.ok(squash(text).includes(squash(entry.quote).replace(/……$/, '')),
    `跳转后页面缺少摘录：${subject} ${entry.file} 第 ${entry.page} 页`);
}

async function runBuild(label, catalog, index) {
  const out = execFileSync(process.execPath, [path.join(root, 'scripts', 'c-library-index-build.mjs'),
    `--catalog=${catalog}`, `--out=${index}`], { cwd: root, encoding: 'utf8' });
  log('build', { label, out: out.slice(0, 400) });
  assert.ok(JSON.parse(out).problems.length === 0, `重建编目不应报错（${label}）`);
}

async function runVerify(label, catalog, index) {
  const out = execFileSync(process.execPath, [path.join(root, 'scripts', 'c-library-index-verify.mjs'),
    `--catalog=${catalog}`, `--index=${index}`], { cwd: root, encoding: 'utf8' });
  assert.equal(JSON.parse(out).ok, true, `索引校验应通过（${label}）`);
  log('verify', { label, ok: true });
}

async function scenario(name, fn) {
  if (ONLY && !name.startsWith(ONLY)) return;
  const started = Date.now();
  log('scenario-start', { name });
  try {
    await fn();
    metrics.scenarios.push({ name, ok: true, ms: Date.now() - started });
    log('scenario', { name, ok: true, ms: Date.now() - started });
    console.log(`✔ ${name}`);
  } catch (error) {
    await saveShot(name);
    metrics.scenarios.push({ name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error).slice(0, 500) });
    log('scenario', { name, ok: false, ms: Date.now() - started, error: String(error?.message ?? error) });
    console.error(`✖ ${name}: ${String(error?.message ?? error).slice(0, 400)}`);
    throw error;
  }
}

// 视图定位辅助
async function showSubject(subject) {
  await layoutSettled();
  await page.locator(`#subject-tabs .subject-tab[data-subject="${subject}"]`).click();
}
async function expectSummary() {
  await expect(page.locator('#summary')).toHaveText(summaryText());
}

try {
  // —— S1 同名 PDF 替换内容：C 的 +9.12/+9.15 内容换成 +9.23 的（同名、同页数、不同正文），旧索引不动 ——
  await scenario('S1-同名PDF替换内容', async () => {
    const catalog = readJSON(catalogPath);
    const donor = catalog.documents.find((doc) => doc.name === '+9.23.pdf');
    for (const name of ['+9.12.pdf', '+9.15.pdf']) {
      const doc = catalog.documents.find((item) => item.name === name);
      doc.object = donor.object;
      doc.pages = [...donor.pages];
    }
    writeJSON(catalogPath, catalog);
    await openApp();
    const exp = expectedView(readJSON(catalogPath), readJSON(indexPath));
    await expectSummary();
    await expect(page.locator('#tab-topics')).toBeEnabled();
    await showSubject('C 语言');
    await page.locator('#tab-topics').click();
    await expect(page.locator('#topic-results .entry')).toHaveCount(exp.entries);
    await expect(page.locator('#topic-count')).toContainText(`已隐藏 ${exp.dropped} 条与当前资料不符`);
    await expect(page.locator('#topic-count')).toContainText('资料已变更：+9.12.pdf、+9.15.pdf');
    // 被替换文档的旧条目必须全部隐藏——这是“不带到错误页”的直接保证
    await expect(page.locator('#topic-results .entry[data-document="C 语言::+9.12.pdf"]')).toHaveCount(0);
    await expect(page.locator('#topic-results .entry[data-document="C 语言::+9.15.pdf"]')).toHaveCount(0);
    // 只存在于被替换文档的主题随之消失
    await expect(page.locator('#topic-select option').filter({ hasText: 'main 函数与程序结构' })).toHaveCount(0);
    // 保留条目仍准确跳页
    for (const entry of exp.survivors.slice(0, 3)) await clickTopicEntry(entry, 'C 语言');
    // 目录与检索：新内容可搜到并正确打开，旧内容搜不到
    await page.locator('#tab-catalog').click();
    const newFirst = catalog.documents.find((doc) => doc.name === '+9.12.pdf')
      .pages.findIndex((text) => text.includes('逗号表达式')) + 1;
    await page.locator('#search').fill('逗号表达式');
    const hit = page.locator(`#results .entry[data-document="C 语言::+9.12.pdf"][data-page="${newFirst}"]`);
    await expect(hit).toHaveCount(1);
    await hit.click();
    await sheetReady();
    await expect(page.locator('#document-name')).toHaveText('C 语言 · +9.12.pdf');
    await expect(page.locator('#total')).toHaveText('/ 7');
    await expect(page.locator('#page-text')).toContainText('逗号表达式');
    await page.locator('#search').fill('美图工程');
    await expect(page.locator('#results .entry')).toHaveCount(0);
    await page.locator('#search').fill('');
    // 数据结构学科不受影响：同名资料与专题照常
    await showSubject('数据结构');
    await page.locator('#search').fill('顺序表');
    await expect(page.locator('#results .entry').first()).toBeVisible();
    await page.locator('#search').fill('');
    await closeApp();
  });

  // —— S2 增删资料：C 删除 +9.16.pdf，新增无文字扫描件；旧索引保持不动 ——
  await scenario('S2-增删资料', async () => {
    const catalog = readJSON(catalogPath);
    catalog.documents = catalog.documents.filter((doc) => doc.name !== '+9.16.pdf');
    const plan = catalog.documents.find((doc) => !doc.pages.some(Boolean));
    catalog.documents.push({ name: '新增扫描件.pdf', object: plan.object, pages: ['', '', ''] });
    writeJSON(catalogPath, catalog);
    await openApp();
    const fresh = readJSON(catalogPath);
    const exp = expectedView(fresh, readJSON(indexPath));
    await expectSummary();
    await expect(page.locator('#tab-topics')).toBeEnabled();
    await showSubject('C 语言');
    await page.locator('#tab-topics').click();
    await expect(page.locator('#topic-results .entry')).toHaveCount(exp.entries);
    await expect(page.locator('#topic-count')).toContainText(`已隐藏 ${exp.dropped} 条与当前资料不符`);
    await expect(page.locator('#topic-count')).toContainText('资料已变更：+9.12.pdf、+9.15.pdf');
    // 新增资料不影响旧条目跳转的正确性
    for (const entry of exp.survivors.slice(10, 12)) await clickTopicEntry(entry, 'C 语言');
    // 目录与检索：新资料可见可读，被删资料彻底消失
    await page.locator('#tab-catalog').click();
    await page.locator('#search').fill('新增扫描件');
    await expect(page.locator('#results .entry').first()).toContainText('图像资料');
    await page.locator('#results .entry').click();
    await sheetReady();
    await expect(page.locator('#total')).toHaveText('/ 3');
    await page.locator('#search').fill('+9.16.pdf');
    await expect(page.locator('#results .entry')).toHaveCount(0);
    await page.locator('#search').fill('');
    await expect(page.locator('#results .entry')).toHaveCount(fresh.documents.length);
    await closeApp();
  });

  // —— S3 索引缺失：两科索引都删除，目录与检索仍可用 ——
  await scenario('S3-索引缺失', async () => {
    fs.rmSync(indexPath);
    fs.rmSync(dsIndexPath);
    await openApp();
    await expectSummary();
    await expect(page.locator('#tab-topics')).toBeDisabled();
    await expect(page.locator('#topic-filter')).toBeHidden();
    await showSubject('C 语言');
    await expect(page.locator('#results .entry')).toHaveCount(readJSON(catalogPath).documents.length);
    await page.locator('#search').fill('printf');
    const hit = page.locator('#results .entry[data-page]').first();
    await expect(hit).toBeVisible();
    await hit.click();
    await sheetReady();
    await page.locator('#next').click();
    await sheetReady();
    await page.locator('#search').fill('');
    await closeApp();
  });

  // —— S4 单条索引损坏：先按当前资料重建，再人为破坏一条摘录 ——
  await scenario('S4-单条索引损坏', async () => {
    restoreSeed(); // S1/S2 破坏过目录，先恢复干净资料再重建
    runBuild('S4-C 重建', relCatalog, relIndex);
    runVerify('S4-C 重建后校验', relCatalog, relIndex);
    const index = readJSON(indexPath);
    const victim = index.entries.find((entry) => entry.file === '+9.21.pdf' && entry.page === 9);
    assert.ok(victim, '找不到待破坏的样例条目');
    victim.quote = '这是一条与当前页面原文完全无关的损坏摘录示例文本';
    writeJSON(indexPath, index);
    await openApp();
    const exp = expectedView(readJSON(catalogPath), readJSON(indexPath));
    await expectSummary();
    await expect(page.locator('#tab-topics')).toBeEnabled();
    await showSubject('C 语言');
    await page.locator('#tab-topics').click();
    await expect(page.locator('#topic-results .entry')).toHaveCount(exp.entries);
    await expect(page.locator('#topic-count')).toContainText('已隐藏 1 条与当前资料不符');
    await expect(page.locator('#topic-count')).not.toContainText('资料已变更');
    await expect(page.locator('#topic-results .entry').filter({ hasText: '损坏摘录示例' })).toHaveCount(0);
    // 抽查 8 条可见条目：跳转后的页面必须包含其摘录
    const step = Math.max(1, Math.floor(exp.survivors.length / 8));
    for (let i = 0; i < exp.survivors.length && i < 8; i += 1) {
      await clickTopicEntry(exp.survivors[i * step], 'C 语言');
    }
    await closeApp();
  });

  // —— S5 重建后恢复：干净重建两科索引，全部功能恢复 ——
  await scenario('S5-重建后恢复', async () => {
    restoreSeed();
    runBuild('S5-C 重建', relCatalog, relIndex);
    runVerify('S5-C 重建后校验', relCatalog, relIndex);
    runBuild('S5-DS 重建', relDsCatalog, relDsIndex);
    runVerify('S5-DS 重建后校验', relDsCatalog, relDsIndex);
    await openApp();
    const exp = expectedView(readJSON(catalogPath), readJSON(indexPath));
    assert.equal(exp.dropped, 0, '重建后不应有被隐藏条目');
    await expectSummary();
    await expect(page.locator('#tab-topics')).toBeEnabled();
    await showSubject('C 语言');
    await page.locator('#tab-topics').click();
    await expect(page.locator('#topic-results .entry')).toHaveCount(exp.entries);
    await expect(page.locator('#topic-count')).not.toContainText('已隐藏');
    await clickTopicEntry(exp.survivors[0], 'C 语言');
    await page.locator('#tab-catalog').click();
    await page.locator('#search').fill('printf');
    await expect(page.locator('#results .entry[data-page]').first()).toBeVisible();
    await page.locator('#search').fill('');
    await page.screenshot({ path: path.join(runDir, 'recovered.png') });
    metrics.screenshots ??= [];
    metrics.screenshots.push('recovered.png');
    await closeApp();
  });

  // —— S6 跨科同名替换：数据结构 +10.10.pdf 内容被替换，C 语言同名资料与条目不受影响 ——
  await scenario('S6-跨科同名替换互不影响', async () => {
    const dsCatalog = readJSON(dsCatalogPath);
    const donor = dsCatalog.documents.find((doc) => doc.name === '+10.9.pdf'); // 与 +10.10.pdf 同为 7 页
    const victim = dsCatalog.documents.find((doc) => doc.name === '+10.10.pdf');
    assert.ok(donor && victim && donor.pages.length === victim.pages.length, '样例文档页数应一致');
    victim.object = donor.object;
    victim.pages = [...donor.pages];
    writeJSON(dsCatalogPath, dsCatalog);
    const dsIndex = readJSON(dsIndexPath);
    const exp = expectedView(dsCatalog, dsIndex);
    assert.ok(exp.changedDocs.includes('+10.10.pdf'), '数据结构同名文档应被判定变更');
    await openApp();
    await expectSummary();
    await showSubject('数据结构');
    await page.locator('#tab-topics').click();
    await expect(page.locator('#topic-count')).toContainText('资料已变更：+10.10.pdf');
    await expect(page.locator('#topic-results .entry[data-document="数据结构::+10.10.pdf"]')).toHaveCount(0);
    // C 语言同名资料完全不受影响：仍可检索、打开、按专题跳转
    await page.locator('#tab-catalog').click();
    await showSubject('C 语言');
    await page.locator('#search').fill('+10.10.pdf');
    await expect(page.locator('#results .entry')).toHaveCount(1);
    await page.locator('#results .entry').click();
    await sheetReady();
    await expect(page.locator('#document-name')).toHaveText('C 语言 · +10.10.pdf');
    await expect(page.locator('#total')).toHaveText('/ ' + readJSON(catalogPath).documents.find((d) => d.name === '+10.10.pdf').pages.length);
    await expect(page.locator('#page-text')).toContainText('循环的嵌套');
    await page.locator('#tab-topics').click();
    const cExp = expectedView(readJSON(catalogPath), readJSON(indexPath));
    await expect(page.locator('#topic-results .entry')).toHaveCount(cExp.entries);
    await clickTopicEntry(cExp.survivors.find((entry) => entry.file === '+10.10.pdf') ?? cExp.survivors[0], 'C 语言');
    await closeApp();
  });

  metrics.ok = true;
} catch (error) {
  metrics.ok = false;
  metrics.error = String(error?.stack ?? error);
} finally {
  await closeApp();
  metrics.finishedAt = new Date().toISOString();
  metrics.elapsedSeconds = Number(((Date.now() - t0) / 1000).toFixed(1));
  fs.writeFileSync(path.join(runDir, 'metrics.json'), JSON.stringify(metrics, null, 2) + '\n', 'utf8');
  logStream.end();
  console.log(JSON.stringify({
    ok: metrics.ok, runDir: path.relative(process.cwd(), runDir),
    scenarios: metrics.scenarios.map((item) => `${item.name}:${item.ok ? 'pass' : 'FAIL'}`),
    screenshots: metrics.screenshots ?? [],
  }));
  if (!metrics.ok) process.exitCode = 1;
}
