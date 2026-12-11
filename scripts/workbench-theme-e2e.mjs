import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const qa = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron, expect } = qa('@playwright/test');
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const output = inside('artifacts', 'workbench-theme');
const profile = inside('artifacts', 'workbench-theme', `profile-${Date.now()}`);
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));

const screens = {
  algorithms: { route: '/learn', surface: '.app-header', theme: 'data-theme' },
  'c-visualizer': { surface: '.topbar', theme: 'data-theme', editor: true },
  codebench: { route: '/problems', surface: '.sidebar', theme: 'data-theme', ready: '.problem-title' },
  structures: { route: '/lab?chapter=3', surface: '.topbar', theme: 'data-theme' },
  math: { route: '/lab', surface: '.app-header', theme: 'data-math-theme' },
  planner: { route: '/today', surface: '.sidebar', theme: 'data-theme' },
  notes: { surface: '.notes-topbar', ready: '#btn-new' },
  english: { route: '/read', surface: '.fe-topbar', ready: '#reader-body' },
  politics: { route: '/home', surface: '.po-topbar' },
  'c-library': { surface: '.top' },
};
const results = { modules: [], checks: [], errors: [] };
let app, hub, settings;

async function launch() {
  app = await _electron.launch({ executablePath: electron, args: [root, `--study-data=${path.relative(root, profile)}`],
    cwd: root, env: localEnv(), timeout: 45000 });
  const watch = page => page.on('pageerror', error => results.errors.push(`${page.url()} ${error.message}`));
  app.context().pages().forEach(watch);
  app.context().on('page', watch);
  hub = await waitForBoot(app);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 930));
}
async function capture(page, name) {
  await page.screenshot({ path: path.join(output, `${name}.png`), scale: 'css', animations: 'disabled' });
}
async function choose(theme) {
  await hub.locator('#settings-toggle').click();
  settings = app.context().pages().find(page => page.url().endsWith('?settings-overlay'));
  await expect(settings.locator('#workbench-settings')).toBeVisible();
  await settings.locator('#settings-theme').selectOption(theme);
  await expect(settings.locator('#settings-save-status')).toContainText('已保存');
  await expect(hub.locator('html')).toHaveAttribute('data-suite-skin', theme);
  await expect(settings.locator('html')).toHaveAttribute('data-suite-skin', theme);
  await capture(settings, `settings-${theme}`);
  await settings.locator('#settings-done').click();
  await expect(settings.locator('#workbench-settings')).toBeHidden();
}
async function open(id, route = screens[id].route) {
  assert.equal((await hub.evaluate(({ id, route }) => window.studyTools.open(id, route), { id, route })).ok, true, id);
  const match = page => page.url().startsWith(`study://${id}/`) ||
    (id === 'codebench' && page.url().includes(modules.find(module => module.id === id).directory));
  await expect.poll(() => app.context().pages().some(match)).toBe(true);
  const page = app.context().pages().find(match);
  if (id === 'english') await page.locator('#article-list .article-item').first().click();
  return page;
}
async function verify(page, id, theme, screenshot = true) {
  const { surface, theme: localAttribute, editor, ready = surface } = screens[id];
  await expect(page.locator('html')).toHaveAttribute('data-suite-skin', theme);
  if (localAttribute) await expect(page.locator('html')).toHaveAttribute(localAttribute, theme);
  if (editor) {
    await expect(page.locator('.cm-editor')).toBeVisible();
    await expect(page.locator('.cm-editor')).toHaveClass(theme === 'dark' ? /cm-dark|ͼ3/ : /cm-light|ͼ2/);
  }
  await expect(page.locator(ready).first()).toBeVisible();
  const measure = () => page.locator(surface).first().evaluate(node => {
    const root = getComputedStyle(document.documentElement);
    const context = document.createElement('canvas').getContext('2d');
    const rgb = color => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = color;
      context.fillRect(0, 0, 1, 1);
      return [...context.getImageData(0, 0, 1, 1).data];
    };
    return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth, scheme: root.colorScheme,
      page: rgb(getComputedStyle(document.body).backgroundColor), panel: rgb(getComputedStyle(node).backgroundColor),
      expectedPage: rgb(root.getPropertyValue('--suite-page').trim()), expectedPanel: rgb(root.getPropertyValue('--suite-panel').trim()) };
  });
  const matchesPalette = metrics => [[metrics.page, metrics.expectedPage], [metrics.panel, metrics.expectedPanel]].every(
    ([color, expected]) => color.slice(0, 3).every((channel, index) => Math.abs(channel - expected[index]) <= 2),
  );
  await expect.poll(async () => matchesPalette(await measure()), { message: `${id} ${theme} surfaces` }).toBe(true);
  const metrics = await measure();
  assert.equal(metrics.scheme, theme, id);
  assert(metrics.scrollWidth <= metrics.width + 1, `${id}: page has horizontal overflow`);
  if (screenshot) await capture(page, `${id}-${theme}`);
  return metrics;
}

