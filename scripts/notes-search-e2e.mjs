import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (!buildsReady()) throw new Error('桌面源码构建尚未就绪。');
const reports = inside('artifacts', 'notes-search-e2e');
fs.mkdirSync(reports, { recursive: true });
const run = fs.mkdtempSync(path.join(reports, 'source-'));
const profile = inside(run, 'profile');
const temp = inside(run, 'tmp');
fs.mkdirSync(profile);
fs.mkdirSync(temp);
// Playwright itself allocates temporary files before spawning Electron.
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp;
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));
const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const { createNotesStore, EXPORT_FORMAT, SCHEMA_VERSION } = createRequire(import.meta.url)('../desktop/notes-store.cjs');
const store = createNotesStore({ dataDir: inside(profile, 'notes') });
const subject = '天体物理';
const rows = ['先列出已知量，逐行检查单位。', ...Array.from({ length: 140 }, (_, index) => `第 ${index + 1} 步：根据上一行整理流入和流出。`)];
const longBody = [...rows, '进入稳态后，守恒意味着总流入等于总流出。', '验证结束。'].join('\n');
const save = (title, body, tags, group = '物理') => store.saveNote({ title, body, tags, subject: group });
const titleMatch = await save('守恒方程的边界条件', '从收支平衡推导通量。', ['期中']);
const tagMatch = await save('板书要点整理', '比较闭系统的输入与输出。', ['实验', '单位', '边界', '换算', '守恒', '期中']);
const deepMatch = await save('分段推导记录', longBody, ['期中']);
const extra = await save('课后观察', '周五整理期中提纲。', ['阅读']);
const archive = await save('星图观测日志', '记录观测时段及方位。', ['拓展'], subject);
const otherArchive = await save('水池观测日志', '记录水面高度。', ['拓展']);
await store.deleteNote(archive.id);
await store.deleteNote(otherArchive.id);
const database = () => JSON.parse(fs.readFileSync(inside(profile, 'notes', 'notes.json'), 'utf8')).notes;
const initial = database();
const pageErrors = [];
const checks = [];
let application;
let notes;
let runtimePaths;
let closeSucceeded = false;

async function check(name, action) {
  try {
    const detail = await action();
    checks.push({ name, ok: true, detail });
    console.log('PASS', name);
  } catch (error) {
    checks.push({ name, ok: false, error: error.stack });
    throw error;
  }
}

async function assertDeepSelection(term) {
  const textarea = notes.locator('#note-body');
  await expect(textarea).toBeFocused();
  await expect(textarea).toHaveValue(longBody);
  await expect.poll(() => textarea.evaluate((node) => node.selectionStart)).toBe(longBody.indexOf(term));
  await expect.poll(() => textarea.evaluate((node) => node.value.slice(node.selectionStart, node.selectionEnd))).toBe(term);
  // The hit is on the penultimate line. Its selection and its visibility are independent.
  await expect.poll(() => textarea.evaluate((node) => node.scrollHeight - node.clientHeight - node.scrollTop)).toBeLessThan(55);
  const geometry = await textarea.evaluate((node) => ({
    selectionStart: node.selectionStart, selectionEnd: node.selectionEnd,
    scrollTop: node.scrollTop, clientHeight: node.clientHeight, scrollHeight: node.scrollHeight,
  }));
  assert(geometry.scrollTop > geometry.clientHeight, '长正文必须真正滚动到命中处');
  return geometry;
}

