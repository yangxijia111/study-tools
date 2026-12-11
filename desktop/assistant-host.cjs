'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { WebContentsView, Menu, safeStorage, nativeImage, clipboard, dialog, powerMonitor } = require('electron');
const { createAssistant } = require('./assistant.cjs');
const { createPetPresence } = require('./pet-presence.cjs');
const { createSelfTalk } = require('./pet-self-talk.cjs');
const { applyTextSize } = require('./text-size.cjs');
const { PET_SCALES, petLayout } = require('./pet-size.cjs');
const MIN_WIDTH = 360;
const MAX_WIDTH = 960;
const WORKBENCH_MIN_WIDTH = 480;

function mountAssistant({ win, ipcMain, dataDir, capture, onChange, navigationPolicy, canSpeak = () => true,
  isObscured = () => false, chromeHeight = () => 82, getTextSize = () => 100, getTheme = () => 'dark' }) {
  let opened = false;
  let position;
  let petAnchor;
  let bubble;
  let bubbleTimer;
  let rendererReady = false;
  const applyTheme = () => rendererReady && view.webContents.executeJavaScript(
    `document.documentElement.dataset.suiteSkin = ${JSON.stringify(getTheme())}`,
  ).catch(error => console.error('加载助手外观失败', error.message));
  let disposed = false;
  let lastReactionAt = -Infinity;
  let talkJob;
  const presence = createPetPresence();
  const view = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'assistant-preload.cjs'), contextIsolation: true,
    nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
  } });
  view.setBackgroundColor('#00000000');
  const emit = (value) => { if (!view.webContents.isDestroyed()) view.webContents.send('assistant:event', value); };
  const service = createAssistant({ dataDir, safeStorage, nativeImage, capture, emit });
  const selfTalk = createSelfTalk();
  // A previous desktop-mode selection must not launch another window again.
  const oldMode = path.join(dataDir, 'desktop-pet-mode.json');
  try {
    if (fs.existsSync(oldMode) && fs.lstatSync(oldMode).isSymbolicLink()) throw new Error('桌宠偏好不能使用目录外链接。');
    const oldRuntime = path.join(dataDir, 'desktop-pet/runtime.json');
    if (fs.existsSync(oldMode) && JSON.parse(fs.readFileSync(oldMode, 'utf8')).enabled) {
      fs.writeFileSync(oldMode, JSON.stringify({ enabled: false }, null, 2));
      service.saveSettings({ petVisible: true });
    }
    // Request a graceful exit of this workbench's old companion, if present.
    // This writes only the existing local command directory and never spawns it.
    if (fs.existsSync(oldRuntime)) {
      const directory = path.join(dataDir, 'desktop-pet/commands');
      const relative = path.relative(dataDir, directory);
      for (const segment of [relative.split(path.sep)[0], relative]) {
        const target = path.join(dataDir, segment);
        if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error('桌宠数据不能使用目录外链接。');
      }
      fs.mkdirSync(directory, { recursive: true });
      const request = path.join(directory, require('node:crypto').randomUUID());
      fs.writeFileSync(request + '.tmp', JSON.stringify({ action: 'quit' }));
      fs.renameSync(request + '.tmp', request + '.json');
      service.saveSettings({ petVisible: true });
    }
  } catch (error) { emit({ type: 'notice', message: error.message }); }
  let panelWidth = service.getSettings().panelWidth;
  const maxWidth = () => Math.max(MIN_WIDTH, Math.min(MAX_WIDTH, win.getContentSize()[0] - WORKBENCH_MIN_WIDTH));
  const actualWidth = () => Math.max(MIN_WIDTH, Math.min(panelWidth, maxWidth()));
  const panelSize = () => ({ width: actualWidth(), min: MIN_WIDTH, max: maxWidth() });
  const renderVisibility = () => emit({ type: 'render-visibility', visible: !disposed && !win.isDestroyed() &&
    win.isVisible() && !win.isMinimized() && view.getVisible() });
  const eligible = () => !disposed && rendererReady && !win.isDestroyed() && win.isVisible() && win.isFocused() && !win.isMinimized() &&
    !opened && canSpeak() && service.getSettings().petVisible && service.getSettings().petBubblesEnabled;
  function clearBubble(suppress = false) {
    if (suppress) { presence.suppress(); selfTalk.suppress(); service.cancelPetTalk(); talkJob = null; }
    clearTimeout(bubbleTimer);
    if (!bubble) return;
    bubble = null;
    emit({ type: 'bubble', bubble: null });
    onChange();
  }
  function displayBubble(value) {
    clearTimeout(bubbleTimer);
    bubble = value;
    onChange();
    emit({ type: 'bubble', bubble: value });
    bubbleTimer = setTimeout(() => clearBubble(), Math.max(3000, Math.min(30000, value.durationMs || 10000)));
    bubbleTimer.unref?.();
  }
  function silence() { clearBubble(true); }
  async function speakModel(message, idleSeconds, manual = false) {
    if (talkJob || !eligible() || service.getSettings().busy) return { shown: false };
    const job = {}; talkJob = job;
    try {
      const result = await service.generatePetTalk({ kind: manual ? 'manual' : message.kind, idleSeconds, manual });
      if (talkJob !== job || !eligible() || service.getSettings().busy) return { shown: false };
      // 定时碎碎念撞上模型冷却时，把下一次触发推迟到冷却结束，避免短间隔设置下的触发被静默吞掉。
      if (!manual && result.reason === 'cooldown' && result.retryAfterMs > 0) selfTalk.defer(result.retryAfterMs);
      if (result.ok) { displayBubble(result); return { shown: true, source: 'model' }; }
      if (manual && !['cancelled', 'suppressed'].includes(result.reason)) {
        const text = result.reason === 'unconfigured' ? '想听我吐槽？先在助手设置里配好并选择一个模型呀。'
          : result.reason === 'cooldown' ? '刚吐槽完，给我喘口气，稍等再来。' : '模型这次没接通，等会儿再来吐槽。';
        displayBubble({ kind: 'notice', text });
      }
      return { shown: false, reason: result.reason };
    } catch { return { shown: false }; }
    finally { if (talkJob === job) talkJob = null; }
  }
  function samplePresence() {
    if (disposed || win.isDestroyed()) return;
    const allowed = eligible();
    let idleSeconds;
    try { idleSeconds = powerMonitor.getSystemIdleTime(); }
    catch { silence(); return; }
    const busy = service.getSettings().busy;
    if (!allowed || busy) { silence(); return; }
    if (talkJob) return;
    const message = presence.sample({ eligible: allowed, idleSeconds, busy });
    const talk = selfTalk.sample({ allowed: allowed && !busy, blocked: Boolean(bubble) || Boolean(message), options: service.getSettings().petSelfTalk });
    const next = message || talk;
    if (next) {
      if (service.getSettings().petSelfTalk.mode === 'model') void speakModel(next, idleSeconds);
      else displayBubble(next);
    }
  }
  function speakNow() {
    if (!eligible() || service.getSettings().busy) return { shown: false };
    presence.suppress();
    if (service.getSettings().petSelfTalk.mode === 'model') {
      selfTalk.suppress();
      let idleSeconds = 0;
      try { idleSeconds = powerMonitor.getSystemIdleTime(); } catch { /* Use a neutral state. */ }
      return speakModel({ kind: 'manual' }, idleSeconds, true);
    }
    displayBubble(selfTalk.speak(service.getSettings().petSelfTalk));
    return { shown: true };
  }
  function reaction(action) {
    if (!eligible() || service.getSettings().busy || Date.now() - lastReactionAt < 10000) return;
    const texts = { pet: '嘿嘿，摸摸头就有精神啦～', wave: '我在呢，要一起把问题想明白吗？',
      stretch: '伸个懒腰，继续陪你学习～', sleep: '我眯一小会儿，需要我时叫我哦。', idle: '醒啦醒啦，随时等你来聊天。',
      game: '游戏时间！这局打完就来找你～', icecream: '冰凉凉的，陪你一起休息一下～',
      shy: '哎呀……不要一直看着我啦～' };
    if (!Object.hasOwn(texts, action)) return;
    lastReactionAt = Date.now();
    presence.suppress();
    displayBubble({ kind: 'reaction', text: texts[action] });
  }
  const show = (open = true, action) => {
    opened = open;
    clearBubble(true);
    onChange();
    emit({ type: 'visibility', open, action });
    if (open) view.webContents.focus();
    return { ok: true };
  };
  const name = () => service.getSettings().assistantName;
  const petGeometry = scale => {
    const [width, height] = win.getContentSize();
    return petLayout({ width, height, top: chromeHeight(), scale, position, bubble: Boolean(bubble) });
  };
  const resizePet = scale => {
    try {
      const previous = petGeometry(service.getSettings().petScale);
      service.saveSettings({ petScale: scale });
      const next = petGeometry(scale);
      position = {
        x: previous.anchor.x + previous.petWidth / 2 - next.petWidth / 2,
        y: previous.anchor.y + previous.bounds.height - next.bounds.height,
      };
      onChange();
    } catch (err) { emit({ type: 'notice', message: err.message }); }
  };
  const sizeMenu = () => {
    const scale = service.getSettings().petScale, index = PET_SCALES.indexOf(scale);
    return [
      { label: '放大', enabled: index < PET_SCALES.length - 1, click: () => resizePet(PET_SCALES[index + 1]) },
      { label: '缩小', enabled: index > 0, click: () => resizePet(PET_SCALES[index - 1]) },
      { label: '恢复默认（100%）', enabled: scale !== 1, click: () => resizePet(1) },
      { type: 'separator' },
      ...PET_SCALES.map(value => ({ label: `${value * 100}%${value === 1 ? '（默认）' : ''}`,
        type: 'radio', checked: value === scale, click: () => resizePet(value) })),
    ];
  };
  const menu = () => { Menu.buildFromTemplate([
    { label: `与 ${name()} 对话`, click: () => show(true) },
    { label: `让 ${name()} 看看当前工作台`, click: () => show(true, 'capture') },
    { label: '桌宠动作', submenu: [
      // 只列出有真实视频动作的选项；wave/pet/sleep 仍作为长按摸头、
      // 闲置变化与自动入睡的骨架状态存在，只是不再出现在菜单里。
      ['吃冰淇淋', 'icecream'], ['玩游戏机', 'game'], ['伸懒腰', 'stretch'], ['害羞', 'shy'], ['唤醒 / 回到待机', 'idle'],
    ].map(([label, action]) => ({ label, click: () => { show(false); emit({ type: 'pet-action', action }); reaction(action); } })) },
    { label: '桌宠尺寸', submenu: sizeMenu() },
    { type: 'separator' },
    { label: `${service.getSettings().petVisible ? '隐藏' : '显示'} ${name()} 小伙伴`, click: () => {
      try { service.saveSettings({ petVisible: !service.getSettings().petVisible }); silence(); onChange(); }
      catch (err) { emit({ type: 'notice', message: err.message }); }
    } },
    { label: '桌宠主动气泡', type: 'checkbox', checked: service.getSettings().petBubblesEnabled, click: () => {
      try { service.saveSettings({ petBubblesEnabled: !service.getSettings().petBubblesEnabled }); silence(); onChange(); }
      catch (err) { emit({ type: 'notice', message: err.message }); }
    } },
    { label: '碎碎念一句', click: () => { show(false); speakNow(); } },
    { label: '助手设置', click: () => show(true, 'settings') },
  ]).popup({ window: win }); return { ok: true }; };
  const handle = (name, callback) => ipcMain.handle(`assistant:${name}`, (event, ...args) => {
    const wc = view.webContents;
    if (wc.isDestroyed() || event.sender !== wc || event.senderFrame !== wc.mainFrame ||
      event.senderFrame.url.split(/[?#]/)[0] !== 'study://hub/assistant.html') throw new Error('拒绝不可信的助手请求。');
    return callback(...args);
  });
  handle('settings', () => service.getSettings());
  handle('pet-self-talk', speakNow);
  handle('save-settings', (value) => { const result = service.saveSettings(value); silence(); onChange(); return result; });
  handle('dismiss-bubble', () => { silence(); return { ok: true }; });
  handle('pet-reaction', (action) => { if (action !== 'pet') throw new Error('桌宠互动参数无效。'); reaction(action); return { ok: true }; });
  handle('probe-connection', (value) => service.probeConnection(value));
  handle('test-model', (value) => service.testModel(value));
  handle('context', (value) => service.getContext(value));
  handle('history', () => service.getHistory());
  handle('clear', () => service.clear());
  handle('conversations', () => service.getConversations());
  handle('new-conversation', () => service.newConversation());
  handle('select-conversation', (id) => service.selectConversation(id));
  handle('update-conversation', (value) => service.updateConversation(value));
  handle('documents', () => service.getDocuments());
  handle('save-document', (value) => service.saveDocument(value));
  handle('remember', (value) => service.remember(value));
  handle('export-conversation', (id) => service.exportConversation(id));
  handle('ask', (value) => service.ask(value));
  handle('cancel', () => service.cancel());
  handle('capture', () => service.captureWorkbench());
  handle('release', (ids) => service.release(ids));
  handle('show', (open) => { if (typeof open !== 'boolean') throw new Error('显示参数无效。'); return show(open); });
  handle('menu', menu);
  handle('resize-panel', (value) => {
    if (!value || typeof value.width !== 'number' || !Number.isFinite(value.width) ||
      (value.persist !== undefined && typeof value.persist !== 'boolean')) throw new Error('助手面板宽度无效。');
    if (!opened) return panelSize();
    const next = Math.max(MIN_WIDTH, Math.min(maxWidth(), Math.round(value.width)));
    if (value.persist) service.saveSettings({ panelWidth: next });
    panelWidth = next;
    onChange();
    return panelSize();
  });
  handle('move', (delta) => {
    if (opened || !delta || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return;
    const old = petAnchor || view.getBounds();
    position = { x: old.x + Math.max(-500, Math.min(500, delta.x)), y: old.y + Math.max(-500, Math.min(500, delta.y)) };
    onChange();
  });
  handle('copy', async (text) => {
    if (typeof text !== 'string' || text.length > 16 * 1024 * 1024) throw new Error('要复制的内容无效或过长。');
    await clipboard.writeText(text);
  });
  handle('pick-images', async () => {
    const result = await dialog.showOpenDialog(win, { title: `添加要问 ${name()} 的图片`,
      properties: ['openFile', 'multiSelections'], filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }] });
    if (result.canceled) return [];
    if (result.filePaths.length > 4) throw new Error('一次最多选择 4 张图片。');
    const output = [];
    try {
      for (const file of result.filePaths) {
        if (!['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(file).toLowerCase())) throw new Error('仅支持 PNG、JPEG 和 WebP。');
        if (fs.statSync(file).size > 12 * 1024 * 1024) throw new Error('单张图片不能超过 12 MB。');
        output.push(service.addImage({ buffer: fs.readFileSync(file), name: path.basename(file) }));
      }
    } catch (err) { service.release(output.map((image) => image.id)); throw err; }
    return output;
  });
  handle('paste-image', async () => {
    if (typeof clipboard.readImage === 'function') {
      const image = await clipboard.readImage();
      return image.isEmpty() ? null : service.addImage({ buffer: image.toPNG(), name: '粘贴的图片' });
    }
    for (const item of await clipboard.read()) {
      const type = item.types.find((value) => ['image/png', 'image/jpeg', 'image/webp'].includes(value));
      if (!type) continue;
      const blob = await item.getType(type);
      if (blob.size > 12 * 1024 * 1024) throw new Error('单张图片不能超过 12 MB。');
      return service.addImage({ buffer: Buffer.from(await blob.arrayBuffer()), name: '粘贴的图片' });
    }
    return null;
  });
  win.contentView.addChildView(view);
  navigationPolicy(view.webContents, 'study://hub/assistant.html');
  win.webContents.on('context-menu', (_event, params) => { if (params.y <= 82) menu(); });
  view.webContents.on('did-start-loading', () => { rendererReady = false; silence(); });
  view.webContents.on('did-finish-load', () => { rendererReady = true; emit({ type: 'visibility', open: opened }); onChange(); });
  view.webContents.on('did-finish-load', () => {
    void applyTheme();
    void applyTextSize(view.webContents, getTextSize()).catch(error => console.error('加载助手文字尺寸失败', error.message));
  });
  for (const event of ['blur', 'hide', 'minimize']) win.on(event, silence);
  for (const event of ['show', 'hide', 'minimize', 'restore']) win.on(event, renderVisibility);
  for (const event of ['suspend', 'lock-screen']) powerMonitor.on(event, silence);
  const presenceTimer = setInterval(samplePresence, 2000);
  presenceTimer.unref?.();
  void view.webContents.loadURL('study://hub/assistant.html');
  return {
    show, name, isOpen: () => opened, width: () => opened ? actualWidth() : 0,
    setTextSize: percent => applyTextSize(view.webContents, percent),
    applyTheme,
    // 窄代理：只把学习任务所需的方法交给英语等功能，不暴露助手内部服务。
    // session() 创建任务级连接快照：进行中任务不受设置切换影响。
    learning: {
      status: () => service.learningStatus(),
      complete: (input) => service.learningComplete(input),
      session: () => service.createLearningSession(),
    },
    raise: () => win.contentView.addChildView(view),
    layout: () => {
      const [width, height] = win.getContentSize();
      view.setVisible(!isObscured() && (opened || service.getSettings().petVisible));
      renderVisibility();
      const geometry = petGeometry(service.getSettings().petScale);
      petAnchor = geometry.anchor;
      const currentWidth = actualWidth();
      view.setBounds(opened ? { x: width - currentWidth, y: chromeHeight(), width: currentWidth, height: Math.max(1, height - chromeHeight()) } : geometry.bounds);
      if (!opened) emit({ type: 'pet-layout', ...geometry });
      if (opened) emit({ type: 'panel-size', ...panelSize() });
    },
    close: () => {
      disposed = true;
      clearInterval(presenceTimer); clearTimeout(bubbleTimer);
      for (const event of ['blur', 'hide', 'minimize']) win.removeListener(event, silence);
      for (const event of ['show', 'hide', 'minimize', 'restore']) win.removeListener(event, renderVisibility);
      for (const event of ['suspend', 'lock-screen']) powerMonitor.removeListener(event, silence);
      service.shutdown(); if (!view.webContents.isDestroyed()) view.webContents.close();
    },
  };
}
module.exports = { mountAssistant };
