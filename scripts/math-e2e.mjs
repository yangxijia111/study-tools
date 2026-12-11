import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { root, benchDir, inside, buildsReady, modules } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 本专项只启动源码桌面；实际运行须等待主控确认本轮构建完成。
const cliArgs = process.argv.slice(2);
if (cliArgs.includes('--packaged')) throw new Error('数学专项仅验收源码版。便携版留待大版本更新。');
for (const arg of cliArgs) {
  if (arg !== '--preflight' && !arg.startsWith('--run-id=')) throw new Error(`未知验收参数：${arg}`);
}
const runIds = cliArgs.filter(arg => arg.startsWith('--run-id='));
if (runIds.length > 1) throw new Error('--run-id 只能提供一次。');
const runId = runIds[0]?.slice('--run-id='.length) ?? new Date().toISOString().replace(/\D/g, '');
if (!/^\d{17}$/.test(runId)) throw new Error('--run-id 必须是全新 17 位时间戳。');
const evidenceDir = inside('artifacts', 'math-optimization', `resume-a4-${runId}`);
const reportDir = inside(evidenceDir, 'desktop');
const profile = inside(reportDir, 'profile');
const tempDir = inside(reportDir, 'tmp');
const launchArgs = [root, `--study-data=artifacts/math-optimization/resume-a4-${runId}/desktop/profile`];
const expectedCheckCount = 28;
const isolatedEnv = { ...process.env, TEMP: tempDir, TMP: tempDir, TMPDIR: tempDir,
  npm_config_cache: inside(reportDir, 'cache', 'npm'), npm_config_devdir: inside(reportDir, 'cache', 'node-gyp'),
  ELECTRON_CACHE: inside(reportDir, 'cache', 'electron'), ELECTRON_BUILDER_CACHE: inside(reportDir, 'cache', 'electron-builder'),
  PLAYWRIGHT_BROWSERS_PATH: inside(reportDir, 'cache', 'playwright'), PYTHONDONTWRITEBYTECODE: '1' };
delete isolatedEnv.ELECTRON_RUN_AS_NODE;
// 预检在创建目录、加载桌面依赖及启动 Electron 前退出；产物存在不等于本轮构建完成。
if (cliArgs.includes('--preflight')) {
  console.log(JSON.stringify({ runId, evidenceDir, reportDir, profile, tempDir, launchArgs, expectedCheckCount,
    buildsPresent: buildsReady(), buildFreshnessVerified: false, desktopStarted: false }, null, 2));
  process.exit(0);
}
if (!buildsReady()) throw new Error('请先由主控完成并确认本轮数学构建。');
if (fs.existsSync(reportDir)) throw new Error(`必须使用全新证据目录，禁止覆盖或复用：${reportDir}`);
fs.mkdirSync(path.dirname(reportDir), { recursive: true });
fs.mkdirSync(reportDir);
fs.mkdirSync(profile);
fs.mkdirSync(tempDir);
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = tempDir;
const require = createRequire(path.join(benchDir, 'package.json'));
const qaRequire = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const { _electron } = qaRequire('playwright');
const { expect } = qaRequire('@playwright/test');
const results = [];
const pageErrors = [];
const consoleErrors = [];
const logs = [];
const launches = [];
let application;
let hub;

function releaseFingerprint() {
  const hash = createHash('sha256');
  let files = 0;
  const release = inside('release');
  const walk = (folder) => {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const file = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(file);
      else if (entry.isFile()) {
        hash.update(path.relative(release, file).replaceAll('\\', '/'));
        hash.update('\0');
        const stat = fs.statSync(file, { bigint: true });
        hash.update(`${stat.size}:${stat.mtimeNs}`);
        files++;
      }
    }
  };
  if (fs.existsSync(release)) walk(release);
  return { files, sha256: hash.digest('hex') };
}
function mathFingerprint() {
  const mathModule = modules.find(item => item.id === 'math');
  assert(mathModule, '缺少数学模块配置');
  const files = [];
  const collect = file => {
    const stat = fs.lstatSync(file);
    assert(!stat.isSymbolicLink(), `验收输入不得经过链接：${file}`);
    if (stat.isDirectory()) {
      for (const name of fs.readdirSync(file).sort()) collect(path.join(file, name));
    } else if (stat.isFile()) {
      files.push({ path: path.relative(root, file).replaceAll('\\', '/'),
        sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') });
    }
  };
  for (const file of ['scripts/math-e2e.mjs', 'scripts/lib.mjs', 'desktop/main.cjs', 'modules.json',
    'scripts/wait-for-boot.mjs', `${mathModule.directory}/package.json`,
    `${mathModule.directory}/src`, `${mathModule.directory}/tests`, `${mathModule.directory}/out-suite`]) collect(inside(file));
  return files;
}
console.log('Checking frozen portable file inventory…');
const releaseBefore = releaseFingerprint();
const mathBefore = mathFingerprint();
console.log(`Portable inventory recorded: ${releaseBefore.files} files. Launching source workbench…`);

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.stack });
    throw error;
  }
}

async function launch() {
  application = await _electron.launch({ executablePath: require('electron'),
    args: launchArgs, cwd: root, env: isolatedEnv, timeout: 45000 });
  const child = application.process();
  const record = { pid: child.pid, startedAt: new Date().toISOString(), closed: false, exitCode: null, signal: null };
  launches.push(record);
  child.once('exit', (code, signal) => {
    record.exitCode = code;
    record.signal = signal;
    record.exitedAt = new Date().toISOString();
  });
  child.stdout?.on('data', chunk => logs.push(chunk.toString()));
  child.stderr?.on('data', chunk => logs.push(chunk.toString()));
  const observePage = page => {
    page.on('pageerror', error => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push({ url: page.url(), message: message.text() });
    });
  };
  application.context().on('page', observePage);
  for (const page of application.context().pages()) observePage(page);
  record.runtimePaths = await application.evaluate(({ app }) => ({ appData: app.getPath('appData'),
    userData: app.getPath('userData'), sessionData: app.getPath('sessionData'), temp: app.getPath('temp'),
    downloads: app.getPath('downloads'), crashDumps: app.getPath('crashDumps') }));
  assert.deepEqual(Object.fromEntries(Object.entries(record.runtimePaths).map(([key, value]) => [key, path.resolve(value)])), {
    appData: profile, userData: path.join(profile, 'browser'), sessionData: path.join(profile, 'browser'),
    temp: path.join(profile, 'tmp'), downloads: path.join(profile, 'exports'), crashDumps: path.join(profile, 'crashes'),
  }, 'Electron 数据、缓存、临时和导出目录必须全部使用本轮隔离 profile');
  hub = await waitForBoot(application, 45000);
  await expect(hub.locator('.module-card')).toHaveCount(modules.length);
}

