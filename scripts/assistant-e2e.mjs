import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
// Use the manifest actually shipped in the selected runtime.
const runtimeModules = packaged ? JSON.parse(fs.readFileSync(inside('release/StudyTools-win-x64/resources/app/modules.json'), 'utf8')) : modules;
const live = process.argv.includes('--live');
const provision = process.argv.includes('--provision');
const reportDir = inside(packaged ? 'artifacts/assistant-packaged' : 'artifacts/assistant-e2e');
const storageRoot = packaged ? inside('release/StudyTools-win-x64') : root;
const profileRelative = `artifacts/assistant-validation/profile-${Date.now()}`;
const profile = path.join(storageRoot, profileRelative);
const credentials = inside('.study-tools-data/assistant/settings.json');
fs.mkdirSync(reportDir, { recursive: true });
let liveKey = process.env.AGNES_TEST_KEY || '';
let provisionReady = false;
let application;
const errors = [];
const results = [];
const check = async (name, fn) => {
  const start = Date.now();
  try { const detail = await fn(); results.push({ name, ok: true, durationMs: Date.now() - start, detail }); console.log(`PASS ${name}`, detail ? JSON.stringify(detail) : ''); }
  catch (error) { results.push({ name, ok: false, error: error.message }); throw error; }
};
try {
  // safeStorage ciphertext belongs to its Chromium profile. Decrypt in the real source profile,
  // then save through the trusted settings IPC in each isolated validation/production profile.
  if (live && !liveKey && fs.existsSync(credentials)) {
    const keyApplication = await _electron.launch({ executablePath: benchRequire('electron'),
      args: [root, '--study-data=.study-tools-data'], cwd: root, env: localEnv(), timeout: 30000 });
    try {
      await waitForBoot(keyApplication);
      const saved = JSON.parse(fs.readFileSync(credentials, 'utf8'));
      const agnes = saved.connections?.find((item) => item.id === 'agnes');
      const cipher = saved.providers?.find(item => item.id === agnes?.providerId)?.encryptedKey || agnes?.encryptedKey || saved.encryptedKey;
      liveKey = await keyApplication.evaluate(({ safeStorage }, value) => safeStorage.decryptString(Buffer.from(value, 'base64')), cipher);
    } finally { await keyApplication.close(); }
  }
  if (live && !liveKey) throw new Error('请先在源码工作台的助手设置中配置 Key，再退出工作台运行真实验收。');
  application = await _electron.launch({
    executablePath: packaged ? path.join(storageRoot, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), `--study-data=${profileRelative}`], cwd: root,
    env: localEnv(), timeout: 30000,
  });
  application.context().on('page', (page) => page.on('pageerror', (error) => errors.push(error.message)));
  const hub = await waitForBoot(application);
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true));
  await hub.waitForSelector('.module-card');
  await expect.poll(() => application.context().pages().some((page) => page.url().endsWith('/assistant.html'))).toBe(true);
  const assistant = application.context().pages().find((page) => page.url().endsWith('/assistant.html'));
  await assistant.waitForSelector('#pet');
  if (liveKey) await assistant.evaluate((apiKey) => window.studyAssistant.saveSettings({ activeConnectionId: 'agnes', apiKey }), liveKey);
  if (!live && !(await assistant.evaluate(() => window.studyAssistant.getSettings())).configured) {
    await assistant.evaluate(() => window.studyAssistant.saveSettings({ apiKey: 'sk-offline-validation-no-real-credential' }));
  }
  await assistant.reload();
  await check('透明待机视频完整加载，原图保留为静态回退', async () => {
    await assistant.waitForFunction(() => pet.loaded === true, { timeout: 20000 });
    const data = await assistant.evaluate(() => ({ textures: pet.frames.length, actions: Object.keys(pet.manifest.actions),
      renderer: pet.manifest.renderer, imageSizes: pet.frames.map((image) => [image.width, image.height]),
      puppetReady: Boolean(pet.puppet), referenceReady: Boolean(pet.reference), videoReady: Boolean(pet.video?.ready),
      videoSize: pet.video ? [pet.video.video.videoWidth, pet.video.video.videoHeight] : null,
      videoError: pet.videoError || pet.video?.failed || null,
      rigLoaded: typeof window.AgnesRig !== 'undefined', opticalFlow: Boolean(pet.flow?.ready) }));
    assert.equal(data.textures, 1);
    assert.deepEqual(data.actions, ['idle', 'wave', 'think', 'talk', 'pet', 'sleep', 'lift', 'land', 'drag', 'game', 'doze', 'stretch', 'shy', 'icecream']);
    assert.equal(data.renderer, 'transparent-video');
    assert.equal(data.puppetReady, false);
    assert.equal(data.referenceReady, true);
    assert.equal(data.videoReady, true);
    assert.deepEqual(data.videoSize, [1280, 720]);
    assert.equal(data.videoError, null);
    assert(data.imageSizes.flat().every((size) => size >= 1024));
    assert.equal(data.rigLoaded, false);
    assert.equal(data.opticalFlow, false, '禁止对独立生图帧做整身光流变形');
    return data;
  });
  await check('顶部右键菜单可进入对话并预览工作台', async () => {
    await application.evaluate(({ Menu }) => {
      globalThis.__originalMenu = Menu.buildFromTemplate;
      Menu.buildFromTemplate = (template) => { globalThis.__assistantMenu = template; return { popup() {} }; };
    });
    await hub.locator('.brand').click({ button: 'right' });
    const labels = await application.evaluate(() => globalThis.__assistantMenu.map((item) => item.label).filter(Boolean));
    const name = (await assistant.evaluate(() => window.studyAssistant.getSettings())).assistantName;
    assert(labels.includes(`与 ${name} 对话`));
    assert(labels.includes(`让 ${name} 看看当前工作台`));
    await application.evaluate(({ Menu }) => {
      globalThis.__assistantMenu[0].click();
      Menu.buildFromTemplate = globalThis.__originalMenu;
    });
    await expect(assistant.locator('#chat')).toBeVisible();
    await expect(hub.locator('#agnes-toggle')).toHaveAttribute('aria-expanded', 'true');
    await assistant.locator('#capture').click();
    await expect(assistant.locator('.attachment')).toHaveCount(1);
    const image = await assistant.evaluate(() => attachments[0]);
    assert.equal(image.module, '工作台总览');
    assert(image.dataUrl.startsWith('data:image/jpeg;base64,'));
    await hub.screenshot({ path: path.join(reportDir, 'hub.png') });
    await assistant.screenshot({ path: path.join(reportDir, 'assistant-welcome.png') });
    await assistant.locator('.attachment .remove').click();
    return { labels, previewOnly: true };
  });
  await check('预设填入后占位文字消失，清空后恢复', async () => {
    const question = assistant.locator('#question'), placeholder = assistant.locator('#input-placeholder');
    const buttons = assistant.locator('[data-question]');
    for (let index = 0; index < await buttons.count(); index++) {
      const button = buttons.nth(index), expected = await button.getAttribute('data-question');
      await button.click();
      await expect(question).toHaveValue(expected);
      await expect(assistant.locator('#composer')).toHaveClass(/has-text/);
      await expect(placeholder).toHaveCSS('opacity', '0');
      await expect(assistant.locator('#char-count')).toHaveText(`${expected.length}/12000`);
      if (await assistant.locator('.attachment .remove').count()) await assistant.locator('.attachment .remove').click();
      await question.fill('');
      await expect(assistant.locator('#composer')).not.toHaveClass(/has-text/);
      await expect(placeholder).toHaveCSS('opacity', '1');
    }
    return { presets: await buttons.count() };
  });
  await check('欢迎区不再显示角色，左侧边框可拖拽缩放并同步学习区', async () => {
    await expect(assistant.locator('#welcome canvas, #welcome img')).toHaveCount(0);
    await expect(assistant.locator('#avatar-canvas')).toBeVisible();
    const bounds = () => application.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      const view = win.contentView.children.find((child) => child.webContents?.getURL().endsWith('/assistant.html'));
      return { ...view.getBounds(), windowWidth: win.getContentSize()[0] };
    });
    const assertHomeFits = async () => {
      const panel = await bounds();
      await expect.poll(() => hub.locator('#home').evaluate((home) => home.getBoundingClientRect().right)).toBeLessThanOrEqual(panel.x + 1);
      return panel;
    };
    const handle = assistant.locator('#panel-resizer');
    await handle.dblclick({ position: { x: 3, y: 120 } });
    await expect.poll(async () => (await bounds()).width).toBe(420);
    await assistant.mouse.move(3, 150);
    await assistant.mouse.down();
    await assistant.mouse.move(-157, 150);
    await expect.poll(async () => (await bounds()).width).toBeGreaterThan(500);
    await assistant.mouse.up();
    const widened = await assertHomeFits();
    await assistant.mouse.move(3, 150);
    await assistant.mouse.down();
    await assistant.mouse.move(123, 150);
    await expect.poll(async () => (await bounds()).width).toBeLessThan(widened.width - 50);
    await assistant.mouse.up();
    const narrowed = await assertHomeFits();
    await expect.poll(() => assistant.evaluate(async () => (await window.studyAssistant.getSettings()).panelWidth)).toBe(narrowed.width);
    await assistant.locator('#minimize').click();
    await assistant.locator('#pet').click();
    assert.equal((await bounds()).width, narrowed.width);
    await handle.focus();
    await assistant.keyboard.press('Home');
    await expect.poll(async () => (await bounds()).width).toBe(360);
    await assertHomeFits();
    await assistant.screenshot({ path: path.join(reportDir, 'assistant-narrow.png') });
    await assistant.keyboard.press('End');
    await expect.poll(async () => (await bounds()).width).toBe(Math.min(960, (await bounds()).windowWidth - 480));
    await assertHomeFits();
    const originalSize = await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
    await application.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.setSize(1120, win.getSize()[1]); });
    const smallerWindow = await assertHomeFits();
    assert(smallerWindow.width >= 360 && smallerWindow.windowWidth - smallerWindow.width >= 480);
    await application.evaluate(({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setSize(width, height), originalSize);
    await handle.dblclick({ position: { x: 3, y: 120 } });
    await expect.poll(async () => (await bounds()).width).toBe(420);
    await expect.poll(() => assistant.evaluate(() => document.body.classList.contains('resizing-panel'))).toBe(false);
    await assistant.screenshot({ path: path.join(reportDir, 'assistant-resized.png') });
    return { welcomeImageRemoved: true, headerAvatarVisible: true, widened: widened.width, narrowed: narrowed.width,
      minimum: 360, workspaceMinimum: 480, mouseAndKeyboard: true, closeAndReopenRetainsWidth: true };
  });
  await check('四模块截图、跨模块保持对话、侧栏不遮挡学习页面', async () => {
    const captured = [];
    for (const module of runtimeModules) {
      await hub.evaluate((id) => window.studyTools.open(id), module.id);
      await assistant.locator('#capture').click();
      await expect(assistant.locator('.attachment')).toHaveCount(1);
      const image = await assistant.evaluate(() => attachments[0]);
      assert.equal(image.module, module.name);
      const viewInfo = await application.evaluate(({ BrowserWindow }, id) => {
        const children = BrowserWindow.getAllWindows()[0].contentView.children;
        const companion = children.find((view) => view.webContents?.getURL().endsWith('/assistant.html'));
        const learning = children.find((view) => view.webContents?.getURL().includes(id));
        return { companion: companion?.getBounds(), learning: learning?.getBounds(), lastIsAssistant: children.filter(view => view.getVisible()).at(-1) === companion };
      }, module.id === 'codebench' ? module.directory : `study://${module.id}/`);
      assert(viewInfo.lastIsAssistant);
      assert(viewInfo.learning.x + viewInfo.learning.width <= viewInfo.companion.x);
      captured.push({ module: image.module, bytes: image.dataUrl.length, view: viewInfo.learning });
      fs.writeFileSync(path.join(reportDir, `capture-${module.id}.jpg`), Buffer.from(image.dataUrl.split(',')[1], 'base64'));
      await assistant.locator('.attachment .remove').click();
    }
    await hub.evaluate(() => window.studyTools.home());
    return captured;
  });
  await check('助手 IPC 拒绝来自首页及学习模块的调用', async () => {
    const outcome = await application.evaluate(async ({ BrowserWindow, ipcMain }) => {
      const hub = BrowserWindow.getAllWindows()[0].webContents;
      try {
        await ipcMain._invokeHandlers.get('assistant:settings')({ sender: hub, senderFrame: hub.mainFrame });
        return false;
      } catch (error) { return /不可信/.test(error.message); }
    });
    assert(outcome);
  });
  await check('设置不回显密钥，允许自定义模型输入并拒绝非法 API 地址', async () => {
    const value = await assistant.evaluate(() => window.studyAssistant.getSettings());
    assert(!JSON.stringify(value).includes('encryptedKey'));
    await assistant.locator('#settings-button').click();
    assert.equal(await assistant.locator('#provider-key').inputValue(), '');
    assert.equal(await assistant.locator('#manual-model-id').evaluate((input) => input.tagName), 'INPUT');
    assert((await assistant.locator('#provider-navigation [data-provider-id]').count()) >= 2);
    const rejected = await assistant.evaluate(async () => {
      try { const current = await window.studyAssistant.getSettings(); await window.studyAssistant.saveSettings({ connection: { ...current.connection, baseUrl: 'file:///C:/Windows' } }); return false; }
      catch { return true; }
    });
    assert(rejected);
    await assistant.locator('#close-settings').click();
  });
  await check('拒绝请求、保留草稿、重试及中途停止的真实界面流程', async () => {
    const historyBefore = await assistant.evaluate(() => window.studyAssistant.getHistory());
    await application.evaluate(() => {
      globalThis.__originalFetch = globalThis.fetch;
      globalThis.__assistantFetchMode = 'error';
      globalThis.fetch = async (_url, options) => {
        if (globalThis.__assistantFetchMode === 'error') return new Response('', { status: 401 });
        if (globalThis.__assistantFetchMode === 'cancel') return new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
        return Response.json({ choices: [{ message: { content: '离线交互检查通过。' } }] });
      };
    });
    try {
      await assistant.locator('#question').fill('交互检查：保留此草稿。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#retry-row')).toBeVisible();
      assert.equal(await assistant.locator('#question').inputValue(), '交互检查：保留此草稿。');
      assert.equal((await assistant.evaluate(() => window.studyAssistant.getHistory())).length, historyBefore.length);
      await application.evaluate(() => { globalThis.__assistantFetchMode = 'success'; });
      await assistant.locator('#retry').click();
      await expect(assistant.locator('#send')).toBeVisible();
      await expect(assistant.locator('#retry-row')).toBeHidden();
      assert.equal(await assistant.locator('#question').inputValue(), '');
      await application.evaluate(() => { globalThis.__assistantFetchMode = 'cancel'; });
      await assistant.locator('#question').fill('交互检查：请停止这个回答。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#stop')).toBeVisible();
      await assistant.locator('#panel-resizer').focus();
      await assistant.keyboard.press('ArrowLeft');
      await expect(assistant.locator('#panel-resizer')).toHaveAttribute('aria-valuenow', '444');
      assert.equal((await assistant.evaluate(() => window.studyAssistant.getSettings())).busy, true);
      await assistant.keyboard.press('ArrowRight');
      await expect(assistant.locator('#panel-resizer')).toHaveAttribute('aria-valuenow', '420');
      await assistant.locator('#stop').click();
      await expect(assistant.locator('#send')).toBeVisible();
      assert((await assistant.locator('#notice').innerText()).includes('停止'));
      assert.equal((await assistant.evaluate(() => window.studyAssistant.getHistory())).length, historyBefore.length + 2);
      await assistant.evaluate(() => window.studyAssistant.clear());
      await assistant.reload();
      await expect(assistant.locator('#chat')).toBeVisible();
    } finally {
      await application.evaluate(() => { globalThis.fetch = globalThis.__originalFetch; });
    }
    return { network: 'controlled responses for error/retry/cancel only', historyIntegrity: true, resizeDuringReply: true };
  });
  if (live) {
    assert((await assistant.evaluate(() => window.studyAssistant.getSettings())).configured, '缺少测试 API Key');
    await assistant.evaluate(() => window.studyAssistant.clear());
    await assistant.reload();
    await hub.locator('#agnes-toggle').click();
    await hub.locator('#agnes-toggle').click();
    await expect(assistant.locator('#chat')).toBeVisible();
    await check('真实 Agnes 2.5 Flash 文本流式问答与多轮上下文', async () => {
      await assistant.locator('#question').fill('请记住学习暗号“蓝色链表”。只回复“记住了”。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#send')).toBeVisible({ timeout: 130000 });
      const first = await assistant.locator('.message.assistant .message-body').last().innerText();
      assert(first.length > 0 && !first.includes('正在认真'));
      assert(await assistant.locator('#retry-row').isHidden(), await assistant.locator('#notice').innerText());
      await assistant.locator('#question').fill('刚才的学习暗号是什么？只回复暗号。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#send')).toBeVisible({ timeout: 130000 });
      const second = await assistant.locator('.message.assistant .message-body').last().innerText();
      assert(second.includes('蓝色链表'), second);
      return { first, second };
    });
    await check('真实上传图片：本地预览后由免费模型识别颜色', async () => {
      const fixture = path.join(reportDir, 'red-square.png');
      const bitmap = await application.evaluate(({ nativeImage }) => {
        const size = 160;
        const pixels = Buffer.alloc(size * size * 4);
        for (let i = 0; i < pixels.length; i += 4) { pixels[i + 2] = 255; pixels[i + 3] = 255; }
        return nativeImage.createFromBitmap(pixels, { width: size, height: size }).toPNG().toString('base64');
      });
      fs.writeFileSync(fixture, Buffer.from(bitmap, 'base64'));
      await application.evaluate(({ dialog }, file) => {
        globalThis.__originalOpenDialog = dialog.showOpenDialog;
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
      }, fixture);
      await assistant.locator('#upload').click();
      await expect(assistant.locator('.attachment')).toHaveCount(1);
      await application.evaluate(({ dialog }) => { dialog.showOpenDialog = globalThis.__originalOpenDialog; });
      await assistant.locator('#question').fill('这张图片的主要颜色是什么？只回复颜色名称，不要猜测。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#send')).toBeVisible({ timeout: 130000 });
      assert(await assistant.locator('#retry-row').isHidden(), await assistant.locator('#notice').innerText());
      const answer = await assistant.locator('.message.assistant .message-body').last().innerText();
      assert(/红|red/i.test(answer), answer);
      return { answer };
    });
    await check('真实工作台截图问答：识别当前 C 程序并给出解释', async () => {
      await hub.evaluate(() => window.studyTools.open('c-visualizer'));
      const page = application.context().pages().find((page) => page.url().startsWith('study://c-visualizer/'));
      await page.locator('.cm-content').fill('int main() { int score = 6; score += 8; printf("%d", score); return 0; }');
      await assistant.locator('#capture').click();
      await expect(assistant.locator('.attachment')).toHaveCount(1);
      await assistant.locator('#question').fill('请看当前工作台中的 C 程序，score 最后是多少？简短解释。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#send')).toBeVisible({ timeout: 130000 });
      assert(await assistant.locator('#retry-row').isHidden(), await assistant.locator('#notice').innerText());
      const answer = await assistant.locator('.message.assistant .message-body').last().innerText();
      assert(answer.includes('14'), answer);
      await assistant.screenshot({ path: path.join(reportDir, 'assistant-live-answer.png') });
      await page.screenshot({ path: path.join(reportDir, 'learning-live-page.png') });
      // Electron capturePage excludes child WebContentsViews. Save each real view for an accurately aligned evidence composite.
      await hub.screenshot({ path: path.join(reportDir, 'workbench-frame.png') });
      return { answer };
    });
    await check('真实 Agnes 3.0 Flash 免费备选模型可调用', async () => {
      await assistant.evaluate(() => window.studyAssistant.saveSettings({ model: 'agnes-3.0-flash' }));
      await assistant.locator('#question').fill('7 加 8 等于多少？只回复数字。');
      await assistant.locator('#send').click();
      await expect(assistant.locator('#send')).toBeVisible({ timeout: 130000 });
      assert(await assistant.locator('#retry-row').isHidden(), await assistant.locator('#notice').innerText());
      const answer = await assistant.locator('.message.assistant .message-body').last().innerText();
      assert(answer.includes('15'), answer);
      await assistant.evaluate(() => window.studyAssistant.saveSettings({ model: 'agnes-2.5-flash' }));
      return { answer };
    });
  }
  await check('动作连续播放与首次切换耗时', async () => {
    await assistant.evaluate(() => { pet.set('idle'); });
    const performance = await assistant.evaluate(async () => {
      const intervals = [];
      const rendered = [];
      const originalRender = pet.render;
      pet.render = function (canvas, pose) {
        const result = originalRender.call(this, canvas, pose);
        if (canvas.id === 'avatar-canvas') rendered.push(performance.now());
        return result;
      };
      let previous;
      await new Promise((resolve) => {
        const loop = (now) => {
          if (previous !== undefined) intervals.push(now - previous);
          previous = now;
          if (intervals.length >= 90) resolve(); else requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      const start = performance.now();
      pet.set('wave');
      await new Promise(requestAnimationFrame);
      pet.render = originalRender;
      const drawIntervals = rendered.slice(1).map((time, index) => time - rendered[index]);
      return { averageFrameMs: intervals.reduce((a, b) => a + b) / intervals.length,
        longestFrameMs: Math.max(...intervals), actionSwitchMs: performance.now() - start, samples: intervals.length,
        actualDraws: rendered.length, averageDrawMs: drawIntervals.reduce((a, b) => a + b, 0) / drawIntervals.length,
        longestDrawMs: Math.max(...drawIntervals) };
    });
    assert(performance.averageFrameMs < 40, JSON.stringify(performance));
    assert(performance.actionSwitchMs < 150, JSON.stringify(performance));
    assert(performance.actualDraws >= 40 && performance.averageDrawMs < 25, JSON.stringify(performance));
    return performance;
  });
  await check('对话重载保留文字且不把图片写入历史文件', async () => {
    const before = await assistant.evaluate(() => window.studyAssistant.getHistory());
    await assistant.reload();
    await expect(assistant.locator('#chat')).toBeVisible();
    await expect(assistant.locator('.message')).toHaveCount(before.length);
    assert.deepEqual(await assistant.evaluate(() => window.studyAssistant.getHistory()), before);
    const active = await assistant.evaluate(() => window.studyAssistant.getConversations());
    const file = path.join(profile, 'assistant/conversations', `${active.activeId}.json`);
    if (fs.existsSync(file)) assert(!fs.readFileSync(file, 'utf8').includes('data:image'));
    if (live) assert(before.some((item) => item.role === 'assistant'));
  });
  await check('系统减少动态效果设置使真实角色画面静止', async () => {
    await assistant.emulateMedia({ reducedMotion: 'reduce' });
    try {
      const stable = await assistant.evaluate(() => {
        const canvas = document.querySelector('#avatar-canvas');
        pet.reset('wave', performance.now());
        const now = performance.now();
        pet.render(canvas, pet.poseAt(now));
        const first = canvas.toDataURL();
        pet.render(canvas, pet.poseAt(now + 6500));
        const later = canvas.toDataURL();
        return { preference: pet.reduced.matches, identical: first === later };
      });
      assert(stable.preference && stable.identical);
      return stable;
    } finally { await assistant.emulateMedia({ reducedMotion: 'no-preference' }); }
  });
  await check('画布随屏幕密度调整，直接使用高清原图绘制', async () => {
    const result = await assistant.evaluate(() => {
      const canvas = document.querySelector('#avatar-canvas');
      const original = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      const checks = [];
      try {
        for (const dpr of [1, 1.25, 1.5, 2, 3]) {
          Object.defineProperty(window, 'devicePixelRatio', { configurable: true, value: dpr });
          pet.render(canvas, pet.poseAt(performance.now()));
          const rect = canvas.getBoundingClientRect();
          checks.push({ dpr, width: canvas.width, height: canvas.height,
            expected: [Math.round(rect.width * Math.max(2, dpr)), Math.round(rect.height * Math.max(2, dpr))],
            sourceSize: [pet.frames[0].width, pet.frames[0].height] });
        }
      } finally {
        if (original) Object.defineProperty(window, 'devicePixelRatio', original);
        else delete window.devicePixelRatio;
        pet.render(canvas, pet.poseAt(performance.now()));
      }
      return checks;
    });
    for (const sample of result) {
      assert.deepEqual([sample.width, sample.height], sample.expected);
      assert(sample.sourceSize[0] >= sample.width && sample.sourceSize[1] >= sample.height);
    }
    return result;
  });
  await check('长按摸头、提起落地、菜单困倦与唤醒，以及点击聊天互不抢占', async () => {
    await assistant.evaluate(() => window.studyAssistant.show(false));
    await expect(assistant.locator('#pet-stage')).toBeVisible();
    let box = await assistant.locator('#pet-canvas').boundingBox();
    await assistant.mouse.move(box.x + box.width * .5, box.y + box.height * .35);
    await assistant.mouse.down();
    await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('pet');
    await assistant.mouse.up();
    await expect(assistant.locator('#chat')).toBeHidden();
    await assistant.screenshot({ path: path.join(reportDir, 'pet-head-touch.png'), omitBackground: true });
    box = await assistant.locator('#pet-canvas').boundingBox();
    await assistant.mouse.move(box.x + box.width * .5, box.y + box.height * .4);
    await assistant.mouse.down();
    await assistant.mouse.move(box.x + box.width * .5 - 40, box.y + box.height * .4 - 20, { steps: 8 });
    await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('lift');
    await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.dragVideo)).toBe(true);
    await expect.poll(() => assistant.evaluate(() => pet.dragVideo?.video.paused)).toBe(false);
    await assistant.screenshot({ path: path.join(reportDir, 'pet-lift.png'), omitBackground: true });
    await assistant.mouse.up();
    assert.equal(await assistant.evaluate(() => pet.timeline.action), 'land');
    await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('idle');
    await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.video)).toBe(true);
    await expect.poll(() => assistant.evaluate(() => pet.video?.video.paused)).toBe(false);
    await application.evaluate(({ Menu }) => {
      globalThis.__petOriginalMenu = Menu.buildFromTemplate;
      Menu.buildFromTemplate = (template) => { globalThis.__petMenu = template; return { popup() {} }; };
    });
    try {
      await assistant.locator('#pet').click({ button: 'right' });
      const labels = await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu.map((item) => item.label));
      assert.deepEqual(labels, ['吃冰淇淋', '玩游戏机', '伸懒腰', '害羞', '唤醒 / 回到待机']);
      await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu[0].click());
      await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('icecream');
      await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.icecreamVideo)).toBe(true);
      await expect.poll(() => assistant.evaluate(() => pet.icecreamVideo?.video.paused)).toBe(false);
      await assistant.screenshot({ path: path.join(reportDir, 'pet-icecream.png'), omitBackground: true });
      await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu[1].click());
      await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('game');
      await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.gameVideo)).toBe(true);
      await expect.poll(() => assistant.evaluate(() => pet.gameVideo?.video.paused)).toBe(false);
      await assistant.screenshot({ path: path.join(reportDir, 'pet-game.png'), omitBackground: true });
      await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu[2].click());
      await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('stretch');
      await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.stretchVideo)).toBe(true);
      await expect.poll(() => assistant.evaluate(() => pet.stretchVideo?.video.paused)).toBe(false);
      await assistant.screenshot({ path: path.join(reportDir, 'pet-stretch.png'), omitBackground: true });
      await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu[3].click());
      await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('shy');
      await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.shyVideo)).toBe(true);
      await expect.poll(() => assistant.evaluate(() => pet.shyVideo?.video.paused)).toBe(false);
      await assistant.screenshot({ path: path.join(reportDir, 'pet-shy.png'), omitBackground: true });
      await application.evaluate(() => globalThis.__petMenu.find((item) => item.label === '桌宠动作').submenu[4].click());
      await expect.poll(() => assistant.evaluate(() => pet.timeline.action)).toBe('idle');
      await expect.poll(() => assistant.evaluate(() => pet.activeVideo() === pet.video)).toBe(true);
    } finally {
      await application.evaluate(({ Menu }) => { Menu.buildFromTemplate = globalThis.__petOriginalMenu; });
    }
    await assistant.locator('#pet').click();
    await expect(assistant.locator('#chat')).toBeVisible();
    return { holdToPet: true, clickToChat: true, dragLiftLand: true, nativeMenuActions: 5 };
  });
  await check('收起、拖动、重新打开及 Markdown 安全显示', async () => {
    await assistant.evaluate(() => { const target = document.createElement('div'); renderMarkdown(target, '<img src=x onerror="window.__bad=true"><script>window.__bad=true</script>[bad](javascript:alert(1))\n```c\nint x = 1;\n```'); document.body.append(target); });
    assert.equal(await assistant.evaluate(() => Boolean(window.__bad)), false);
    await assistant.locator('#minimize').click();
    await expect(assistant.locator('#pet-stage')).toBeVisible();
    const box = await assistant.locator('#pet').boundingBox();
    await assistant.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await assistant.mouse.down();
    await assistant.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 25, { steps: 8 });
    await assistant.mouse.up();
    await assistant.locator('#pet').click();
    await expect(assistant.locator('#chat')).toBeVisible();
  });
  assert.equal(errors.length, 0, errors.join('\n'));
  if (provision) {
    assert(live && liveKey, '配置正式凭据需要真实调用验证通过。');
    provisionReady = true;
  }
} catch (error) {
  console.error(error.message.replace(/sk-[A-Za-z0-9_-]{12,}/g, '[REDACTED]'));
  if (application) {
    console.error('Pages:', application.context().pages().map((page) => page.url()).join(', '));
    for (const [index, page] of application.context().pages().entries()) {
      await page.screenshot({ path: path.join(reportDir, `failure-${index}.png`) }).catch(() => {});
    }
  }
  process.exitCode = 1;
} finally {
  await application?.close();
  if (provisionReady) {
    let target;
    try {
      const launchTarget = () => _electron.launch({
        executablePath: packaged ? path.join(storageRoot, 'StudyTools.exe') : benchRequire('electron'),
        args: [...(packaged ? [] : [root]), '--study-data=.study-tools-data'], cwd: root, env: localEnv(), timeout: 30000,
      });
      target = await launchTarget();
      await waitForBoot(target);
      await expect.poll(() => target.context().pages().some((page) => page.url().endsWith('/assistant.html'))).toBe(true);
      let page = target.context().pages().find((page) => page.url().endsWith('/assistant.html'));
      await page.waitForFunction(() => Boolean(window.studyAssistant));
      const value = await page.evaluate((apiKey) => window.studyAssistant.saveSettings({ activeConnectionId: 'agnes', apiKey, model: 'agnes-2.5-flash' }), liveKey);
      assert(value.configured);
      await target.close();
      target = await launchTarget();
      await waitForBoot(target);
      await expect.poll(() => target.context().pages().some((page) => page.url().endsWith('/assistant.html'))).toBe(true);
      page = target.context().pages().find((page) => page.url().endsWith('/assistant.html'));
      await page.waitForFunction(() => Boolean(window.studyAssistant));
      const restored = await page.evaluate(() => window.studyAssistant.getSettings());
      assert(restored.configured && !restored.error);
      results.push({ name: '正式数据目录加密密钥保存并经冷启动验证', ok: true, detail: { packaged, configured: true } });
      console.log(`PASS ${packaged ? '便携版' : '源码版'}正式数据目录密钥已加密保存，冷启动读取成功。`);
    } catch (error) {
      results.push({ name: '正式数据目录加密密钥保存并经冷启动验证', ok: false, error: error.message });
      console.error('正式凭据配置失败：', error.message);
      process.exitCode = 1;
    } finally { await target?.close(); }
  }
  liveKey = '';
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({ live, packaged, results, errors }, null, 2));
}
