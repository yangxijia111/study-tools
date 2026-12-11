import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (process.argv.includes('--packaged')) throw new Error('此专项使用源码版与隔离学习数据。');
const require = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const reportDir = inside('artifacts/math-curve-popover', runId);
const profile = path.join(reportDir, 'profile');
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const results = [];
const pageErrors = [];
const consoleErrors = [];
const logs = [];
let app;
let math;

async function check(name, task) {
  const start = Date.now();
  try {
    const detail = await task();
    results.push({ name, ok: true, durationMs: Date.now() - start, detail });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error: error.stack });
    if (math) await math.screenshot({ path: path.join(reportDir, 'failure.png') }).catch(() => {});
    throw error;
  }
}

async function setScene(expressions, viewport = { xMin: -1.6, xMax: 1.6, yMin: -2, yMax: 3.8 }) {
  const snapshot = {
    version: 1, mode: 'graph', parameters: {}, viewport,
    expressions: expressions.map(([id, latex]) => ({ id, rawLatex: latex, lastValidLatex: latex, visible: true })),
  };
  await math.evaluate((value) => sessionStorage.setItem('math-curve-qa-scene', JSON.stringify(value)), snapshot);
  await math.reload();
  await expect(math.locator('.graph-board svg')).toBeVisible();
  for (const [id] of expressions) await expect(math.locator(`path[data-expression-id="${id}"]`).first()).toBeVisible();
  await math.locator('.graph-board').scrollIntoViewIfNeeded();
  await expect(math.getByLabel('当前视口', { exact: true })).toHaveAttribute('data-x-min', String(viewport.xMin));
}

async function pixel(x, y) {
  await math.locator('.graph-board').scrollIntoViewIfNeeded();
  return math.evaluate(({ x, y }) => {
    const rect = document.querySelector('.graph-board').getBoundingClientRect();
    const viewport = JSON.parse(localStorage.getItem('mathviz.snapshot.v1')).viewport;
    return {
      x: rect.left + (x - viewport.xMin) / (viewport.xMax - viewport.xMin) * rect.width,
      y: rect.top + (viewport.yMax - y) / (viewport.yMax - viewport.yMin) * rect.height,
    };
  }, { x, y });
}

async function moveTo(x, y, offsetY = 0) {
  const target = await pixel(x, y);
  await math.mouse.move(target.x, target.y + offsetY);
  return target;
}

const coordinate = () => math.locator('.graph-curve-coordinate');
const expression = () => math.locator('.graph-curve-expression');
async function expectCoordinate(id, x, y, tolerance = 0.025) {
  await expect(coordinate()).toBeVisible();
  await expect(coordinate()).toHaveAttribute('data-expression-id', id);
  const text = await coordinate().innerText();
  const numbers = text.match(/[-+−]?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi)?.map(value => Number(value.replace('−', '-')));
  assert(numbers?.length >= 2, `坐标浮窗未包含数值 ${text}`);
  assert(Math.abs(numbers[0] - x) < tolerance, `x 坐标 ${numbers[0]} 与 ${x} 不符`);
  assert(Math.abs(numbers[1] - y) < tolerance, `y 坐标 ${numbers[1]} 与 ${y} 不符`);
  return { text, x: numbers[0], y: numbers[1] };
}

async function checkBounds(kind = 'expression') {
  return math.evaluate((kind) => {
    const panel = document.querySelector('.graph-stage').getBoundingClientRect();
    const anchor = document.querySelector(kind === 'coordinate' ? '.graph-curve-coordinate' : '.graph-curve-expression');
    const node = anchor.closest('.graph-curve-popover') || anchor;
    const bounds = node.getBoundingClientRect();
    return {
      width: bounds.width, height: bounds.height,
      inside: bounds.left >= panel.left - 1 && bounds.right <= panel.right + 1 && bounds.top >= panel.top - 1 && bounds.bottom <= panel.bottom + 1,
      pointerEvents: getComputedStyle(node).pointerEvents,
    };
  }, kind);
}