async function closeApplication(reason) {
  if (!application) return;
  const closing = application;
  const child = closing.process();
  const record = launches.find(item => item.pid === child.pid && !item.closed);
  await closing.close();
  await expect.poll(() => child.exitCode !== null || child.signalCode !== null,
    { message: '仅等待本测试启动的 Electron 进程退出' }).toBe(true);
  assert.equal(child.exitCode, 0, '隔离 Electron 必须正常退出');
  assert.equal(child.signalCode, null, '隔离 Electron 不应被信号终止');
  if (record) Object.assign(record, { closed: true, closeReason: reason, exitCode: child.exitCode,
    signal: child.signalCode, exitedAt: record.exitedAt ?? new Date().toISOString() });
  application = null;
}

function inspectOwnProcesses() {
  const command = '$ErrorActionPreference = "Stop"; [Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); Get-CimInstance Win32_Process | Where-Object { $_.Name -match "^(electron|study-tools|学习工作台)(\\.exe)?$" } | Select-Object ProcessId,ParentProcessId,Name,CommandLine | ConvertTo-Json -Compress';
  const query = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command],
    { encoding: 'utf8', timeout: 20000, windowsHide: true, env: isolatedEnv });
  if (query.error) throw query.error;
  assert.equal(query.status, 0, `隔离进程查询失败：${query.stderr}`);
  assert.equal(query.signal, null, '隔离进程查询不应被信号终止');
  const decoded = query.stdout.trim() ? JSON.parse(query.stdout.replace(/^\uFEFF/, '')) : [];
  const processes = Array.isArray(decoded) ? decoded : [decoded];
  const needle = profile.toLowerCase().replaceAll('\\', '/');
  const residual = processes.filter(item => launches.some(record => record.pid === item.ProcessId)
    || String(item.CommandLine ?? '').toLowerCase().replaceAll('\\', '/').includes(needle));
  const record = { checkedAt: new Date().toISOString(), queryExitCode: query.status,
    launchedPids: launches.map(item => item.pid), profile, residual };
  fs.writeFileSync(path.join(reportDir, 'process-check.json'), JSON.stringify(record, null, 2));
  assert.deepEqual(residual, [], '本测试启动的 Electron 主进程或隔离 profile 子进程仍有残留');
  return record;
}

async function mathPage() {
  await expect.poll(() => application.context().pages().some(page => page.url().startsWith('study://math/'))).toBe(true);
  return application.context().pages().find(page => page.url().startsWith('study://math/'));
}

async function open(route) {
  const result = await hub.evaluate(route => window.studyTools.open('math', route), route);
  assert.equal(result.ok, true);
  return mathPage();
}

async function setLatex(page, latex) {
  await page.locator('math-field').first().evaluate((field, value) => {
    field.value = value;
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }, latex);
}
const snapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem('mathviz.snapshot.v1')));
const learningSnapshot = page => page.evaluate(() => JSON.parse(localStorage.getItem('mathviz.learning.v1')));
const learningLessons = {
  first: { id: 'limit-sinc', title: '接近 0，为什么会接近 1？',
    reference: '不是。极限看的是去心邻域里的趋势。这里的理论极限是 1，表格提供数值观察，不能代替证明。' },
  second: { id: 'continuity-hole', title: '极限存在，函数就连续吗？',
    reference: '不能，约分等式只在 x≠1 时成立。只有另行补定义 f(1)=2，才能得到在 1 连续的新函数。' },
};
const ratingNames = { again: '需再练', uncertain: '不确定', understood: '已理解' };
const expectedLessonIds = ['function-parameters', 'parametric-circle', 'limit-sinc', 'continuity-hole',
  'derivative-secant', 'derivative-extrema', 'derivative-concavity', 'integral-riemann', 'integral-accumulation',
  'integral-signed-area', 'multivariable-slice', 'taylor-sin', 'taylor-exp', 'series-partial-sum',
  'limit-jump', 'limit-unbounded', 'limit-domain-boundary'];

async function selectLesson(page, lesson) {
  await page.getByRole('button', { name: '按章节学习', exact: true }).click();
  const catalog = page.locator('#course-catalog');
  if (!await catalog.isVisible()) await page.getByRole('button', { name: /更换知识点/ }).click();
  await expect(catalog).toBeVisible();
  await page.getByRole('searchbox', { name: '搜索高数知识点', exact: true }).fill(lesson.title);
  await catalog.locator('button.lesson-card').filter({ hasText: lesson.title }).click();
  const guide = page.getByTestId('lesson-guide');
  await expect(guide).toHaveAttribute('data-lesson-id', lesson.id);
  await expect(guide.getByRole('heading', { name: lesson.title, exact: true })).toBeVisible();
  return guide;
}

async function expectRating(guide, rating) {
  for (const [key, name] of Object.entries(ratingNames)) {
    const button = guide.getByTestId(`rating-${key}`);
    await expect(button).toHaveAccessibleName(name);
    await expect(button).toHaveAttribute('aria-pressed', String(key === rating));
  }
}

async function expectHiddenReference(guide, lesson) {
  await expect(guide.getByTestId('lesson-reference')).toHaveCount(0);
  await expect(guide.getByText(lesson.reference, { exact: true })).toHaveCount(0);
}

