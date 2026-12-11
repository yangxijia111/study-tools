import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { gitHead } from './verification-core.mjs';

// 英语阅读模块源码桌面验收：真实启动工作台，覆盖文章导入（粘贴 + 本地 GBK 文件）、
// 阅读进度保存与恢复、划选收藏、去重提示、原文定位、翻卡与拼写复习、
// 删除联动、导出导入与异常文件、随心记与学习计划联动、重启恢复与小窗口。
const cliArgs = process.argv.slice(2);
for (const arg of cliArgs) {
  if (arg !== '--preflight' && !arg.startsWith('--portable-dir=') && !arg.startsWith('--report-dir=')) {
    throw new Error(`未知验收参数：${arg}`);
  }
}
function option(name) {
  const values = cliArgs.filter(arg => arg.startsWith(`--${name}=`));
  if (values.length > 1 || (values.length === 1 && !values[0].slice(name.length + 3).trim())) {
    throw new Error(`验收参数 --${name} 必须提供唯一非空值。`);
  }
  return values[0]?.slice(name.length + 3);
}
function artifactDirectory(directory, label) {
  const target = inside(directory);
  const relative = path.relative(inside('artifacts'), target);
  if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`${label}必须位于工作区 artifacts 子目录：${target}`);
  }
  return target;
}
const portableArg = option('portable-dir');
const reportDir = artifactDirectory(option('report-dir') ??
  inside('artifacts/english-e2e', `${portableArg ? 'portable' : 'source'}-${Date.now()}`), '验收记录目录');
const profileArg = portableArg ? `artifacts/${path.basename(reportDir)}/profile` : path.relative(root, inside(reportDir, 'profile'));
const profileDir = artifactDirectory(portableArg ? inside(portableArg, profileArg) : inside(profileArg), '隔离 profile');
const tempDir = inside(reportDir, 'tmp');
const launchArgs = [...(portableArg ? [] : [root]), `--study-data=${profileArg}`];
// 预检在加载桌面依赖、创建目录及启动 Electron 之前结束。
if (cliArgs.includes('--preflight')) {
  console.log(JSON.stringify({ root, mode: portableArg ? 'portable' : 'source', reportDir, profileDir,
    tempDir, launchArgs, buildsReady: buildsReady(), desktopStarted: false }, null, 2));
  process.exit(0);
}
if (!buildsReady()) throw new Error('请先执行 npm run build。');
if (fs.existsSync(profileDir)) throw new Error(`必须使用全新隔离 profile：${profileDir}`);
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tempDir;
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const executablePath = portableArg ? inside(portableArg, 'StudyTools.exe') : benchRequire('electron');
// 每次使用全新证据目录，避免覆盖历史结果或复用旧 profile。
fs.mkdirSync(path.dirname(reportDir), { recursive: true });
fs.mkdirSync(reportDir);
fs.mkdirSync(tempDir, { recursive: true });
if (!portableArg) {
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
}
const results = [];
const logs = [];
const pageErrors = [];
const runtimePaths = [];
const testedCommit = gitHead(root);
let application;

