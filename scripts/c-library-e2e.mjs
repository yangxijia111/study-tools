// 学习资料库桌面 e2e（合并 C 语言 + 数据结构）：
// 基线阅读/检索/高亮/快捷键/页码边界/图像资料/别名/索引缺失/重启续读，
// 新增：学科切换、跨科同名资料、分科续读、旧版续读数据兼容、单科索引缺失。
// 测试资料播种到 artifacts 独立 profile，绝不写真实 .study-tools-data。
// 用法：node scripts/c-library-e2e.mjs [--portable-dir=目录]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, inside, modules, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { clickComputerModule } from './click-computer-module.mjs';

const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const portableArg = process.argv.find((arg) => arg.startsWith('--portable-dir='))?.slice('--portable-dir='.length);
const storageRoot = portableArg ? inside(portableArg) : root;
const executablePath = portableArg ? inside(storageRoot, 'StudyTools.exe') : createRequire(path.join(benchDir, 'package.json'))('electron');
// 播种源：C 语言取正式资料目录（目录与页图），数据结构与两科索引取隔离导入产物
const cSource = inside('.study-tools-data', 'c-library');
const dsSource = inside('artifacts', 'study-library-import', 'ds');
const cIndexSource = inside('artifacts', 'study-library-index', 'c-index.json');
const dsIndexSource = inside('artifacts', 'study-library-index', 'ds-index.json');
const runDir = inside('artifacts', 'c-library-e2e', new Date().toISOString().replace(/[:.]/g, '-'));
const profile = portableArg ? inside(storageRoot, 'artifacts', path.basename(runDir), 'profile') : path.join(runDir, 'profile');
const target = path.join(profile, 'c-library');
fs.mkdirSync(target, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const cCatalog = readJSON(path.join(cSource, 'catalog.json'));
const dsCatalog = readJSON(path.join(dsSource, 'catalog.json'));
const cIndex = readJSON(cIndexSource);
const dsIndex = readJSON(dsIndexSource);
const cDocs = cCatalog.documents;
const dsDocs = dsCatalog.documents;
const sameName = '+10.10.pdf'; // 两科同名但内容不同
const cSame = cDocs.find((doc) => doc.name === sameName);
const dsSame = dsDocs.find((doc) => doc.name === sameName);
assert(cSame && dsSame, '两科目录应都包含 ' + sameName);
const plan = cDocs.find((doc) => !doc.pages.some(Boolean)); // 纯图资料
const keyword = 'printf';
const matching = cDocs.find((doc) => doc.pages.some((text) => text.toLowerCase().includes(keyword)));
const pageIndex = matching.pages.findIndex((text) => text.toLowerCase().includes(keyword));
assert(plan && matching && matching.pages.length > 1);
const normalize = (text) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
const firstHit = cDocs
  .map((doc) => ({ doc, page: doc.pages.findIndex((text) => normalize(text).includes(keyword)) }))
  .find((item) => item.page >= 0);
assert(firstHit, '目录中没有 printf 命中页');
const firstNorm = normalize(firstHit.doc.pages[firstHit.page]);
const firstOffset = firstNorm.indexOf(keyword);
const keywordEntries = cDocs.reduce((sum, doc) => sum +
  (normalize(doc.name).includes(keyword) ? 1 : 0) +
  doc.pages.filter((text) => normalize(text).includes(keyword)).length, 0);
const jumpTopic = cIndex.topics
  .map((topic) => ({
    ...topic,
    onDoc: cIndex.entries.filter((entry) => entry.topic === topic.id && entry.file === matching.name),
  }))
  .filter((topic) => topic.onDoc.length)
  .sort((a, b) => b.onDoc.length - a.onDoc.length)[0];
assert(jumpTopic, 'printf 命中文档上没有专题条目');
const [aliasName, aliasCanonical] = Object.entries(cIndex.aliases ?? {})[0] ?? [];
const aliasDoc = aliasName ? cDocs.find((doc) => doc.name === aliasName) : null;
const aliasCanonicalDoc = aliasCanonical ? cDocs.find((doc) => doc.name === aliasCanonical) : null;
assert(aliasDoc && aliasCanonicalDoc, '目录中缺少别名文档');
const dsDoc = dsDocs.find((doc) => doc.name === '+10.8.pdf');
const dsJumpTopic = dsIndex.topics
  .map((topic) => ({
    ...topic,
    onDoc: dsIndex.entries.filter((entry) => entry.topic === topic.id && entry.file === dsDoc.name),
  }))
  .filter((topic) => topic.onDoc.length)[0];
assert(dsDoc && dsJumpTopic, '数据结构目录上缺少专题条目');

const cPages = cDocs.reduce((sum, doc) => sum + doc.pages.length, 0);
const dsPages = dsDocs.reduce((sum, doc) => sum + doc.pages.length, 0);
const cTopicCount = cIndex.topics.length;
const dsTopicCount = dsIndex.topics.length;
const summaryC = 'C 语言 ' + cDocs.length + ' 份 · ' + cPages + ' 页 · ' + cTopicCount + ' 个专题；数据结构不可用';
const summaryBoth = summaryC.replace('；数据结构不可用', '') + '；数据结构 ' + dsDocs.length + ' 份 · ' + dsPages + ' 页 · ' + dsTopicCount + ' 个专题';

function copyObjects(sourceRoot, doc) {
  fs.mkdirSync(path.join(target, 'objects', doc.object), { recursive: true });
  for (let page = 1; page <= doc.pages.length; page += 1) {
    const image = path.join(sourceRoot, 'objects', doc.object, page + '.webp');
    if (fs.existsSync(image)) fs.copyFileSync(image, path.join(target, 'objects', doc.object, page + '.webp'));
  }
}

function seedCatalogs() {
  fs.writeFileSync(path.join(target, 'catalog.json'), JSON.stringify(cCatalog));
  fs.writeFileSync(path.join(target, 'catalog-ds.json'), JSON.stringify(dsCatalog));
}

function seedIndexes() {
  fs.copyFileSync(cIndexSource, path.join(target, 'index.json'));
  fs.copyFileSync(dsIndexSource, path.join(target, 'index-ds.json'));
}

// 印刷页码用例文档：PDF 第 10 页页脚为「第9 页共252 页」
const printedPageDoc = cDocs.find((doc) => doc.name === '+9.14.pdf');

function seedLibrary() {
  seedCatalogs();
  // 播种涉及文档的全部页图：C 纯图资料/检索命中文档/别名正主/首条命中/同名文档/印刷页码文档，数据结构同名文档与专题文档
  for (const doc of [plan, matching, aliasCanonicalDoc, firstHit.doc, cSame, printedPageDoc]) copyObjects(cSource, doc);
  for (const doc of [dsSame, dsDoc]) copyObjects(dsSource, doc);
}

let application;
const errors = [];
async function launch() {
  application = await _electron.launch({
    executablePath, args: [...(portableArg ? [] : [root]), '--study-data=' + path.relative(storageRoot, profile)],
    cwd: root, env: localEnv(), timeout: 60000,
  });
  const hub = await waitForBoot(application, 60000);
  const card = hub.locator('.module-card[data-id="c-library"]');
  await expect(card).toHaveCount(1);
  assert.equal(await card.evaluate((node) => {
    let heading = node.previousElementSibling;
    while (heading && !heading.classList.contains('subject-heading')) heading = heading.previousElementSibling;
    return heading?.textContent;
  }), '编程');
  await clickComputerModule(application, hub, expect, 'c-library');
  const findPage = () => application.context().pages().find((item) => item.url().startsWith('study://c-library/'));
  await expect.poll(() => Boolean(findPage())).toBe(true);
  const page = findPage();
  page.on('pageerror', (error) => errors.push(error.message));
  return page;
}

async function sheetReady(page) {
  await expect(page.locator('#viewport')).not.toHaveAttribute('aria-busy', 'true');
  await expect.poll(() => page.locator('#sheet').evaluate((img) => img.complete && img.naturalWidth > 0)).toBe(true);
}

async function gotoPage(page, value) {
  await page.locator('#page').fill(String(value));
  await page.locator('#page').press('Tab');
  await sheetReady(page);
}

async function showSubject(page, subject) {
  await sheetReady(page).catch(() => {});
  await page.waitForTimeout(200);
  await page.locator(`#subject-tabs .subject-tab[data-subject="${subject}"]`).click();
}

async function openFromCatalog(page, subject, name) {
  if (subject !== '全部') await showSubject(page, subject);
  await page.locator('#search').fill(name);
  await page.locator('#results .entry').first().click();
  await sheetReady(page);
}

try {
  let page = await launch();
  await expect(page.locator('#summary')).toHaveText('本地资料尚未导入');
  await expect(page.locator('#search')).toBeDisabled();
  await expect(page.locator('#tab-topics')).toBeDisabled();

  // —— 仅 C 语言资料：数据结构学科不可用但给出状态，C 学科照常工作 ——
  fs.writeFileSync(path.join(target, 'catalog.json'), JSON.stringify(cCatalog));
  fs.copyFileSync(cIndexSource, path.join(target, 'index.json'));
  for (const doc of [plan, matching, aliasCanonicalDoc, firstHit.doc, cSame]) copyObjects(cSource, doc);
  await page.reload();
  await expect(page.locator('#summary')).toHaveText(summaryC);
  await expect(page.locator('#subject-tabs .subject-tab[data-subject="数据结构"]')).toBeDisabled();
  await expect(page.locator('#subject-tabs .subject-tab[data-subject="C 语言"]')).toBeEnabled();
  await expect(page.locator('#results .entry')).toHaveCount(cDocs.length);
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-results .entry')).toHaveCount(cIndex.entries.length);
  await page.locator('#tab-catalog').click();

  // —— 接入数据结构（含两科索引）：全部视图按学科分组，两科资料并列 ——
  seedLibrary();
  seedIndexes();
  await page.reload();
  await expect(page.locator('#summary')).toHaveText(summaryBoth);
  await expect(page.locator('#subject-tabs .subject-tab[data-subject="数据结构"]')).toBeEnabled();
  await expect(page.locator('#results .entry')).toHaveCount(cDocs.length + dsDocs.length);
  await expect(page.locator('#results .subject-group')).toHaveText(['C 语言', '数据结构']);
  // 全部视图的条目带学科前缀，同名资料可区分
  await page.locator('#search').fill(sameName);
  await expect(page.locator('#results .entry')).toHaveCount(2);
  await expect(page.locator('#results .entry').first().locator('strong')).toContainText('C 语言 · ' + sameName);
  await expect(page.locator('#results .entry').nth(1).locator('strong')).toContainText('数据结构 · ' + sameName);
  // 分别打开两科同名资料：学科、文档身份、页码与原文都要对得上
  await page.locator('#results .entry').first().click();
  await sheetReady(page);
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + sameName);
  await expect(page.locator('#total')).toHaveText('/ ' + cSame.pages.length);
  await page.locator('#results .entry').nth(1).click();
  await sheetReady(page);
  await expect(page.locator('#document-name')).toHaveText('数据结构 · ' + sameName);
  await expect(page.locator('#total')).toHaveText('/ ' + dsSame.pages.length);
  await expect(page.locator('#page-text')).toContainText('2.2 线性表的顺序表示');
  await page.locator('#search').fill('');

  // 单科视图：只显示该科资料与条目
  await showSubject(page, '数据结构');
  await expect(page.locator('#results .entry')).toHaveCount(dsDocs.length);
  await expect(page.locator('#results .subject-group')).toHaveCount(0);
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-results .entry')).toHaveCount(dsIndex.entries.length);
  await page.locator('#tab-catalog').click();
  await showSubject(page, '全部');
  await expect(page.locator('#results .entry')).toHaveCount(cDocs.length + dsDocs.length);

  // —— 基线：C 语言目录/检索/高亮/快捷键/页码边界/图像资料/别名 ——
  await showSubject(page, 'C 语言');
  await page.locator('#search').fill(plan.name);
  await expect(page.locator('#results .entry')).toHaveCount(1);
  await expect(page.locator('#results .entry strong mark')).toHaveText(plan.name);
  await page.locator('#results .entry').click();
  await sheetReady(page);
  await expect(page.locator('#total')).toHaveText('/ ' + plan.pages.length);
  await page.locator('#search').fill(keyword);
  const result = page.locator('#results .entry').filter({ hasText: matching.name + ' · 第 ' + (pageIndex + 1) + ' 页' });
  await result.click();
  await sheetReady(page);
  await expect(page.locator('#page')).toHaveValue(String(pageIndex + 1));
  await gotoPage(page, 1);
  await page.evaluate(() => {
    const originalDecode = Image.prototype.decode;
    const gate = new Promise(resolve => {
      window.releaseLibraryPage = () => { Image.prototype.decode = originalDecode; resolve(); };
    });
    Image.prototype.decode = function () {
      const decoded = originalDecode.call(this);
      return this.src.endsWith('/2.webp') ? Promise.all([decoded, gate]).then(() => undefined) : decoded;
    };
  });
  try {
    await page.locator('#next').click();
    await expect(page.locator('#image-loading')).toHaveText('正在加载第 2 页…');
    await expect(page.locator('#image-loading')).toBeVisible();
    await expect(page.locator('#viewport')).toHaveAttribute('aria-busy', 'true');
    await expect(page.locator('#sheet')).toHaveAttribute('src', /\/1\.webp$/);
    await page.locator('#previous').click();
  } finally {
    await page.evaluate(() => window.releaseLibraryPage());
  }
  await sheetReady(page);
  await expect(page.locator('#sheet')).toHaveAttribute('src', /\/1\.webp$/);
  await expect(page.locator('#image-loading')).toBeHidden();
  const readingPoint = () => page.locator('#sheet').evaluate(sheet => {
    const viewport = sheet.parentElement;
    const paper = sheet.getBoundingClientRect();
    return (viewport.getBoundingClientRect().top + viewport.clientHeight / 2 - paper.top) / paper.height;
  });
  await page.locator('#viewport').evaluate(viewport => {
    viewport.scrollTop = (viewport.scrollHeight - viewport.clientHeight) / 2;
  });
  const beforeZoom = await readingPoint();
  await page.locator('#zoom').click();
  await expect(page.locator('#viewport')).toHaveClass(/zoomed/);
  assert(Math.abs(await readingPoint() - beforeZoom) < .04, 'zoom should preserve the vertical reading point');
  await page.locator('#zoom').click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await gotoPage(page, 2);
  await expect(page.locator('#sheet')).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: null });
  await expect(page.locator('#page')).toHaveValue('2');
  await gotoPage(page, 0);
  await expect(page.locator('#page')).toHaveValue('1');
  await expect(page.locator('#previous')).toBeDisabled();
  await gotoPage(page, matching.pages.length + 3);
  await expect(page.locator('#page')).toHaveValue(String(matching.pages.length));
  await expect(page.locator('#next')).toBeDisabled();
  await expect(page.locator('#page-note')).toContainText('已回退到第 ' + matching.pages.length + ' 页');

  // 检索命中高亮：摘录文本不变，命中词用 <mark> 包裹
  await page.locator('#search').fill(keyword);
  const hitEntry = page.locator('#results .entry')
    .filter({ hasText: matching.name + ' · 第 ' + (firstHit.page + 1) + ' 页' }).first();
  await expect(hitEntry.locator('mark')).not.toHaveCount(0);
  await expect(hitEntry.locator('mark').first()).toHaveText(keyword);
  const snippetStart = Math.max(0, firstOffset - 23);
  const snippetEnd = Math.min(firstNorm.length, firstOffset + keyword.length + 40);
  const expectedSnippet = (snippetStart > 0 ? '…' : '') +
    firstNorm.slice(snippetStart, snippetEnd) + (snippetEnd < firstNorm.length ? '…' : '');
  await expect(hitEntry.locator('span')).toHaveText(expectedSnippet);
  await expect(page.locator('#list-title')).toHaveText('检索结果 · ' + keywordEntries);

  // Enter：有结果时打开第一条；无结果时不动作
  await page.locator('#search').press('Enter');
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + firstHit.doc.name);
  await expect(page.locator('#page')).toHaveValue(String(firstHit.page + 1));
  await sheetReady(page);
  await expect(page.locator('#search')).toHaveValue(keyword);
  await page.locator('#search').fill('zzqqxx__no_such_term__');
  await expect(page.locator('#results .empty')).toBeVisible();
  await page.locator('#search').press('Enter');
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + firstHit.doc.name);

  // 输入法组合期间 Enter/Esc 不触发（合成事件模拟）
  await page.locator('#search').fill(plan.name);
  await page.locator('#results .entry').first().click();
  await sheetReady(page);
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + plan.name);
  const searchBox = page.locator('#search');
  await searchBox.fill(keyword);
  await searchBox.evaluate((node) => node.dispatchEvent(new Event('compositionstart', { bubbles: true })));
  await searchBox.dispatchEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229 });
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + plan.name);
  await searchBox.dispatchEvent('keydown', { key: 'Escape', isComposing: true, keyCode: 229 });
  await expect(searchBox).toHaveValue(keyword);
  await searchBox.evaluate((node) => node.dispatchEvent(new Event('compositionend', { bubbles: true })));
  await searchBox.press('Enter');
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + firstHit.doc.name);

  // Esc：清空检索并回到完整目录
  await searchBox.press('Escape');
  await expect(searchBox).toHaveValue('');
  await expect(page.locator('#results .entry')).toHaveCount(cDocs.length);
  await expect(page.locator('#list-title')).toHaveText('资料目录');

  // 重复内容（别名）：按原文件名可读，页图共用同一对象
  await page.locator('#search').fill(aliasDoc.name);
  await expect(page.locator('#results .entry')).toHaveCount(1);
  await expect(page.locator('#results .entry strong mark')).toHaveText(aliasDoc.name);
  await page.locator('#results .entry').click();
  await sheetReady(page);
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + aliasDoc.name);
  await expect(page.locator('#total')).toHaveText('/ ' + aliasDoc.pages.length);

  // 图像资料：无文字文档标记并可正常看图
  await page.locator('#search').fill(plan.name);
  await expect(page.locator('#results .entry').first()).toContainText('图像资料');
  await page.locator('#results .entry').click();
  await sheetReady(page);
  await expect(page.locator('#page-text')).toContainText('这一页没有可提取文字');
  await page.locator('#search').fill('');

  // 印刷页码与 PDF 页序不同：+9.14.pdf 的 PDF 第 10 页页脚是「第9 页共252 页」，跳转一律按 PDF 页序
  await page.locator('#search').fill('+9.14.pdf');
  await page.locator('#results .entry').first().click();
  await sheetReady(page);
  await gotoPage(page, 10);
  await expect(page.locator('#page')).toHaveValue('10');
  await expect(page.locator('#page-text')).toContainText('第9 页共252 页');
  await expect(page.locator('#page-text')).toContainText('int main( )的含义');
  await page.locator('#search').fill('');

  // 坏页图：删掉尚未访问过的页图，跳到该页给出具体状态，翻到有效页即恢复
  const brokenObject = cDocs.find((doc) => doc.name === '+9.14.pdf').object;
  const brokenPage = Math.min(5, printedPageDoc.pages.length); // 第 5 页此前未加载，避开浏览器缓存
  fs.rmSync(path.join(target, 'objects', brokenObject, brokenPage + '.webp'));
  await page.locator('#page').fill(String(brokenPage));
  await page.locator('#page').press('Tab');
  await expect(page.locator('#image-error')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('#sheet')).toBeHidden();
  await page.locator('#next').click();
  await sheetReady(page);
  await expect(page.locator('#image-error')).toBeHidden();
  await expect(page.locator('#sheet')).toBeVisible();

  // —— 专题索引：全部/类型/专题筛选、跨科合并计数 ——
  seedIndexes();
  await page.reload();
  await expect(page.locator('#summary')).toHaveText(summaryBoth);
  await expect(page.locator('#tab-topics')).toBeEnabled();
  assert.equal(await page.evaluate(async () => (await fetch('/library-data/index.json')).status), 200);
  assert.equal(await page.evaluate(async () => (await fetch('/library-data/index-ds.json')).status), 200);
  assert.equal(await page.evaluate(async () => (await fetch('/library-data/objects/private.json')).status), 404);
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-results .entry')).toHaveCount(cIndex.entries.length + dsIndex.entries.length);
  await expect(page.locator('#topic-count')).toContainText('索引共 ' + (cIndex.entries.length + dsIndex.entries.length) + ' 条');
  await page.locator('#type-filter .type-chip[data-type="易错点"]').click();
  const pitfalls = cIndex.entries.filter((entry) => entry.type === '易错点').length +
    dsIndex.entries.filter((entry) => entry.type === '易错点').length;
  await expect(page.locator('#topic-results .entry')).toHaveCount(pitfalls);
  await expect(page.locator('#topic-results .entry:not([data-type="易错点"])')).toHaveCount(0);
  await page.locator('#type-filter .type-chip[data-type="全部"]').click();
  await page.locator('#topic-select').selectOption(jumpTopic.id);
  await expect(page.locator('#topic-results .entry')).toHaveCount(jumpTopic.count);
  // 从专题视图输入全文查询会切到检索结果，返回专题后保留原筛选
  await page.locator('#search').fill(keyword);
  await expect(page.locator('#results .entry').first()).toBeVisible();
  await expect(page.locator('#list-title')).toContainText('检索结果');
  await page.locator('#search').press('Escape');
  await expect(page.locator('#search')).toHaveValue('');
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-select')).toHaveValue(jumpTopic.id);
  await expect(page.locator('#list-title')).toHaveText('专题索引 · ' + jumpTopic.count);
  // 点击专题条目直接跳到对应原页（身份带学科）
  const jumpEntries = page.locator('#topic-results .entry[data-document="C 语言::' + matching.name + '"]');
  const jumpPage = Number(await jumpEntries.first().getAttribute('data-page'));
  await jumpEntries.first().click();
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + matching.name);
  await expect(page.locator('#page')).toHaveValue(String(jumpPage));
  await sheetReady(page);
  const pageText = await page.locator('#page-text').textContent();
  const quote = cIndex.entries.find((entry) => entry.file === matching.name && entry.page === jumpPage).quote;
  assert.ok(pageText.replace(/\s+/g, '').includes(quote.replace(/……$/, '').replace(/\s+/g, '')),
    '跳转后页面应包含条目摘录');
  await page.locator('#tab-catalog').click();

  // —— 单科索引缺失：删数据结构索引，C 学科专题仍可用 ——
  fs.rmSync(path.join(target, 'index-ds.json'));
  await page.reload();
  await expect(page.locator('#tab-topics')).toBeEnabled();
  await showSubject(page, '数据结构');
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-count')).toHaveText('数据结构专题索引不可用，目录与检索仍可用');
  await expect(page.locator('#topic-results .entry')).toHaveCount(0);
  await page.locator('#tab-catalog').click();
  await showSubject(page, 'C 语言');
  await page.locator('#tab-topics').click();
  await expect(page.locator('#topic-results .entry')).toHaveCount(cIndex.entries.length);
  await page.locator('#tab-catalog').click();
  fs.copyFileSync(dsIndexSource, path.join(target, 'index-ds.json'));
  await page.reload();

  // —— 旧版续读数据兼容：legacy key 的文件名只在 C 学科内映射 ——
  await page.evaluate((name) => {
    localStorage.setItem('study-tools-c-library-v1', JSON.stringify({ last: name, pages: { [name]: 3 } }));
    localStorage.removeItem('study-tools-study-library-v1');
  }, matching.name);
  await page.reload();
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + matching.name);
  await expect(page.locator('#page')).toHaveValue('3');

  // —— 分科续读：两科各自记录，重启后分别恢复 ——
  await openFromCatalog(page, 'C 语言', matching.name);
  await gotoPage(page, 2);
  await openFromCatalog(page, '数据结构', dsDoc.name);
  await gotoPage(page, 3);
  await application.close();
  page = await launch();
  // 重启恢复首科学科（C 语言）的文档与页码
  await expect(page.locator('#document-name')).toHaveText('C 语言 · ' + matching.name);
  await expect(page.locator('#page')).toHaveValue('2');
  await sheetReady(page);
  // 切到数据结构：从目录打开该文档时沿用其保存页码
  await openFromCatalog(page, '数据结构', dsDoc.name);
  await expect(page.locator('#document-name')).toHaveText('数据结构 · ' + dsDoc.name);
  await expect(page.locator('#page')).toHaveValue('3');
  await sheetReady(page);
  // 数据结构专题跳转
  await page.locator('#tab-topics').click();
  await page.locator('#topic-select').selectOption(dsJumpTopic.id);
  const dsEntries = page.locator('#topic-results .entry[data-document="数据结构::' + dsDoc.name + '"]');
  await expect(dsEntries.first()).toBeVisible();
  const dsJumpPage = Number(await dsEntries.first().getAttribute('data-page'));
  await dsEntries.first().click();
  await expect(page.locator('#document-name')).toHaveText('数据结构 · ' + dsDoc.name);
  await expect(page.locator('#page')).toHaveValue(String(dsJumpPage));
  await sheetReady(page);
  const dsPageText = await page.locator('#page-text').textContent();
  const dsQuote = dsIndex.entries.find((entry) => entry.file === dsDoc.name && entry.page === dsJumpPage).quote;
  assert.ok(dsPageText.replace(/\s+/g, '').includes(dsQuote.replace(/……$/, '').replace(/\s+/g, '')),
    '跳转后页面应包含条目摘录');

  assert.deepEqual(errors, []);
  console.log(JSON.stringify({
    cDocuments: cDocs.length, dsDocuments: dsDocs.length, cPages, dsPages,
    cEntries: cIndex.entries.length, dsEntries: dsIndex.entries.length,
    cTopics: cTopicCount, dsTopics: dsTopicCount, keyword, jumpTopic: jumpTopic.id,
    dsJumpTopic: dsJumpTopic.id, sameName, pageErrors: errors.length, evidence: runDir,
  }));
} finally {
  await application?.close();
}
