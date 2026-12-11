// 回归：右键菜单选择桌宠动作必须真实执行（复现“只有气泡文字、动作不执行”）。
// 覆盖三个修复点：拖拽落地缓冲不再拦截菜单动作；鼠标经过不打断单次动作；
// 播放中再次选择同一动作会从头重播。
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const relative = 'artifacts/pet-menu-actions/' + Date.now();
const profile = path.join(root, relative);
const report = inside('artifacts', 'pet-menu-actions');
fs.mkdirSync(path.join(profile, 'assistant'), { recursive: true }); fs.mkdirSync(report, { recursive: true });
const results = [];
const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
let application;
try {
  application = await _electron.launch({ executablePath: benchRequire('electron'),
    args: [root, '--study-data=' + relative], cwd: root, env: localEnv(), timeout: 30000 });
  await waitForBoot(application);
  const assistant = application.context().pages().find(page => page.url().endsWith('/assistant.html'));
  await assistant.waitForFunction(() => !preparing && settings);
  // 借 interact 首次调用保存时间线与游戏视频的引用，作为后续断言探针。
  await assistant.evaluate(() => {
    globalThis.__petRecords = [];
    const proto = window.AgnesPet.prototype;
    const origInteract = proto.interact;
    proto.interact = function (action) {
      globalThis.__petTimeline = this.timeline;
      globalThis.__petGameVideo = this.gameVideo;
      const tl = this.timeline;
      const entry = { action, before: tl.action,
        gameTime: this.gameVideo ? this.gameVideo.video.currentTime : null };
      const result = origInteract.call(this, action);
      entry.accepted = result; entry.after = tl.action;
      globalThis.__petRecords.push(entry);
      return result;
    };
  });
  await application.evaluate(({ Menu }) => {
    Menu.buildFromTemplate = template => { globalThis.__petMenu = template; return { popup() {} }; };
  });
  const clickAction = async (label) => {
    await assistant.evaluate(() => window.studyAssistant.menu());
    // 此处 Playwright 的参数注入不可靠，改为求值字符串。
    await application.evaluate(`(() => {
      globalThis.__petMenu.find(item => item.label === '桌宠动作')
        .submenu.find(entry => entry.label === ${JSON.stringify(label)}).click();
      return true;
    })()`);
  };
  const records = () => assistant.evaluate(() => globalThis.__petRecords.splice(0));
  const petState = () => assistant.evaluate(() => ({
    action: globalThis.__petTimeline?.action,
    gameTime: globalThis.__petGameVideo?.video?.currentTime ?? null,
    gameActive: globalThis.__petGameVideo?.active ?? null,
  }));

  // 场景一：拖拽释放后的落地缓冲期内选择“玩游戏机”必须执行。
  await assistant.evaluate(() => {
    const pet = document.querySelector('#pet');
    const rect = pet.getBoundingClientRect();
    pet.dispatchEvent(new PointerEvent('pointerdown', { button: 0, pointerId: 1, bubbles: true,
      clientX: rect.x + 40, clientY: rect.y + 20, screenX: 600, screenY: 400 }));
    pet.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, bubbles: true,
      clientX: rect.x + 90, clientY: rect.y + 20, screenX: 650, screenY: 400 }));
    pet.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, bubbles: true }));
  });
  await clickAction('玩游戏机');
  await wait(600);
  let log = await records();
  assert(log.length === 1, `应恰好有一条动作记录: ${JSON.stringify(log)}`);
  assert.equal(log[0].before, 'land', '拖拽释放后应处于落地缓冲');
  assert.equal(log[0].accepted, true, '落地缓冲不应拦截菜单动作');
  assert.equal(log[0].after, 'game', '选择后应进入玩游戏机');
  let state = await petState();
  assert.equal(state.action, 'game');
  assert.equal(state.gameActive, true, '游戏机视频应已激活');
  results.push({ name: '拖拽落地缓冲期内选择玩游戏机会真实执行', ok: true });

  // 场景二：动作播放后期（挥手冷却早已过期）鼠标经过桌宠不得打断游戏机。
  await wait(7000);
  state = await petState();
  assert.equal(state.action, 'game', '动作应仍在播放');
  assert(state.gameTime > 6, `冷却过期时动作应播放到后段，实际 ${state.gameTime}`);
  await assistant.evaluate(() => {
    document.querySelector('#pet').dispatchEvent(new PointerEvent('pointerenter'));
  });
  await wait(800);
  state = await petState();
  log = await records();
  assert.equal(log.length, 0, `鼠标经过不应产生动作切换: ${JSON.stringify(log)}`);
  assert.equal(state.action, 'game', '鼠标经过不得打断玩游戏机');
  assert.equal(state.gameActive, true, '游戏机视频应保持激活');
  results.push({ name: '挥手冷却过期后鼠标经过不打断玩游戏机', ok: true });

  // 场景三：播放中再次选择“玩游戏机”应从头重播。
  await clickAction('玩游戏机');
  await wait(700);
  log = await records();
  assert(log.length === 1, `应有一条重播记录: ${JSON.stringify(log)}`);
  assert.equal(log[0].before, 'game', '重播前应仍在玩游戏机');
  assert.equal(log[0].accepted, true, '重复选择应被接受');
  state = await petState();
  assert(state.gameTime < 2, `重播应把视频拨回开头，实际 ${state.gameTime}`);
  assert.equal(state.action, 'game');
  results.push({ name: '播放中再次选择玩游戏机会从头重播', ok: true });

  await assistant.screenshot({ path: path.join(report, 'pet-menu-actions.png'), omitBackground: true });
  console.log(JSON.stringify(results, null, 2));
} catch (error) {
  results.push({ ok: false, error: error.message });
  throw error;
} finally {
  if (application) await application.close();
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ results }, null, 2));
}
