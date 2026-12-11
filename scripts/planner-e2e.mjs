import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (process.argv.includes('--packaged')) throw new Error('学习计划只验收源码版，本次不更新便携版。');
if (!buildsReady()) throw new Error('请先执行 npm run build:planner。');
const qa = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const { _electron } = qa('playwright');
const { expect } = qa('@playwright/test');
const taskContractOnly = process.argv.includes('--task-contract');
const reportDir = inside(taskContractOnly ? 'artifacts/planner-task-integration' : 'artifacts/planner-integration');
fs.mkdirSync(reportDir, { recursive: true });
const profile = path.join(reportDir, `profile-${Date.now()}`);
const results = [], pageErrors = [], consoleErrors = [], remoteRequests = [], logs = [];
const image = fs.readFileSync(inside('2026_8-3_TODOList/tests/fixtures/note-image.png')).toString('base64');
let application, hub, page;
let taskId, exported, checkedRoutineDate;
const title = '学习导数：观察切线斜率';
const routineTitle = '每天复习英语单词';

function portableInventory() {
  const hash = createHash('sha256'); let files = 0;
  const folder = inside('release');
  const walk = dir => {
    for (const item of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) walk(file);
      else if (item.isFile()) { const stat = fs.statSync(file, { bigint: true }); hash.update(`${path.relative(folder, file)}:${stat.size}:${stat.mtimeNs}\0`); files++; }
    }
  };
  if (fs.existsSync(folder)) walk(folder);
  return { files, metadataSha256: hash.digest('hex') };
}
const releaseBefore = taskContractOnly ? null : portableInventory();

async function check(name, run) {
  const started = Date.now();
  try { const detail = await run(); results.push({ name, ok: true, durationMs: Date.now() - started, detail }); console.log(`PASS ${name}`); }
  catch (error) { results.push({ name, ok: false, error: error.stack }); throw error; }
}
async function launch() {
  application = await _electron.launch({ executablePath: electron, args: [root, `--study-data=${path.relative(root, profile)}`],
    cwd: root, env: localEnv(), timeout: 45000 });
  application.process().stdout.on('data', chunk => logs.push(chunk.toString()));
  application.process().stderr.on('data', chunk => logs.push(chunk.toString()));
  application.context().on('page', candidate => {
    candidate.on('pageerror', error => pageErrors.push({ url: candidate.url(), message: error.message }));
    candidate.on('console', message => { if (message.type() === 'error') consoleErrors.push({ url: candidate.url(), message: message.text() }); });
    candidate.on('request', request => { if (candidate.url().startsWith('study://planner/') && /^https?:/.test(request.url())) remoteRequests.push(request.url()); });
  });
  hub = await waitForBoot(application, 45000);
}
async function open(route) {
  assert.equal((await hub.evaluate(route => window.studyTools.open('planner', route), route)).ok, true);
  page = application.context().pages().find(candidate => candidate.url().startsWith('study://planner/'));
  await page.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
  if (route) await expect.poll(() => page.evaluate(() => State.currentView)).toBe(route.slice(1));
}
async function attachImage(target, kind) {
  await page.locator(target).evaluate((element, { base64, kind }) => {
    const file = new File([Uint8Array.from(atob(base64), char => char.charCodeAt(0))], '学习截图.png', { type: 'image/png' });
    const transfer = new DataTransfer(); transfer.items.add(file);
    element.dispatchEvent(kind === 'paste'
      ? new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: transfer })
      : new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
  }, { base64: image, kind });
}
const data = () => page.evaluate(async () => JSON.parse(await DB.currentRaw()));

