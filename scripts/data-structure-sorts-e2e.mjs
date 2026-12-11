import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const qa = createRequire(inside('2026_9-21_AlgoPlayground/package.json'));
const { _electron, expect } = qa('@playwright/test');
const electron = createRequire(path.join(benchDir, 'package.json'))('electron');
const output = inside('artifacts', 'data-structure-sorts');
const profile = path.join(output, `profile-${Date.now()}`);
fs.mkdirSync(profile, { recursive: true });
fs.writeFileSync(path.join(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const app = await _electron.launch({ executablePath: electron, args: [root, `--study-data=${path.relative(root, profile)}`],
  cwd: root, env: localEnv(), timeout: 45000 });
const errors = [], checked = [];
let lab;

try {
  const hub = await waitForBoot(app);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1440, 930));
  async function open(route) {
    assert.equal((await hub.evaluate(route => window.studyTools.open('structures', route), route)).ok, true);
    const findLab = () => app.context().pages().find(page => page.url().startsWith('study://structures/'));
    await expect.poll(() => Boolean(findLab())).toBe(true);
    if (!lab) findLab().on('pageerror', error => errors.push(error.message));
    lab = findLab();
    await lab.waitForURL(url => url.hash === `#${route}`);
  }
  const capture = name => lab.screenshot({ path: path.join(output, name + '.png'), scale: 'css', animations: 'disabled' });
  const required = [
    ['insertion', '直接插入排序'], ['binary-insertion', '折半插入排序'], ['shell', '希尔排序'], ['bubble', '冒泡排序'],
    ['quick', '快速排序'], ['selection', '简单选择排序'], ['heap', '堆排序'], ['radix', '基数排序'],
  ];
  await open('/course/13?section=animation');
  for (const [id, name] of required) {
    await expect(lab.getByRole('link', { name, exact: true })).toHaveAttribute('href', `#/lab?chapter=13&sort=${id}`);
  }
  await expect(lab.getByRole('link', { name: '归并排序', exact: true })).toBeVisible();
  await lab.getByRole('link', { name: '折半插入排序', exact: true }).click();
  const sort = lab.getByRole('combobox', { name: '选择排序算法' });
  const data = lab.getByRole('textbox', { name: '数据（空格分隔，≤40 个）' });
  const next = lab.getByRole('button', { name: '下一步', exact: true });
  const slider = lab.getByRole('slider', { name: '跳转到指定步' });
  const step = lab.locator('.pb-step-copy strong');
  const values = () => lab.locator('.bar-value').allTextContents();
  await expect(sort).toHaveValue('binary-insertion');

  await data.fill('1 3 5 7 9 0 3 -2');
  await next.click();
  for (let i = 0; i < 40 && !/中点.*5 > key = 0/.test(await step.textContent()); i++) await next.click();
  await expect(step).toHaveText(/中点.*5 > key = 0/);
  await expect(lab.locator('.bar-range-caption')).toHaveText('剩余候选下标 [0, 1]');
  await expect(lab.getByRole('region', { name: '变量监视' }).getByRole('cell', { name: 'mid', exact: true })).toBeVisible();
  await expect(lab.locator('.code-line.active')).toContainText('high = mid - 1');
  await capture('折半插入排序');
  for (let i = 0; i < 6 && !/(右移)/.test(await step.textContent()); i++) await next.click();
  await expect(step).toHaveText(/右移/);
  await expect(lab.locator('.code-line.active')).toContainText('a[j + 1] = a[j]');
  await slider.press('End');
  assert.deepEqual(await values(), ['-2', '0', '1', '3', '3', '5', '7', '9']);

  await data.fill('4 1 4 0 2');
  for (const [id, name] of required) {
    await expect(sort.locator(`option[value="${id}"]`)).toHaveText(new RegExp(`^${name}`));
    await sort.selectOption(id);
    await slider.press('End');
    assert.deepEqual(await values(), ['0', '1', '2', '4', '4'], name);
    checked.push(name);
  }

  await open('/course/13?section=animation');
  await lab.getByRole('link', { name: '并排对比排序', exact: true }).click();
  await lab.getByRole('checkbox', { name: '归并排序', exact: true }).uncheck();
  await lab.getByRole('checkbox', { name: '折半插入排序', exact: true }).check();
  await expect(lab.locator('.cmp-track').filter({ hasText: '折半插入排序' })).toBeVisible();
  await slider.press('End');
  for (const track of await lab.locator('.cmp-track').all()) {
    assert.deepEqual(await track.locator('.bar-value').allTextContents(), ['1', '2', '3', '5', '6', '7', '8', '9']);
  }
  await open('/search');
  await lab.getByRole('textbox', { name: '全局搜索' }).fill('折半插入');
  await lab.locator('.search-hit[href$="sort=binary-insertion"]').click();
  await expect(sort).toHaveValue('binary-insertion');
  assert.deepEqual(errors, []);
  console.log(`PASS ${checked.length} 种排序、折半插入 C 行与候选区间、课程与搜索直达、并排对比`);
} finally {
  await app.close();
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ checked, errors }, null, 2));
}
