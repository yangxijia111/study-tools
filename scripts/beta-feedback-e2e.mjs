import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { sourceCodeHash, discoverTestFiles, gitHead } from './verification-core.mjs';

// 新功能仅在独立数据目录中通过正式控件验收，不读取已有学习资料或真实模型配置。
const runId = new Date().toISOString().replace(/[^0-9]/g, '');
const reportDir = inside(`artifacts/beta-feedback-e2e/${runId}`);
const profile = path.join(reportDir, 'profile');
const temp = path.join(reportDir, 'temp');
fs.mkdirSync(temp, { recursive: true });
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
// Playwright 和父进程的临时文件也必须留在本轮工作区目录内。
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp;
const require = createRequire(path.join(benchDir, 'package.json'));
const qaRequire = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const results = [], errors = [], logs = [], screenshotFailures = [];
const evidence = { startedAt: new Date().toISOString(), node: process.version, gitHead: gitHead(root) };
let _electron, expect, application, hub;
let noteRoute, articleRoute, snapshotRoute;
const noteTitle = `内测联动笔记-${runId}`;
const articleTitle = `内测联动文章-${runId}`;
const snapshotTitle = `马鞍面方向观察-${runId}`;

async function check(name, operation) {
  const start = Date.now();
  try { const detail = await operation(); results.push({ name, ok: true, durationMs: Date.now() - start, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function pageFor(id) {
  await expect.poll(() => application.context().pages().some(page => id === 'codebench'
    ? page.url().includes(modules.find(item => item.id === id).directory)
    : page.url().startsWith(`study://${id}/`))).toBe(true);
  return application.context().pages().find(page => id === 'codebench'
    ? page.url().includes(modules.find(item => item.id === id).directory)
    : page.url().startsWith(`study://${id}/`));
}
async function open(id, route) {
  const result = await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route });
  assert.equal(result.ok, true);
  return id === null ? hub : pageFor(id);
}
const utilityUrl = 'study://hub/index.html?utility-overlay';
const workbenchState = () => hub.evaluate(() => window.studyTools.getState());
const nativeViews = () => application.evaluate(({ BrowserWindow }) =>
  BrowserWindow.getAllWindows()[0].contentView.children.map(view => ({
    id: view.webContents?.id, url: view.webContents?.getURL(), visible: view.getVisible(), bounds: view.getBounds(),
  })));
async function utilityPage() {
  await expect.poll(() => application.context().pages().some(page => page.url() === utilityUrl)).toBe(true);
  return application.context().pages().find(page => page.url() === utilityUrl);
}
async function expectUtility(name) {
  await expect.poll(async () => (await workbenchState()).utilityOpen).toBe(name);
  await expect.poll(async () => (await nativeViews()).some(view => view.url === utilityUrl && view.visible)).toBe(Boolean(name));
}
async function openUtility(name, toggle, dialog) {
  await hub.locator(toggle).click();
  const utility = await utilityPage();
  await expect(utility.locator(dialog)).toBeVisible();
  await expectUtility(name);
  await expect(hub.locator(toggle)).toHaveAttribute('aria-expanded', 'true');
  return utility;
}
async function launch() {
  application = await _electron.launch({ executablePath: require('electron'), args: [root, `--study-data=${path.relative(root, profile)}`], cwd: root, env: localEnv({ TEMP: temp, TMP: temp, TMPDIR: temp }), timeout: 45000 });
  application.process().stdout?.on('data', data => logs.push(data.toString()));
  application.process().stderr?.on('data', data => logs.push(data.toString()));
  application.context().on('page', page => page.on('pageerror', error => errors.push({ url: page.url(), message: error.message })));
  hub = await waitForBoot(application, 45000);
  await expect(hub.locator('.module-card')).toHaveCount(modules.length);
}
async function screenshot(page, name) {
  try {
    await page.screenshot({ path: path.join(reportDir, `${name}.png`), timeout: 10000 });
  } catch (error) {
    // 截图是诊断附件，单独记录采集失败，保留后续功能断言。
    const message = error instanceof Error ? error.message : String(error);
    screenshotFailures.push({ name, message });
    logs.push(`[截图未采集] ${name}: ${message}\n`);
  }
}
async function windowScreenshot(name) {
  try {
    const png = await application.evaluate(async ({ BrowserWindow, desktopCapturer }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const [width, height] = win.getSize();
      const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: width * 2, height: height * 2 } });
      const source = sources.find(item => item.id === win.getMediaSourceId());
      if (!source || source.thumbnail.isEmpty()) throw new Error('工作台窗口合成截图不可用');
      return source.thumbnail.toPNG().toString('base64');
    });
    fs.writeFileSync(path.join(reportDir, `${name}.png`), Buffer.from(png, 'base64'));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    screenshotFailures.push({ name, message });
    logs.push(`[截图未采集] ${name}: ${message}\n`);
  }
}
async function close() {
  if (!application) return;
  const app = application;
  const child = app.process();
  let timer;
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('隔离工作台未能在 15 秒内正常退出')), 15000); }),
    ]);
    assert(child.exitCode !== null || child.signalCode !== null, '正常关闭必须等待本次进程真正退出');
  } catch (error) {
    logs.push(`[关闭失败 pid=${child.pid}] ${error.stack}\n`);
    // 只回收本轮创建的进程树；强制结束始终使本轮验收失败。
    if (child.exitCode === null && child.signalCode === null) {
      if (process.platform === 'win32') {
        const killed = spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, encoding: 'utf8', timeout: 10000 });
        logs.push(`[回收] ${killed.stdout || ''}${killed.stderr || ''}\n`);
      } else child.kill('SIGKILL');
      await new Promise(resolve => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        const timeout = setTimeout(resolve, 5000);
        child.once('exit', () => { clearTimeout(timeout); resolve(); });
      });
    }
    throw error;
  } finally {
    clearTimeout(timer);
    application = null;
  }
}
let failure;
try {
  if (!buildsReady()) throw new Error('请先构建受影响模块。');
  ({ _electron } = qaRequire('playwright'));
  ({ expect } = qaRequire('@playwright/test'));
  evidence.codeHash = sourceCodeHash(root, discoverTestFiles(inside('tests')));
  evidence.build = JSON.parse(fs.readFileSync(inside('artifacts/build.json'), 'utf8'));
  await launch();
  await check('本地学习档案：可保存、修改且不阻塞学习', async () => {
    await hub.locator('#learning-profile-open').click();
    await hub.locator('#learning-exam').fill('广东普通专升本');
    await hub.locator('input[name="learning-subject"][value="数学"]').check();
    await hub.locator('#learning-chapter').fill('曲面与向量');
    await hub.locator('#learning-minutes').fill('45');
    await hub.locator('#learning-profile-save').click();
    await expect(hub.locator('#learning-profile-status')).toHaveText('学习档案已保存在本机。');
    const state = await hub.evaluate(() => window.studyTools.learningState());
    assert.equal(state.profile.minutes, 45); assert.equal(state.profile.chapter, '曲面与向量');
    await hub.locator('#learning-minutes').fill('60');
    await hub.locator('#learning-chapter').fill('曲面与向量：第二次修改');
    await hub.locator('#learning-profile-save').click();
    await expect(hub.locator('#learning-profile-status')).toHaveText('学习档案已保存在本机。');
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.learningState())).profile.minutes).toBe(60);
    await hub.locator('#learning-profile-close').click();
    await expect(hub.locator('#learning-profile-dialog')).toBeHidden();
    await hub.locator('#learning-profile-open').click();
    await expect(hub.locator('#learning-minutes')).toHaveValue('60');
    await expect(hub.locator('#learning-chapter')).toHaveValue('曲面与向量：第二次修改');
    await hub.locator('#learning-profile-close').click();
    await screenshot(hub, '01-learning-overview');
  });
  await check('学习计划：一次 Enter 创建，未分类与来源保持', async () => {
    const planner = await open('planner', '/today');
    await planner.locator('#quick-input').fill('内测：观察马鞍面两个方向');
    await planner.locator('#quick-input').press('Enter');
    await expect(planner.getByRole('button', { name: '查看任务：内测：观察马鞍面两个方向', exact: true })).toBeVisible();
    await expect(planner.locator('#quick-setup-overlay')).not.toBeVisible();
    const saved = await planner.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks);
    assert.equal(saved.length, 1);
    assert.equal(saved[0].quadrantAssigned, false);
    assert.equal(Object.hasOwn(saved[0], 'source'), false);
    await screenshot(planner, '02-planner-quick-create');
    await open(null);
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.learningState())).overview.planner.todayCount).toBe(1);
  });
  await check('笔记和英语：真实创建内容，准备跨模块搜索', async () => {
    const notes = await open('notes', '/');
    await notes.locator('#btn-new').click();
    await notes.locator('#note-title').fill(noteTitle);
    await notes.locator('#note-body').fill('内测正文：观察链表删除与马鞍面。');
    await notes.locator('#note-title').blur();
    await notes.evaluate(() => window.__studyToolsFlush());
    const english = await open('english', '/read');
    await english.locator('#btn-new-article').click();
    await english.locator('#article-title').fill(articleTitle);
    await english.locator('#article-text').fill('Practice builds understanding. This local test article explains a saddle surface and a linked list.');
    await english.locator('#article-confirm').click();
    await expect(english.locator('#reader-title')).toHaveText(articleTitle);
  });
  await check('顶部搜索与帮助：在 C 执行可视化原位打开、切换与关闭', async () => {
    const cPage = await open('c-visualizer');
    const input = cPage.getByLabel('标准输入', { exact: true });
    const code = cPage.locator('.cm-content');
    const codeMarker = 'int main(void) { return 23; }';
    await input.fill('23\n');
    await code.fill(codeMarker);
    const route = cPage.url();
    const moduleView = (await nativeViews()).find(view => view.url === route && view.visible);
    assert(moduleView, '首次打开时应该存在当前模块的可见原生视图');
    async function expectSameModule(overlayOpen) {
      assert.equal((await workbenchState()).active, 'c-visualizer');
      assert.equal(cPage.url(), route);
      const views = await nativeViews();
      const activeIndex = views.findIndex(view => view.id === moduleView.id && view.visible);
      assert(activeIndex >= 0, '当前模块应保持同一原生视图并可见');
      if (overlayOpen) {
        const overlayIndex = views.findIndex(view => view.url === utilityUrl && view.visible);
        assert(overlayIndex > activeIndex, '工具浮层应覆盖在当前模块之上');
        assert.equal(views[overlayIndex].bounds.y, moduleView.bounds.y, '工具浮层须留出原生顶栏的点击空间');
      }
      await expect(input).toHaveValue('23\n');
      await expect(code).toHaveText(codeMarker);
    }
    const utility = await openUtility('search', '#global-search-toggle', '#global-search-dialog');
    const search = utility.locator('#global-search-input');
    await expect(search).toBeFocused();
    await expectSameModule(true);
    await hub.locator('#global-search-toggle').click();
    await expectUtility(null);
    await expect(hub.locator('#global-search-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expectSameModule(false);

    await openUtility('search', '#global-search-toggle', '#global-search-dialog');
    await utility.mouse.click(4, 4);
    await expectUtility(null);
    await expectSameModule(false);

    await openUtility('search', '#global-search-toggle', '#global-search-dialog');
    await search.fill('内测联动');
    await utility.keyboard.press('Escape');
    await expectUtility(null);
    await expectSameModule(false);

    await openUtility('search', '#global-search-toggle', '#global-search-dialog');
    await openUtility('help', '#global-help-toggle', '#global-help-dialog');
    const help = utility.locator('#global-help-dialog');
    await expect(help).toContainText('使用说明与快捷键');
    await expect(help).toContainText('C / C++ / Python');
    await expect(help).toContainText('窗口关闭前会等待学习记录保存');
    await expect(utility.locator('#global-search-dialog')).toBeHidden();
    await expectSameModule(true);
    await windowScreenshot('03-help-over-c-visualizer');
    await utility.locator('#global-help-close').click();
    await expectUtility(null);
    await expectSameModule(false);
    await input.click();
    await expect(input).toBeFocused();

    await openUtility('help', '#global-help-toggle', '#global-help-dialog');
    await utility.keyboard.press('Escape');
    await expectUtility(null);
    await expectSameModule(false);

    await openUtility('search', '#global-search-toggle', '#global-search-dialog');
    await search.fill('C 执行可视化');
    await expect(utility.locator('#utility-module-results button', { hasText: 'C 执行可视化' })).toBeVisible();
    await search.fill('内测联动');
    const results = utility.locator('#content-search-results button');
    await expect.poll(() => results.count()).toBeGreaterThanOrEqual(2);
    await expectSameModule(true);
    await windowScreenshot('04-search-over-c-visualizer');
    await results.filter({ hasText: noteTitle }).click();
    await expectUtility(null);
    await expect.poll(async () => (await workbenchState()).active).toBe('notes');
    const notes = await pageFor('notes');
    await expect(notes.locator('#note-title')).toHaveValue(noteTitle);
    assert.match(notes.url(), /\?note=/);
    noteRoute = new URL(notes.url()).hash.slice(1);

    await open(null);
    const overviewOffset = await hub.evaluate(() => {
      window.scrollTo({ top: 500, behavior: 'instant' });
      return window.scrollY;
    });
    assert(overviewOffset > 0, '总览须处于已滚动状态以验证帮助开关不移动总览');
    await openUtility('help', '#global-help-toggle', '#global-help-dialog');
    await utility.locator('#global-help-close').click();
    await expectUtility(null);
    assert.equal(await hub.evaluate(() => window.scrollY), overviewOffset);
    await hub.locator('#search').fill('内测联动');
    await hub.locator('#content-search-results button', { hasText: articleTitle }).click();
    const english = await pageFor('english');
    await expect(english.locator('#reader-title')).toHaveText(articleTitle);
    assert.match(english.url(), /\?article=/);
    articleRoute = new URL(english.url()).hash.slice(1);
    await open(null); await hub.locator('#search').fill('');
  });
  await check('数学：三维自动保存、命名快照和学习任务回跳', async () => {
    const math = await open('math', '/space');
    await math.getByRole('combobox', { name: '三维曲面', exact: true }).selectOption('saddle');
    await math.getByRole('textbox', { name: '实验名称', exact: true }).fill(snapshotTitle);
    await math.getByRole('textbox', { name: '个人说明', exact: true }).fill('y=0 向上弯，x=0 向下弯，原点不是极值。');
    await math.getByRole('button', { name: '保存当前三维实验', exact: true }).click();
    const list = math.getByRole('list', { name: '已保存实验快照', exact: true });
    await expect(list).toContainText(snapshotTitle);
    await screenshot(math, '05-space-experiment');
    await math.reload(); await math.waitForLoadState('domcontentloaded');
    await expect(math.getByRole('combobox', { name: '三维曲面', exact: true })).toHaveValue('saddle');
    await expect(list).toContainText(snapshotTitle);
    await list.getByRole('button', { name: '保存为随心记', exact: true }).click();
    await expect(math.getByRole('status').filter({ hasText: '已保存为随心记' })).toBeVisible();
    const planner = await pageFor('planner');
    const before = await planner.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks.length);
    await list.getByRole('button', { name: '加入学习计划', exact: true }).click();
    await expect(math.getByRole('status').filter({ hasText: '已加入学习计划' })).toBeVisible();
    await expect.poll(() => planner.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks.length)).toBe(before + 1);
    const tasks = await planner.evaluate(async () => JSON.parse(await DB.currentRaw()).tasks);
    const task = tasks.find(item => item.title === `三维实验：${snapshotTitle}`);
    assert(task, '快照联动必须创建指定标题的新任务');
    assert.equal(task.source.moduleId, 'math');
    assert.match(task.source.route, /^\/space\?snapshot=[A-Za-z0-9_-]{1,80}$/);
    snapshotRoute = task.source.route;
    await open('planner', '/inbox');
    await planner.getByRole('button', { name: `查看任务：${task.title}`, exact: true }).click();
    await expect(planner.locator('#task-source-label')).toHaveText(task.source.label);
    const today = await planner.evaluate(() => getTodayStr());
    await planner.locator('#detail-duedate').fill(today);
    await planner.locator('#btn-save-detail').click();
    await expect(planner.locator('#detail-overlay')).toBeHidden();
    await open(null);
    const todayLink = hub.locator('#learning-today-list button', { hasText: task.title });
    await expect(todayLink).toBeVisible();
    await todayLink.click();
    await expect.poll(() => new URL(math.url()).pathname + new URL(math.url()).search).toBe(snapshotRoute);
    await open('planner', '/today');
    await planner.getByRole('button', { name: `查看任务：${task.title}`, exact: true }).click();
    await planner.locator('#btn-task-source').click();
    await expect.poll(() => new URL(math.url()).pathname + new URL(math.url()).search).toBe(snapshotRoute);
    await expect(math.getByRole('combobox', { name: '三维曲面', exact: true })).toHaveValue('saddle');
    // 返回模块关闭纯查看的详情，正常退出不能依赖强退绕过草稿保护。
    await open('planner', '/inbox');
    await planner.locator('#btn-close-detail').click();
    await expect(planner.locator('#detail-overlay')).toBeHidden();
    await open('notes', '/');
    const notes = await pageFor('notes');
    await expect(notes.locator('#note-list')).toContainText(snapshotTitle);
  });
  await check('顶部反馈：原位填写、保留草稿、可选附加信息和显式导出', async () => {
    const cPage = await open('c-visualizer');
    const input = cPage.getByLabel('标准输入', { exact: true });
    await expect(input).toHaveValue('23\n');
    const utility = await openUtility('feedback', '#feedback-toggle', '#feedback-dialog');
    const category = utility.locator('#feedback-category');
    const summary = utility.locator('#feedback-summary');
    const actual = utility.locator('#feedback-actual');
    const goal = utility.locator('#feedback-goal');
    const steps = utility.locator('#feedback-steps');
    const includeContext = utility.locator('#feedback-include-context');
    const status = utility.locator('#feedback-status');
    const save = utility.locator('#feedback-save');
    const exportFile = utility.locator('#feedback-export');
    await expect(actual).toBeFocused();
    await expect(category).toHaveValue('problem');
    await expect(includeContext).not.toBeChecked();
    await expect(utility.locator('#feedback-context-source')).toContainText('C 执行可视化');
    await expect(utility.locator('#feedback-screenshot-remove')).toBeHidden();
    await exportFile.click();
    await expect(status).toHaveText('请填写反馈内容后再导出。');
    await expect(actual).toBeFocused();

    await category.selectOption('suggestion');
    await summary.fill('优化执行回放');
    await actual.fill('内测反馈：入口更清楚，仍需持续观察。');
    await utility.locator('#feedback-details > summary').click();
    await steps.fill('打开 C 执行可视化，选择示例并运行。');
    await goal.fill('想快速完成一次复习');
    await utility.locator('#feedback-close').click();
    await expectUtility(null);
    assert.equal((await workbenchState()).active, 'c-visualizer');
    await expect(input).toHaveValue('23\n');
    await openUtility('feedback', '#feedback-toggle', '#feedback-dialog');
    await expect(category).toHaveValue('suggestion');
    await expect(summary).toHaveValue('优化执行回放');
    await expect(actual).toHaveValue('内测反馈：入口更清楚，仍需持续观察。');
    await expect(goal).toHaveValue('想快速完成一次复习');
    await save.click();
    await expect(status).toHaveText('草稿已保存在本机。');
    const file = path.join(profile, 'exports', 'feedback.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    // 对话框结果作为单个序列化字符串传入，并在调用前确认模拟已经安装。
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    const selected = await application.evaluate(({ dialog }) => dialog.showSaveDialog());
    assert.equal(selected.filePath, file);
    await exportFile.click();
    await expect(status).toHaveText('反馈文件已导出。');
    const exported = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(exported.category, 'suggestion');
    assert.equal(exported.summary, '优化执行回放');
    assert.equal(exported.actual, '内测反馈：入口更清楚，仍需持续观察。');
    assert.equal(exported.steps, '打开 C 执行可视化，选择示例并运行。');
    assert.equal(exported.goal, '想快速完成一次复习');
    assert.equal(Object.hasOwn(exported, 'screenshot'), false); assert.equal(Object.hasOwn(exported, 'context'), false);

    await includeContext.check();
    await goal.fill('覆盖同名文件后的复习目标');
    await exportFile.click();
    await expect(status).toHaveText('反馈文件已导出。');
    const withContext = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(withContext.goal, '覆盖同名文件后的复习目标');
    assert.equal(withContext.context.moduleId, 'c-visualizer');
    assert.equal(withContext.context.module, 'C 执行可视化');
    assert.match(withContext.context.version, /\d/);
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(name => name.endsWith('.tmp')), []);
    const beforeCancel = fs.readFileSync(file, 'utf8');
    await application.evaluate(({ dialog }) => { dialog.showSaveDialog = async () => ({ canceled: true }); });
    await goal.fill('取消导出后保留的草稿');
    await exportFile.click();
    await expect(status).toContainText('已取消导出');
    await expect(goal).toHaveValue('取消导出后保留的草稿');
    assert.equal(fs.readFileSync(file, 'utf8'), beforeCancel);
    await save.click();
    await expect(status).toHaveText('草稿已保存在本机。');
    await utility.locator('#feedback-details > summary').click();
    await utility.locator('#feedback-dialog .learning-dialog-body').evaluate(body => { body.scrollTop = 0; });
    await windowScreenshot('06-feedback-over-c-visualizer');
    await utility.keyboard.press('Escape');
    await expectUtility(null);
    assert.equal((await workbenchState()).active, 'c-visualizer');
    await expect(input).toHaveValue('23\n');
  });
  await check('重启：学习档案、具体学习位置和反馈草稿仍在', async () => {
    await open('english', articleRoute);
    await open(null);
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.learningState())).lastLocation?.route).toBe(articleRoute);
    const before = await hub.evaluate(() => window.studyTools.learningState());
    await close(); await launch();
    const after = await hub.evaluate(() => window.studyTools.learningState());
    assert.deepEqual(after.profile, before.profile);
    assert.deepEqual(after.lastLocation, before.lastLocation);
    assert.deepEqual(after.feedback, before.feedback);
    const utility = await openUtility('feedback', '#feedback-toggle', '#feedback-dialog');
    await expect(utility.locator('#feedback-summary')).toHaveValue('优化执行回放');
    await expect(utility.locator('#feedback-goal')).toHaveValue('取消导出后保留的草稿');
    await utility.locator('#feedback-close').click();
    await expectUtility(null);
    await screenshot(hub, '07-after-restart');
    await hub.locator('#learning-last-location button').first().click();
    const english = await pageFor('english');
    await expect(english.locator('#reader-title')).toHaveText(articleTitle);
    assert.equal(new URL(english.url()).hash.slice(1), articleRoute);
    const notes = await open('notes', noteRoute);
    await expect(notes.locator('#note-title')).toHaveValue(noteTitle);
    await expect(notes.locator('#note-body')).toHaveValue('内测正文：观察链表删除与马鞍面。');
    const math = await open('math', snapshotRoute);
    await expect(math.getByRole('combobox', { name: '三维曲面', exact: true })).toHaveValue('saddle');
    await expect(math.getByRole('list', { name: '已保存实验快照', exact: true })).toContainText(snapshotTitle);
    assert.equal(errors.length, 0, JSON.stringify(errors));
  });
} catch (error) { failure = error; console.error(error.stack); }
finally {
  try { await close(); }
  catch (error) { failure ??= error; }
  try {
    evidence.finalCodeHash = sourceCodeHash(root, discoverTestFiles(inside('tests')));
    if (evidence.codeHash && evidence.finalCodeHash !== evidence.codeHash) failure ??= new Error('源码在验收期间变化，必须重新运行');
  } catch (error) { failure ??= error; }
  evidence.finishedAt = new Date().toISOString();
  fs.writeFileSync(path.join(reportDir, 'result.json'), JSON.stringify({
    runId, profile, evidence, results, errors, screenshotFailures, failure: failure?.stack ?? null,
  }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'process.log'), logs.join(''));
}
if (failure) process.exitCode = 1;
if (screenshotFailures.length) console.warn(`有 ${screenshotFailures.length} 张验收截图未采集，详见 result.json。`);
console.log(`验收记录：${reportDir}`);