async function expectProgress(page, lesson, expected) {
  await expect.poll(async () => (await learningSnapshot(page))?.lessons?.[lesson.id]).toEqual(expected);
}

const firstDraft = '函数在目标点无值时，要继续分别观察左右两侧的趋近趋势。';
const firstAnswer = '即使原式在 0 处无值，去心邻域两侧仍可趋近 1；有限样本不等于证明。';
const revisedFirstAnswer = '应比较去心邻域的左右趋势；这里两侧趋近 1，目标点未定义不妨碍极限存在，数值样本不能代替证明。';
const secondDraft = '先检查 x=1 是否属于原函数的定义域，再比较函数值与极限。';
const secondAnswer = '约分只对 x≠1 等价，原式在 x=1 没有定义，不能据此直接断言原函数连续。';
const firstExpected = { draft: revisedFirstAnswer, submittedAnswer: revisedFirstAnswer, rating: 'understood' };
const secondExpected = { draft: secondAnswer, submittedAnswer: secondAnswer, rating: 'uncertain' };

try {
  await launch();
  await check('学科分组、搜索与数学快捷入口', async () => {
    await expect(hub.locator('[data-subject-heading]')).toHaveText(['编程', '数学', '英语', '政治', '小游戏']);
    await hub.locator('#search').fill('数学');
    await expect(hub.locator('.module-card:visible')).toHaveCount(1);
    await expect(hub.locator('[data-subject-heading]:visible')).toHaveText(['数学']);
    await expect(hub.locator('.module-card[data-id="math"]')).toContainText('三维空间');
    await hub.locator('#search').press('Escape');
    await expect(hub.locator('.module-card:visible')).toHaveCount(modules.length);
    await hub.screenshot({ path: path.join(reportDir, 'home.png'), fullPage: true });
  });
  let math;
  await check('从首页进入二维完整应用与章节学习', async () => {
    await hub.locator('[data-id="math"] .enter-module').click();
    math = await mathPage();
    await expect(math.locator('.graph-board svg')).toBeVisible();
    await expect(math.locator('math-field').first()).toBeVisible();
    await expect(math.getByRole('navigation', { name: '高数章节' })).toBeVisible();
    await expect(math.getByRole('button', { name: /接近 0，为什么会接近 1/ })).toBeVisible();
    assert.equal(math.url(), 'study://math/lab');
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).backendError, null);
    await expect(math.getByTestId('learning-progress-summary')).toContainText('已自评 0 / 17 课');
    const chapters = math.getByRole('navigation', { name: '高数章节' }).getByRole('button');
    await expect(chapters).toHaveCount(7);
    const catalogIds = [];
    for (let index = 0; index < await chapters.count(); index++) {
      await chapters.nth(index).click();
      await expect(chapters.nth(index)).toHaveAttribute('aria-pressed', 'true');
      catalogIds.push(...await math.locator('#course-catalog button.lesson-card').evaluateAll(cards =>
        cards.map(card => card.getAttribute('data-lesson-id'))));
    }
    assert.equal(catalogIds.length, 17, '目录必须包含原14课及新增3课，不能重复计数');
    assert.deepEqual(catalogIds.sort(), [...expectedLessonIds].sort(), '旧14课ID及3个新增极限课ID必须完整保留');
    await chapters.first().click();
    await expect(chapters.first()).toHaveAttribute('aria-pressed', 'true');
    await math.screenshot({ path: path.join(reportDir, 'learning-17-course-catalog.png'), fullPage: true });
    return { lessonCount: catalogIds.length, lessonIds: catalogIds };
  });
  await check('章节演示实际配置公式、极限实验与观察引导', async () => {
    await math.getByRole('button', { name: /接近 0，为什么会接近 1/ }).click();
    await expect(math.locator('#lesson-guide')).toBeVisible();
    await expect(math.getByLabel('极限目标 c', { exact: true })).toHaveValue('0');
    await math.getByLabel('极限接近程度', { exact: true }).fill('4');
    await expect(math.getByLabel('极限数值候选', { exact: true })).toHaveText('1');
    await math.getByRole('button', { name: '函数绘图', exact: true }).click();
  });
  await check('函数真实绘图、参数更新与非法公式保留合法图像', async () => {
    await setLatex(math, 'a x^2');
    const curve = math.locator('[data-expression-id]').first();
    await expect(curve).toBeVisible();
    const before = await curve.getAttribute('d');
    await math.getByRole('slider', { name: '参数 a', exact: true }).fill('2');
    await expect.poll(() => curve.getAttribute('d')).not.toBe(before);
    await expect.poll(async () => (await snapshot(math))?.parameters.a?.value).toBe(2);
    const valid = (await snapshot(math)).expressions[0].lastValidLatex;
    await setLatex(math, 'x+');
    await expect(math.getByText(/已保留上次合法结果/)).toBeVisible();
    // The guided-learning panel can resize the board while this edit is made.
    // Verify retained mathematical state and a rendered finite curve, independent of SVG pixel coordinates.
    await expect(curve).toBeVisible();
    assert(!/NaN|Infinity/.test(await curve.getAttribute('d')));
    assert.equal((await snapshot(math)).expressions[0].lastValidLatex, valid);
    await setLatex(math, 'a x^2');
    await expect.poll(async () => (await snapshot(math))?.expressions[0]?.lastValidLatex).toBe('a x^2');
    await expect(math.getByRole('slider', { name: '参数 a', exact: true })).toHaveValue('2');
  });
  await check('导数实验与数值控制可用', async () => {
    await math.getByRole('button', { name: '导数', exact: true }).click();
    await math.getByLabel('观察点 x0', { exact: true }).fill('2');
    await expect(math.getByLabel('切线斜率', { exact: true })).toHaveText('8');
    await math.screenshot({ path: path.join(reportDir, 'math-2d.png'), fullPage: true });
  });
  await check('切换编程后返回：保持同一页面、公式与实验状态', async () => {
    await math.evaluate(() => { window.__mathQaSentinel = 'preserved'; });
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    await open();
    assert.equal(await math.evaluate(() => window.__mathQaSentinel), 'preserved');
    await expect(math.getByLabel('观察点 x0', { exact: true })).toHaveValue('2');
    await expect(math.getByLabel('切线斜率', { exact: true })).toHaveText('8');
  });
  await check('数学内部二维到三维导航、WebGL与曲面参数', async () => {
    await math.getByRole('link', { name: '三维空间', exact: true }).click();
    await expect(math).toHaveURL('study://math/space');
    await expect(math.getByText('三维视图已就绪', { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(math.locator('canvas')).toBeVisible();
    await math.getByLabel('三维曲面', { exact: true }).selectOption('saddle');
    await math.getByLabel('曲面参数', { exact: true }).fill('1.4');
    await math.getByLabel('空间点 z', { exact: true }).fill('4');
    await expect(math.getByLabel('曲面方程', { exact: true })).toHaveText('z = (x² − y²) / 1.4');
    await expect(math.getByLabel('空间点坐标', { exact: true })).toContainText(', 4)');
    await math.screenshot({ path: path.join(reportDir, 'math-3d.png'), fullPage: true });
  });
  await check('三维页面跨模块切换保持设置，Alt+5返回数学', async () => {
    await hub.evaluate(() => window.studyTools.open('c-visualizer'));
    // Exercise Electron's native before-input-event; CDP keyboard events bypass it.
    await application.evaluate(({ webContents }) => {
      const wc = webContents.getAllWebContents().find(wc => wc.getURL().startsWith('study://c-visualizer/'));
      wc.focus();
      wc.sendInputEvent({ type: 'keyDown', keyCode: '5', modifiers: ['alt'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: '5', modifiers: ['alt'] });
    });
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).active).toBe('math');
    await expect(math.getByLabel('三维曲面', { exact: true })).toHaveValue('saddle');
    await expect(math.getByLabel('曲面参数', { exact: true })).toHaveValue('1.4');
  });
  await check('三维带参数直达、二维返回与后退前进', async () => {
    await open('/space?shape=paraboloid');
    await expect(math.getByLabel('三维曲面', { exact: true })).toHaveValue('paraboloid');
    await math.getByRole('link', { name: '二维实验室', exact: true }).click();
    await expect(math.locator('.graph-board svg')).toBeVisible();
    await hub.evaluate(() => window.studyTools.navigate('back'));
    await expect(math).toHaveURL('study://math/space?shape=paraboloid');
    await hub.evaluate(() => window.studyTools.navigate('forward'));
    await expect(math).toHaveURL('study://math/lab');
    await expect.poll(async () => (await snapshot(math))?.parameters.a?.value).toBe(2);
    await expect(math.locator('[data-expression-id]')).toHaveCount(1);
  });
  await check('刷新恢复二维公式、参数与图像', async () => {
    await hub.evaluate(() => window.studyTools.navigate('reload'));
    await expect(math.locator('math-field').first()).toBeVisible();
    await expect(math.getByRole('slider', { name: '参数 a', exact: true })).toHaveValue('2');
    await expect(math.locator('[data-expression-id]')).toHaveCount(1);
  });
  await check('窄窗口与全局助手可同时使用', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    await hub.evaluate(() => window.studyTools.assistant());
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).assistantOpen).toBe(true);
    await expect(math.locator('math-field').first()).toBeVisible();
    await expect.poll(() => math.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await math.screenshot({ path: path.join(reportDir, 'math-narrow.png'), fullPage: true });
    await hub.evaluate(() => window.studyTools.assistant());
  });
  await check('所有原编程模块仍能载入', async () => {
    for (const id of ['algorithms', 'c-visualizer', 'codebench', 'structures']) {
      const result = await hub.evaluate(id => window.studyTools.open(id), id);
      assert.equal(result.ok, true, id);
    }
  });
  await check('退出、冷启动后恢复数学公式与参数', async () => {
    await closeApplication('原二维保存链路冷启动');
    await launch();
    math = await open();
    await expect(math.getByRole('slider', { name: '参数 a', exact: true })).toHaveValue('2');
    await expect.poll(async () => (await snapshot(math))?.expressions[0]?.lastValidLatex).toBe('a x^2');
    await expect(math.locator('[data-expression-id]')).toHaveCount(1);
  });
  await check('课程自测提交前不挂载参考，空白不可提交且草稿真实保存', async () => {
    const lesson = learningLessons.first;
    const guide = await selectLesson(math, lesson);
    const answer = guide.getByRole('textbox', { name: '本课回答', exact: true });
    await expect(answer).toHaveValue('');
    await expectHiddenReference(guide, lesson);
    const submit = guide.getByTestId('submit-answer');
    await expect(submit).toHaveAccessibleName('提交回答');
    await expect(submit).toBeDisabled();
    await answer.fill(' \n ');
    await expect(submit).toBeDisabled();
    await expectHiddenReference(guide, lesson);
    await expectProgress(math, lesson, { draft: ' \n ', submittedAnswer: null, rating: null });
    await answer.fill(firstDraft);
    await expect(submit).toBeEnabled();
    await expectHiddenReference(guide, lesson);
    await expectProgress(math, lesson, { draft: firstDraft, submittedAnswer: null, rating: null });
    await math.screenshot({ path: path.join(reportDir, 'learning-before-submit.png'), fullPage: true });
  });
  await check('未提交草稿刷新恢复，恢复课程不重建或覆盖已有表达式', async () => {
    const before = await snapshot(math);
    const stored = await learningSnapshot(math);
    await hub.evaluate(() => window.studyTools.navigate('reload'));
    const guide = math.getByTestId('lesson-guide');
    await expect(guide).toHaveAttribute('data-lesson-id', learningLessons.first.id);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(firstDraft);
    await expectHiddenReference(guide, learningLessons.first);
    await expect.poll(() => learningSnapshot(math)).toEqual(stored);
    await expect.poll(async () => (await snapshot(math))?.expressions).toEqual(before.expressions);
  });
  await check('非空提交才解锁本课参考，三档自评均真实落盘且重复提交不抹自评', async () => {
    const guide = math.getByTestId('lesson-guide');
    await guide.getByLabel('本课回答', { exact: true }).fill(firstAnswer);
    await guide.getByTestId('submit-answer').click();
    await expect(guide.getByTestId('lesson-reference')).toBeVisible();
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.first.reference);
    for (const rating of Object.keys(ratingNames)) {
      await guide.getByTestId(`rating-${rating}`).click();
      await expectRating(guide, rating);
      await expectProgress(math, learningLessons.first, { draft: firstAnswer, submittedAnswer: firstAnswer, rating });
    }
    await expect(guide.getByTestId('submit-answer')).toBeDisabled();
    await guide.locator('form').evaluate(form => form.requestSubmit());
    await expectRating(guide, 'understood');
    await expectProgress(math, learningLessons.first, { draft: firstAnswer, submittedAnswer: firstAnswer, rating: 'understood' });
    await math.screenshot({ path: path.join(reportDir, 'learning-submitted-rated.png'), fullPage: true });
  });
  await check('修改已提交回答立即重新锁住参考并清除旧自评，重新提交后才可再评', async () => {
    const guide = math.getByTestId('lesson-guide');
    await guide.getByLabel('本课回答', { exact: true }).fill(revisedFirstAnswer);
    await expectHiddenReference(guide, learningLessons.first);
    await expectProgress(math, learningLessons.first, { draft: revisedFirstAnswer, submittedAnswer: null, rating: null });
    await guide.getByTestId('submit-answer').click();
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.first.reference);
    await guide.getByTestId('rating-understood').click();
    await expectRating(guide, 'understood');
    await expectProgress(math, learningLessons.first, firstExpected);
  });
  await check('跨课草稿、提交与自评互不串写，第二课刷新仍未解锁参考', async () => {
    let guide = await selectLesson(math, learningLessons.second);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue('');
    await expectHiddenReference(guide, learningLessons.second);
    await guide.getByLabel('本课回答', { exact: true }).fill(secondDraft);
    await expectProgress(math, learningLessons.second, { draft: secondDraft, submittedAnswer: null, rating: null });
    await expectProgress(math, learningLessons.first, firstExpected);
    guide = await selectLesson(math, learningLessons.first);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(revisedFirstAnswer);
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.first.reference);
    await expectRating(guide, 'understood');
    guide = await selectLesson(math, learningLessons.second);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(secondDraft);
    await expectHiddenReference(guide, learningLessons.second);
    // 显式选课的数学快照延迟200ms写入；先调用正式pagehide保存器，再建立完整对照。
    await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const before = await snapshot(math);
    const stored = await learningSnapshot(math);
    await hub.evaluate(() => window.studyTools.navigate('reload'));
    await expect(guide).toHaveAttribute('data-lesson-id', learningLessons.second.id);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(secondDraft);
    await expectHiddenReference(guide, learningLessons.second);
    await expect.poll(() => learningSnapshot(math)).toEqual(stored);
    await expect.poll(() => snapshot(math)).toEqual(before);
    await expectProgress(math, learningLessons.first, firstExpected);
  });
  await check('学习保存失败明确告警且保留编辑内容，恢复写入后可提交和自评', async () => {
    const guide = math.getByTestId('lesson-guide');
    const failedDraft = `${secondDraft} 这是模拟保存失败时仍应保留的补充。`;
    const stored = await learningSnapshot(math);
    await math.evaluate(() => {
      window.__mathQaSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key, value) {
        if (this === localStorage && key === 'mathviz.learning.v1') throw new DOMException('隔离QA模拟学习保存失败', 'QuotaExceededError');
        return window.__mathQaSetItem.call(this, key, value);
      };
    });
    try {
      await guide.getByLabel('本课回答', { exact: true }).fill(failedDraft);
      await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
      await expect(math.getByTestId('learning-save-status')).toBeVisible();
      await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(failedDraft);
      assert.deepEqual(await learningSnapshot(math), stored, '失败写入不能伪造已落盘');
      await expectHiddenReference(guide, learningLessons.second);
      await math.screenshot({ path: path.join(reportDir, 'learning-save-failed.png'), fullPage: true });
    } finally {
      await math.evaluate(() => {
        Storage.prototype.setItem = window.__mathQaSetItem;
        delete window.__mathQaSetItem;
      });
    }
    await math.getByRole('button', { name: '重试保存学习记录', exact: true }).click();
    await expectProgress(math, learningLessons.second, { draft: failedDraft, submittedAnswer: null, rating: null });
    await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'status');
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(failedDraft);
    await guide.getByLabel('本课回答', { exact: true }).fill(secondAnswer);
    await expectProgress(math, learningLessons.second, { draft: secondAnswer, submittedAnswer: null, rating: null });
    await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'status');
    await guide.getByTestId('submit-answer').click();
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.second.reference);
    await guide.getByTestId('rating-uncertain').click();
    await expectRating(guide, 'uncertain');
    await expectProgress(math, learningLessons.second, secondExpected);
    await expectProgress(math, learningLessons.first, firstExpected);
  });
  await check('小窗口自测输入、提交与自评可操作且没有横向溢出', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    const guide = math.getByTestId('lesson-guide');
    const answer = guide.getByLabel('本课回答', { exact: true });
    await expect(answer).toBeVisible();
    await answer.fill('');
    await expect(guide.getByTestId('submit-answer')).toBeDisabled();
    await expectHiddenReference(guide, learningLessons.second);
    await answer.fill(secondAnswer);
    const submit = guide.getByTestId('submit-answer');
    await submit.scrollIntoViewIfNeeded();
    await expect(submit).toBeInViewport();
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.second.reference);
    await guide.getByTestId('rating-uncertain').scrollIntoViewIfNeeded();
    await expect(guide.getByTestId('rating-uncertain')).toBeInViewport();
    await guide.getByTestId('rating-uncertain').click();
    await expectRating(guide, 'uncertain');
    await expectProgress(math, learningLessons.second, secondExpected);
    await expectProgress(math, learningLessons.first, firstExpected);
    await expect.poll(() => math.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await math.screenshot({ path: path.join(reportDir, 'learning-small-window.png'), fullPage: true });
  });
  await check('改动本课公式后刷新和冷启动均保留全部公式，恢复课程不会重套预设', async () => {
    // 刷新恢复的观察卡有意保留；先显式载入实验，再验证编辑公式导致脱离的分支。
    const reloadExperiment = math.getByRole('button', { name: '重新载入本课实验', exact: true });
    await expect(reloadExperiment).toBeVisible();
    await expect(math.getByText('已恢复学习记录，实验设置保持当前状态。', { exact: true })).toBeVisible();
    await reloadExperiment.click();
    await expect(reloadExperiment).toHaveCount(0);
    await expect(math.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id', learningLessons.second.id);
    await expect(math.getByRole('button', { name: '极限', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(math.getByLabel('极限目标 c', { exact: true })).toHaveValue('1');
    await expect.poll(async () => (await snapshot(math))?.expressions.at(-1)?.lastValidLatex).toBe('\\frac{x^2-1}{x-1}');
    await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    const beforeEdit = await snapshot(math);
    const editedLatex = 'a x^3+7';
    await math.locator('math-field').last().evaluate((field, value) => {
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }, editedLatex);
    await expect.poll(async () => (await snapshot(math))?.expressions.at(-1)?.lastValidLatex).toBe(editedLatex);
    await expect(math.getByTestId('lesson-guide')).toHaveCount(0);
    await expect(math.getByRole('button', { name: '回到本课演示', exact: true })).toBeVisible();
    const edited = await snapshot(math);
    assert.equal(edited.expressions.length, beforeEdit.expressions.length);
    const stored = await learningSnapshot(math);
    assert.equal(stored.lastLessonId, learningLessons.second.id);
    await hub.evaluate(() => window.studyTools.navigate('reload'));
    await expect(math.getByRole('button', { name: '重新载入本课实验', exact: true })).toBeVisible();
    await expect(math.getByText('已恢复学习记录，实验设置保持当前状态。', { exact: true })).toBeVisible();
    await expect(math.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id', learningLessons.second.id);
    await expect.poll(async () => (await snapshot(math))?.expressions).toEqual(edited.expressions);
    await expect.poll(() => learningSnapshot(math)).toEqual(stored);
    await closeApplication('课程自测与修改后表达式冷启动');
    await launch();
    math = await open();
    await expect(math.getByRole('button', { name: '重新载入本课实验', exact: true })).toBeVisible();
    await expect(math.getByText('已恢复学习记录，实验设置保持当前状态。', { exact: true })).toBeVisible();
    await expect(math.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id', learningLessons.second.id);
    await expect(math.getByTestId('lesson-guide').getByLabel('本课回答', { exact: true })).toHaveValue(secondAnswer);
    await expect(math.getByTestId('lesson-reference')).toContainText(learningLessons.second.reference);
    await expectRating(math.getByTestId('lesson-guide'), 'uncertain');
    await expect.poll(async () => (await snapshot(math))?.expressions).toEqual(edited.expressions);
    await expect.poll(() => learningSnapshot(math)).toEqual(stored);
    await expectProgress(math, learningLessons.first, firstExpected);
    await expectProgress(math, learningLessons.second, secondExpected);
    await math.screenshot({ path: path.join(reportDir, 'learning-restarted-detached.png'), fullPage: true });
    await math.getByRole('button', { name: '重新载入本课实验', exact: true }).click();
    const guide = math.getByTestId('lesson-guide');
    await expect(guide).toHaveAttribute('data-lesson-id', learningLessons.second.id);
    await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(secondAnswer);
    await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.second.reference);
    await expectRating(guide, 'uncertain');
    const restored = await snapshot(math);
    assert.deepEqual(restored.expressions.slice(0, edited.expressions.length), edited.expressions,
      '显式回到本课只能新建或复用演示，不能抹掉已编辑表达式');
    const firstGuide = await selectLesson(math, learningLessons.first);
    await expect(firstGuide.getByLabel('本课回答', { exact: true })).toHaveValue(revisedFirstAnswer);
    await expect(firstGuide.getByTestId('lesson-reference')).toContainText(learningLessons.first.reference);
    await expectRating(firstGuide, 'understood');
    await math.screenshot({ path: path.join(reportDir, 'learning-restarted-rated.png'), fullPage: true });
  });
  for (const lesson of [
    { id: 'limit-jump', title: '左右各自稳定，就有共同极限吗？', latex: '\\frac{x}{|x|}',
      limitation: '实数定义域为 x≠0；面板显示目标点附近的有限组左右样本，稳定提示与候选值都不是极限证明。' },
    { id: 'limit-unbounded', title: '两侧一起变大，就是接近一个数吗？', latex: '\\frac{1}{x^2}',
      limitation: '实数定义域为 x≠0；面板只给有限样本与有限候选值，不计算符号无穷极限。曲线超出视口时，应结合表格读数观察。' },
    { id: 'limit-domain-boundary', title: '左边没有样本，右边还能研究吗？', latex: '\\sqrt{x}',
      limitation: '仅研究实数值平方根，输入必须满足 x≥0；当前实验同时取左右样本，不提供单侧极限判定或符号证明。' },
  ]) {
    await check(`新增极限课 ${lesson.id} 可进入实验并显示数值样本和范围说明`, async () => {
      const guide = await selectLesson(math, lesson);
      await expect(guide.getByTestId('lesson-reference')).toHaveCount(0);
      await expect(guide.getByText(lesson.limitation, { exact: false })).toBeVisible();
      await expect(math.getByRole('button', { name: '极限', exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(math.getByLabel('极限目标 c', { exact: true })).toHaveValue('0');
      const samples = math.getByRole('table', { name: '逐次减半的数值样本', exact: true });
      await expect(samples).toBeVisible();
      await expect(samples.locator('tbody tr')).toHaveCount(4);
      const graph = math.locator('.graph-board');
      await expect(graph).toBeVisible();
      const activeRow = math.locator('.formula-card.active');
      await expect(activeRow).toHaveCount(1);
      await expect(activeRow.locator('.formula-status')).toContainText('公式有效');
      await expect(activeRow.locator('math-field')).toHaveAttribute('aria-invalid', 'false');
      const errorId = await activeRow.locator('math-field').getAttribute('aria-describedby');
      assert(errorId?.startsWith('error-'), '当前公式必须带有对应模型ID');
      const expressionId = errorId.slice('error-'.length);
      await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      const model = (await snapshot(math)).expressions.find(row => row.id === expressionId);
      assert.deepEqual(model, { id: expressionId, rawLatex: lesson.latex, lastValidLatex: lesson.latex, visible: true },
        '当前活动模型必须是本课有效且开启显示的原式');
      const paths = math.locator(`.graph-board svg path[data-expression-id="${expressionId}"]`);
      let curveEvidence;
      // 水平线包围框高度为0仍有笔触；检查真实路径、样式及图框内的实际路径点。
      await expect.poll(async () => {
        curveEvidence = await paths.evaluateAll(nodes => nodes.map(node => {
          const d = node.getAttribute('d') ?? '';
          const style = getComputedStyle(node);
          const strokeWidth = Number.parseFloat(style.strokeWidth);
          const length = node.getTotalLength();
          const rect = node.getBoundingClientRect();
          const board = node.closest('.graph-board').getBoundingClientRect();
          const ctm = node.getScreenCTM();
          let opacity = 1;
          let ancestorsVisible = true;
          for (let element = node; element; element = element.parentElement) {
            const current = getComputedStyle(element);
            ancestorsVisible &&= current.display !== 'none' && current.visibility === 'visible';
            opacity *= Number(current.opacity);
          }
          const finite = d.trim().length > 0 && !/NaN|Infinity/.test(d) && Number.isFinite(length) && length > 0;
          const points = finite && ctm ? Array.from({ length: 11 }, (_, index) => {
            const point = node.getPointAtLength(length * index / 10).matrixTransform(ctm);
            return { x: point.x, y: point.y };
          }) : [];
          const pointInBoard = points.some(point => Number.isFinite(point.x) && Number.isFinite(point.y)
            && point.x >= board.left && point.x <= board.right && point.y >= board.top && point.y <= board.bottom);
          const intersectsBoard = rect.right + strokeWidth / 2 >= board.left && rect.left - strokeWidth / 2 <= board.right
            && rect.bottom + strokeWidth / 2 >= board.top && rect.top - strokeWidth / 2 <= board.bottom;
          const painted = finite && ancestorsVisible && opacity > 0 && Number(style.strokeOpacity) > 0
            && style.stroke !== 'none' && style.stroke !== 'transparent' && strokeWidth > 0 && intersectsBoard && pointInBoard;
          return { pathLength: length, pathDataLength: d.length, finite, stroke: style.stroke, strokeWidth,
            strokeOpacity: Number(style.strokeOpacity), opacity, ancestorsVisible, intersectsBoard, pointInBoard,
            width: rect.width, height: rect.height, painted };
        }));
        return curveEvidence.some(item => item.painted);
      }, { message: `${lesson.id} 必须有与当前表达式对应、实际落在图框内的有限非零笔触` }).toBe(true);
      await expectProgress(math, learningLessons.first, firstExpected);
      await expectProgress(math, learningLessons.second, secondExpected);
      await math.screenshot({ path: path.join(reportDir, `learning-${lesson.id}.png`), fullPage: true });
      await graph.screenshot({ path: path.join(reportDir, `learning-${lesson.id}-curve.png`) });
      return { lessonId: lesson.id, expressionId, model, curveEvidence, sampleRows: await samples.locator('tbody tr').count(),
        scope: '验证入口、实验模式、当前原式的真实笔触、样本和范围说明；不作为符号极限证明或全课程覆盖' };
    });
  }
  await check('损坏或未知版本学习记录原字节保护，普通动作不覆盖且安全重试可合并恢复', async () => {
    const original = await math.evaluate(() => localStorage.getItem('mathviz.learning.v1'));
    assert(original, '异常记录测试前必须有真实学习记录');
    const fixtures = [
      { id: 'corrupt', raw: ' \n{隔离QA无效JSON\r\n ' },
      { id: 'unknown-version', raw: ' { "version": 2, "lastLessonId": "limit-sinc", "lessons": { "future": "原文保留" } }\r\n' },
    ];
    const details = [];
    for (const fixture of fixtures) {
      await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      const before = await snapshot(math);
      const rawHash = createHash('sha256').update(fixture.raw, 'utf16le').digest('hex');
      const expectProtected = async expectedSnapshot => {
        const raw = await math.evaluate(() => localStorage.getItem('mathviz.learning.v1'));
        assert.equal(raw, fixture.raw, `${fixture.id} 必须原字保留，含空白与换行`);
        assert.equal(createHash('sha256').update(raw, 'utf16le').digest('hex'), rawHash);
        await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
        await expect.poll(() => snapshot(math)).toEqual(expectedSnapshot);
      };
      await math.evaluate(value => localStorage.setItem('mathviz.learning.v1', value), fixture.raw);
      let afterSelection;
      try {
        await hub.evaluate(() => window.studyTools.navigate('reload'));
        await expect(math.locator('.graph-board svg')).toBeVisible();
        await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
        await expectProtected(before);
        let guide = await selectLesson(math, learningLessons.first);
        await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        afterSelection = await snapshot(math);
        assert.deepEqual(afterSelection.expressions, before.expressions, '显式选课复用已有演示时仍须保留全部用户表达式');
        await expectProtected(afterSelection);
        await expectHiddenReference(guide, learningLessons.first);
        const temporaryAnswer = `${fixture.id}：继续输入、提交和自评仅在本页暂存，不得覆盖原始异常记录。`;
        await guide.getByLabel('本课回答', { exact: true }).fill(temporaryAnswer);
        await expectHiddenReference(guide, learningLessons.first);
        await expectProtected(afterSelection);
        await guide.getByTestId('submit-answer').click();
        await expect(guide.getByTestId('lesson-reference')).toBeVisible();
        await expectProtected(afterSelection);
        await guide.getByTestId('rating-again').click();
        await expectRating(guide, 'again');
        await expectProtected(afterSelection);
        guide = await selectLesson(math, learningLessons.second);
        await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
        afterSelection = await snapshot(math);
        assert.deepEqual(afterSelection.expressions, before.expressions, '显式切课后仍须保留全部用户表达式');
        await expectProtected(afterSelection);
        const secondTemporaryDraft = `${fixture.id}：第二课独立草稿，重试时不得串写第一课。`;
        await guide.getByLabel('本课回答', { exact: true }).fill(secondTemporaryDraft);
        await expectHiddenReference(guide, learningLessons.second);
        await expectProtected(afterSelection);
        const retry = math.getByRole('button', { name: '重试保存学习记录', exact: true });
        await expect(retry).toBeVisible();
        await expect(retry).toBeEnabled();
        await retry.click();
        await expectProtected(afterSelection);
        await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(secondTemporaryDraft);
        await math.screenshot({ path: path.join(reportDir, `learning-${fixture.id}-record.png`), fullPage: true });
        // 模拟其他窗口或人工修复存档；不刷新当前页面，要求重试先安全重读再合并。
        await math.evaluate(value => localStorage.setItem('mathviz.learning.v1', value), original);
        await retry.click();
        const recovered = { ...JSON.parse(original), lastLessonId: learningLessons.second.id,
          lessons: { ...JSON.parse(original).lessons,
            [learningLessons.first.id]: { draft: temporaryAnswer, submittedAnswer: temporaryAnswer, rating: 'again' },
            [learningLessons.second.id]: { draft: secondTemporaryDraft, submittedAnswer: null, rating: null } } };
        await expect.poll(() => learningSnapshot(math)).toEqual(recovered);
        await expect(math.getByTestId('learning-save-status')).toHaveAttribute('role', 'status');
        await expect.poll(() => snapshot(math)).toEqual(afterSelection);
        guide = await selectLesson(math, learningLessons.first);
        await expect(guide.getByLabel('本课回答', { exact: true })).toHaveValue(temporaryAnswer);
        await expect(guide.getByTestId('lesson-reference')).toContainText(learningLessons.first.reference);
        await expectRating(guide, 'again');
        details.push({ fixture: fixture.id, originalUtf16Sha256: rawHash, ordinaryActionsProtected: true,
          failedRetryProtected: true, recoveredBySafeRereadAndMerge: true });
      } finally {
        await math.evaluate(value => localStorage.setItem('mathviz.learning.v1', value), original);
      }
      await math.evaluate(() => window.dispatchEvent(new Event('pagehide')));
      const beforeReload = await snapshot(math);
      await hub.evaluate(() => window.studyTools.navigate('reload'));
      await expect(math.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id', 'limit-domain-boundary');
      await expect.poll(() => learningSnapshot(math)).toEqual(JSON.parse(original));
      await expect.poll(() => snapshot(math)).toEqual(beforeReload);
      await expectProgress(math, learningLessons.first, firstExpected);
      await expectProgress(math, learningLessons.second, secondExpected);
    }
    return details;
  });
  await check('无页面异常、无控制台错误', async () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
  const math = application?.context().pages().find(page => page.url().startsWith('study://math/'));
  if (math) await math.screenshot({ path: path.join(reportDir, 'failure.png'), timeout: 5000 })
    .catch(screenshotError => logs.push(String(screenshotError)));
} finally {
  await closeApplication('验收结束清理自启实例').catch(error => {
    logs.push(error.stack);
    results.push({ name: '隔离测试实例正常退出', ok: false, error: error.stack });
    process.exitCode = 1;
  });
  let processCheck;
  try {
    processCheck = inspectOwnProcesses();
  } catch (error) {
    logs.push(error.stack);
    results.push({ name: '隔离测试进程残留检查', ok: false, error: error.stack });
    process.exitCode = 1;
  }
  const applicationClosed = launches.length > 0 && launches.every(record => record.closed && record.exitCode === 0 && record.signal === null)
    && processCheck?.residual.length === 0;
  if (!applicationClosed) process.exitCode = 1;
  if (pageErrors.length || consoleErrors.length) process.exitCode = 1;
  const releaseAfter = releaseFingerprint();
  try {
    assert.deepEqual(releaseAfter, releaseBefore, '便携版文件发生变化');
    results.push({ name: '便携版全部文件清单、大小与修改时间保持不变', ok: true, detail: releaseAfter });
  } catch (error) {
    results.push({ name: '便携版全部文件内容保持不变', ok: false, error: error.message });
    process.exitCode = 1;
  }
  let mathAfter;
  try {
    mathAfter = mathFingerprint();
    assert.deepEqual(mathAfter, mathBefore, '验收期间数学源码或构建产物发生变化，本轮结果不能作为冻结版本验收');
    results.push({ name: '数学源码、测试及构建产物哈希在运行前后一致', ok: true });
  } catch (error) {
    results.push({ name: '数学源码、测试及构建产物哈希在运行前后一致', ok: false, error: error.stack });
    process.exitCode = 1;
  }
  const complete = results.length === expectedCheckCount && results.every(item => item.ok);
  if (!complete) process.exitCode = 1;
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ date: new Date().toISOString(), runId,
    sourceOnly: true, profile, tempDir, launchArgs, launches, applicationClosed, processCheck,
    expectedCheckCount, actualCheckCount: results.length, complete, exitCode: process.exitCode ?? 0,
    results, pageErrors, consoleErrors, mathBefore, mathAfter, releaseBefore, releaseAfter }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'electron.log'), logs.join(''));
  console.log(`${results.filter(item => item.ok).length}/${results.length} checks passed. ${reportDir}`);
}