const SEED_ARTICLE_TITLE = 'A Notice Board for the Kindergarten（示例文章）';
const ARTICLE_BASE = [
  'The ocean shapes our weather and climate in ways scientists are still discovering.',
  'Coral reefs protect coastlines from storms and support a quarter of all marine species.',
  'Researchers measure salinity, temperature and currents every single year.',
  'Small plankton drift with the currents and form the base of the food web.',
  'Winds push surface water across thousands of miles, carrying warmth from the equator toward the poles.',
  'When warm water arrives, air above it rises and clouds begin to form over the open sea.',
  'Storms gain strength from heat stored in the upper layers of the ocean.',
  'Satellites now track sea height, ice cover and currents with remarkable precision.',
];
// 重复 5 轮保证文章明显超过一屏，阅读进度可以真实滚动。
const ARTICLE_TEXT = Array.from({ length: 5 }, () => ARTICLE_BASE).flat().join('\n\n');
const CONTENT_PACK_FILE = inside('content', 'english', '20261211000000001_共享桌面示例.flashenglish.json');
const WINDOW_CONTENT_PACK_FILE = inside('content', 'english', '20261211000000002_窗边花盆示例.flashenglish.json');
const CONTENT_PACK = JSON.parse(fs.readFileSync(CONTENT_PACK_FILE, 'utf8'));
const WINDOW_CONTENT_PACK = JSON.parse(fs.readFileSync(WINDOW_CONTENT_PACK_FILE, 'utf8'));
const SAMPLE_LIBRARY_IDS = ['sample-shared-desk', 'sample-window-pot'];
const SAMPLE_PACKS = [CONTENT_PACK, WINDOW_CONTENT_PACK];
for (const [index, pack] of SAMPLE_PACKS.entries()) {
  assert.equal(pack.articles.length, 1);
  assert.equal(pack.articles[0].id, ['a_sample_shared_desk', 'a_sample_window_pot'][index]);
  assert.equal(pack.items.length, 5);
  assert.equal(pack.translations.length, 1);
}

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`, detail === undefined ? '' : JSON.stringify(detail));
    return detail;
  } catch (err) {
    results.push({ name, ok: false, error: err.stack });
    throw err;
  }
}

async function launch() {
  const app = await _electron.launch({
    executablePath, args: launchArgs, cwd: root,
    env: localEnv({ TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir }), timeout: 30000,
  });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().on('page', (page) => {
    page.on('pageerror', (error) => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${page.url()}] ${message.text()}`);
    });
  });
  try {
    const actual = await app.evaluate(({ app }) => ({ appData: app.getPath('appData'),
      userData: app.getPath('userData'), temp: app.getPath('temp') }));
    assert.equal(path.resolve(actual.appData), profileDir, 'Electron 必须使用本轮隔离 profile');
    assert.equal(path.resolve(actual.userData), path.join(profileDir, 'browser'));
    assert.equal(path.resolve(actual.temp), path.join(profileDir, 'tmp'));
    runtimePaths.push(actual);
    return app;
  } catch (error) {
    await app.close();
    throw error;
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

async function openEnglish(hub) {
  const result = await hub.evaluate(() => window.studyTools.open('english'));
  assert.equal(result.ok, true);
  const page = await getModulePage('english');
  await page.waitForSelector('#root .fe-app');
  return page;
}

const readStore = () => JSON.parse(fs.readFileSync(path.join(profileDir, 'english', 'english.json'), 'utf8'));
const reviewedCount = (store) => Object.values(store.reviewedLog).reduce((total, count) => total + count, 0);

// 仅延迟真实评分 handler 的响应，真实存储和信任校验仍照常执行。
// Electron 的 handler 表只作测试适配；若宿主不支持则明确失败，绝不替换为空成功。
async function holdGradeResponse() {
  await application.evaluate(({ ipcMain }) => {
    if (globalThis.__englishQaGradeGate) throw new Error('评分响应适配器尚未清理');
    const original = ipcMain._invokeHandlers?.get('english:grade');
    if (typeof original !== 'function') throw new Error('当前 Electron 无法取得真实英语评分 handler');
    const gate = { original, calls: 0, ready: false, released: false, release: null };
    globalThis.__englishQaGradeGate = gate;
    ipcMain.removeHandler('english:grade');
    ipcMain.handle('english:grade', async (...args) => {
      gate.calls++;
      const result = await original(...args);
      if (gate.released) return result;
      return new Promise(resolve => {
        gate.release = () => resolve(result);
        gate.ready = true;
      });
    });
  });
}
async function gradeGateState() {
  return application.evaluate(() => {
    const gate = globalThis.__englishQaGradeGate;
    return gate ? { calls: gate.calls, ready: gate.ready } : null;
  });
}
async function releaseGradeResponse() {
  await application.evaluate(({ ipcMain }) => {
    const gate = globalThis.__englishQaGradeGate;
    if (!gate) return;
    ipcMain.removeHandler('english:grade');
    ipcMain.handle('english:grade', gate.original);
    gate.released = true;
    gate.release?.();
    delete globalThis.__englishQaGradeGate;
  });
}

try {
  application = await launch();
  const hub = await waitForBoot(application);
  await hub.waitForSelector('.module-card');

  await check('总览：英语阅读作为第 8 个模块展示并可搜索', async () => {
    assert.equal(await hub.locator('.module-card').count(), modules.length);
    const card = hub.locator('.module-card[data-id="english"]');
    await expect(card).toBeVisible();
    assert.equal(await hub.locator('#tabs button[data-module="english"]').count(), 1);
    await hub.locator('#search').fill('英语');
    await expect(card).toBeVisible();
    await hub.locator('#search').fill('');
    return { modules: modules.length };
  });

  let english = await openEnglish(hub);
  await check('英语阅读：内置示例文章与粘贴文章导入', async () => {
    // 全新数据目录应自动播种内置示例文章（固定 ID）。
    await expect(english.locator('.article-item', { hasText: SEED_ARTICLE_TITLE })).toBeVisible();
    await english.locator('#article-search').fill('zz-no-matching-article');
    await expect(english.locator('#articles-nomatch')).toBeVisible();
    await expect(english.locator('#articles-empty')).toBeHidden();
    await english.locator('#article-search').press('Escape');
    await expect(english.locator('#articles-nomatch')).toBeHidden();
    await english.locator('#btn-new-article').click();
    await expect(english.locator('#dlg-article')).toBeVisible();
    await english.locator('#article-title').fill('The Ocean and Climate');
    await english.locator('#article-tags').fill('VOA #海洋');
    await english.locator('#article-author').fill('Original learning adaptation');
    await english.locator('#article-source').fill('A verified source');
    await english.locator('#article-link').fill('https://example.org/verified-source');
    await english.locator('#article-text').fill(ARTICLE_TEXT);
    await english.locator('#article-confirm').click();
    await expect(english.locator('#reader')).toBeVisible();
    await expect(english.locator('#reader-title')).toHaveText('The Ocean and Climate');
    await expect(english.locator('#reader-source')).toContainText('Original learning adaptation');
    await expect(english.locator('#reader-source')).toContainText('A verified source');
    await expect(english.locator('#reader-source')).toContainText('https://example.org/verified-source');
    await english.locator('#btn-edit-article').click();
    await expect(english.locator('#article-author')).toHaveValue('Original learning adaptation');
    await expect(english.locator('#article-source')).toHaveValue('A verified source');
    await expect(english.locator('#article-link')).toHaveValue('https://example.org/verified-source');
    await english.locator('#article-source').fill('Updated verified source');
    await english.locator('#article-confirm').click();
    await expect(english.locator('#reader-source')).toContainText('Updated verified source');
    const storedArticle = readStore().articles.find(article => article.title === 'The Ocean and Climate');
    assert.equal(storedArticle.author, 'Original learning adaptation');
    assert.equal(storedArticle.source, 'Updated verified source');
    assert.equal(storedArticle.link, 'https://example.org/verified-source');
    assert(await english.locator('#reader-body .para').count() >= 20, '长文章应渲染为多段');
    await english.screenshot({ path: path.join(reportDir, 'reader.png') });
    return { paragraphs: await english.locator('#reader-body .para').count(), sourcePreserved: true };
  });

  await check('英语阅读：具体文章深链接可重开，失效编号不误开其他文章', async () => {
    const articleId = readStore().articles.find(article => article.title === 'The Ocean and Climate').id;
    await english.locator('.article-item', { hasText: SEED_ARTICLE_TITLE }).click();
    await hub.evaluate(id => window.studyTools.open('english', `/read?article=${encodeURIComponent(id)}`), articleId);
    await expect(english.locator('#reader-title')).toHaveText('The Ocean and Climate');
    assert.equal(new URL(english.url()).hash, `#/read?article=${articleId}`);
    await hub.evaluate(() => window.studyTools.open('english', '/read?article=a_missing_test'));
    await expect(english.locator('#toast')).toContainText('不存在或已移入回收站');
    await expect(english.locator('#reader-title')).toHaveText('The Ocean and Climate');
    return { articleId, staleLinkRejected: true };
  });

  await check('英语阅读：点击单词弹出词性与释义（词形还原 + 未收录提示）', async () => {
    await english.locator('.article-item', { hasText: SEED_ARTICLE_TITLE }).click();
    await expect(english.locator('#reader-title')).toHaveText(SEED_ARTICLE_TITLE);
    // 点击原形词：kindergarten → n. 幼儿园
    await english.locator('.fe-word[data-word="kindergarten"]').first().click();
    await expect(english.locator('#word-card')).toBeVisible();
    await expect(english.locator('#wc-word')).toHaveText('kindergarten');
    await expect(english.locator('#wc-senses')).toContainText('幼儿园');
    // 点击屈折变化词：towers → tower（词形还原后命中）
    await english.keyboard.press('Escape');
    await english.locator('.fe-word[data-word="towers"]').first().click();
    await expect(english.locator('#word-card')).toBeVisible();
    await expect(english.locator('#wc-base')).toHaveText('→ tower');
    await expect(english.locator('#wc-senses')).toContainText('塔');
    // 未收录词：The Ocean 文章里的 ocean → 明确提示，不伪造释义
    await english.keyboard.press('Escape');
    await english.locator('.article-item', { hasText: 'The Ocean' }).click();
    await english.locator('.fe-word[data-word="ocean"]').first().click();
    await expect(english.locator('#word-card')).toBeVisible();
    await expect(english.locator('#wc-missing')).toBeVisible();
    await english.screenshot({ path: path.join(reportDir, 'word-card.png') });
    // 词卡上的收藏按钮 → 打开收藏对话框并预填该词
    await english.locator('#wc-collect').click();
    await expect(english.locator('#dlg-item')).toBeVisible();
    assert.equal(await english.locator('#item-text').inputValue(), 'ocean');
    await english.locator('#item-cancel').click();
    await expect(english.locator('#dlg-item')).not.toBeVisible();
    return { kindergarten: true, towerRestored: true, missingHint: true, collectPreset: 'ocean' };
  });

  await check('英语阅读：点击词卡外渐隐，快速点另一词不会被旧动画隐藏', async () => {
    await english.emulateMedia({ reducedMotion: 'no-preference' });
    await english.locator('.article-item', { hasText: SEED_ARTICLE_TITLE }).click();
    const kindergarten = english.locator('.fe-word[data-word="kindergarten"]').first();
    const card = english.locator('#word-card');
    async function clickAndObserveFade(target, options) {
      const trackFade = card.evaluate(element => new Promise(resolve => {
        const deadline = performance.now() + 1500;
        let intermediate = null;
        function sample() {
          const opacity = Number(getComputedStyle(element).opacity);
          if (!element.hidden && element.inert && opacity > 0 && opacity < 1) intermediate ??= opacity;
          if (element.hidden || performance.now() >= deadline) resolve({ hidden: element.hidden, intermediate });
          else requestAnimationFrame(sample);
        }
        sample();
      }));
      const [fade] = await Promise.all([trackFade, target.click(options)]);
      assert.equal(fade.hidden, true);
      assert(fade.intermediate > 0 && fade.intermediate < 1, '关闭过程中应实际呈现介于 0 和 1 的透明度');
      return fade.intermediate;
    }
    await kindergarten.click();
    await expect(card).toBeVisible();
    await english.locator('#wc-word').click();
    assert.equal(await card.evaluate(element => element.inert), false, '卡内点击不能触发外部关闭');

    const reader = english.locator('#reader-body');
    const position = { x: 5, y: 5 };
    assert(await reader.evaluate((body, point) => {
      const rect = body.getBoundingClientRect();
      return document.elementFromPoint(rect.left + point.x, rect.top + point.y) === body;
    }, position), '测试位置须落在阅读正文空白处');
    const bodyFade = await clickAndObserveFade(reader, { position });
    await kindergarten.click();
    const titleFade = await clickAndObserveFade(english.locator('#reader-title'));

    await kindergarten.click();
    const rapid = await english.evaluate(async () => {
      const card = document.querySelector('#word-card');
      document.querySelector('#reader-title').click();
      const oldFade = card.getAnimations()[0];
      const wasClosing = Boolean(oldFade && card.inert && !card.hidden);
      const oldDuration = oldFade?.effect.getComputedTiming().endTime ?? 0;
      document.querySelector('.fe-word[data-word="towers"]').click();
      await new Promise(resolve => setTimeout(resolve, Math.ceil(oldDuration) + 25));
      return { wasClosing, hidden: card.hidden, inert: card.inert, word: document.querySelector('#wc-word').textContent };
    });
    assert.deepEqual(rapid, { wasClosing: true, hidden: false, inert: false, word: 'towers' });
    await english.keyboard.press('Escape');
    await expect(card).toBeHidden();
    return { bodyFade, titleFade, rapidReopenWord: rapid.word };
  });

  await check('英语阅读：本地 GBK 编码 TXT 文件导入', async () => {
    const gbkFile = path.join(reportDir, 'gbk-article.txt');
    // “海风与盐度” 的 GB18030 字节序列，验证非 UTF-8 文件自动识别。
    fs.writeFileSync(gbkFile, Buffer.from([0xba, 0xa3, 0xb7, 0xe7, 0xd3, 0xeb, 0xd1, 0xce, 0xb6, 0xc8, 0x0d, 0x0a, 0x46, 0x69, 0x72, 0x73, 0x74, 0x20, 0x70, 0x61, 0x72, 0x61]));
    // 在主进程替换 dialog.showOpenDialog，仅拦截“导入文章文件”对话框。
    await application.evaluate(({ dialog }, filePath) => {
      const original = dialog.showOpenDialog.bind(dialog);
      dialog.showOpenDialog = async (win, options) =>
        options?.title === '导入文章文件' ? { canceled: false, filePaths: [filePath] } : original(win, options);
    }, gbkFile);
    await english.locator('#btn-pick-file').click();
    await expect(english.locator('#dlg-article')).toBeVisible();
    await expect(english.locator('#article-file-hint')).toContainText('gb18030');
    assert.equal(await english.locator('#article-title').inputValue(), 'gbk-article');
    await english.locator('#article-confirm').click();
    await expect(english.locator('.article-item', { hasText: 'gbk-article' })).toBeVisible();
    return { imported: 'gbk-article', encoding: 'gb18030' };
  });

  await check('英语阅读：非整数缩放下滚动自动落盘，读完后重新打开保持末尾', async () => {
    await application.evaluate(({ webContents }) => {
      webContents.getAllWebContents().find(contents => contents.getURL().startsWith('study://english/')).setZoomFactor(1.25);
    });
    await english.locator('.article-item', { hasText: 'The Ocean' }).click();
    await expect(english.locator('#reader-title')).toHaveText('The Ocean and Climate');
    const reader = english.locator('#reader-body');
    const storedOffset = () => readStore().articles.find(item => item.title === 'The Ocean and Climate').progress.offset;
    const detail = await reader.evaluate(async body => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const max = body.scrollHeight - body.clientHeight;
      body.scrollTop = max * 0.42;
      return { dpr: devicePixelRatio, offset: body.scrollTop / max };
    });
    assert(detail.offset > 0.4 && detail.offset < 0.45);
    await expect.poll(storedOffset, { timeout: 8000 }).toBeCloseTo(detail.offset, 2);

    const bottom = await reader.evaluate(body => {
      body.scrollTop = body.scrollHeight;
      const max = body.scrollHeight - body.clientHeight;
      const actual = body.scrollTop;
      // Chromium 的实际滚动位置保留小数，两个布局高度各自取整。固定补齐该差异，便于在不同 DPI 下重现。
      if (actual <= max) Object.defineProperty(body, 'scrollTop', { configurable: true, get: () => max + 0.8 });
      body.dispatchEvent(new Event('scroll'));
      return { max, reported: body.scrollTop, actual };
    });
    try {
      assert(bottom.reported > bottom.max);
      await expect(english.locator('#progress-status')).toHaveText('已读 100%');
      await expect.poll(storedOffset, { timeout: 8000 }).toBe(1);
    } finally {
      await reader.evaluate(body => { delete body.scrollTop; });
    }
    await expect(english.locator('#toast')).not.toContainText('阅读进度保存失败');

    await hub.evaluate(() => window.studyTools.open('planner'));
    await hub.evaluate(() => window.studyTools.open('english'));
    const distanceToBottom = () => reader.evaluate(body => Math.abs(body.scrollHeight - body.clientHeight - body.scrollTop));
    await expect.poll(distanceToBottom).toBeLessThanOrEqual(1);
    await english.reload();
    await english.locator('.article-item', { hasText: 'The Ocean' }).click();
    await expect.poll(distanceToBottom).toBeLessThanOrEqual(1);
    assert.equal(storedOffset(), 1);
    await application.evaluate(({ webContents }) => {
      webContents.getAllWebContents().find(contents => contents.getURL().startsWith('study://english/')).setZoomFactor(1);
    });
    return { zoom: 1.25, dpr: detail.dpr, middleOffset: detail.offset, bottom, storedOffset: storedOffset() };
  });

  // 在阅读视图里对目标文字合成真实选区；切词后段落由词 span 组成，
  // 先按段落全文定位字符偏移，再映射回具体文本节点（兼容跨词选区与高亮 mark）。
  const selectInReader = (needle, length) => english.evaluate(({ needle, length }) => {
    const para = [...document.querySelectorAll('#reader-body .para')]
      .find((p) => p.textContent.includes(needle));
    const paraText = para.textContent;
    const start = paraText.indexOf(needle);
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
    return { found: Boolean(startNode && endNode), text: selection.toString() };
  }, { needle, length });

  await check('英语阅读：划选收藏词句，释义与原句一起保存', async () => {
    await selectInReader('Coral reefs protect', 'Coral reefs protect'.length);
    await expect(english.locator('#select-button')).toBeVisible();
    await english.locator('#select-button').click();
    await expect(english.locator('#dlg-item')).toBeVisible();
    assert.equal(await english.locator('#item-text').inputValue(), 'Coral reefs protect');
    assert((await english.locator('#item-sentence').inputValue()).includes('Coral reefs protect coastlines'),
      '原句应自动截取');
    await english.locator('#item-meaning').fill('珊瑚礁（保护海岸线）');
    await english.locator('#item-tags').fill('海洋 高频');
    await english.locator('#item-confirm').click();
    await expect(english.locator('#dlg-item')).not.toBeVisible();
    assert.equal(await english.locator('#tab-review #review-count').textContent(), '1', '新收藏应计入今日复习');
    return { collected: 'Coral reefs protect' };
  });

  await check('英语阅读：重复收藏出现去重提示，确认后可强制收藏', async () => {
    // 收藏成功后阅读视图会带高亮重渲染，等渲染与滚动恢复完成再划选。
    await expect(english.locator('#reader-body mark.flash-hit')).toBeVisible();
    await english.waitForTimeout(350);
    // 与第一次完全相同的文本（高亮 mark 内）→ 去重提示。
    await selectInReader('Coral reefs protect', 'Coral reefs protect'.length);
    await expect(english.locator('#select-button')).toBeVisible();
    await english.locator('#select-button').click();
    await expect(english.locator('#dlg-item')).toBeVisible();
    await english.locator('#item-confirm').click();
    await expect(english.locator('#item-duplicate')).toBeVisible();
    assert((await english.locator('#item-duplicate').textContent()).includes('已收藏过'));
    await expect(english.locator('#item-force')).toBeVisible();
    await english.locator('#item-force').click();
    await expect(english.locator('#dlg-item')).not.toBeVisible();
    return { duplicateWarned: true, forced: true };
  });

  await check('词句本：搜索、编辑释义、原文定位高亮', async () => {
    await english.locator('#tab-vocab').click();
    await expect(english.locator('.vocab-card', { hasText: 'Coral reefs protect' }).first()).toBeVisible();
    assert.equal(await english.locator('.vocab-card').count(), 2);
    // 编辑第一条的释义与备注
    const firstCard = english.locator('.vocab-card', { hasText: 'Coral reefs protect' }).first();
    await firstCard.getByRole('button', { name: '编辑' }).click();
    await expect(english.locator('#dlg-item')).toBeVisible();
    await english.locator('#item-note').fill('protect ... from ... 搭配');
    await english.locator('#item-confirm').click();
    await expect(english.locator('#dlg-item')).not.toBeVisible();
    await expect(english.locator('.vocab-card').first()).toContainText('protect ... from');
    // 搜索
    await english.locator('#vocab-search').fill('珊瑚礁');
    assert.equal(await english.locator('.vocab-card').count(), 1);
    await english.locator('#vocab-search').fill('');
    // 原文定位：回到阅读视图并高亮
    await english.locator('.vocab-card', { hasText: 'Coral reefs protect' }).first()
      .getByRole('button', { name: '📍 原文定位' }).click();
    await expect(english.locator('#reader-body mark.flash-hit')).toHaveText('Coral reefs protect');
    await english.screenshot({ path: path.join(reportDir, 'locate.png') });
    return { vocabCards: 2, highlight: true };
  });

  await check('复习：翻卡回忆、反馈推进与到期日计算', async () => {
    await english.locator('#tab-review').click();
    await expect(english.locator('#entry-due-num')).toHaveText('2');
    await english.locator('#entry-due').click();
    await expect(english.locator('#review-session')).toBeVisible();
    await expect(english.locator('#session-progress')).toHaveText('1 / 2');
    await expect(english.locator('#card-text')).toHaveText(/Coral reefs/);
    await english.screenshot({ path: path.join(reportDir, 'review-front.png') });
    await english.locator('#btn-reveal').click();
    await expect(english.locator('#card-back')).toBeVisible();
    await expect(english.locator('#card-answer')).toContainText('珊瑚礁');
    await english.locator('#grade-remember').click();
    // 反馈后推进到第二张；此处选择中途结束，第二张保持原到期日供拼写模式使用。
    await expect(english.locator('#session-progress')).toHaveText('2 / 2', { timeout: 8000 });
    await english.locator('#btn-session-exit').click();
    await expect(english.locator('#review-home')).toBeVisible();
    await expect(english.locator('#entry-due-num')).toHaveText('1');
    const stored = readStore();
    const graded = stored.items.find((item) => item.review.lastResult === 'remember');
    assert.equal(graded.review.box, 1);
    assert.equal(graded.review.due, dueAfter(2), '记得后应 2 天后到期');
    await english.screenshot({ path: path.join(reportDir, 'review-home.png') });
    return { box: 1, due: graded.review.due, exitedEarly: true };
  });

  await check('复习：拼写自测答错推荐忘记并计入调度', async () => {
    await english.locator('#mode-spell').click();
    await english.locator('#entry-due').click();
    await expect(english.locator('#spell-area')).toBeVisible();
    await english.locator('#spell-input').fill('coral rifs');
    await english.locator('#btn-spell-check').click();
    await expect(english.locator('#spell-result')).toContainText('正确拼写');
    assert((await english.locator('#card-back .card-text').textContent()).includes('Coral'),
      '答错后应显示正确词句');
    await english.locator('#grade-forgot').click();
    await expect(english.locator('#review-done')).toBeVisible({ timeout: 8000 });
    await english.screenshot({ path: path.join(reportDir, 'review-done.png') });
    const stored = readStore();
    const graded = stored.items.find((item) => item.review.lastResult === 'forgot');
    assert(graded, '忘记反馈应写入存储');
    assert.equal(graded.review.box, 0);
    assert.equal(graded.review.due, dueAfter(1), '忘记后明天到期');
    await english.locator('#btn-done-back').click();
    return { box: 0, due: graded.review.due };
  });

  await check('联动：词句保存到随心记，复习任务写入学习计划', async () => {
    await english.locator('#tab-vocab').click();
    await english.locator('.vocab-card', { hasText: 'Coral reefs protect' }).first()
      .getByRole('button', { name: '✎ 存为随心记' }).click();
    await expect(english.locator('#toast')).toContainText('已保存到随心记');
    const notesStore = JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
    const note = notesStore.notes.find((item) => item.title === 'Coral reefs protect');
    assert(note, '随心记中应出现词句笔记');
    assert.equal(note.subject, '英语');
    assert.equal(note.link.moduleId, 'english');
    // 复习任务：确认后写入学习计划
    await english.locator('#btn-task').click();
    await expect(english.locator('#dlg-task')).toBeVisible();
    await english.locator('#task-title').fill('复习：英语到期词句 2 个');
    await english.locator('#task-confirm').click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('planner');
    const planner = await getModulePage('planner');
    const created = await planner.evaluate((title) => {
      const task = DB.tasks.find((item) => item.title === title);
      return task ? { id: task.id, priority: task.priority } : null;
    }, '复习：英语到期词句 2 个');
    assert(created, '学习计划中找不到生成的任务');
    assert.equal(created.priority, 1);
    return { noteSaved: true, taskCreated: true };
  });

  await check('删除文章：明确处理词句来源，回收站可恢复', async () => {
    await hub.evaluate(() => window.studyTools.open('english'));
    await english.locator('#tab-read').click();
    await english.locator('.article-item', { hasText: 'The Ocean' }).click();
    await english.locator('#btn-delete-article').click();
    await expect(english.locator('#dlg-confirm')).toBeVisible();
    assert((await english.locator('#confirm-message').textContent()).includes('2 条词句'));
    assert.equal(await english.locator('#confirm-option').isChecked(), true, '默认连同词句移入回收站');
    await english.locator('#confirm-ok').click();
    await expect(english.locator('#reader-placeholder')).toBeVisible();
    await english.locator('#tab-trash').click();
    const trashed = english.locator('#trash-articles .article-item', { hasText: 'The Ocean' });
    await expect(trashed).toBeVisible();
    await english.screenshot({ path: path.join(reportDir, 'trash.png') });
    assert.equal(await english.locator('#trash-items .article-item').count(), 2);
    // 恢复文章，词句一并恢复
    await trashed.getByRole('button', { name: '恢复' }).click();
    await expect(trashed).toHaveCount(0, { timeout: 8000 });
    assert.equal(await english.locator('#trash-items .article-item').count(), 0);
    await english.locator('#tab-vocab').click();
    assert.equal(await english.locator('.vocab-card').count(), 2);
    return { withItems: true, restored: true };
  });

  const exportFile = path.join(reportDir, 'english-export.flashenglish.json');
  await check('导出导入：先预览再确认，冲突生成副本；异常文件明确报错', async () => {
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      dialog.showOpenDialog = async (_win, options) =>
        options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePaths: [filePath] };
    }, exportFile);
    await english.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportFile) ? fs.statSync(exportFile).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    const bundle = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
    assert.equal(bundle.format, 'study-tools/english-export');
    assert.equal(bundle.articles.length, 3, '导出应包含全部文章（示例 + The Ocean + gbk）');
    assert.equal(bundle.items.length, 2);
    const before = readStore();
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('3 篇文章');
    await expect(english.locator('#import-summary')).toContainText('新副本');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    const after = readStore();
    assert.equal(after.articles.length, before.articles.length + 3, '导入应生成新副本');
    assert.deepEqual(before.articles.map((article) => article.id).sort(), after.articles.slice(0, before.articles.length).map((article) => article.id).sort(),
      '现有文章不应被改动');
    // 异常文件：格式不对时明确报错
    const badFile = path.join(reportDir, 'bad.json');
    fs.writeFileSync(badFile, JSON.stringify({ format: '别的软件' }));
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, badFile);
    await english.locator('#btn-import').click();
    await expect(english.locator('#toast')).toContainText('不是有效的英语模块导出文件');
    await english.screenshot({ path: path.join(reportDir, 'imported.png') });
    return { exported: bundle.articles.length, importedCopies: 2, badFileRejected: true };
  });

  const duplicateFile = path.join(reportDir, 'duplicate-check.json');
  await check('导入预览正文重复提醒：同正文不同 ID 提示、同标题不同正文不提示、预览与取消不写库、确认后仍全部入库', async () => {
    const stored = readStore();
    const source = stored.articles.find((article) => !article.deletedAt && article.kind === 'article');
    assert(source, '库中应有未删除文章用于构造重复样例');
    const articleEntry = (id, title, text) => ({
      id, kind: 'article', title, text, author: '', source: '', link: '',
      tags: [], charCount: 0, progress: { offset: 0, updatedAt: null },
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    });
    // 合成备份：一篇与库中正文相同（不同 ID、不同标题），一篇与库文章同标题但正文不同。
    const dupBackup = {
      format: 'study-tools/english-export', version: 2, exportedAt: new Date().toISOString(),
      articles: [
        articleEntry('a_dupbody00001', source.title + '（正文重复样例）', source.text),
        articleEntry('a_duptitle001', source.title, source.title + ' 的正文与库中完全不同，用于验证同标题不同正文不提示。'),
      ],
      items: [], translations: [], suggests: [],
    };
    fs.writeFileSync(duplicateFile, JSON.stringify(dupBackup));
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async (_win, options) =>
        options?.title === '导入文章文件' ? { canceled: true } : { canceled: false, filePaths: [filePath] };
    }, duplicateFile);

    const beforePreview = readStore();
    const sameTitleBefore = beforePreview.articles.filter((article) => article.title === source.title).length;
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-duplicates')).toBeVisible();
    await expect(english.locator('#import-duplicates')).toContainText('正文重复提醒：1 篇');
    await expect(english.locator('#import-duplicates')).toContainText('正文重复样例');
    assert.deepEqual(readStore(), beforePreview, '预览阶段不应写入数据文件');

    // 取消：对话框关闭且数据文件保持原样
    await english.locator('#import-cancel').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible();
    assert.deepEqual(readStore(), beforePreview, '取消后不应写入数据文件');

    // 确认导入：只提示不拦截，仍按原规则全部入库
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-duplicates')).toBeVisible();
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await expect(english.locator('#toast')).toContainText('已导入 2 篇文章');
    const afterConfirm = readStore();
    assert.equal(afterConfirm.articles.length, beforePreview.articles.length + 2, '确认后两篇都入库（含重复正文篇）');
    assert(afterConfirm.articles.some((article) => article.title === source.title + '（正文重复样例）'),
      '重复正文的文章确认后照常入库，不自动跳过');
    assert.equal(afterConfirm.articles.filter((article) => article.title === source.title).length, sameTitleBefore + 1,
      '同标题不同正文的文章也按原规则入库');
    await english.screenshot({ path: path.join(reportDir, 'duplicate-hint.png') });
    return { duplicatesHinted: 1, imported: 2, previewNoWrite: true, cancelNoWrite: true };
  });

  await check('关闭重启：文章、进度、词句与复习状态完整恢复', async () => {
    // 原文定位已主动滚到文章前段，导入也产生同标题副本；在重启前固定文章身份和待恢复位置。
    const articleId = readStore().articles.find((item) => item.title === 'The Ocean and Climate').id;
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${articleId}"]`).click();
    await english.waitForTimeout(300);
    const expectedOffset = await english.evaluate(async () => {
      const body = document.querySelector('#reader-body');
      body.scrollTop = (body.scrollHeight - body.clientHeight) * 0.63;
      body.dispatchEvent(new Event('scroll'));
      await window.__studyToolsFlush();
      return body.scrollTop / (body.scrollHeight - body.clientHeight);
    });
    assert(expectedOffset > 0.5, '重启测试必须先建立明确的非零阅读位置');
    await expect.poll(() => readStore().articles.find((item) => item.id === articleId).progress.offset)
      .toBeCloseTo(expectedOffset, 2);
    await application.close();
    application = await launch();
    const nextHub = await waitForBoot(application);
    english = await openEnglish(nextHub);
    await english.locator(`.article-item[data-id="${articleId}"]`).click();
    await expect.poll(() => english.evaluate(() => {
      const body = document.querySelector('#reader-body');
      return body.scrollTop / (body.scrollHeight - body.clientHeight);
    })).toBeCloseTo(expectedOffset, 2);
    await english.locator('#tab-vocab').click();
    assert.equal(await english.locator('.vocab-card').count(), 4, '2 条原词句 + 2 条导入副本');
    const stored = readStore();
    const graded = stored.items.find((item) => item.review.lastResult === 'remember');
    assert.equal(graded.review.box, 1, '复习状态应随重启保留');
    assert.equal(graded.review.due, dueAfter(2));
    await english.screenshot({ path: path.join(reportDir, 'restarted.png') });
    return { restored: true, vocabCards: 4 };
  });

  await check('原创英语内容包：真实包预览不写库、确认及重复合并保留学习状态', async () => {
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, CONTENT_PACK_FILE);

    // 切离阅读器前先等待其当前进度写完；切换本身会再触发一次 flush，随后显式等待它稳定。
    // 在 vocab 视图做导入快照和重复预览，不让阅读器的异步阅读位置时间戳污染全量 deepEqual。
    await english.evaluate(() => window.__studyToolsFlush());
    await english.locator('#tab-vocab').click();
    await english.evaluate(() => window.__studyToolsFlush());

    const beforeImport = readStore();
    const existingArticles = structuredClone(beforeImport.articles);
    const existingItems = structuredClone(beforeImport.items);
    const existingArticleIds = new Set(existingArticles.map((article) => article.id));
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('1 篇文章');
    await expect(english.locator('#import-summary')).toContainText('5 条词句');
    await expect(english.locator('#import-titles')).toContainText(CONTENT_PACK.articles[0].title);
    assert.deepEqual(readStore(), beforeImport, '内容包预览不应写入或改变任何文章、进度及复习状态');
    await english.locator('#import-cancel').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible();
    assert.deepEqual(readStore(), beforeImport, '取消内容包预览不应修改数据');

    // 重新选择同一个真实包并确认；导入后原有文章及学习状态必须逐条保持不变。
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('1 篇文章');
    await expect(english.locator('#import-summary')).toContainText('5 条词句');
    assert.deepEqual(readStore(), beforeImport, '二次预览仍不应写入数据');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await expect(english.locator('#toast')).toContainText('已导入 1 篇文章');

    const afterFirstImport = readStore();
    assert.equal(afterFirstImport.articles.length, beforeImport.articles.length + 1);
    assert.equal(afterFirstImport.items.length, beforeImport.items.length + 5);
    for (const prior of existingArticles) {
      assert.deepEqual(afterFirstImport.articles.find((article) => article.id === prior.id), prior,
        `导入不得覆盖已有文章或进度：${prior.id}`);
    }
    for (const prior of existingItems) {
      assert.deepEqual(afterFirstImport.items.find((item) => item.id === prior.id), prior,
        `导入不得覆盖已有词句或复习状态：${prior.id}`);
    }

    const imported = afterFirstImport.articles.find((article) => article.id === 'a_sample_shared_desk');
    assert(imported, '原创内容包文章应写入隔离英语库');
    for (const field of ['title', 'text', 'author', 'source', 'link']) {
      assert.equal(imported[field], CONTENT_PACK.articles[0][field]);
    }
    assert.equal(afterFirstImport.items.filter((item) => item.context.articleId === imported.id).length, 5);
    assert.equal(afterFirstImport.translations.filter(record => record.docId === imported.id).length, 1);

    // 再次合并同一内容包：确认正文重复提醒只作提示，文章/词句 ID 冲突按导入 API 映射为新副本。
    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('1 篇文章');
    await expect(english.locator('#import-summary')).toContainText('5 条词句');
    await expect(english.locator('#import-duplicates')).toContainText('正文重复提醒：1 篇');
    assert.deepEqual(readStore(), afterFirstImport, '重复包的预览不得写库');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await expect(english.locator('#toast')).toContainText('已导入 1 篇文章');

    const afterRepeatImport = readStore();
    assert.equal(afterRepeatImport.articles.length, beforeImport.articles.length + 2,
      '按现有合并 API 二次导入会追加一篇重复正文副本');
    assert.equal(afterRepeatImport.items.length, beforeImport.items.length + 10,
      '两次确认导入应各追加 5 张词句卡');
    for (const prior of existingArticles) {
      assert.deepEqual(afterRepeatImport.articles.find((article) => article.id === prior.id), prior,
        `重复导入不得覆盖已有文章或阅读进度：${prior.id}`);
    }
    for (const prior of existingItems) {
      assert.deepEqual(afterRepeatImport.items.find((item) => item.id === prior.id), prior,
        `重复导入不得覆盖已有词句或复习状态：${prior.id}`);
    }
    assert.deepEqual(afterRepeatImport.articles.find((article) => article.id === imported.id), imported,
      '重复导入不得改动首份已导入文章');

    const importedCopies = afterRepeatImport.articles.filter((article) =>
      !existingArticleIds.has(article.id) && article.title === CONTENT_PACK.articles[0].title);
    assert.equal(importedCopies.length, 2, '两次导入的同名内容均应保留为独立文章');
    const importedIds = new Set(importedCopies.map((article) => article.id));
    assert.equal(importedIds.size, 2, '文章 ID 冲突须生成独立新 ID');
    for (const article of importedCopies) {
      const cards = afterRepeatImport.items.filter((item) => item.context.articleId === article.id);
      assert.equal(cards.length, 5, `每篇导入文章的词句应映射到对应 ID：${article.id}`);
      assert.equal(afterRepeatImport.translations.filter(record => record.docId === article.id).length, 1,
        '每份文章副本须保留对应译文');
      for (const card of cards) {
        assert.equal(article.text.slice(card.context.start, card.context.end), card.text,
          `导入词句 UTF-16 定位应命中原文：${card.id}`);
        assert.ok(card.context.sentence.includes(card.text), `卡片原句应包含词句：${card.id}`);
      }
    }
    assert.equal(new Set(afterRepeatImport.items.filter((item) => importedIds.has(item.context.articleId))
      .map((item) => item.id)).size, 10, '二次导入词句 ID 冲突须生成副本而不覆盖');

    // 来源/阅读视图只在所有稳定性快照断言之后打开，避免阅读进度异步落盘污染检查。
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${imported.id}"]`).click();
    await expect(english.locator('#reader-title')).toHaveText(CONTENT_PACK.articles[0].title);
    await expect(english.locator('#reader-source')).toContainText(imported.author);
    await expect(english.locator('#reader-source')).toContainText(imported.source);

    await english.screenshot({ path: path.join(reportDir, 'english-content-pack.png') });
    return {
      previewNoWrite: true,
      cancelNoWrite: true,
      importedArticles: importedCopies.length,
      importedItems: 10,
      utf16Locations: 10,
      existingArticlesAndLearningStatePreserved: true,
      duplicateBodyHinted: true,
      sourceVisible: true,
    };
  });

  await check('原创英语内容包二：真实包预览与合并保护已有学习状态', async () => {
    // 前一 check 打开过 reader；严格结束进度写入并切离后再冻结导入前快照。
    await english.evaluate(() => window.__studyToolsFlush());
    await english.locator('#tab-vocab').click();
    await english.evaluate(() => window.__studyToolsFlush());

    const beforeImport = readStore();
    const existingArticles = structuredClone(beforeImport.articles);
    const existingItems = structuredClone(beforeImport.items);
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, WINDOW_CONTENT_PACK_FILE);

    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('1 篇文章');
    await expect(english.locator('#import-summary')).toContainText('5 条词句');
    await expect(english.locator('#import-titles')).toContainText(WINDOW_CONTENT_PACK.articles[0].title);
    assert.deepEqual(readStore(), beforeImport, '第二包预览不应写入或改变任何文章、进度及复习状态');
    await english.locator('#import-cancel').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible();
    assert.deepEqual(readStore(), beforeImport, '取消第二包预览不应修改数据');

    await english.locator('#btn-import').click();
    await expect(english.locator('#dlg-import')).toBeVisible();
    await expect(english.locator('#import-summary')).toContainText('1 篇文章');
    await expect(english.locator('#import-summary')).toContainText('5 条词句');
    assert.deepEqual(readStore(), beforeImport, '第二包确认前预览不应写库');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).not.toBeVisible({ timeout: 10000 });
    await expect(english.locator('#toast')).toContainText('已导入 1 篇文章');

    const afterImport = readStore();
    assert.equal(afterImport.articles.length, beforeImport.articles.length + 1);
    assert.equal(afterImport.items.length, beforeImport.items.length + 5);
    for (const prior of existingArticles) {
      assert.deepEqual(afterImport.articles.find((article) => article.id === prior.id), prior,
        `第二包导入不得覆盖已有文章或进度：${prior.id}`);
    }
    for (const prior of existingItems) {
      assert.deepEqual(afterImport.items.find((item) => item.id === prior.id), prior,
        `第二包导入不得覆盖已有词句或复习状态：${prior.id}`);
    }

    const imported = afterImport.articles.find((article) => article.id === 'a_sample_window_pot');
    assert(imported, '第二个原创内容包文章应写入隔离英语库');
    for (const field of ['title', 'text', 'author', 'source', 'link']) {
      assert.equal(imported[field], WINDOW_CONTENT_PACK.articles[0][field]);
    }
    assert.equal(afterImport.translations.filter(record => record.docId === imported.id).length, 1);

    const cards = afterImport.items.filter((item) => item.context.articleId === imported.id);
    assert.equal(cards.length, 5);
    for (const card of cards) {
      assert.equal(imported.text.slice(card.context.start, card.context.end), card.text,
        `第二包词句 UTF-16 定位应命中原文：${card.id}`);
      assert.ok(card.context.sentence.includes(card.text), `第二包卡片原句应包含词句：${card.id}`);
    }

    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${imported.id}"]`).click();
    await expect(english.locator('#reader-title')).toHaveText(WINDOW_CONTENT_PACK.articles[0].title);
    await expect(english.locator('#reader-source')).toContainText(imported.author);
    await expect(english.locator('#reader-source')).toContainText(imported.source);
    await english.screenshot({ path: path.join(reportDir, 'english-window-content-pack.png') });

    return { previewNoWrite: true, cancelNoWrite: true, importedArticles: 1, importedItems: 5,
      utf16Locations: 5, existingArticlesAndLearningStatePreserved: true, sourceVisible: true };
  });

  let libraryEntries;
  const sampleArticles = [];
  const openLibraryPreview = async (id) => {
    if (!await english.locator('#dlg-reading-library').isVisible()) {
      await english.locator('#btn-reading-library').click();
    }
    await expect(english.locator('#dlg-reading-library')).toBeVisible();
    await english.locator(`.library-preview[data-library-id="${id}"]`).click();
    await expect(english.locator('#dlg-import')).toBeVisible();
  };
  const closeLibrary = async () => {
    if (await english.locator('#dlg-reading-library').isVisible()) {
      await english.locator('#reading-library-close').click();
    }
  };
  const stableLibrarySnapshot = async () => {
    await english.evaluate(() => window.__studyToolsFlush());
    await english.locator('#tab-vocab').click();
    await english.evaluate(() => window.__studyToolsFlush());
    // 精选确认会主动打开文章；先在词句本路由刷新清除旧 reader，避免合法离开保存污染导入快照。
    await english.reload();
    await expect(english.locator('#panel-vocab')).toBeVisible();
    assert(!await english.locator('#reader').getAttribute('data-id'), '导入快照夹具不能保留旧阅读器身份');
    await english.evaluate(() => window.__studyToolsFlush());
    return readStore();
  };
  const assertPreserved = (before, after) => {
    for (const article of before.articles) {
      assert.deepEqual(after.articles.find(entry => entry.id === article.id), article,
        `导入不得覆盖已有文章和进度：${article.id}`);
    }
    for (const item of before.items) {
      assert.deepEqual(after.items.find(entry => entry.id === item.id), item,
        `导入不得覆盖已有词句和复习状态：${item.id}`);
    }
    assert.deepEqual(after.reviewedLog, before.reviewedLog, '导入不能改变复习统计');
  };

  await check('精选阅读：两篇10卡离线目录可浏览，逐篇预览与取消均无写库副作用', async () => {
    await english.evaluate(() => window.__studyToolsFlush());
    await english.locator('#tab-vocab').click();
    await english.evaluate(() => window.__studyToolsFlush());
    const before = readStore();
    libraryEntries = await english.evaluate(() => window.FE_READING_LIBRARY.map(entry => ({ ...entry })));
    assert.equal(libraryEntries.length, 2);
    assert.deepEqual(libraryEntries.map(entry => entry.id), SAMPLE_LIBRARY_IDS);
    assert.equal(new Set(libraryEntries.map(entry => entry.id)).size, 2);
    assert.equal(libraryEntries.reduce((sum, entry) => sum + entry.pack.items.length, 0), 10);
    for (const [index, entry] of libraryEntries.entries()) {
      for (const field of ['title', 'level', 'topic', 'summary']) {
        assert.equal(typeof entry[field], 'string', `目录字段必须是文本：${entry.id}/${field}`);
        assert(entry[field].trim(), `目录字段不能为空：${entry.id}/${field}`);
      }
      assert.equal(entry.pack.format, 'study-tools/english-export');
      assert.equal(entry.pack.version, 2);
      assert.equal(entry.pack.articles.length, 1);
      assert.equal(entry.pack.items.length, 5);
      assert.equal(entry.pack.translations.length, 1);
      assert.deepEqual(entry.pack, SAMPLE_PACKS[index], '离线目录必须与原始示例包一致');
      assert.equal(entry.pack.articles[0].title, entry.title, '目录必须展示真实嵌入包的文章标题');
    }
    await english.locator('#btn-reading-library').click();
    await expect(english.locator('#reading-library-list .library-preview')).toHaveCount(2);
    assert.deepEqual(readStore(), before, '仅浏览离线目录不得写入学习库');
    await english.screenshot({ path: path.join(reportDir, 'reading-library.png') });
    await closeLibrary();
    assert.deepEqual(readStore(), before, '关闭目录不得写入学习库');
    for (const entry of libraryEntries) {
      await openLibraryPreview(entry.id);
      await expect(english.locator('#import-summary')).toContainText('1 篇文章');
      await expect(english.locator('#import-summary')).toContainText(`${entry.pack.items.length} 条词句`);
      await expect(english.locator('#import-titles')).toContainText(entry.title);
      assert.deepEqual(readStore(), before, `目录预览不得写库：${entry.id}`);
      await english.locator('#import-cancel').click();
      await expect(english.locator('#dlg-import')).toBeHidden();
      await closeLibrary();
      assert.deepEqual(readStore(), before, `取消目录导入不得写库：${entry.id}`);
    }
    return { entries: 2, cards: 10, previews: 2, cancellations: 2, libraryNoWrite: true };
  });

  await check('精选阅读：两篇示例包通过真实目录预览并确认落盘，词句归属与原有状态完整保留', async () => {
    for (const id of SAMPLE_LIBRARY_IDS) {
      const entry = libraryEntries.find(item => item.id === id);
      const before = await stableLibrarySnapshot();
      const previousIds = new Set(before.articles.map(article => article.id));
      await openLibraryPreview(id);
      assert.deepEqual(readStore(), before, `确认前仍不得写库：${id}`);
      await english.screenshot({ path: path.join(reportDir, `library-preview-${id}.png`) });
      await english.locator('#import-confirm').click();
      await expect(english.locator('#dlg-import')).toBeHidden({ timeout: 10000 });
      await expect(english.locator('#reader-title')).toHaveText(entry.title);
      await expect(english.locator('#btn-reading-library')).toBeEnabled();
      await expect.poll(() => readStore().articles.length).toBe(before.articles.length + 1);
      await closeLibrary();
      const after = readStore();
      assertPreserved(before, after);
      assert.equal(after.items.length, before.items.length + 5);
      const added = after.articles.filter(article => !previousIds.has(article.id));
      assert.equal(added.length, 1);
      assert.equal(added[0].title, entry.title);
      const cards = after.items.filter(item => item.context.articleId === added[0].id);
      assert.equal(cards.length, 5);
      for (const card of cards) {
        assert.equal(added[0].text.slice(card.context.start, card.context.end), card.text,
          `目录导入的 UTF-16 定位应命中对应文章：${card.id}`);
        assert(added[0].text.includes(card.context.sentence));
      }
      sampleArticles.push({ libraryId: id, id: added[0].id, title: added[0].title, itemIds: cards.map(item => item.id) });
    }
    return { articles: 2, cards: 10, realPreviewAndMerge: true, existingStatePreserved: true };
  });

  await check('本篇学习：阅读页统计、词句筛选与自由复习均仅归属当前文章', async () => {
    const article = sampleArticles[0];
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${article.id}"]`).click();
    await expect(english.locator('#reader-learning-status')).toContainText('5 条词句');
    await expect(english.locator('#reader-learning-status')).toContainText('到期 5 条');
    await expect(english.locator('#btn-article-vocab')).toHaveText('本篇词句（5）');
    await english.screenshot({ path: path.join(reportDir, 'library-article-reader.png') });
    await english.locator('#btn-article-vocab').click();
    await expect(english.locator('#vocab-source-filter')).toHaveValue(article.id);
    await expect(english.locator('.vocab-card')).toHaveCount(5);
    const visibleIds = await english.locator('.vocab-card').evaluateAll(cards => cards.map(card => card.dataset.id));
    assert.deepEqual(visibleIds.sort(), [...article.itemIds].sort(), '本篇词句不能混入其他原文或副本的卡片');
    await english.screenshot({ path: path.join(reportDir, 'article-vocab.png') });
    await english.locator('#tab-review').click();
    await english.locator('#mode-flip').click();
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${article.id}"]`).click();
    await english.locator('#btn-article-review').click();
    await expect(english.locator('#session-progress')).toHaveText('1 / 5');
    const firstId = await english.locator('#session-card').getAttribute('data-id');
    assert(article.itemIds.includes(firstId));
    await expect(english.locator('#session-mode-label')).toHaveText('翻卡回忆');
    await english.screenshot({ path: path.join(reportDir, 'article-review.png') });
    return { sourceArticle: article.id, vocabCards: visibleIds.length, firstReviewItem: firstId };
  });

  await check('本篇复习：重复点击与键盘反馈只触发一次真实评分且只推进一张', async () => {
    const before = readStore();
    const itemId = await english.locator('#session-card').getAttribute('data-id');
    await english.locator('#btn-reveal').click();
    await holdGradeResponse();
    try {
      await english.evaluate(() => {
        const button = document.querySelector('#grade-remember');
        button.click();
        button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        document.dispatchEvent(new KeyboardEvent('keydown', { key: '3', bubbles: true }));
      });
      await expect.poll(gradeGateState).toEqual({ calls: 1, ready: true });
      await expect(english.locator('#session-progress')).toHaveText('1 / 5');
      assert.equal(reviewedCount(readStore()), reviewedCount(before) + 1);
      assert.equal(readStore().items.find(item => item.id === itemId).review.lastResult, 'remember');
      await releaseGradeResponse();
      await expect(english.locator('#session-progress')).toHaveText('2 / 5', { timeout: 8000 });
      assert.notEqual(await english.locator('#session-card').getAttribute('data-id'), itemId);
      assert.equal(reviewedCount(readStore()), reviewedCount(before) + 1, '响应返回后不得重复累计评分');
      return { gradeCalls: 1, persistedReviews: 1, advancedCards: 1, itemId };
    } finally {
      await releaseGradeResponse();
    }
  });

  await check('本篇复习：评分在途时结束并开新会话，旧响应不能推进新会话', async () => {
    // 响应尚未返回时旧页排期缓存未更新；选另一篇文章建立身份明确的新会话。
    const article = sampleArticles[1];
    const oldItemId = await english.locator('#session-card').getAttribute('data-id');
    assert(sampleArticles[0].itemIds.includes(oldItemId));
    const beforeCount = reviewedCount(readStore());
    await english.locator('#btn-reveal').click();
    await holdGradeResponse();
    try {
      await english.locator('#grade-forgot').click();
      await expect.poll(gradeGateState).toEqual({ calls: 1, ready: true });
      await english.locator('#btn-session-exit').click();
      await expect(english.locator('#review-home')).toBeVisible();
      await english.locator('#tab-read').click();
      await english.locator(`.article-item[data-id="${article.id}"]`).click();
      await english.locator('#btn-article-review').click();
      await expect(english.locator('#session-progress')).toHaveText('1 / 5');
      const newItemId = await english.locator('#session-card').getAttribute('data-id');
      assert.notEqual(newItemId, oldItemId, '新会话必须从另一篇文章的独立词句开始');
      assert(article.itemIds.includes(newItemId));
      await releaseGradeResponse();
      // 旧实现的推进定时器为 260ms；给它实际执行机会再确认新会话没有被污染。
      await english.waitForTimeout(500);
      await expect(english.locator('#session-progress')).toHaveText('1 / 5');
      assert.equal(await english.locator('#session-card').getAttribute('data-id'), newItemId);
      assert.equal(reviewedCount(readStore()), beforeCount + 1, '退出不丢失已落盘评分，也不再次累计');
      assert.equal(readStore().items.find(item => item.id === oldItemId).review.lastResult, 'forgot');
      await english.locator('#btn-session-exit').click();
      return { oldItemId, newItemId, newSessionUnchanged: true, persistedReviews: 1 };
    } finally {
      await releaseGradeResponse();
    }
  });

  await check('精选阅读：再次导入生成独立副本，不覆盖本篇已完成的复习和原文状态', async () => {
    const before = await stableLibrarySnapshot();
    const article = sampleArticles[0];
    assert(before.items.some(item => article.itemIds.includes(item.id) && item.review.lastResult === 'remember'));
    assert(before.items.some(item => article.itemIds.includes(item.id) && item.review.lastResult === 'forgot'));
    await openLibraryPreview(article.libraryId);
    await expect(english.locator('#import-duplicates')).toContainText('正文重复提醒：1 篇');
    assert.deepEqual(readStore(), before, '重复目录包预览仍不得写库');
    await english.locator('#import-confirm').click();
    await expect(english.locator('#dlg-import')).toBeHidden({ timeout: 10000 });
    await expect(english.locator('#reader-title')).toHaveText(article.title);
    await expect(english.locator('#btn-reading-library')).toBeEnabled();
    await closeLibrary();
    const after = readStore();
    assertPreserved(before, after);
    assert.equal(after.articles.length, before.articles.length + 1);
    assert.equal(after.items.length, before.items.length + 5);
    const ids = new Set(before.articles.map(entry => entry.id));
    const copy = after.articles.find(entry => !ids.has(entry.id));
    assert(copy && copy.id !== article.id);
    assert.equal(copy.title, article.title);
    const cards = after.items.filter(item => item.context.articleId === copy.id);
    assert.equal(cards.length, 5);
    assert(cards.every(item => !article.itemIds.includes(item.id)), '副本词句不能复用已学习卡片的 ID');
    for (const card of cards) assert.equal(copy.text.slice(card.context.start, card.context.end), card.text);
    return { articleCopiesAdded: 1, newMappedCards: cards.length, gradedStatePreserved: true };
  });

  for (const entry of libraryEntries) {
    await check(`示例阅读：${entry.id} 真实目录导入、来源及5卡浏览`, async () => {
      const before = await stableLibrarySnapshot();
      const previousIds = new Set(before.articles.map(article => article.id));
      await openLibraryPreview(entry.id);
      await expect(english.locator('#import-summary')).toContainText('5 条词句');
      await expect(english.locator('#import-summary')).toContainText('1 条译文记录');
      assert.deepEqual(readStore(), before, '示例包确认前不得写库');
      await english.locator('#import-confirm').click();
      await expect(english.locator('#dlg-import')).toBeHidden({ timeout: 10000 });
      await expect(english.locator('#reader-title')).toHaveText(entry.title);
      await expect(english.locator('#btn-reading-library')).toBeEnabled();
      await closeLibrary();
      const after = readStore();
      assertPreserved(before, after);
      assert.equal(after.articles.length, before.articles.length + 1);
      assert.equal(after.items.length, before.items.length + 5);
      const added = after.articles.filter(article => !previousIds.has(article.id));
      assert.equal(added.length, 1, '重复示例导入必须生成独立文章');
      const article = added[0];
      assert.notEqual(article.id, entry.pack.articles[0].id, '已有示例的原始 ID 不得被覆盖');
      for (const field of ['title', 'text', 'author', 'source', 'link']) assert.equal(article[field], entry.pack.articles[0][field]);
      const cards = after.items.filter(item => item.context.articleId === article.id);
      assert.equal(cards.length, 5);
      assert.equal(after.translations.filter(record => record.docId === article.id).length, 1);
      for (const card of cards) assert.equal(article.text.slice(card.context.start, card.context.end), card.text);
      await expect(english.locator('#reader-source')).toContainText(article.author);
      await expect(english.locator('#reader-source')).toContainText(article.source);
      await expect(english.locator('#reader-learning-status')).toContainText('5 条词句');
      await expect(english.locator('#btn-article-vocab')).toHaveText('本篇词句（5）');
      await english.screenshot({ path: path.join(reportDir, `sample-reader-${entry.id}.png`) });
      await english.locator('#btn-article-vocab').click();
      await expect(english.locator('#vocab-source-filter')).toHaveValue(article.id);
      await expect(english.locator('.vocab-card')).toHaveCount(5);
      const visibleIds = await english.locator('.vocab-card').evaluateAll(cards => cards.map(card => card.dataset.id));
      assert.deepEqual(visibleIds.sort(), cards.map(card => card.id).sort());
      await english.screenshot({ path: path.join(reportDir, `sample-vocab-${entry.id}.png`) });
      return { importedArticles: 1, importedCards: 5, sourceVisible: true, utf16Locations: 5, existingStatePreserved: true };
    });
  }

  let maskingFixture;
  await check('拼写自测：重复目标词全部遮挡，he 不误遮 The 的单词内部', async () => {
    // 用真实桥创建隔离夹具，再通过页面完成复习；不替换拼写函数或渲染函数。
    maskingFixture = await english.evaluate(async () => {
      const share = 'We share what we know and share what we learn.';
      const he = 'The coach said he could help.';
      const text = `${share}\n\n${he}`;
      const article = await window.flashEnglish.saveArticle({ title: 'QA spelling boundaries', text, tags: ['qa'] });
      const items = [];
      for (const [word, sentence, meaning] of [['share', share, '分享'], ['he', he, '他']]) {
        const start = word === 'he' ? text.indexOf('he could') : text.indexOf(word);
        const item = await window.flashEnglish.saveItem({ text: word, meaning,
          context: { articleId: article.id, start, end: start + word.length, sentence } });
        items.push({ id: item.id, word });
      }
      return { id: article.id, items };
    });
    await english.reload();
    await english.waitForSelector('#root .fe-app');
    await english.locator('#tab-review').click();
    await english.locator('#mode-spell').click();
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${maskingFixture.id}"]`).click();
    await english.locator('#btn-article-review').click();
    const covered = [];
    for (let index = 0; index < 2; index++) {
      await expect(english.locator('#session-progress')).toHaveText(`${index + 1} / 2`);
      const itemId = await english.locator('#session-card').getAttribute('data-id');
      const item = maskingFixture.items.find(entry => entry.id === itemId);
      assert(item, '只能复习本篇两个夹具词');
      const context = await english.locator('#card-context').textContent();
      assert.equal(new RegExp(`\\b${item.word}\\b`, 'i').test(context), false, '原句中不能泄漏完整目标词');
      await expect(english.locator('#card-context .ctx-hidden')).toHaveCount(item.word === 'share' ? 2 : 1);
      if (item.word === 'he') assert(context.includes('The coach said'), '必须保留 The 的完整拼写');
      await english.screenshot({ path: path.join(reportDir, `spelling-mask-${item.word}.png`) });
      await english.locator('#spell-input').fill(item.word);
      await english.locator('#btn-spell-check').click();
      await expect(english.locator('#spell-result')).toContainText('拼写正确');
      await english.locator('#grade-remember').click();
      covered.push(item.word);
    }
    await expect(english.locator('#review-done')).toBeVisible({ timeout: 8000 });
    await english.locator('#btn-done-back').click();
    await english.locator('#mode-flip').click();
    assert.deepEqual(covered.sort(), ['he', 'share']);
    return { repeatedTargetsMasked: 2, wholeWordBoundaryPreserved: true, correctAnswersChecked: covered };
  });

  await check('已删原文：保留词句时明确标记来源删除，不再提供错误定位入口', async () => {
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${maskingFixture.id}"]`).click();
    await english.locator('#btn-delete-article').click();
    await expect(english.locator('#dlg-confirm')).toBeVisible();
    await english.locator('#confirm-option').uncheck();
    await english.locator('#confirm-ok').click();
    await expect(english.locator('#reader-placeholder')).toBeVisible();
    await english.locator('#tab-vocab').click();
    await english.locator('#vocab-source-filter').selectOption('all');
    for (const item of maskingFixture.items) {
      const card = english.locator(`.vocab-card[data-id="${item.id}"]`);
      await expect(card).toBeVisible();
      await expect(card).toContainText('原文已删除');
      await expect(card.getByRole('button', { name: '📍 原文定位' })).toHaveCount(0);
    }
    const stored = readStore();
    assert(stored.articles.find(article => article.id === maskingFixture.id).deletedAt);
    assert(maskingFixture.items.every(entry => !stored.items.find(item => item.id === entry.id).deletedAt));
    return { retainedItems: 2, removedLocateButtons: 2 };
  });

  await check('本篇学习重启：目录导入、复习排期、副本归属与已删来源标记全部恢复', async () => {
    await english.evaluate(() => window.__studyToolsFlush());
    const before = readStore();
    await application.close();
    application = await launch();
    const restartedHub = await waitForBoot(application);
    english = await openEnglish(restartedHub);
    const after = readStore();
    assert.deepEqual(after.articles, before.articles);
    assert.deepEqual(after.items, before.items);
    assert.deepEqual(after.reviewedLog, before.reviewedLog);
    const article = sampleArticles[0];
    await english.locator(`.article-item[data-id="${article.id}"]`).click();
    await expect(english.locator('#reader-learning-status')).toContainText('5 条词句');
    await expect(english.locator('#reader-learning-status')).toContainText('到期 3 条');
    await english.locator('#btn-article-vocab').click();
    await expect(english.locator('.vocab-card')).toHaveCount(5);
    const ids = await english.locator('.vocab-card').evaluateAll(cards => cards.map(card => card.dataset.id));
    assert.deepEqual(ids.sort(), [...article.itemIds].sort());
    await english.locator('#vocab-source-filter').selectOption('all');
    for (const item of maskingFixture.items) {
      const card = english.locator(`.vocab-card[data-id="${item.id}"]`);
      await expect(card).toContainText('原文已删除');
      await expect(card.getByRole('button', { name: '📍 原文定位' })).toHaveCount(0);
    }
    await english.screenshot({ path: path.join(reportDir, 'article-learning-restarted.png') });
    return { importedArticles: sampleArticles.length, originalArticleCards: ids.length,
      reviewedStateRestored: true, orphanLocateBlocked: true };
  });

  await check('小窗口布局不产生横向溢出，无未捕获页面异常', async () => {
    await english.locator('#tab-read').click();
    await english.locator(`.article-item[data-id="${sampleArticles[1].id}"]`).click();
    await expect(english.locator('#reader-title')).toHaveText(sampleArticles[1].title);
    await expect(english.locator('#reader-learning-status')).toContainText('5 条词句');
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    const overflow = await english.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false);
    await english.screenshot({ path: path.join(reportDir, 'small-window.png') });
    assert.deepEqual(pageErrors, []);
    return { overflow: false, pageErrors: 0 };
  });
} catch (err) {
  console.error(err);
  process.exitCode = 1;
  if (application) {
    try {
      const page = application.context().pages().find(candidate => candidate.url().startsWith('study://english/'));
      if (page) await page.screenshot({ path: path.join(reportDir, 'failure.png'), timeout: 5000 });
    } catch (screenshotError) { logs.push(`\n失败截图未取得：${screenshotError}`); }
  }
} finally {
  let applicationClosed = !application;
  if (application) {
    try { await application.close(); applicationClosed = true; }
    catch (closeError) { logs.push(String(closeError)); process.exitCode = 1; }
  }
  if (pageErrors.length) process.exitCode = 1;
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ date: new Date().toISOString(), testedCommit,
    reportDir, profileDir, tempDir, launchArgs, runtimePaths, applicationClosed, results, pageErrors }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
  console.log(`验收记录：${reportDir}`);
}

function dueAfter(days) {
  const target = new Date();
  target.setDate(target.getDate() + days);
  return `${target.getFullYear()}-${String(target.getMonth() + 1).padStart(2, '0')}-${String(target.getDate()).padStart(2, '0')}`;
}