try {
  application = await _electron.launch({
    executablePath: createRequire(inside(benchDir, 'package.json'))('electron'),
    args: [root, `--study-data=${path.relative(root, profile)}`],
    cwd: root, env: localEnv({ TEMP: temp, TMP: temp, TMPDIR: temp }),
  });
  const context = application.context();
  const observe = (page) => page.on('pageerror', (error) => pageErrors.push({ page: page.url(), message: error.message }));
  context.pages().forEach(observe);
  context.on('page', observe);
  runtimePaths = await application.evaluate(({ app }) =>
    Object.fromEntries(['appData', 'userData', 'temp'].map((key) => [key, app.getPath(key)])));
  assert.deepEqual(runtimePaths, { appData: profile, userData: path.join(profile, 'browser'), temp: path.join(profile, 'tmp') });
  const hub = await waitForBoot(application);
  await hub.locator('.module-card[data-id="notes"] .enter-module').click();
  await expect.poll(() => context.pages().some((page) => page.url().startsWith('study://notes/'))).toBe(true);
  notes = context.pages().find((page) => page.url().startsWith('study://notes/'));
  const result = (id) => notes.locator(`.note-item[data-id="${id}"]`);
  const items = notes.locator('.note-item[data-id]');
  const query = notes.locator('#search-input');
  const filter = notes.locator('#subject-filter');
  const count = notes.locator('#search-count');
  const clear = notes.locator('#clear-filters');

  await check('跨字段多词搜索优先展示标题和标签命中，高亮并展示深处片段', async () => {
    await expect(items).toHaveCount(4);
    await query.fill('守恒  期中');
    await expect(items).toHaveCount(3);
    const ids = await items.evaluateAll((nodes) => nodes.map((item) => item.dataset.id));
    assert.deepEqual(new Set(ids.slice(0, 2)), new Set([titleMatch.id, tagMatch.id]));
    assert.equal(ids[2], deepMatch.id);
    await expect(result(titleMatch.id).locator('.item-title mark')).toHaveText('守恒');
    await expect(result(tagMatch.id).locator('.chip.is-match').filter({ hasText: '守恒' })).toBeVisible();
    await expect(result(deepMatch.id).locator('.item-snippet mark')).toHaveText('守恒');
    await expect(result(deepMatch.id).locator('.item-snippet')).toContainText('总流入等于总流出');
    await expect(count).toContainText('3');
    await expect(result(extra.id)).toHaveCount(0);
  });
  await check('鼠标打开正文结果选中命中位置，编辑器滚至可见原文', async () => {
    await result(deepMatch.id).click();
    const geometry = await assertDeepSelection('守恒');
    await notes.screenshot({ path: inside(run, 'results-and-source.png') });
    return geometry;
  });
  await check('仅标题匹配也可打开笔记，Enter 可从预览定位到另一篇的原文', async () => {
    await result(titleMatch.id).click();
    await expect(notes.locator('#note-title')).toHaveValue(titleMatch.title);
    await expect(result(titleMatch.id)).toHaveAttribute('aria-current', 'true');
    await notes.locator('#tab-preview').click();
    await query.fill('稳态');
    await expect(items).toHaveCount(1);
    await query.press('Enter');
    return assertDeepSelection('稳态');
  });
  await check('无结果状态、匹配计数与一键清空搜索及学科筛选', async () => {
    await filter.selectOption('物理');
    await query.fill('并不存在的检索词');
    await expect(items).toHaveCount(0);
    await expect(count).toContainText('0');
    await expect(notes.locator('#empty-search')).toBeVisible();
    await clear.click();
    await expect(query).toHaveValue('');
    await expect(filter).toHaveValue('all');
    await expect(items).toHaveCount(4);
    await expect(notes.locator('#empty-search')).toBeHidden();
    assert.deepEqual(database(), initial, '检索和定位不应改写用户的笔记、时间或回收状态');
  });
  await check('回收站按自定义学科和关键词筛选、无匹配反馈、恢复后回到笔记库', async () => {
    await notes.locator('#tab-trash').click();
    await expect(items).toHaveCount(2);
    await filter.selectOption(subject);
    await query.fill('观测 拓展');
    await expect(items).toHaveCount(1);
    await expect(result(archive.id)).toBeVisible();
    await expect(count).toContainText('1');
    await query.fill('不存在');
    await expect(notes.locator('#empty-search')).toBeVisible();
    await expect(notes.locator('#empty-trash')).toBeHidden();
    await query.fill('星图');
    await result(archive.id).getByRole('button', { name: '恢复', exact: true }).click();
    await expect(result(archive.id)).toHaveCount(0);
    assert(!database().find((note) => note.id === archive.id).deletedAt);
    await clear.click();
    await expect(items).toHaveCount(1);
    await result(otherArchive.id).getByRole('button', { name: '恢复', exact: true }).click();
    await expect(notes.locator('#empty-trash')).toBeVisible();
    await expect(notes.locator('#empty-search')).toBeHidden();
    await notes.locator('#tab-list').click();
    await expect(items).toHaveCount(6);
    await filter.selectOption(subject);
    await expect(items).toHaveCount(1);
    await expect(result(archive.id)).toBeVisible();
    await clear.click();
  });
  await check('桌面最小窗口中可见并可操作搜索、结果及清除按钮', async () => {
    const win = await application.browserWindow(hub);
    await win.evaluate((window) => { window.unmaximize(); window.setSize(1120, 800); });
    await expect.poll(() => win.evaluate((window) => window.getSize()[0])).toBe(1120);
    await query.fill('守恒');
    await expect(items).toHaveCount(3);
    const markInSnippet = await result(deepMatch.id).locator('.item-snippet mark').evaluate((mark) => {
      const box = mark.parentElement.getBoundingClientRect();
      return [...mark.getClientRects()].every((part) => part.width > 0 && part.height > 0 &&
        part.top >= box.top - 1 && part.bottom <= box.bottom + 1 && part.left >= box.left - 1 && part.right <= box.right + 1);
    });
    assert(markInSnippet, '窄窗命中词不能被片段的两行截断遮挡');
    await result(deepMatch.id).click();
    await assertDeepSelection('守恒');
    const geometry = await notes.evaluate(() => {
      const visibleInside = (selector) => {
        const { x, right, width, height } = document.querySelector(selector).getBoundingClientRect();
        return x >= -1 && right <= window.innerWidth + 1 && width > 0 && height > 0;
      };
      return { width: window.innerWidth, pageWidth: document.documentElement.scrollWidth,
        controls: ['#search-input', '#search-count', '#clear-filters', '#subject-filter'].map(visibleInside) };
    });
    assert(geometry.pageWidth <= geometry.width + 1, '笔记页面存在横向溢出');
    assert(geometry.controls.every(Boolean), '搜索筛选控件必须位于可见宽度内');
    await notes.screenshot({ path: inside(run, 'narrow-search.png') });
    await clear.click();
    await expect(items).toHaveCount(6);
    return geometry;
  });
  await check('超过首批的笔记可以直接搜到，显示更多及清除后条数正确', async () => {
    const batchSubject = '复习档案';
    const batch = Array.from({ length: 51 }, (_, i) => ({
      id: `qa_archive_${i + 1}`, title: `档案第${i + 1}篇`, body: i === 50 ? '末页独有关键词' : '整理本周记录。',
      subject: batchSubject, updatedAt: new Date(Date.UTC(2024, 1, 21 - i)).toISOString(),
    }));
    const file = inside(run, 'archive.json');
    fs.writeFileSync(file, JSON.stringify({ format: EXPORT_FORMAT, version: SCHEMA_VERSION, notes: batch }));
    // Pick our fixture in place of a native OS file picker. The preview, confirmation and save are real.
    await application.evaluate(({ dialog }, selected) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected] });
    }, file);
    await notes.locator('#btn-import').click();
    await expect(notes.locator('#import-summary')).toContainText('51');
    await notes.locator('#import-confirm').click();
    await expect(count).toContainText('57');
    await filter.selectOption(batchSubject);
    await expect(count).toContainText('51');
    await expect(items).toHaveCount(50);
    await expect(result(batch[50].id)).toHaveCount(0);
    await query.fill('末页独有关键词');
    await expect(items).toHaveCount(1);
    await expect(result(batch[50].id)).toBeVisible();
    await clear.click();
    await expect(items).toHaveCount(50);
    await filter.selectOption(batchSubject);
    await notes.locator('#more-notes').click();
    await expect(items).toHaveCount(51);
    await expect(result(batch[50].id)).toBeVisible();
    await expect(notes.locator('#more-notes')).toBeHidden();
    await clear.click();
    await expect(items).toHaveCount(50);
    await expect(count).toContainText('57');
  });
  await check('运行期间无未捕获页面异常', () => assert.deepEqual(pageErrors, []));
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    if (application) { await application.close(); closeSucceeded = true; }
  } finally {
    fs.writeFileSync(inside(run, 'result.json'), JSON.stringify({
      profile, runtimePaths, closeSucceeded, checks, pageErrors, ok: !process.exitCode && closeSucceeded,
    }, null, 2));
    console.log(run);
  }
}