try {
  await launch();
  if (taskContractOnly) {
    let notes;
    const createFromHost = draft => notes.evaluate(draft => window.studyNotes.addReviewTask(draft), draft);
    await check('宿主冷创建任务经领域命令确认落盘并显示学习计划', async () => {
      assert.equal((await hub.evaluate(() => window.studyTools.open('notes'))).ok, true);
      notes = application.context().pages().find(candidate => candidate.url().startsWith('study://notes/'));
      await notes.waitForFunction(() => typeof window.studyNotes?.addReviewTask === 'function');
      const result = await createFromHost({ title: '领域命令冷启动复习', priority: 2, dueDate: '2099-11-20', tags: ['数学'] });
      assert.equal(result.ok, true); taskId = result.id;
      await open('/matrix');
      assert.equal((await data()).tasks.find(task => task.id === result.id).title, result.title);
      await expect(page.locator('.matrix-task-item', { hasText: result.title })).toBeVisible();
      assert.equal((await hub.evaluate(() => window.studyTools.getState())).active, 'planner');
    });
    await check('重载重新握手后并发创建无丢失且旧任务仍持久化', async () => {
      await page.reload();
      const created = await Promise.all(['甲', '乙'].map(suffix => createFromHost({ title: `领域命令重载${suffix}`, priority: 1, tags: ['复习'] })));
      assert(created.every(result => result.ok)); assert.equal(new Set(created.map(result => result.id)).size, 2);
      await page.reload(); await page.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
      const tasks = (await data()).tasks;
      assert.equal(tasks.length, 3); assert(tasks.some(task => task.id === taskId));
      for (const result of created) assert(tasks.some(task => task.id === result.id));
    });
    await check('领域回归无页面异常与控制台错误', async () => {
      assert.deepEqual(pageErrors, []); assert.deepEqual(consoleErrors, []); assert.deepEqual(remoteRequests, []);
    });
  } else {
  await check('一级学习计划入口、学习管理卡片与功能搜索', async () => {
    await expect(hub.locator('.module-card')).toHaveCount(modules.length);
    await expect(hub.locator('#tool-grid [data-id="planner"]')).toBeVisible();
    await hub.locator('#search').fill('计划');
    // 后续新增模块的简介也可能包含「计划」字样，只要求学习计划自身卡片可见且唯一。
    await expect(hub.locator('.module-card[data-id="planner"]:visible')).toHaveCount(1);
    await hub.locator('#search').press('Escape');
    await hub.screenshot({ path: path.join(reportDir, 'home.png'), fullPage: true });
    await hub.locator('#tabs [data-module="planner"]').click();
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).status.planner.phase).toBe('ready');
    await open();
    assert.equal(await page.evaluate(() => DB._loadFailed), false);
    assert.equal(await page.evaluate(() => DB._primary), true);
    await expect(page.locator('.workbench-note')).toBeVisible();
  });
  await check('普通任务一次Enter保存，更多选项显式确认后才创建', async () => {
    await page.locator('#quick-input').fill(title);
    await page.locator('#quick-input').press('Enter');
    await expect(page.locator('#quick-setup-overlay')).not.toBeVisible();
    await expect.poll(async () => (await data()).tasks.length).toBe(1);
    const task = (await data()).tasks[0]; taskId = task.id;
    assert.equal(task.quadrantAssigned, false);
    await expect(page.locator('#primary-save-status')).toContainText('主库已保存');
    await page.locator('#quick-input').fill('完整设置保留草稿');
    await page.locator('#btn-create-options').click();
    await expect(page.locator('#quick-setup-overlay')).toBeVisible();
    await expect(page.locator('#quick-setup-priority')).toBeVisible();
    await expect(page.locator('#quick-setup-matrix')).toBeVisible();
    assert.equal((await data()).tasks.length, 1);
    await page.locator('.qs-prio-btn[data-prio="1"]').click();
    await page.locator('.qs-matrix-btn[data-urgent="0"][data-important="1"]').click();
    await page.locator('#btn-cancel-quick-setup').click();
    await expect(page.locator('#quick-input')).toHaveValue('完整设置保留草稿');
    assert.equal((await data()).tasks.length, 1);
    await page.locator('#btn-create-options').click();
    await page.locator('#btn-confirm-quick-setup').click();
    await expect.poll(async () => (await data()).tasks.length).toBe(2);
    const configured = (await data()).tasks.find(task => task.id !== taskId);
    assert.equal(configured.priority, 1); assert.equal(configured.important, 1); assert.equal(configured.urgent, 0);
    assert.equal(configured.quadrantAssigned, true);
    await page.locator(`.task-item[data-id="${configured.id}"] [data-action="delete"]`).click();
    await expect.poll(async () => (await data()).tasks.length).toBe(1);
  });
  await check('任务备注粘贴与拖入图片、预览、保存与子任务', async () => {
    await page.getByRole('button', { name: `查看任务：${title}`, exact: true }).click();
    const note = '观察 y=x² 在不同位置的切线，并记录结论。';
    await page.locator('#detail-notes').fill(note);
    await expect(page.locator('#detail-notes')).toHaveValue(note);
    await expect(page.locator('#detail-title')).toHaveValue(title);
    await attachImage('#detail-notes', 'paste');
    await expect(page.locator('#task-note-images .note-image-item')).toHaveCount(1);
    await attachImage('#task-note-images', 'drop');
    await expect(page.locator('#task-note-images .note-image-item')).toHaveCount(2);
    await page.locator('#task-note-images [data-preview-image]').first().click();
    await expect(page.locator('#note-image-preview')).toBeVisible();
    await page.locator('#btn-close-note-image-preview').click();
    await page.locator('#btn-toggle-advanced').click();
    await page.locator('#btn-add-subtask').click();
    await page.locator('#subtask-input').fill('完成第一组参数实验');
    await page.locator('#subtask-input').press('Enter');
    await page.locator('#btn-save-detail').click();
    await expect(page.locator('#detail-overlay')).not.toBeVisible();
    const task = (await data()).tasks.find(task => task.id === taskId);
    assert.equal(task.title, title);
    assert.equal(task.notes, note);
    assert.equal(task.noteImages.length, 2); assert.equal(task.subtasks.length, 1);
  });
  await check('目标与截止日保留日期、备注和图片', async () => {
    await open('/deadlines');
    await page.locator('#quick-input').fill('完成微积分阶段复习');
    await page.locator('#quick-input').press('Enter');
    await expect(page.locator('#deadline-modal')).toBeVisible();
    await page.locator('#deadline-target-date').fill('2099-11-20');
    await page.locator('#deadline-notes-input').fill('复习极限、导数和积分，保留截图。');
    await attachImage('#deadline-note-images', 'drop');
    await expect(page.locator('#deadline-note-images .note-image-item')).toHaveCount(1);
    await page.locator('#btn-save-deadline').click();
    await expect.poll(async () => (await data()).deadlines.length).toBe(1);
    const deadline = (await data()).deadlines[0];
    assert.equal(deadline.title, '完成微积分阶段复习');
    assert.equal(deadline.notes, '复习极限、导数和积分，保留截图。');
    assert.equal(deadline.noteImages.length, 1);
  });
  await check('周期事项创建及全部已有视图可打开', async () => {
    await open('/reminders');
    await page.locator('#quick-input').fill(routineTitle);
    await page.locator('#quick-input').press('Enter');
    await expect(page.locator('#reminder-modal')).toBeVisible();
    await page.locator('#reminder-frequency').selectOption('daily');
    await page.locator('#btn-confirm-reminder').click();
    await expect.poll(async () => (await data()).reminders.length).toBe(1);
    for (const route of modules.find(item => item.id === 'planner').routes) await open(route);
    await open('/today');
    await page.screenshot({ path: path.join(reportDir, 'today.png'), fullPage: true });
  });
  await check('周期事项跨页面提醒，窄屏入口显示待办数，完成后立即清除', async () => {
    await open('/inbox');
    const prompt = page.locator('#home-prompts');
    const desktopNav = page.locator('#nav-reminders');
    const mobileNav = page.locator('#nav-mobile-reminders');
    const mobileBadge = page.locator('#badge-mobile-reminders');
    const pendingLabel = '周期事项，今天还有 1 项待打卡';
    await expect(prompt).toBeVisible();
    await expect(prompt).toContainText('还有 1 项周期事项未打卡');
    await expect(desktopNav).toHaveAccessibleName(pendingLabel);
    await expect(page.locator('#badge-reminders')).toHaveText('1');
    await page.locator('#btn-open-settings').click();
    await expect(page.locator('#settings-overlay')).toBeVisible();
    await expect(page.locator('#daily-checkin-overlay')).toBeHidden();
    await page.locator('#btn-close-settings').click();
    await expect(prompt).toBeVisible();

    const window = await application.browserWindow(hub);
    const original = await window.evaluate(win => ({ bounds: win.getBounds(), minimum: win.getMinimumSize() }));
    try {
      await window.evaluate(win => {
        win.setMinimumSize(600, 800);
        win.setContentSize(640, 800);
      });
      await expect(mobileNav).toBeVisible();
      await expect(mobileNav).toHaveAccessibleName(pendingLabel);
      await expect(mobileBadge).toBeVisible();
      await expect(mobileBadge).toHaveText('1');
      await mobileNav.click();
      await expect(page.locator('#reminders-view')).toBeVisible();
      await page.locator('.mobile-navigation [data-view="inbox"]').click();
      await expect(prompt).toBeVisible();
      await prompt.getByRole('button', { name: '立即打卡' }).click();
      await expect(page.locator('#reminders-view')).toBeVisible();
      checkedRoutineDate = await page.evaluate(() => getTodayStr());
      await page.getByRole('button', { name: `打卡：${routineTitle}`, exact: true }).click();
      await expect(page.locator('#reminders-today-status')).toContainText('完成 1');
      await expect(prompt).toBeHidden();
      await expect(mobileBadge).toBeHidden();
      await expect(mobileNav).toHaveAccessibleName('周期事项');
      await expect.poll(async () => (await data()).reminders[0].records[checkedRoutineDate]?.status).toBe('done');
    } finally {
      await window.evaluate((win, state) => {
        win.setBounds(state.bounds);
        win.setMinimumSize(...state.minimum);
      }, original);
    }
    await open('/today');
  });
  await check('跟随工作台主题与任务完成状态保存', async () => {
    const localTheme = (await data()).settings.theme;
    for (const theme of ['light', 'dark']) {
      await hub.evaluate(theme => window.studyTools.saveSettings({ theme }), theme);
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
    }
    assert.equal((await data()).settings.theme, localTheme);
    await page.getByRole('button', { name: `完成：${title}`, exact: true }).click();
    await expect.poll(async () => (await data()).tasks[0].status).toBe('completed');
    await open('/completed');
    await expect(page.getByRole('button', { name: `查看任务：${title}`, exact: true })).toBeVisible();
  });
  await check('工作台自动备份、手动备份与图片快照完整', async () => {
    const backupDir = path.join(profile, 'planner', 'backup');
    await expect.poll(() => {
      try { return JSON.parse(fs.readFileSync(path.join(backupDir, 'latest.json'))).tasks[0]?.noteImages?.length; } catch { return 0; }
    }, { timeout: 15000 }).toBe(2);
    await page.locator('#btn-open-settings').click();
    await page.locator('#btn-backup-now').click();
    await expect.poll(() => fs.readdirSync(backupDir).some(file => file.endsWith('-manual.json')), { timeout: 15000 }).toBe(true);
    const latest = JSON.parse(fs.readFileSync(path.join(backupDir, 'latest.json')));
    assert.equal(latest.deadlines[0].noteImages.length, 1);
    await expect(page.locator('#backup-location')).toContainText(backupDir);
  });
  await check('导出JSON写入工作台导出目录，导入先预览并允许取消', async () => {
    await page.locator('#btn-export').click();
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).lastExport).toBeTruthy();
    const filename = (await hub.evaluate(() => window.studyTools.getState())).lastExport;
    assert(filename.startsWith(path.join(profile, 'exports')));
    exported = JSON.parse(fs.readFileSync(filename));
    assert.equal(exported.tasks[0].noteImages.length, 2);
    const modified = structuredClone(exported); modified.tasks[0].title = '预览后确认的学习计划';
    const fixture = path.join(reportDir, 'import-fixture.json'); fs.writeFileSync(fixture, JSON.stringify(modified));
    let preview = '';
    page.once('dialog', async dialog => { preview = dialog.message(); await dialog.dismiss(); });
    await page.locator('#import-file-input').setInputFiles(fixture);
    await expect.poll(() => preview).toContain('导入预览');
    assert.equal((await data()).tasks[0].title, title);
    page.once('dialog', async dialog => { assert(dialog.message().includes('确认导入')); await dialog.accept(); });
    await page.locator('#import-file-input').setInputFiles(fixture);
    await expect.poll(async () => (await data()).tasks[0].title).toBe('预览后确认的学习计划');
    assert.equal((await data()).tasks[0].noteImages.length, 2);
  });
  await check('跨学科切换保留计划页，Alt+6与前进后退可用', async () => {
    await open('/deadlines');
    await page.evaluate(() => { window.__plannerSentinel = 'preserved'; });
    await hub.evaluate(() => window.studyTools.open('math'));
    await application.evaluate(({ webContents }) => {
      const wc = webContents.getAllWebContents().find(wc => wc.getURL().startsWith('study://math/'));
      wc.focus(); wc.sendInputEvent({ type: 'keyDown', keyCode: '6', modifiers: ['alt'] }); wc.sendInputEvent({ type: 'keyUp', keyCode: '6', modifiers: ['alt'] });
    });
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).active).toBe('planner');
    assert.equal(await page.evaluate(() => window.__plannerSentinel), 'preserved');
    await open('/inbox');
    await hub.evaluate(() => window.studyTools.navigate('back'));
    await expect.poll(() => page.evaluate(() => State.currentView)).toBe('deadlines');
    await hub.evaluate(() => window.studyTools.navigate('forward'));
    await expect.poll(() => page.evaluate(() => State.currentView)).toBe('inbox');
  });
  await check('未保存草稿在跨模块切换后保留，退出前有明确保护', async () => {
    await page.locator('#quick-input').fill('尚未确认的任务草稿');
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    await open();
    await expect(page.locator('#quick-input')).toHaveValue('尚未确认的任务草稿');
    const error = await page.evaluate(async () => { try { await window.__studyToolsFlush(); return ''; } catch (error) { return error.message; } });
    assert(error.includes('未提交'));
    assert.equal((await data()).tasks.length, 1);
    await page.locator('#quick-input').fill('');
    await page.evaluate(() => window.__studyToolsFlush());
  });
  await check('窄窗口与助手同时打开，学习计划没有横向溢出', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    await hub.evaluate(() => window.studyTools.assistant());
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).assistantOpen).toBe(true);
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: path.join(reportDir, 'narrow.png'), fullPage: true });
    await hub.evaluate(() => window.studyTools.assistant());
    await open('/deadlines');
  });
  await check('刷新恢复当前视图、任务、截止目标和备注图片', async () => {
    await page.reload();
    await page.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    await expect.poll(() => page.evaluate(() => State.currentView)).toBe('deadlines');
    assert.equal((await data()).tasks[0].noteImages.length, 2);
    assert.equal((await data()).deadlines[0].noteImages.length, 1);
  });
  await check('正常退出与冷启动恢复已保存数据和上次页面', async () => {
    await application.close(); application = null;
    await launch(); await open();
    await expect.poll(() => page.evaluate(() => State.currentView)).toBe('deadlines');
    const saved = await data();
    assert.equal(saved.tasks[0].title, '预览后确认的学习计划');
    assert.equal(saved.tasks[0].status, 'completed'); assert.equal(saved.tasks[0].noteImages.length, 2);
    assert.equal(saved.deadlines.length, 1); assert.equal(saved.reminders.length, 1);
    assert.equal(saved.reminders[0].records[checkedRoutineDate].status, 'done');
    await page.screenshot({ path: path.join(reportDir, 'deadlines.png'), fullPage: true });
  });
  await check('数字范围保留标题，显式明天仍可预览并保存日期', async () => {
    await open('/inbox');
    const input = page.locator('#quick-input');
    const rangeTitle = '算法3-5道';
    await input.fill(rangeTitle);
    await expect(page.locator('#input-preview')).toBeHidden();
    await input.press('Enter');
    await expect(page.locator('#quick-setup-overlay')).toBeHidden();
    await expect(page.getByRole('button', { name: `查看任务：${rangeTitle}`, exact: true })).toBeVisible();
    assert.equal((await data()).tasks.find(task => task.title === rangeTitle).dueDate, null);

    const dateTitle = '审阅算法练习';
    const tomorrow = await page.evaluate(() => getUpcomingDates(1)[0]);
    await input.fill(`明天 ${dateTitle}`);
    await expect(page.locator('#input-preview').getByRole('button', { name: /明天/ })).toBeVisible();
    await input.press('Enter');
    await expect.poll(async () => (await data()).tasks.find(task => task.title === dateTitle)?.dueDate).toBe(tomorrow);
    await expect(page.locator('#detail-overlay')).toBeVisible();
    await page.locator('#btn-close-detail').click();
  });
  await check('无页面异常、控制台错误和外部字体/本地服务请求', async () => {
    assert.deepEqual(pageErrors, []); assert.deepEqual(consoleErrors, []); assert.deepEqual(remoteRequests, []);
  });
  }
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  if (application) {
    if (process.exitCode) await application.evaluate(({ app }) => app.exit(0)).catch(() => {});
    else await application.close().catch(error => { logs.push(error.stack); process.exitCode = 1; });
  }
  const releaseAfter = taskContractOnly ? null : portableInventory();
  if (!taskContractOnly) {
    try { assert.deepEqual(releaseAfter, releaseBefore); results.push({ name: '便携版文件清单、大小与修改时间保持不变', ok: true, detail: releaseAfter }); }
    catch (error) { results.push({ name: '便携版保持不变', ok: false, error: error.message }); process.exitCode = 1; }
  }
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ date: new Date().toISOString(), sourceOnly: true, profile, results, pageErrors, consoleErrors, remoteRequests, releaseBefore, releaseAfter }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'electron.log'), logs.join(''));
  console.log(`${results.filter(result => result.ok).length}/${results.length} checks passed`);
}
