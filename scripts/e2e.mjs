import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
import { createRunId } from './verification-core.mjs';
import { inspectReleaseArtifact } from './release-artifact.mjs';
import { packagedE2eOptions, packagedE2eEnv, assertPackagedApp, assertPackagedTool } from './packaged-e2e-options.mjs';

const { packaged, cleanPath, portableDir, cwd } = packagedE2eOptions();
if (!packaged && !buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const e2eRunId = createRunId();
const startedAt = new Date().toISOString();
const sourceRunFile = inside('artifacts', 'run.json');
const sourceRun = packaged && fs.existsSync(sourceRunFile) ? JSON.parse(fs.readFileSync(sourceRunFile, 'utf8')) : null;
const profileArgument = packaged ? `.e2e-${e2eRunId}` : `artifacts/full-update-validation/profile-${e2eRunId}`;
const profile = inside(cwd, profileArgument);
const executablePath = packaged ? inside(portableDir, 'StudyTools.exe') : benchRequire('electron');
const readArtifact = () => packaged ? inspectReleaseArtifact(inside(portableDir)) : null;
const artifact = readArtifact();
const reportArg = process.argv.find(arg => arg.startsWith('--report-dir='))?.slice('--report-dir='.length);
const reportDir = inside(reportArg || (packaged ? 'artifacts/e2e-packaged' : 'artifacts/e2e'));
fs.mkdirSync(reportDir, { recursive: true });
const results = [];
const logs = [];
const pageErrors = [];
let problemId;
const noteText = `整合验证：学习记录 ${new Date().toISOString()}`;
const plannerTaskTitle = '便携整合验收任务';
let application;
let runError = null;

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
    executablePath, args: packaged ? [`--study-data=${profileArgument}`] : [root, `--study-data=${profileArgument}`], cwd,
    env: packagedE2eEnv(cleanPath), timeout: 30000,
  });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().on('page', (page) => {
    page.on('pageerror', (error) => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${page.url()}] ${message.text()}`);
    });
  });
  return app;
}

async function closeApplication(app) {
  let timer;
  try {
    await Promise.race([
      app.close(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('隔离测试工作台正常退出超时。')), 60000);
      }),
    ]);
  } catch (error) {
    app.process().kill();
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

async function getModulePage(id) {
  const item = modules.find((m) => m.id === id);
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = application.context().pages().find((p) =>
      id === 'codebench' ? p.url().includes(item.directory) : p.url().startsWith(`study://${id}/`));
    if (page) { await page.waitForLoadState('domcontentloaded'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面。页面：${application.context().pages().map((p) => p.url()).join(', ')}`);
}

try {
  if (packaged && !artifact.ok) throw new Error(artifact.reasons.join('；'));
  application = await launch();
  const hub = await waitForBoot(application);
  await hub.waitForSelector('.module-card');
  await check('统一首页：全部模块完整呈现', async () => {
    assert.equal(await hub.locator('.module-card').count(), modules.length);
    const state = await hub.evaluate(() => window.studyTools.getState());
    assert.equal(state.backendError, null, state.backendError);
    assert.equal(path.resolve(state.dataDir), profile, '实际试验数据目录须隔离');
    if (packaged) await assertPackagedApp(application, portableDir);
    await hub.screenshot({ path: path.join(reportDir, 'home.png'), fullPage: true });
    return { backendReady: true, dataDir: state.dataDir };
  });
  await check('首页功能搜索与快捷入口', async () => {
    await hub.locator('#search').fill('指针');
    await expect(hub.locator('.module-card[data-id="c-visualizer"]')).toBeVisible();
    await hub.locator('#search').fill('');
    assert.equal(await hub.locator('.module-card:visible').count(), modules.length);
  });

  for (const item of modules) {
    await check(`${item.original}：实际页面载入`, async () => {
      const result = await hub.evaluate((id) => window.studyTools.open(id), item.id);
      assert.equal(result.ok, true);
      const page = await getModulePage(item.id);
      await page.waitForSelector(item.routing === 'document' ? 'main' : item.id === 'planner' ? '#app:not([inert])' : item.id === 'politics' ? '#app > *' : '#root > *');
      await page.screenshot({ path: path.join(reportDir, `${item.id}.png`) });
      const text = await page.locator('body').innerText();
      assert(text.length > 40);
      assert(!text.includes('加载失败'), text.slice(0, 500));
      return { title: await page.title(), characters: text.length, text: text.slice(0, 250) };
    });
  }
  const algorithm = await getModulePage('algorithms');
  const visualizer = await getModulePage('c-visualizer');
  const bench = await getModulePage('codebench');
  const structures = await getModulePage('structures');

  await check('学习计划：事务库初始化、创建任务与退出保存屏障', async () => {
    await hub.evaluate(() => window.studyTools.open('planner', '/today'));
    const planner = await getModulePage('planner');
    await planner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    await planner.evaluate(() => window.__studyToolsFlush());
    await planner.locator('#quick-input').fill(plannerTaskTitle);
    await planner.locator('#quick-input').press('Enter');
    await expect.poll(() => planner.evaluate(async title => {
      const stored = JSON.parse(await DB.currentRaw());
      return stored.tasks.some(task => task.title === title);
    }, plannerTaskTitle), { timeout: 15000 }).toBe(true);
    await planner.evaluate(() => window.__studyToolsFlush());
    return { initialized: true, taskSaved: true, flushCompleted: true };
  });

  await check('算法模块：所有导航入口可用', async () => {
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    const routes = [...new Set(await algorithm.locator('.sidebar a').evaluateAll((links) => links.map((a) => a.getAttribute('href')).filter((href) => href?.startsWith('#/'))))];
    assert(routes.length >= 30, `${routes.length} 个算法入口`);
    for (const route of routes) {
      await algorithm.evaluate((hash) => { window.location.hash = hash; }, route);
      await algorithm.waitForTimeout(90);
      const main = await algorithm.locator('#main').innerText();
      assert(!/页面不存在|未知算法|出了点问题|渲染错误/.test(main), `${route}: ${main.slice(0, 200)}`);
    }
    return { routes: routes.length };
  });

  await check('算法模块：单步播放、切换保留状态、笔记保存', async () => {
    await hub.evaluate(() => window.studyTools.open('algorithms', '/sorting/bubble-sort'));
    await algorithm.getByRole('button', { name: '下一步', exact: true }).click();
    const step = await algorithm.locator('.player-step').innerText();
    assert(step.startsWith('2 /'), step);
    await algorithm.getByLabel('学习笔记内容', { exact: true }).fill(noteText);
    await hub.evaluate(() => window.studyTools.open('structures'));
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    assert.equal(await algorithm.locator('.player-step').innerText(), step);
    assert.equal(await algorithm.getByLabel('学习笔记内容', { exact: true }).inputValue(), noteText);
    return { preservedStep: step };
  });

  await check('C 执行模块：GCC 与 GDB 实际执行全部内置示例', async () => {
    await hub.evaluate(() => window.studyTools.open('c-visualizer'));
    await expect(visualizer.getByText('GCC · GDB 真实执行', { exact: true })).toBeVisible();
    const runButton = visualizer.getByRole('button', { name: '▶ 运行', exact: true });
    const selector = visualizer.getByLabel('选择示例', { exact: true });
    await expect(runButton).toBeEnabled({ timeout: 25000 });
    const examples = await selector.locator('option').evaluateAll((options) => options.map((option) => ({ id: option.value, name: option.textContent })));
    const acceptExampleChange = (dialog) => dialog.accept();
    visualizer.on('dialog', acceptExampleChange);
    try {
      for (const example of examples) {
        await selector.selectOption(example.id);
        await expect(selector).toHaveValue(example.id);
        await runButton.click();
        await expect(visualizer.locator('.native-status')).toContainText('执行完成', { timeout: 30000 });
        await expect(visualizer.locator('.native-step'), example.name).toHaveText(/^[1-9]\d* \/ [1-9]\d*$/);
      }
    } finally {
      visualizer.off('dialog', acceptExampleChange);
    }
    return { examples: examples.length };
  });

  await check('C 执行模块：编辑、运行、调试、单步与跨模块保持', async () => {
    const code = '#include <stdio.h>\nint main(void) {\n  int a = 1;\n  int b = 2;\n  if (a < b) { a++; }\n  printf("%d", a);\n  return 0;\n}';
    await visualizer.locator('.cm-content').fill(code);
    await visualizer.getByRole('button', { name: '▶ 运行', exact: true }).click();
    await expect(visualizer.locator('.native-output')).toHaveText('2', { timeout: 30000 });
    await visualizer.getByRole('button', { name: '🐞 调试', exact: true }).click();
    await expect(visualizer.locator('.native-step')).toHaveText(/^1 \/ \d+$/, { timeout: 30000 });
    await visualizer.getByRole('button', { name: '下一步', exact: true }).click();
    await expect(visualizer.locator('.native-step')).toHaveText(/^2 \/ \d+$/);
    const before = await visualizer.locator('.cm-content').innerText();
    await hub.evaluate(() => window.studyTools.open('codebench'));
    await hub.evaluate(() => window.studyTools.open('c-visualizer'));
    assert.equal(await visualizer.locator('.cm-content').innerText(), before);
    await expect(visualizer.locator('.native-step')).toHaveText(/^2 \/ \d+$/);
  });

  await check('编程练习：桌面 API、全部主页面与工具链', async () => {
    await hub.evaluate(() => window.studyTools.open('codebench'));
    for (const route of ['/problems', '/learning', '/review', '/mistakes', '/dashboard', '/settings']) {
      await hub.evaluate((route) => window.studyTools.open('codebench', route), route);
      await bench.waitForTimeout(150);
      await expect(bench.locator('.content')).not.toContainText('加载失败');
    }
    const toolchains = await bench.evaluate(() => window.api.detectToolchains(true));
    assert.equal(toolchains.ok, true, JSON.stringify(toolchains));
    assert(toolchains.data.length > 0, '未发现任何编译器或解释器');
    if (cleanPath) {
      const expectedKinds = { c: 'gcc-c', cpp: 'gcc-cpp', python: 'python' };
      for (const [language, kind] of Object.entries(expectedKinds)) {
        const matches = toolchains.data.filter(({ languageIds }) => languageIds.includes(language));
        assert(matches.length > 0, `候选包未探测到 ${language} 工具链`);
        for (const tool of matches) {
          assert.equal(tool.kind, kind, `${language} 探测到了系统工具链`);
          assertPackagedTool(portableDir, kind, tool.program);
        }
      }
    }
    return toolchains.data.map(({ kind, program, languageIds }) => ({ kind, program, languageIds }));
  });

  await check('编程练习：C、C++、Python 本地实际运行', async () => {
    const results = {};
    const codes = {
      c: '#include <stdio.h>\nint main(void){ int n; scanf("%d", &n); printf("%d\\n", n+7); return 0; }',
      cpp: '#include <iostream>\nint main(){ int n; std::cin >> n; std::cout << n+7 << "\\n"; }',
      python: 'n = int(input())\nprint(n + 7)\n',
    };
    for (const [language, code] of Object.entries(codes)) {
      const result = await bench.evaluate((input) => window.api.runOnce(input), { language, code, stdin: '5\n', timeoutMs: 5000 });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert(result.data.compile === null || result.data.compile.ok, JSON.stringify(result));
      assert.equal(result.data.execution?.status, 'ok', JSON.stringify(result));
      assert.equal(result.data.execution?.exitCode, 0, JSON.stringify(result));
      assert.equal(result.data.execution?.stdout.trim(), '12', JSON.stringify(result));
      results[language] = { status: result.data.execution.status, output: result.data.execution.stdout.trim() };
    }
    return results;
  });

  if (cleanPath) {
    await check('编程练习：包内 Python 导入附加文件和标准库', async () => {
      const result = await bench.evaluate((input) => window.api.runOnce(input), {
        language: 'python',
        code: 'import sys\nassert sys.dont_write_bytecode\nfrom demo_helper import add_seven\nprint(add_seven(int(input())))\nprint(sys.executable)\n',
        stdin: '5\n',
        timeoutMs: 5000,
        files: [{ path: 'demo_helper.py', content: 'import math\ndef add_seven(value):\n    return value + math.isqrt(49)\n' }],
      });
      assert.equal(result.ok, true, JSON.stringify(result));
      assert.equal(result.data.execution?.status, 'ok', JSON.stringify(result));
      assert.equal(result.data.execution?.exitCode, 0, JSON.stringify(result));
      const [output, python] = result.data.execution.stdout.trim().split(/\r?\n/);
      assert.equal(output, '12');
      assertPackagedTool(portableDir, 'python', python);
      return { output, python };
    });
  }

  if (cleanPath) {
    await check('编程练习：包内 C、C++、Python 补全和悬停', async () => {
      const created = await bench.evaluate(() => window.api.createProblem({
        title: '便携语言服务验收', description: '验证随包语言服务。', difficulty: 'easy', tags: ['整合验收'],
        inputDesc: '', outputDesc: '', samples: [{ input: '', output: '' }],
        initialCode: { c: '', cpp: '', python: '' },
        testCases: [{ stdin: '', expectedStdout: '', timeoutMs: 2000 }],
      }));
      assert.equal(created.ok, true, JSON.stringify(created));
      const id = created.data.id;
      const result = {};
      for (const language of ['c', 'cpp', 'python']) {
        const file = language === 'python' ? 'main.py' : language === 'cpp' ? 'main.cpp' : 'main.c';
        const includes = language === 'cpp' ? '#include <vector>\n#include <iostream>\n' : '#include <stdio.h>\n#include <stdlib.h>\n';
        const content = language === 'python'
          ? 'portable_answer: int = 42\nprint(portable_answer)\n'
          : `${includes}int portable_answer = 42;\nint main(void) { return portable_answer; }\n`;
        const opened = await bench.evaluate(({ id, language, content }) => window.api.workspaceOpen(id, language, content), { id, language, content });
        assert.equal(opened.ok, true, JSON.stringify(opened));
        const completionContent = language === 'python'
          ? 'portable_answer: int = 42\nportable_'
          : `${includes}int portable_answer = 42;\nint main(void) { return portable_`;
        const completionLines = completionContent.split('\n');
        let completed;
        await expect.poll(async () => {
          completed = await bench.evaluate(({ id, language, file, text, line, col }) => window.api.lspComplete(id, language, file, line, col, text), {
            id, language, file, text: completionContent, line: completionLines.length - 1, col: completionLines.at(-1).length,
          });
          return completed.ok && completed.data.some(item => item.label.trim() === 'portable_answer' || item.insertText === 'portable_answer');
        }, { timeout: 30000, message: `${language} 应由随包语言服务提供补全` }).toBe(true);
        const offset = content.lastIndexOf('portable_answer');
        const before = content.slice(0, offset).split('\n');
        let hovered;
        await expect.poll(async () => {
          hovered = await bench.evaluate(({ id, language, file, text, line, col }) => window.api.lspHover(id, language, file, line, col, text), {
            id, language, file, text: content, line: before.length - 1, col: before.at(-1).length + 4,
          });
          return hovered.ok && JSON.stringify(hovered.data).includes('portable_answer');
        }, { timeout: 30000, message: `${language} 应由随包语言服务提供悬停说明` }).toBe(true);
        result[language] = { completion: true, hover: true };
      }
      return result;
    });
  }

  await check('编程练习：真实自动判题、错题与提交记录持久化', async () => {
    const input = {
      title: '工作台整合验收：A+B', description: '读取两个整数并输出和。', difficulty: 'easy', tags: ['整合验收'],
      inputDesc: 'a b', outputDesc: 'a+b', samples: [{ input: '2 3', output: '5' }],
      initialCode: { c: '', cpp: '', python: '' },
      testCases: [{ stdin: '2 3\n', expectedStdout: '5\n', timeoutMs: 2000 }, { stdin: '-4 10\n', expectedStdout: '6\n', timeoutMs: 2000 }],
    };
    const created = await bench.evaluate((input) => window.api.createProblem(input), input);
    assert.equal(created.ok, true, JSON.stringify(created));
    problemId = created.data.id;
    const accepted = await bench.evaluate(({ id }) => window.api.judgeSubmit(id, 'python', 'a,b=map(int,input().split())\nprint(a+b)\n'), { id: problemId });
    assert.equal(accepted.ok, true, JSON.stringify(accepted));
    assert.equal(accepted.data.status, 'accepted', JSON.stringify(accepted));
    const wrong = await bench.evaluate(({ id }) => window.api.judgeSubmit(id, 'python', 'print(0)\n'), { id: problemId });
    assert.equal(wrong.ok, true, JSON.stringify(wrong));
    assert.equal(wrong.data.status, 'wrong_answer', JSON.stringify(wrong));
    await hub.evaluate((id) => window.studyTools.open('codebench', `/practice/${id}`), problemId);
    await expect(bench.locator('.cm-content')).toBeVisible();
    return { problemId, accepted: accepted.data.status, wrong: wrong.data.status };
  });

  await check('编程练习：真实备份导出、导入预览与数据库恢复', async () => {
    const backup = path.join(reportDir, 'codebench-backup.ccbbackup');
    await application.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, backup);
    const exported = await bench.evaluate(() => window.api.exportBackup());
    assert.equal(exported.ok, true, JSON.stringify(exported));
    assert(fs.statSync(backup).size > 100);
    const preview = await bench.evaluate(() => window.api.importBackupPreview());
    assert.equal(preview.ok, true, JSON.stringify(preview));
    const reload = bench.waitForEvent('load');
    const restored = await bench.evaluate(() => window.api.confirmBackupRestore());
    assert.equal(restored.ok, true, JSON.stringify(restored));
    await reload;
    await bench.waitForSelector('.app-layout');
    const problem = await bench.evaluate((id) => window.api.getProblem(id), problemId);
    assert.equal(problem.ok, true, JSON.stringify(problem));
    return { bytes: fs.statSync(backup).size, restored: true };
  });

  await check('数据结构：14 章课程、实验室、题库和所有主页面', async () => {
    await hub.evaluate(() => window.studyTools.open('structures'));
    for (const route of ['/course', '/structures', '/algorithms', '/lab', '/bank', '/coding', '/wrong-book', '/stats', '/search', '/settings', ...Array.from({ length: 14 }, (_, id) => `/course/${id}`)]) {
      await hub.evaluate((route) => window.studyTools.open('structures', route), route);
      await structures.waitForTimeout(90);
      const text = await structures.locator('body').innerText();
      assert(!/章节不存在|页面不存在|数据读取失败|发生错误/.test(text), `${route}: ${text.slice(-300)}`);
    }
    await structures.locator('.chapter-note textarea').fill(noteText);
    await structures.getByRole('button', { name: '保存笔记', exact: true }).click();
    return { courses: 14, mainRoutes: 10 };
  });

  await check('数据结构：桌面桥、真实 C 编译与测试用例执行', async () => {
    const detected = await structures.evaluate(() => window.cclabBridge.runnerDetect());
    assert(detected.available, JSON.stringify(detected));
    if (cleanPath) assertPackagedTool(portableDir, 'gcc-c', detected.compiler.path);
    const result = await structures.evaluate((compiler) => window.cclabBridge.runnerCompileAndRun({
      compiler, userCode: '#include <stdio.h>\nint main(void){ int n; scanf("%d", &n); printf("%d\\n", n*2); return 0; }',
      harness: '', cases: [{ stdin: '7\n', expected: '14\n' }, { stdin: '0\n', expected: '0\n' }], timeLimitMs: 5000,
    }), detected.compiler);
    assert.equal(result.compileExitCode, 0, JSON.stringify(result));
    assert.equal(result.cases.length, 2);
    assert.equal(result.cases[0].actual.trim(), '14');
    assert.equal(result.cases[1].actual.trim(), '0');
    return { compiler: detected.compiler, cases: result.cases.length };
  });

  await check('数据结构：全部编程题在编辑器中完成真实编译判题', async () => {
    await hub.evaluate(() => window.studyTools.open('structures', '/coding'));
    const count = await structures.locator('.coding-item').count();
    let cases = 0;
    for (let index = 0; index < count; index++) {
      const question = structures.locator('.coding-item').nth(index);
      const title = await question.innerText();
      await question.click();
      await structures.getByRole('button', { name: '查看参考答案', exact: true }).click();
      const reference = await structures.locator('.pw-reference').innerText();
      await structures.locator('.cm-content').fill(reference);
      await structures.getByRole('button', { name: '▶ 运行判题', exact: true }).click();
      await expect(structures.locator('.pw-result')).toBeVisible({ timeout: 20000 });
      const result = await structures.locator('.pw-result').innerText();
      assert(await structures.locator('.pw-status.ok').count(), `${title}: ${result}`);
      cases += Number(/用例 (\d+)\//.exec(result)?.[1] ?? 0);
    }
    return { questions: count, cases };
  });

  await check('数据结构：学习数据导出落到本地数据目录', async () => {
    await hub.evaluate(() => window.studyTools.open('structures', '/settings'));
    const exportButton = structures.getByRole('button', { name: /导出/ }).first();
    await exportButton.click();
    await expect.poll(async () => {
      const state = await hub.evaluate(() => window.studyTools.getState());
      return state.lastExport;
    }, { timeout: 10000 }).toBeTruthy();
    const state = await hub.evaluate(() => window.studyTools.getState());
    assert(state.lastExport.startsWith(state.dataDir));
    assert(fs.statSync(state.lastExport).size > 100);
    return { exported: path.basename(state.lastExport) };
  });

  await check('单窗口与权限隔离：只有对应模块获得桌面桥', async () => {
    assert.equal(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1);
    assert.equal(await algorithm.evaluate(() => typeof window.api), 'undefined');
    assert.equal(await visualizer.evaluate(() => typeof window.cclabBridge), 'undefined');
    assert.equal(await structures.evaluate(() => typeof window.api), 'undefined');
    assert.equal(await bench.evaluate(() => typeof window.cclabBridge), 'undefined');
    await assert.rejects(hub.evaluate(() => window.studyTools.open('unknown')));
    await assert.rejects(hub.evaluate(() => window.studyTools.open('algorithms', '//example.com')));
  });

  await check('窗口缩放与模块区域适配', async () => {
    const state = await hub.evaluate(() => window.studyTools.getState());
    assert.equal(state.active, 'structures');
    await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      if (window.isMaximized()) window.unmaximize();
      // 800 outer pixels is below the current client-area minimum once the
      // non-client frame is included; request 801 and assert the actual content.
      window.setSize(1120, 801);
    });
    await expect.poll(async () => {
      const { assistantWidth } = await hub.evaluate(() => window.studyTools.getState());
      return application.evaluate(({ BrowserWindow }, dockWidth) => {
        const window = BrowserWindow.getAllWindows()[0];
        const [width, height] = window.getContentSize();
        const view = window.contentView.children.find(child => child.webContents?.getURL().startsWith('study://structures/'));
        const actual = view?.getBounds();
        const y = Math.round(82 * window.webContents.getZoomFactor());
        const expected = { x: 0, y, width: Math.max(1, width - dockWidth), height: Math.max(1, height - y) };
        return { size: window.getSize(), content: { width, height }, actual, expected };
      }, assistantWidth).then(({ size, content, actual, expected }) => ({
        size, content, actual, expected, matches: actual != null && Object.keys(expected).every(key => actual[key] === expected[key]),
      }));
    }, { message: '窗口缩放后，数据结构视图应紧贴工作台栏并填满可用内容区域', timeout: 10000 })
      .toMatchObject({ size: [1120, 801], actual: expect.any(Object), expected: expect.any(Object), matches: true });
    await hub.evaluate(() => window.studyTools.home());
    const overflow = await hub.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    assert.equal(overflow, false);
    await hub.screenshot({ path: path.join(reportDir, 'home-1120.png'), fullPage: true });
  });

  await check('关闭并重启：数据库与算法笔记、课程笔记真实保留', async () => {
    await closeApplication(application);
    application = await launch();
    const nextHub = await waitForBoot(application);
    await nextHub.waitForSelector('.module-card');
    await nextHub.evaluate(() => window.studyTools.open('planner', '/today'));
    const nextPlanner = await getModulePage('planner');
    await nextPlanner.waitForFunction(() => typeof window.__studyToolsFlush === 'function');
    assert(await nextPlanner.evaluate(async title => {
      const stored = JSON.parse(await DB.currentRaw());
      return stored.tasks.some(task => task.title === title);
    }, plannerTaskTitle), '学习计划任务应在正常退出后保留');
    await nextPlanner.evaluate(() => window.__studyToolsFlush());
    await nextHub.evaluate(() => window.studyTools.open('algorithms', '/sorting/bubble-sort'));
    const nextAlgorithm = await getModulePage('algorithms');
    await expect(nextAlgorithm.getByLabel('学习笔记内容', { exact: true })).toHaveValue(noteText);
    await nextHub.evaluate(() => window.studyTools.open('structures', '/course/13'));
    const nextStructures = await getModulePage('structures');
    await expect(nextStructures.locator('.note-saved')).toHaveText(noteText);
    await nextHub.evaluate((id) => window.studyTools.open('codebench', `/practice/${id}`), problemId);
    const nextBench = await getModulePage('codebench');
    const detail = await nextBench.evaluate((id) => window.api.getProblem(id), problemId);
    assert.equal(detail.ok, true, JSON.stringify(detail));
    const history = await nextBench.evaluate((id) => window.api.listSubmissions({ problemId: id, limit: 20, offset: 0 }), problemId);
    assert.equal(history.ok, true, JSON.stringify(history));
    return { problemRestored: true, algorithmNoteRestored: true, courseNoteRestored: true, history: history.data };
  });
  await check('运行期间无未捕获页面异常', async () => assert.deepEqual(pageErrors, []));
} catch (err) {
  runError = err.stack ?? String(err);
  console.error(err);
  process.exitCode = 1;
} finally {
  if (application) {
    try { await closeApplication(application); }
    catch (err) { runError ??= err.stack ?? String(err); logs.push(String(err)); process.exitCode = 1; }
  }
  if (packaged) {
    try {
      const currentArtifact = readArtifact();
      if (!currentArtifact.ok || !artifact.exeSha256 || !artifact.manifestSha256 ||
        artifact.exeSha256 !== currentArtifact.exeSha256 || artifact.manifestSha256 !== currentArtifact.manifestSha256) {
        throw new Error(['便携版 exe、发布清单或应用文件缺失，或在验收期间发生变化。', ...currentArtifact.reasons].join('；'));
      }
    } catch (err) { runError ??= err.stack ?? String(err); process.exitCode = 1; }
  }
  const finishedAt = new Date().toISOString();
  const ok = !runError && (process.exitCode ?? 0) === 0 && results.length > 0 && results.every((check) => check.ok === true) && pageErrors.length === 0;
  if (!ok) process.exitCode = 1;
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({
    schema: packaged ? 'study-tools-portable-e2e/1' : 'study-tools-source-e2e/1',
    runId: sourceRun?.runId ?? null, codeHash: sourceRun?.codeHash ?? null,
    e2eRunId, startedAt, finishedAt, date: finishedAt, cleanPath, portableDir,
    ok, exitCode: process.exitCode ?? 0, error: runError, artifact, results, pageErrors,
  }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
}
