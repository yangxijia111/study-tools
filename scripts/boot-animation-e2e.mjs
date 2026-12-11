import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';

// 每次运行使用全新的项目内用户目录，不启动日常用户数据。
if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const variant = packaged ? 'packaged' : 'source';
const executablePath = packaged ? inside('release/StudyTools-win-x64/StudyTools.exe') : benchRequire('electron');
const reportDir = inside('artifacts', 'boot-matrix', variant);
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const dataArgument = `artifacts/boot-matrix/${variant}/profile-${runId}`;
const profile = packaged ? path.join(path.dirname(executablePath), dataArgument) : inside(dataArgument);
fs.mkdirSync(reportDir, { recursive: true });
const results = [];
const logs = [];
const pageErrors = [];
const samples = [];
const phases = [];
const bootIds = new WeakMap();
const pagePhaseEvents = new WeakMap();
const observedPages = new WeakSet();
let application;
let bootCounter = 0;

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`, detail === undefined ? '' : JSON.stringify(detail));
    return detail;
  } catch (error) {
    results.push({ name, ok: false, durationMs: Date.now() - started, error: error.stack });
    throw error;
  }
}

function bootIdFor(page) {
  let id = bootIds.get(page);
  if (id) return id;
  id = ++bootCounter;
  bootIds.set(page, id);
  for (const event of pagePhaseEvents.get(page) ?? []) phases.push({ boot: id, ...event });
  pagePhaseEvents.set(page, []);
  return id;
}

function recordPagePhase(page, event) {
  const events = pagePhaseEvents.get(page) ?? [];
  events.push(event);
  pagePhaseEvents.set(page, events);
  const id = bootIds.get(page);
  if (id) phases.push({ boot: id, ...event });
}

function observe(page) {
  if (observedPages.has(page)) return;
  observedPages.add(page);
  pagePhaseEvents.set(page, []);
  page.on('pageerror', (error) => pageErrors.push({ url: page.url(), message: error.message }));
  page.on('console', (message) => {
    const text = message.text();
    if (text.startsWith('[boot-e2e-phase]')) {
      try { recordPagePhase(page, JSON.parse(text.slice('[boot-e2e-phase]'.length))); } catch {}
    }
    if (message.type() === 'error') logs.push(`\n[renderer ${page.url()}] ${text}`);
  });
  page.on('framenavigated', (frame) => {
    if (!frame.parentFrame() && frame.url().startsWith('study://hub/boot.html')) bootIdFor(page);
  });
  page.on('close', () => {
    if (bootIds.has(page) || page.url().startsWith('study://hub/boot.html')) {
      recordPagePhase(page, { event: 'webContents-closed', at: new Date().toISOString() });
    }
  });
  if (page.url().startsWith('study://hub/boot.html')) bootIdFor(page);
}

async function launch() {
  const app = await _electron.launch({
    executablePath,
    args: packaged ? [`--study-data=${dataArgument}`] : [root, `--study-data=${dataArgument}`],
    cwd: root,
    env: localEnv(),
    timeout: 30000,
  });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().pages().forEach(observe);
  app.context().on('page', observe);
  return app;
}

function bootPages() {
  return application.context().pages().filter((page) => !page.isClosed() && page.url().startsWith('study://hub/boot.html'));
}

async function hubPage() {
  await expect.poll(() => application.context().pages().some((page) => page.url() === 'study://hub/index.html')).toBe(true);
  const page = application.context().pages().find((item) => item.url() === 'study://hub/index.html');
  await page.waitForSelector('.module-card', { state: 'attached' });
  return page;
}

async function bootPage() {
  await expect.poll(() => bootPages().length, { timeout: 10000 }).toBe(1);
  const page = bootPages()[0];
  const id = bootIdFor(page);
  await page.waitForSelector('#boot-robot', { state: 'attached' });
  const initial = await page.evaluate(() => {
    if (!window.__bootE2EObserverInstalled) {
      window.__bootE2EObserverInstalled = true;
      const current = { phase: document.body.dataset.phase, at: performance.now() };
      window.__bootE2EPhases = [current];
      new MutationObserver(() => {
        const detail = { phase: document.body.dataset.phase, at: performance.now() };
        window.__bootE2EPhases.push(detail);
        console.debug('[boot-e2e-phase]' + JSON.stringify(detail));
      }).observe(document.body, { attributes: true, attributeFilter: ['data-phase'] });
    }
    return window.__bootE2EPhases;
  });
  for (const event of initial) {
    if (!phases.some((item) => item.boot === id && item.phase === event.phase)) {
      recordPagePhase(page, event);
    }
  }
  return page;
}

async function sampleBoot(page, label) {
  const sample = await page.evaluate(() => {
    const progress = document.querySelector('#boot-progress');
    const robot = document.querySelector('#boot-robot');
    const orbit = document.querySelector('.boot-orbit');
    const robotStyle = getComputedStyle(robot);
    const orbitStyle = getComputedStyle(orbit);
    return {
      phase: document.body.dataset.phase,
      progress: Number(progress.getAttribute('aria-valuenow')),
      percent: document.querySelector('#boot-percent').textContent,
      time: document.querySelector('#boot-time').textContent,
      status: document.querySelector('#boot-status').textContent,
      reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
      robot: {
        loaded: robot.complete && robot.naturalWidth > 0,
        opacity: Number(robotStyle.opacity),
        animation: robotStyle.animationName,
        transform: robotStyle.transform,
      },
      orbit: { animation: orbitStyle.animationName, transform: orbitStyle.transform },
      fillTransform: document.querySelector('.progress-fill').style.transform,
      viewport: { width: innerWidth, height: innerHeight },
    };
  });
  const result = { boot: bootIdFor(page), label, ...sample };
  samples.push(result);
  return result;
}

async function recordPhase(page, label) {
  if (page.isClosed()) return;
  const sample = await sampleBoot(page, label);
  await page.screenshot({ path: path.join(reportDir, `${String(sample.boot).padStart(2, '0')}-${label}.png`) });
  return sample;
}

async function waitFinished(page, hub, timeout = 8000) {
  await expect.poll(() => page.isClosed(), { timeout }).toBe(true);
  await expect.poll(async () => (await hub.evaluate(() => window.studyTools.getState())).bootActive, { timeout: 5000 }).toBe(false);
  assert.equal(bootPages().length, 0, '结束后应释放开屏 webContents');
}

function assertPhaseSequence(page) {
  const id = bootIds.get(page);
  const observed = phases.filter((event) => event.boot === id && event.phase).map((event) => event.phase);
  const sequence = observed.filter((phase, index) => index === 0 || phase !== observed[index - 1]);
  for (const phase of ['playing', 'leaving', 'finished']) {
    assert(sequence.includes(phase), `应记录 ${phase} 阶段，实际为 ${JSON.stringify(sequence)}`);
  }
  assert(sequence.indexOf('playing') < sequence.indexOf('leaving'));
  assert(sequence.indexOf('leaving') < sequence.indexOf('finished'));
  return sequence;
}

async function replay(hub) {
  const result = await hub.evaluate(() => window.studyTools.replayBoot());
  assert.notEqual(result?.ok, false, JSON.stringify(result));
  return bootPage();
}

async function topBounds() {
  return application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const children = window.contentView.children.map((view) => ({
      url: view.webContents?.getURL?.() ?? '', bounds: view.getBounds(),
      id: view.webContents?.id,
    }));
    return { content: window.getContentSize(), children };
  });
}

function assertCover(detail) {
  const index = detail.children.findIndex((child) => child.url.startsWith('study://hub/boot.html'));
  assert(index >= 0, JSON.stringify(detail));
  assert.equal(index, detail.children.length - 1, '开屏应位于所有模块与助手视图之上');
  assert.deepEqual(detail.children[index].bounds, { x: 0, y: 0, width: detail.content[0], height: detail.content[1] });
}

try {
  application = await launch();
  let hub = await hubPage();
  let boot = await bootPage();
  await check('隔离启动：独立用户目录、单一主窗口与默认开屏', async () => {
    const state = await hub.evaluate(() => window.studyTools.getState());
    assert.equal(path.resolve(state.dataDir), path.resolve(profile));
    assert.equal(state.bootActive, true);
    assert.deepEqual(await hub.evaluate(() => window.studyTools.bootSettings()), { enabled: true, muted: false });
    const runtime = await application.evaluate(({ app, BrowserWindow }) => ({ isPackaged: app.isPackaged, windows: BrowserWindow.getAllWindows().length }));
    assert.equal(runtime.isPackaged, packaged);
    assert.equal(runtime.windows, 1);
    return { variant, profile, ...runtime };
  });

  await check('CSS 开屏：原创图形可见、阶段动画运行且进度推进', async () => {
    await expect.poll(() => boot.evaluate(() => document.body.dataset.phase)).toBe('playing');
    await expect.poll(() => boot.evaluate(() => Number(document.querySelector('#boot-progress').getAttribute('aria-valuenow'))), { timeout: 2500 }).toBeGreaterThan(0);
    const first = await sampleBoot(boot, 'opening');
    assert.equal(first.phase, 'playing');
    assert(first.progress > 0 && first.progress < 85, JSON.stringify(first));
    assert(first.robot.loaded, '原创机器人 SVG 应成功加载');
    assert(first.robot.opacity > 0, JSON.stringify(first.robot));
    if (first.reducedMotion) {
      assert.equal(first.robot.animation, 'none');
      assert.equal(first.orbit.animation, 'none');
    } else {
      assert.equal(first.robot.animation, 'robot-float');
      assert.equal(first.orbit.animation, 'orbit-turn');
    }
    await expect.poll(() => boot.evaluate(() => Number(document.querySelector('#boot-progress').getAttribute('aria-valuenow'))), { timeout: 2000 })
      .toBeGreaterThan(first.progress + 6);
    const second = await recordPhase(boot, 'progressed');
    assert.equal(second.phase, 'playing');
    assert(second.progress > first.progress, JSON.stringify({ first, second }));
    assert.notEqual(second.fillTransform, first.fillTransform);
    return { first, second };
  });

  await check('自然结束：记录离场与完成并返回可操作工作台', async () => {
    await waitFinished(boot, hub, 8000);
    const state = await hub.evaluate(() => window.studyTools.getState());
    assert.equal(state.bootLastReason, 'ended');
    assert.equal(state.active, null);
    const sequence = assertPhaseSequence(boot);
    assert.deepEqual(sequence.slice(-3), ['playing', 'leaving', 'finished']);
    await expect(hub.locator('#boot-state-label')).not.toBeEmpty();
    await hub.locator('#search').fill('指针');
    assert.equal(await hub.locator('.module-card:visible').count(), 1);
    await hub.locator('#search').fill('');
    await hub.screenshot({ path: path.join(reportDir, 'workbench-after-natural-end.png') });
  });

  boot = await replay(hub);
  await check('全窗口覆盖、顶层顺序与窗口缩放适配', async () => {
    const original = await topBounds();
    assertCover(original);
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    await expect.poll(async () => (await topBounds()).content[0]).toBeLessThanOrEqual(1120);
    const resized = await topBounds();
    assertCover(resized);
    await recordPhase(boot, 'resized-1120');
    return { original, resized };
  });

  await check('Escape 跳过并释放开屏视图', async () => {
    await boot.keyboard.press('Escape');
    await waitFinished(boot, hub, 5000);
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).bootLastReason, 'skipped');
  });

  await check('设置面板重播、静音动画提示与按钮跳过', async () => {
    await hub.locator('#settings-toggle').click();
    const settings = application.context().pages().find((page) => page.url().endsWith('?settings-overlay'));
    await settings.locator('#boot-replay').click();
    boot = await bootPage();
    await expect(boot.locator('#boot-skip')).toBeVisible();
    await expect(boot.locator('#boot-sound')).toBeDisabled();
    assert.equal(await boot.locator('#boot-sound').getAttribute('aria-pressed'), 'true');
    await boot.locator('#boot-skip').click();
    await waitFinished(boot, hub, 5000);
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).bootLastReason, 'skipped');
  });

  await check('切换模块不重复播放，重播后恢复模块状态与焦点', async () => {
    const opened = await hub.evaluate(() => window.studyTools.open('algorithms', '/sorting/bubble-sort'));
    assert.equal(opened.ok, true);
    await expect.poll(() => application.context().pages().some((page) => page.url().startsWith('study://algorithms/'))).toBe(true);
    const module = application.context().pages().find((page) => page.url().startsWith('study://algorithms/'));
    await module.getByRole('button', { name: '下一步', exact: true }).click();
    const step = await module.locator('.player-step').innerText();
    const route = module.url();
    assert(step.startsWith('2 /'), step);
    await hub.evaluate(() => window.studyTools.home());
    await hub.evaluate(() => window.studyTools.open('algorithms'));
    assert.equal(bootPages().length, 0);
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).bootActive, false);
    boot = await replay(hub);
    assertCover(await topBounds());
    await boot.keyboard.press('Escape');
    await waitFinished(boot, hub, 5000);
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).active, 'algorithms');
    assert.equal(module.url(), route);
    assert.equal(await module.locator('.player-step').innerText(), step);
    await expect.poll(() => application.evaluate(({ webContents }) => webContents.getFocusedWebContents()?.getURL())).toBe(route);
    await module.getByRole('button', { name: '下一步', exact: true }).click();
    assert((await module.locator('.player-step').innerText()).startsWith('3 /'));
    await hub.evaluate(() => window.studyTools.home());
    return { route, preservedStep: step };
  });

  await check('关闭自动开屏：设置持久化，冷启动不播放且仍可手动重播', async () => {
    await hub.locator('#settings-toggle').click();
    const settings = application.context().pages().find((page) => page.url().endsWith('?settings-overlay'));
    await settings.locator('#boot-settings-enabled').uncheck();
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.bootSettings())).enabled).toBe(false);
    await application.close();
    application = await launch();
    hub = await hubPage();
    await hub.waitForTimeout(800);
    assert.equal(bootPages().length, 0);
    assert.equal((await hub.evaluate(() => window.studyTools.getState())).bootActive, false);
    assert.deepEqual(await hub.evaluate(() => window.studyTools.bootSettings()), { enabled: false, muted: false });
    await hub.locator('#settings-toggle').click();
    const restartedSettings = application.context().pages().find((page) => page.url().endsWith('?settings-overlay'));
    await expect(restartedSettings.locator('#boot-settings-enabled')).not.toBeChecked();
    await restartedSettings.locator('#boot-replay').click();
    boot = await bootPage();
    await expect.poll(() => boot.evaluate(() => document.body.dataset.phase)).toBe('playing');
    await boot.keyboard.press('Escape');
    await waitFinished(boot, hub, 5000);
  });

  await check('重新启用：冷启动恢复 CSS 开屏并保留偏好', async () => {
    await hub.locator('#settings-toggle').click();
    const settings = application.context().pages().find((page) => page.url().endsWith('?settings-overlay'));
    await settings.locator('#boot-settings-enabled').check();
    await expect.poll(async () => (await hub.evaluate(() => window.studyTools.bootSettings())).enabled).toBe(true);
    await application.close();
    application = await launch();
    hub = await hubPage();
    boot = await bootPage();
    await expect.poll(() => boot.evaluate(() => document.body.dataset.phase)).toBe('playing');
    assert.deepEqual(await hub.evaluate(() => window.studyTools.bootSettings()), { enabled: true, muted: false });
    await recordPhase(boot, 'cold-restart');
    await boot.keyboard.press('Escape');
    await waitFinished(boot, hub, 5000);
    await hub.screenshot({ path: path.join(reportDir, 'workbench-final.png') });
  });

  await check('运行期间无未捕获页面异常', async () => assert.deepEqual(pageErrors, []));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (application) {
    try { await application.close(); } catch (error) { logs.push(String(error)); }
  }
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({
    date: new Date().toISOString(), variant, profile, results, samples, phases, pageErrors,
  }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'samples.json'), JSON.stringify(samples, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
}
