import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {root, modules, inside, localEnv} from './lib.mjs';
import {waitForBoot} from './wait-for-boot.mjs';

const require = createRequire(inside(modules[0].directory, 'package.json'));
const {_electron} = require('playwright');
const {expect} = require('@playwright/test');
const report = inside('artifacts/portable-full-update/module-acceptance');
fs.mkdirSync(report, {recursive: true});
const profileArgument = `artifacts/portable-module-validation/profile-${Date.now()}`;
const profile = inside('release/StudyTools-win-x64', profileArgument);
const results = [], errors = [];
let application, hub;
async function check(name, action) {
  try { const detail = await action(); results.push({name, ok: true, detail}); console.log(`PASS ${name}`); }
  catch (error) { results.push({name, ok: false, error: error.stack}); throw error; }
}
async function open(id) {
  assert.equal((await hub.evaluate(id => window.studyTools.open(id), id)).ok, true);
  await expect.poll(() => application.context().pages().some(page => page.url().startsWith(`study://${id}/`))).toBe(true);
  const page = application.context().pages().find(page => page.url().startsWith(`study://${id}/`));
  await page.waitForLoadState('domcontentloaded'); return page;
}
try {
  application = await _electron.launch({executablePath: inside('release/StudyTools-win-x64/StudyTools.exe'), args: [`--study-data=${profileArgument}`], cwd: root, env: localEnv(), timeout: 45000});
  application.context().on('page', page => page.on('pageerror', error => errors.push({url: page.url(), message: error.message})));
  hub = await waitForBoot(application, 45000);
  await check('实际便携版首页完整列出全部九个模块', async () => {
    assert.equal(await application.evaluate(({app}) => app.isPackaged), true);
    await expect(hub.locator('.module-card')).toHaveCount(modules.length);
    for (const {id} of modules) await expect(hub.locator(`.module-card[data-id="${id}"]`)).toBeVisible();
    await hub.screenshot({path: path.join(report, 'all-nine-modules.png'), fullPage: true});
    return {modules: modules.length, dataDir: (await hub.evaluate(() => window.studyTools.getState())).dataDir};
  });
  const politics = await open('politics');
  await check('政治章节、考点、闭卷回答和自评可用并真实保存', async () => {
    await politics.locator('.po-tabs button', {hasText: '系统学习'}).click();
    await politics.locator('.po-card', {hasText: '第二章 新民主主义革命理论'}).getByRole('button', {name: '进入章节'}).click();
    await expect(politics.locator('.po-grid .po-card')).toHaveCount(13);
    await politics.locator('.po-card.clickable', {hasText: '近代中国的国情'}).first().click();
    await expect(politics.locator('#view h1')).toContainText('近代中国的国情');
    const recall = politics.locator('.po-recall-card').first();
    await recall.locator('textarea').fill('便携版验收：帝国主义和中华民族的矛盾、封建主义和人民大众的矛盾。');
    await recall.getByRole('button', {name: '提交回答'}).click();
    await recall.getByRole('button', {name: '基本答到'}).click();
    await expect(recall.locator('.po-state-ok').first()).toBeVisible();
    const stored = JSON.parse(fs.readFileSync(path.join(profile, 'politics/politics.json')));
    assert(stored.recallAnswers.some(answer => answer.selfGrade === 'good'));
    await politics.screenshot({path: path.join(report, 'politics-recall.png')});
  });
  const math = await open('math');
  await check('高数二维绘图和章节极限实验可交互', async () => {
    await expect(math.locator('.graph-board svg')).toBeVisible();
    await expect(math.getByRole('navigation', {name: '高数章节'})).toBeVisible();
    await math.getByRole('button', {name: /接近 0，为什么会接近 1/}).click();
    await expect(math.locator('#lesson-guide')).toBeVisible();
    await math.getByLabel('极限接近程度', {exact: true}).fill('4');
    await expect(math.getByLabel('极限数值候选', {exact: true})).toHaveText('1');
    await math.screenshot({path: path.join(report, 'math-limit.png')});
  });
  await check('高数三维 WebGL 曲面和空间点参数可用', async () => {
    await math.getByRole('link', {name: '三维空间', exact: true}).click();
    await expect(math.getByText('三维视图已就绪', {exact: true})).toBeVisible({timeout: 20000});
    await math.getByLabel('三维曲面', {exact: true}).selectOption('saddle');
    await math.getByLabel('曲面参数', {exact: true}).fill('1.4');
    await math.getByLabel('空间点 z', {exact: true}).fill('4');
    await expect(math.getByLabel('曲面方程', {exact: true})).toHaveText('z = (x² − y²) / 1.4');
    await expect(math.getByLabel('空间点坐标', {exact: true})).toContainText(', 4)');
    await math.screenshot({path: path.join(report, 'math-3d.png')});
  });
  const notes = await open('notes');
  await check('随心记可新建、自动保存并在刷新后恢复', async () => {
    await notes.locator('#btn-new').click();
    await notes.locator('#note-title').fill('便携版全量更新验收');
    await notes.locator('#note-body').fill('政治、数学、英语和学习记录均在独立测试目录验证。');
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, {timeout: 8000});
    await notes.reload();
    await expect(notes.locator('.note-item .item-title')).toContainText('便携版全量更新验收');
    await notes.screenshot({path: path.join(report, 'notes-restored.png')});
  });
  const english = await open('english');
  await check('英语示例、词典和新文章保存可用', async () => {
    await english.locator('.article-item', {hasText: '示例文章'}).click();
    await english.locator('.fe-word[data-word="kindergarten"]').first().click();
    await expect(english.locator('#word-card')).toContainText('幼儿园');
    await english.locator('#btn-new-article').click();
    await english.locator('#article-title').fill('Portable acceptance');
    await english.locator('#article-text').fill('The ocean shapes our weather and climate.\n\nStudents read and save their learning notes.');
    await english.locator('#article-confirm').click();
    await expect(english.locator('#reader-title')).toHaveText('Portable acceptance');
    await english.reload();
    await expect(english.locator('.article-item', {hasText: 'Portable acceptance'})).toBeVisible();
    await english.screenshot({path: path.join(report, 'english-restored.png')});
  });
  await check('验收过程无未捕获页面异常', async () => assert.deepEqual(errors, []));
} catch (error) { console.error(error); process.exitCode = 1; }
finally {
  if (application) await application.close();
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({date: new Date().toISOString(), profile, results, errors}, null, 2));
}
