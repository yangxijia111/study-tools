import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

if (!buildsReady()) throw new Error('工作台构建尚未就绪。');
const reportRoot = inside('artifacts', 'mini-games-e2e');
fs.mkdirSync(reportRoot, { recursive: true });
const reportDir = fs.mkdtempSync(path.join(reportRoot, 'source-'));
const profile = inside(reportDir, 'profile');
const temp = inside(reportDir, 'tmp');
fs.mkdirSync(profile);
fs.mkdirSync(temp);
for (const key of ['TEMP', 'TMP', 'TMPDIR']) process.env[key] = temp;
fs.writeFileSync(inside(profile, 'boot-animation.json'), JSON.stringify({ enabled: false, muted: true }));

const require = createRequire(inside(modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const executablePath = createRequire(inside(benchDir, 'package.json'))('electron');
const lobbyUrl = 'study://mini-games/';
const englishUrl = lobbyUrl + 'english';
const cUrl = lobbyUrl + 'c/index.html';
const dataStructuresUrl = lobbyUrl + 'data-structures/index.html';
const trainingUrl = lobbyUrl + 'data-structures/practice.html';
const pageErrors = [];
const failedRequests = [];
const checks = [];
const runtimePaths = [];
let application;
let shutdowns = 0;

async function check(name, action) {
  try {
    const result = await action();
    checks.push({ name, ok: true, result });
    console.log('PASS', name);
  } catch (error) {
    checks.push({ name, ok: false, error: error.stack });
    throw error;
  }
}

async function launchWorkbench() {
  application = await _electron.launch({
    executablePath,
    args: [root, `--study-data=${path.relative(root, profile)}`],
    cwd: root,
    env: localEnv({ TEMP: temp, TMP: temp, TMPDIR: temp }),
  });
  const context = application.context();
  const observe = (page) => page.on('pageerror', (error) => {
    pageErrors.push({ page: page.url(), error: error.message });
  });
  context.pages().forEach(observe);
  context.on('page', observe);
  context.on('response', (response) => {
    if (response.url().startsWith(lobbyUrl) && response.status() >= 400) {
      failedRequests.push({ url: response.url(), status: response.status() });
    }
  });
  const paths = await application.evaluate(({ app }) =>
    Object.fromEntries(['appData', 'userData', 'temp'].map((key) => [key, app.getPath(key)])));
  assert.deepEqual(paths, { appData: profile, userData: path.join(profile, 'browser'), temp: path.join(profile, 'tmp') });
  runtimePaths.push(paths);
  return waitForBoot(application);
}

async function closeWorkbench() {
  if (!application) return;
  const closing = application;
  await closing.close();
  application = null;
  shutdowns++;
}

async function openLobby(hub) {
  const tabs = hub.locator('#tabs');
  const tab = tabs.locator('button[data-module="mini-games"]');
  await expect(tabs.locator('button:last-child')).toHaveAttribute('data-module', 'mini-games');
  await expect(tab).toHaveAccessibleName('小游戏');
  await tab.click();
  await expect(tab).toHaveAttribute('aria-current', 'page');
  const pages = () => application.context().pages();
  await expect.poll(() => pages().some((page) => page.url() === lobbyUrl)).toBe(true);
  const lobby = pages().find((page) => page.url() === lobbyUrl);
  await expect(lobby.getByRole('heading', { name: '英语小游戏', exact: true })).toBeVisible();
  await expect(lobby.getByRole('heading', { name: 'C 语言小游戏', exact: true })).toBeVisible();
  await expect(lobby.getByRole('heading', { name: '数据结构小游戏', exact: true })).toBeVisible();
  return lobby;
}

function gameLink(lobby, title) {
  return lobby.locator('article').filter({ has: lobby.getByRole('heading', { name: title, exact: true }) })
    .getByRole('link', { name: '开始游戏', exact: true });
}

async function startEnglish(lobby) {
  await gameLink(lobby, '英语小游戏').click();
  await expect(lobby).toHaveURL(englishUrl);
  await expect(lobby.getByRole('heading', { name: '今天想去哪里？' })).toBeVisible();
}

async function startC(lobby) {
  await gameLink(lobby, 'C 语言小游戏').click();
  await expect(lobby).toHaveURL(cUrl);
  await expect(lobby.getByRole('heading', { name: '浮岛远征', exact: true })).toBeVisible();
  await expect(lobby.locator('#island-name')).toHaveText('变量海岸');
}

async function startDataStructures(lobby) {
  await gameLink(lobby, '数据结构小游戏').click();
  await expect(lobby).toHaveURL(dataStructuresUrl);
  await expect(lobby.locator('#district-name')).toHaveText('载荷广场');
}

const firstLevel = '.path-card[data-action="start"][data-region="0"][data-level="0"]';
const secondLevel = '.path-card[data-action="start"][data-region="0"][data-level="1"]';
const firstBridge = '[data-gate="variables-first-bridge"]';
const firstChest = '[data-entity="variables-chest-1"]';
const arrayBridge = '[data-gate="array-bridge-1"]';
const savedProgress = (page, key) => page.evaluate((saveKey) => JSON.parse(localStorage.getItem(saveKey)), key);
const savedEnglish = (page) => savedProgress(page, 'wordwild_save_v1');
const savedC = (page) => savedProgress(page, 'c-adventure-save-v1');
const savedDataStructures = (page) => savedProgress(page, 'ds-exploration-save-v1');

try {
  const hub = await launchWorkbench();
  let lobby;
  await check('工作台最后一项为小游戏，大厅展示三种小游戏入口', async () => {
    lobby = await openLobby(hub);
    await lobby.screenshot({ path: inside(reportDir, 'lobby.png') });
  });
  await check('大厅开始游戏，原游戏与本地地图成功渲染', async () => {
    const windowCount = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    await startEnglish(lobby);
    assert.equal(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount);
    const map = lobby.locator('img[src="assets/world-map.svg"]');
    await expect(map).toBeVisible();
    assert(await map.evaluate((image) => image.complete && image.naturalWidth > 0), '地图插画未加载');
    await expect(lobby.locator(secondLevel)).toBeDisabled();
    await lobby.screenshot({ path: inside(reportDir, 'english-game.png') });
  });
  await check('首关五题作答、三星结算、解锁下一关并写入存档', async () => {
    const words = await lobby.evaluate(() => globalThis.WORDWILD_CONTENT.regions[0].words);
    await lobby.locator(firstLevel).click();
    for (let index = 0; index < 5; index++) {
      const prompt = await lobby.locator('#quest-title').textContent();
      const clue = prompt.match(/“([^”]+)”/)?.[1];
      const target = words.find((word) => word.zh === clue);
      assert(target, `内置词表找不到题干：${prompt}`);
      await lobby.locator('[data-action="choose"]').filter({
        has: lobby.getByText(target.en, { exact: true }),
      }).click();
      await expect(lobby.locator('.answer-option.is-right[aria-pressed="true"]')).toHaveCount(1);
      await lobby.locator('[data-action="next"]').click();
    }
    await expect(lobby.getByRole('heading', { name: '完美通关，满天都是星星！' })).toBeVisible();
    await expect(lobby.locator('.result-stars')).toHaveAttribute('aria-label', '3 颗星');
    await lobby.screenshot({ path: inside(reportDir, 'level-complete.png') });
    await lobby.locator('[data-action="result-close"]').click();
    await expect(lobby.locator(secondLevel)).toBeEnabled();
    const progress = await savedEnglish(lobby);
    assert(progress.completed.includes('forest-1'));
    assert(progress.xp > 0 && progress.gems > 0);
    return { completed: progress.completed, xp: progress.xp, gems: progress.gems };
  });
  await check('第二关听力有英文文字线索，示例远征与120词词典可用', async () => {
    await lobby.locator(secondLevel).click();
    await lobby.locator('[data-action="listen-text"]').click();
    await expect(lobby.locator('.listen-clue span')).toBeVisible();
    await lobby.locator('[data-action="quit"]').click();
    await lobby.locator('[data-action="quit-confirm"]').click();
    await lobby.getByRole('button', { name: '进入基础词汇示例远征' }).click();
    await expect(lobby.locator('#page-title')).toHaveText('基础词汇示例远征');
    await lobby.getByRole('tab', { name: '120词示例词典' }).click();
    await expect(lobby.locator('#exam-dictionary-results')).toContainText('找到 120 个词');
    await lobby.screenshot({ path: inside(reportDir, 'exam-dictionary.png') });
    await lobby.locator('#exam-dictionary-search').fill('abandon');
    await expect(lobby.locator('.exam-word-row strong').first()).toContainText('abandon');
  });
  await check('从英语返回大厅，在同一桌面窗口打开 C 语言浮岛远征', async () => {
    await hub.locator('#back').click();
    await expect(lobby).toHaveURL(lobbyUrl);
    const windowCount = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    await startC(lobby);
    assert.equal(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount);
    await expect(lobby.locator('.tile').first()).toBeVisible();
    await expect(lobby.locator(firstBridge)).toHaveClass(/\bclosed\b/);
    await lobby.screenshot({ path: inside(reportDir, 'c-game.png') });
  });
  await check('C 语言游戏通过走路、变量赋值、修桥和开箱写入真实存档', async () => {
    const world = lobby.locator('#world-viewport');
    await world.press('ArrowRight');
    await world.press('ArrowRight');
    await lobby.getByRole('button', { name: '电量浮桥', exact: true }).click();
    await expect(lobby.getByRole('dialog', { name: '电量浮桥' })).toBeVisible();
    const commands = await lobby.evaluate(() => globalThis.CL.Facilities.guide('variables-1'));
    assert.equal(commands.length, 4);
    for (const { type, ...fields } of commands) {
      const form = lobby.locator(`form[data-tool="${type}"]`);
      for (const [name, value] of Object.entries(fields)) {
        const input = form.locator(`[name="${name}"]`);
        // The current operand selector hides fields unused by this expression.
        if (!await input.isVisible()) continue;
        if (await input.evaluate((node) => node.tagName === 'SELECT')) await input.selectOption(String(value));
        else await input.fill(String(value));
      }
      await form.getByRole('button', { name: '执行赋值' }).click();
      await expect(lobby.locator('#facility-feedback')).not.toHaveAttribute('data-kind', 'blocked');
    }
    await expect(lobby.getByText('修复成功 · 新的道路已连通')).toBeVisible();
    await lobby.screenshot({ path: inside(reportDir, 'c-bridge-repaired.png') });
    await lobby.getByRole('button', { name: '回到岛上' }).click();
    await expect(lobby.locator(firstBridge)).toHaveClass(/\bopen\b/);
    await world.press('ArrowDown');
    for (let step = 0; step < 5; step++) await world.press('ArrowRight');
    await lobby.getByRole('button', { name: '桥头补给箱', exact: true }).click();
    await expect(lobby.locator('.reward-panel')).toBeVisible();
    await lobby.getByRole('button', { name: '收好宝藏，继续探索' }).click();
    await expect(lobby.locator(firstChest)).toHaveClass(/\bopen\b/);
    await expect(lobby.locator('#save-status')).toHaveAttribute('data-ok', 'true');
    const progress = await savedC(lobby);
    assert(progress.world.completedFacilities.includes('variables-1'));
    assert(progress.claims.includes('chest:variables-chest-1'));
    assert(progress.player.xp > 0 && progress.coins > 0);
    return { facilities: progress.world.completedFacilities, claims: progress.claims, xp: progress.player.xp, coins: progress.coins };
  });
  await check('从 C 语言返回大厅，打开重启数据城并用顺序表修复第一座桥', async () => {
    await hub.locator('#back').click();
    await expect(lobby).toHaveURL(lobbyUrl);
    const windowCount = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
    await startDataStructures(lobby);
    assert.equal(await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), windowCount);
    await expect(lobby.locator(arrayBridge)).toHaveClass(/\bclosed\b/);
    await lobby.screenshot({ path: inside(reportDir, 'data-structures-game.png') });
    const world = lobby.locator('#world-viewport');
    await world.press('ArrowRight');
    await world.press('ArrowRight');
    await lobby.locator('[data-entity="array-facility-1"]').click();
    await expect(lobby.getByRole('dialog', { name: '铺板台' })).toBeVisible();
    await lobby.locator('[data-action="tool"][data-tool="insert"]').click();
    const form = lobby.locator('form[data-tool="insert"]');
    for (const [index, board] of [['1', '乙桥板'], ['3', '丁桥板']]) {
      await form.getByLabel('插入下标').fill(index);
      await form.getByLabel('板名').fill(board);
      await form.getByRole('button', { name: '执行插入桥板' }).click();
      await expect(lobby.locator('#facility-feedback')).not.toHaveAttribute('data-kind', 'blocked');
    }
    await expect(lobby.locator('.facility-success')).toBeVisible();
    await lobby.screenshot({ path: inside(reportDir, 'data-structures-bridge.png') });
    await lobby.getByRole('button', { name: '回到街区，看看变化' }).click();
    await expect(lobby.locator(arrayBridge)).toHaveClass(/\bopen\b/);
    await expect(lobby.locator('#save-status')).toHaveText('探索进度已自动保存');
    const progress = await savedDataStructures(lobby);
    assert(progress.world.completedFacilities.includes('array-1'));
    assert(progress.claims.includes('repair:array-1'));
    return { facilities: progress.world.completedFacilities, xp: progress.player.xp };
  });
  await check('训练中心可演示顺序表操作并撤销，再经原版返回按钮回到冒险', async () => {
    await lobby.locator('footer a[href="practice.html"]').click();
    await expect(lobby).toHaveURL(trainingUrl);
    await lobby.getByRole('button', { name: '自由实验', exact: true }).click();
    await lobby.locator('[data-action="ui:lab:array"]').click();
    await expect(lobby.locator('#board')).toBeVisible();
    await expect(lobby.locator('#log-count')).toHaveText('0 步');
    const initialBoard = await lobby.locator('#board').innerHTML();
    await lobby.locator('[data-action="ui:demo"]').click();
    await expect(lobby.locator('#log-count')).toHaveText('1 步');
    assert.notEqual(await lobby.locator('#board').innerHTML(), initialBoard);
    await lobby.screenshot({ path: inside(reportDir, 'data-structures-training.png') });
    await lobby.locator('[data-action="ui:undo"]').click();
    await expect(lobby.locator('#operation-log')).toContainText('撤销一步，恢复操作前的状态。');
    assert.equal(await lobby.locator('#board').innerHTML(), initialBoard);
    await lobby.locator('[data-action="ui:demo"]').click();
    await lobby.locator('[data-action="ui:page:world"]').click();
    await expect(lobby.getByRole('dialog', { name: '离开实验现场？' })).toBeVisible();
    await lobby.locator('[data-action="ui:leave"]').click();
    await expect(lobby).toHaveURL(dataStructuresUrl);
    await expect(lobby.locator(arrayBridge)).toHaveClass(/\bopen\b/);
  });
  await check('三种小游戏均能返回大厅，重启工作台后各自保留进度', async () => {
    await hub.locator('#tabs button[data-module="mini-games"]').click();
    await expect(lobby).toHaveURL(lobbyUrl);
    await expect(gameLink(lobby, '英语小游戏')).toBeVisible();
    await expect(gameLink(lobby, 'C 语言小游戏')).toBeVisible();
    await expect(gameLink(lobby, '数据结构小游戏')).toBeVisible();
    await closeWorkbench();
    const restartedHub = await launchWorkbench();
    const reopened = await openLobby(restartedHub);
    await startC(reopened);
    await expect(reopened.locator(firstBridge)).toHaveClass(/\bopen\b/);
    await expect(reopened.locator(firstChest)).toHaveClass(/\bopen\b/);
    assert((await savedC(reopened)).claims.includes('chest:variables-chest-1'));
    await restartedHub.locator('#tabs button[data-module="mini-games"]').click();
    await expect(reopened).toHaveURL(lobbyUrl);
    await startEnglish(reopened);
    await expect(reopened.locator(secondLevel)).toBeEnabled();
    assert((await savedEnglish(reopened)).completed.includes('forest-1'));
    await restartedHub.locator('#tabs button[data-module="mini-games"]').click();
    await expect(reopened).toHaveURL(lobbyUrl);
    await startDataStructures(reopened);
    await expect(reopened.locator(arrayBridge)).toHaveClass(/\bopen\b/);
    assert((await savedDataStructures(reopened)).world.completedFacilities.includes('array-1'));
  });
  await check('运行期间无页面异常或小游戏资源加载失败', () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(failedRequests, []);
  });
} catch (error) {
  console.error(error);
  process.exitCode = 1;
} finally {
  try {
    await closeWorkbench();
  } finally {
    fs.writeFileSync(inside(reportDir, 'result.json'), JSON.stringify({
      ok: !process.exitCode && shutdowns === 2, checks, shutdowns, runtimePaths, pageErrors, failedRequests,
    }, null, 2));
    console.log(reportDir);
  }
}