try {
  await launch();
  await expect(hub.locator('html')).toHaveAttribute('data-suite-skin', 'dark');
  await expect(hub.locator('#workspace-wallpaper')).toBeVisible();
  await capture(hub, 'hub-dark');
  // Open half of the modules first so light-mode coverage includes cached and cold starts.
  for (const id of Object.keys(screens).slice(0, 5)) {
    const page = await open(id);
    results.modules.push({ id, theme: 'dark', ...await verify(page, id, 'dark') });
    await expect(hub.locator('#workspace-wallpaper')).toBeHidden();
    console.log(`PASS ${id} dark`);
  }
  await choose('light');
  for (const id of Object.keys(screens)) {
    const page = await open(id);
    if (id === 'planner') {
      await page.locator('#quick-input').fill('今天复习单链表');
      await page.locator('#quick-input').press('Enter');
      await expect(page.getByRole('button', { name: '查看任务：复习单链表', exact: true })).toBeVisible();
    }
    if (id === 'notes') {
      await page.locator('#btn-new').click();
      await page.locator('#note-title').fill('单链表学习笔记');
      await page.locator('#note-body').fill('## 删除节点\n\n先连接前驱与后继，再释放目标节点。\n\n```c\np->next = q->next;\nfree(q);\n```');
      await page.locator('#tab-split').click();
      await expect(page.locator('#body-preview')).toContainText('删除节点');
    }
    results.modules.push({ id, theme: 'light', ...await verify(page, id, 'light') });
    console.log(`PASS ${id} light`);
  }
  const practice = await open('codebench');
  await practice.getByRole('searchbox', { name: '搜索题目' }).fill('回文');
  await practice.getByRole('link', { name: '回文数判断', exact: true }).click();
  await expect(practice.locator('.cm-editor').first()).toBeVisible();
  await expect(practice.locator('.cm-editor').first()).not.toHaveClass(/cm-dark/);
  const structures = await open('structures');
  await structures.getByRole('button', { name: '按下标删除 deleteAt(pos)', exact: true }).click();
  await expect(structures.locator('.pointer-scene')).toBeVisible();
  await structures.getByRole('button', { name: '放大画布' }).click();
  await expect(structures.locator('dialog:modal')).toBeVisible();
  await capture(structures, 'structures-light-expanded');
  await structures.keyboard.press('Escape');
  await expect(structures.locator('dialog:modal')).toHaveCount(0);
  const math = await open('math', '/space');
  await expect(math.locator('.space-canvas canvas')).toBeVisible();
  await expect(math.locator('html')).toHaveAttribute('data-math-theme', 'light');
  await hub.locator('#reload').click();
  await expect(math.locator('.space-canvas canvas')).toBeVisible();
  await expect(math.locator('html')).toHaveAttribute('data-suite-skin', 'light');
  results.checks.push('编程练习编辑器、链表放大和键盘退出、数学跨文档导航和宿主重新加载');

  await hub.evaluate(() => window.studyTools.home());
  await expect(hub.locator('#workspace-wallpaper')).toBeVisible();
  await capture(hub, 'hub-light');
  await hub.locator('#agnes-toggle').click();
  const assistant = app.context().pages().find(page => page.url().endsWith('/assistant.html'));
  await expect(assistant.locator('#chat')).toBeVisible();
  await expect(assistant.locator('html')).toHaveAttribute('data-suite-skin', 'light');
  await capture(assistant, 'assistant-light');
  await app.close();
  app = undefined;
  await launch();
  await expect(hub.locator('html')).toHaveAttribute('data-suite-skin', 'light');
  await verify(await open('planner'), 'planner', 'light', false);
  results.checks.push('总览背景恢复、助手同步、重启恢复统一主题');

  await choose('dark');
  for (const id of Object.keys(screens).slice(5)) {
    const page = await open(id);
    if (id === 'notes') {
      await page.getByText('单链表学习笔记', { exact: true }).click();
      await page.locator('#tab-split').click();
    }
    results.modules.push({ id, theme: 'dark', ...await verify(page, id, 'dark') });
    console.log(`PASS ${id} dark`);
  }
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
  await hub.locator('#agnes-toggle').click();
  results.narrow = [];
  for (const id of Object.keys(screens)) {
    const page = await open(id);
    const dimensions = await page.evaluate(() => ({ width: innerWidth, scrollWidth: document.documentElement.scrollWidth }));
    assert(dimensions.width < 900 && dimensions.scrollWidth <= dimensions.width + 1, `${id} ${JSON.stringify(dimensions)}`);
    results.narrow.push({ id, ...dimensions });
  }
  results.checks.push('1120 px 窗口打开助手后，十个模块无页面横向溢出');
  assert.deepEqual(results.errors, []);
} finally {
  if (app) await app.close();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(results, null, 2));
}