try {
  app = await _electron.launch({ executablePath: electron,
    args: [root, `--study-data=${path.relative(root, profile)}`], cwd: root, env: localEnv(), timeout: 45000 });
  app.process().stdout?.on('data', data => logs.push(String(data)));
  app.process().stderr?.on('data', data => logs.push(String(data)));
  app.context().on('page', page => {
    page.on('pageerror', error => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', message => {
      if (message.type() === 'error') consoleErrors.push({ url: page.url(), message: message.text() });
    });
  });
  const hub = await waitForBoot(app, 45000);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1400, 1000));
  assert((await hub.evaluate(() => window.studyTools.open('math', '/lab'))).ok);
  await expect.poll(() => app.context().pages().some(page => page.url().startsWith('study://math/'))).toBe(true);
  math = app.context().pages().find(page => page.url().startsWith('study://math/'));
  await math.addInitScript(() => {
    const scene = sessionStorage.getItem('math-curve-qa-scene');
    if (scene) localStorage.setItem('mathviz.snapshot.v1', scene);
  });

  await check('曲线上悬停显示对应坐标，离开曲线隐藏且全局坐标继续更新', async () => {
    await setScene([['qa-acos', '\\arccos(x)'], ['qa-asin', '\\arcsin(x)']]);
    await moveTo(0.5, Math.acos(0.5));
    const onCurve = await expectCoordinate('qa-acos', 0.5, Math.acos(0.5));
    await math.screenshot({ path: path.join(reportDir, '01-hover-coordinate.png') });
    await moveTo(0.5, Math.acos(0.5), 4);
    await expect(coordinate()).toHaveAttribute('data-expression-id', 'qa-acos');
    await expect.poll(async () => {
      const x = Number(await coordinate().getAttribute('data-x'));
      const y = Number(await coordinate().getAttribute('data-y'));
      return Math.abs(y - Math.acos(x));
    }).toBeLessThan(1e-6);
    await moveTo(1.4, 2.4);
    await expect(coordinate()).not.toBeVisible();
    const readout = math.getByLabel('指针坐标', { exact: true });
    await expect.poll(async () => {
      const values = (await readout.innerText()).match(/-?\d+(?:\.\d+)?/g)?.map(Number);
      return values?.length === 2 && Math.abs(values[0] - 1.4) < 0.025 && Math.abs(values[1] - 2.4) < 0.025;
    }).toBe(true);
    return { onCurve, globalReadout: await readout.innerText() };
  });

  await check('点击区分 arccos 和 arcsin，表达式浮窗紧凑并留在对应函数旁', async () => {
    const asinPoint = await moveTo(0.5, Math.asin(0.5));
    await expectCoordinate('qa-asin', 0.5, Math.asin(0.5));
    await math.mouse.click(asinPoint.x, asinPoint.y);
    await expect(expression()).toBeVisible();
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-asin');
    await expect(expression()).toContainText(/arcsin|asin/);
    await moveTo(1.4, 2.4);
    await expect(coordinate()).not.toBeVisible();
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-asin');
    const acosPoint = await moveTo(-0.4, Math.acos(-0.4));
    await math.mouse.click(acosPoint.x, acosPoint.y);
    await expect(expression()).toHaveCount(1);
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-acos');
    await expect(expression()).toContainText(/arccos|acos/);
    const bounds = await checkBounds();
    assert(bounds.inside);
    assert(bounds.width <= 300 && bounds.height <= 120, JSON.stringify(bounds));
    await math.screenshot({ path: path.join(reportDir, '02-click-expression.png') });
    return bounds;
  });

  await check('端点与窄窗口中的浮窗留在绘图区内', async () => {
    await moveTo(-1, Math.PI);
    await expectCoordinate('qa-acos', -1, Math.PI, 0.04);
    let bounds = await checkBounds('coordinate');
    assert(bounds.inside, JSON.stringify(bounds));
    const initialWidth = (await math.locator('.graph-board').boundingBox()).width;
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 800));
    await expect.poll(async () => (await math.locator('.graph-board').boundingBox()).width).not.toBe(initialWidth);
    const target = await moveTo(0.8, Math.acos(0.8));
    await expectCoordinate('qa-acos', 0.8, Math.acos(0.8), 0.04);
    await math.mouse.click(target.x, target.y);
    bounds = await checkBounds();
    assert(bounds.inside && bounds.width <= 300, JSON.stringify(bounds));
    await math.screenshot({ path: path.join(reportDir, '03-narrow.png') });
    return bounds;
  });

  await check('Esc、空白点击与拖动关闭表达式，拖动不误触曲线点击', async () => {
    await math.keyboard.press('Escape');
    await expect(expression()).not.toBeVisible();
    const target = await moveTo(0.4, Math.acos(0.4));
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toBeVisible();
    const blank = await pixel(1.4, 2.4);
    await math.mouse.click(blank.x, blank.y);
    await expect(expression()).not.toBeVisible();
    const start = await moveTo(0.4, Math.acos(0.4));
    await math.mouse.down();
    await math.mouse.move(start.x + 65, start.y + 25, { steps: 8 });
    await math.mouse.up();
    await expect(expression()).not.toBeVisible();
  });

  await check('缩放后重新命中实际曲线，退出绘图区隐藏坐标浮窗', async () => {
    await setScene([['qa-acos', '\\arccos(x)'], ['qa-asin', '\\arcsin(x)']]);
    const target = await moveTo(0.4, Math.acos(0.4));
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toBeVisible();
    await math.getByRole('button', { name: '放大图像', exact: true }).click();
    await expect(expression()).not.toBeVisible();
    await expect(math.getByLabel('当前视口', { exact: true })).not.toHaveAttribute('data-x-min', '-1.6');
    await expect.poll(async () => JSON.parse(await math.evaluate(() => localStorage.getItem('mathviz.snapshot.v1'))).viewport.xMin).not.toBe(-1.6);
    await moveTo(0.5, Math.asin(0.5));
    await expectCoordinate('qa-asin', 0.5, Math.asin(0.5), 0.04);
    const graph = await math.locator('.graph-board').boundingBox();
    await math.mouse.move(graph.x - 8, graph.y + 20);
    await expect(coordinate()).not.toBeVisible();
  });

  await check('拖出画布并在外部松开后，重新进入仍可悬停和点击曲线', async () => {
    await setScene([['qa-acos', '\\arccos(x)'], ['qa-asin', '\\arcsin(x)']]);
    const start = await pixel(1.4, 2.4);
    const bounds = await math.locator('.graph-board').boundingBox();
    await math.mouse.move(start.x, start.y);
    await math.mouse.down();
    await math.mouse.move(bounds.x + bounds.width + 10, start.y + 15, { steps: 6 });
    await math.mouse.up();
    await expect(expression()).not.toBeVisible();
    await expect.poll(async () => {
      const saved = JSON.parse(await math.evaluate(() => localStorage.getItem('mathviz.snapshot.v1'))).viewport;
      const displayed = Number(await math.getByLabel('当前视口', { exact: true }).getAttribute('data-x-min'));
      return Math.abs(saved.xMin - displayed);
    }).toBeLessThan(1e-9);
    const target = await moveTo(0.5, Math.asin(0.5));
    await expectCoordinate('qa-asin', 0.5, Math.asin(0.5), 0.04);
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-asin');
  });

  await check('无效草稿仍对应上次合法曲线，不显示错误表达式', async () => {
    await setScene([['qa-acos', '\\arccos(x)']]);
    let target = await moveTo(0.5, Math.acos(0.5));
    await math.mouse.click(target.x, target.y);
    await math.locator('math-field').first().evaluate(field => {
      field.value = 'x+';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await expect(math.getByText(/已保留上次合法结果/)).toBeVisible();
    if (await expression().isVisible()) await expect(expression()).not.toContainText('x+');
    target = await moveTo(0.5, Math.acos(0.5));
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-acos');
    await expect(expression()).toContainText(/arccos|acos/);
    await expect(expression()).not.toContainText('x+');
  });

  await check('正切间断处与定义域外的空白位置不会出现坐标浮窗', async () => {
    await setScene([['qa-tan', '\\tan(x)']], { xMin: -2, xMax: 2, yMin: -4, yMax: 4 });
    await moveTo(Math.PI / 2, 0);
    await expect(coordinate()).not.toBeVisible();
    await moveTo(0.3, Math.tan(0.3));
    await expectCoordinate('qa-tan', 0.3, Math.tan(0.3), 0.04);
    await setScene([['qa-acos', '\\arccos(x)']]);
    await moveTo(1.4, 0.3);
    await expect(coordinate()).not.toBeVisible();
  });

  await check('长表达式浮窗适配内容并受绘图区宽度限制', async () => {
    const latex = Array.from({ length: 14 }, (_, index) => `\\sin(${index + 1}x)`).join('+');
    await setScene([['qa-long', latex]], { xMin: -2, xMax: 2, yMin: -4, yMax: 4 });
    const target = await moveTo(0, 0);
    await expectCoordinate('qa-long', 0, 0, 0.04);
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-long');
    const bounds = await checkBounds();
    assert(bounds.inside && bounds.width <= 300 && bounds.height <= 120, JSON.stringify(bounds));
    await math.screenshot({ path: path.join(reportDir, '04-long-expression.png') });
    return bounds;
  });

  await check('90 项表达式保持小浮窗和绘图区边界', async () => {
    const latex = Array.from({ length: 90 }, (_, index) => `\\sin(${index + 1}x)`).join('+');
    assert(latex.length < 2048);
    await setScene([['qa-very-long', latex]], { xMin: -2, xMax: 2, yMin: -4, yMax: 4 });
    const target = await moveTo(0, 0);
    await expectCoordinate('qa-very-long', 0, 0, 0.04);
    await math.mouse.click(target.x, target.y);
    await expect(expression()).toHaveAttribute('data-expression-id', 'qa-very-long');
    const bounds = await checkBounds();
    assert(bounds.inside && bounds.width <= 300 && bounds.height <= 120, JSON.stringify(bounds));
    await math.screenshot({ path: path.join(reportDir, '05-very-long-expression.png') });
    return { latexLength: latex.length, ...bounds };
  });

  await check('无未捕获异常和新增控制台错误', async () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  if (app) await app.close().catch(error => { logs.push(error.stack); process.exitCode = 1; });
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ runId, sourceOnly: true,
    profile, results, pageErrors, consoleErrors }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'electron.log'), logs.join(''));
  console.log(`${results.filter(result => result.ok).length}/${results.length} checks passed. ${reportDir}`);
}
