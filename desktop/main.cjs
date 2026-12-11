'use strict';
const { app, BrowserWindow, WebContentsView, ipcMain, nativeTheme, protocol, net, session, dialog, shell, clipboard } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const { pathToFileURL, URL } = require('node:url');
const { isInside, resolveAsset, validRoute } = require('./paths.cjs');
const { moduleUrl, allowedNavigation } = require('./module-routing.cjs');
const { createPlannerBackups, registerPlannerBridge } = require('./planner-backups.cjs');
const { registerPlannerTasks } = require('./planner-task-bridge.cjs');
const { taskDraft, taskSource } = require('./planner-task-contract.cjs');
const { registerLabBridge } = require('./lab-bridge.cjs');
const { registerCSyntaxBridge } = require('./c-syntax-bridge.cjs');
const { registerNativeC } = require('./native-c/bridge.cjs');
const { createNotesStore, registerNotesBridge } = require('./notes-store.cjs');
const { createEnglishStore, registerEnglishBridge } = require('./english-store.cjs');
const { createEnglishAiService } = require('./english-ai.cjs');
const { createPoliticsStore, registerPoliticsBridge } = require('./politics-store.cjs');
const { createTextbookLibrary } = require('./politics-textbooks.cjs');
const { mountAssistant } = require('./assistant-host.cjs');
const { mountBootAnimation } = require('./boot-host.cjs');
const { createWorkbenchSettings } = require('./workbench-settings.cjs');
const { applyTextSize } = require('./text-size.cjs');
const { createWorkbenchLearningStore } = require('./workbench-learning-store.cjs');
const { createWorkbenchLearningService } = require('./workbench-learning-service.cjs');
const { createFeedbackAttachments } = require('./workbench-feedback-attachments.cjs');
const { registerExperimentBridge } = require('./experiment-bridge.cjs');

const root = path.resolve(__dirname, '..');
const storageRoot = app.isPackaged ? path.dirname(process.execPath) : root;
const modules = require('../modules.json');
const findModule = (id) => modules.find((item) => item.id === id);
const benchPath = path.join(root, findModule('codebench').directory);
const labPath = path.join(root, findModule('structures').directory);
const toolchainRoot = app.isPackaged && path.join(root, 'toolchains', 'native-c');
const bundledToolchains = toolchainRoot && fs.existsSync(toolchainRoot) ? {
  'gcc-c': path.join(toolchainRoot, 'bin', 'gcc.exe'),
  'gcc-cpp': path.join(toolchainRoot, 'bin', 'g++.exe'),
  python: path.join(toolchainRoot, 'opt', 'bin', 'python3.exe'),
} : undefined;
if (bundledToolchains) {
  // 仅用于本进程及其子进程，编译产物仍能找到随包 C++ 运行库。
  process.env.PATH = [path.dirname(bundledToolchains['gcc-c']), path.dirname(bundledToolchains.python), process.env.PATH]
    .filter(Boolean).join(path.delimiter);
}
const dataArg = process.argv.find((arg) => arg.startsWith('--study-data='));
const dataDir = dataArg ? path.resolve(storageRoot, dataArg.slice('--study-data='.length)) : path.join(storageRoot, '.study-tools-data');
if (!isInside(storageRoot, dataDir)) throw new Error('工作台数据目录必须位于当前项目内。');
// 拒绝通过 junction 把运行数据写到项目之外。
for (let target = dataDir; isInside(storageRoot, target) && target !== storageRoot; target = path.dirname(target)) {
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) throw new Error(`数据路径包含链接：${target}`);
}
fs.mkdirSync(dataDir, { recursive: true });
const workbenchSettings = createWorkbenchSettings({ dataDir, moduleIds: modules.map(item => item.id) });
const temporary = path.join(dataDir, 'tmp');
fs.mkdirSync(temporary, { recursive: true });
const exportDir = path.join(dataDir, 'exports');
fs.mkdirSync(exportDir, { recursive: true });
process.env.TEMP = temporary;
process.env.TMP = temporary;
process.env.TMPDIR = temporary;
process.env.CCB_DATA_DIR = path.join(dataDir, 'codebench');
delete process.env.ELECTRON_RENDERER_URL;
app.setName('Study Tools');
app.setPath('appData', dataDir);
app.setPath('userData', path.join(dataDir, 'browser'));
app.setPath('sessionData', path.join(dataDir, 'browser'));
app.setPath('temp', temporary);
app.setPath('downloads', exportDir);
app.setPath('crashDumps', path.join(dataDir, 'crashes'));
app.setAppLogsPath(path.join(dataDir, 'logs'));
app.commandLine.appendSwitch('disk-cache-dir', path.join(dataDir, 'browser', 'Cache'));
protocol.registerSchemesAsPrivileged([
  { scheme: 'study', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

let win;
let settingsView;
let utilityView;
let utilityReady = false;
let utilityLoad;
const utilityUrl = 'study://hub/index.html?utility-overlay';
const utilityKinds = new Set(['search', 'help', 'feedback', 'computer']);
const utilityChannels = new Set([
  'study:get-state', 'study:utility-open', 'study:open', 'study:learning-state', 'study:learning-search',
  'study:feedback-context', 'study:feedback-save', 'study:feedback-image', 'study:feedback-export',
]);
const moduleAppearanceCss = ['suite-tokens.css', 'module-transparency.css']
  .map(file => fs.readFileSync(path.join(__dirname, 'ui/design', file), 'utf8')).join('\n');
const appearanceLoads = new WeakMap();
const playbackModules = new Set(['algorithms', 'c-visualizer', 'structures']);
const playbackVisibility = new WeakMap();
function moduleOpacity() { return state.opacityPreview ?? workbenchSettings.get().uiOpacity; }
async function applyModuleAppearance(wc, id, install = false) {
  if (wc.isDestroyed()) return;
  if (install) {
    const loading = wc.insertCSS(moduleAppearanceCss, { cssOrigin: 'user' });
    appearanceLoads.set(wc, loading);
    await loading;
  } else if (appearanceLoads.has(wc)) await appearanceLoads.get(wc);
  if (wc.isDestroyed()) return;
  const opacity = moduleOpacity();
  const theme = workbenchSettings.get().theme;
  await wc.executeJavaScript(`{
    const root = document.documentElement;
    if (root.dataset.studyAppearance !== 'original') {
      root.dataset.workbenchPage = ${JSON.stringify(id)};
      root.style.setProperty('--workbench-ui-alpha', ${JSON.stringify(String(opacity / 100))});
      root.style.setProperty('--workbench-ui-percent', ${JSON.stringify(String(opacity) + '%')});
      if (root.dataset.suiteSkin !== ${JSON.stringify(theme)}) {
        root.dataset.suiteSkin = ${JSON.stringify(theme)};
        window.dispatchEvent(new Event('study-appearance-change'));
      }
    }
  }`);
}
async function updateModuleAppearance() {
  await Promise.all([...views].map(([id, view]) => applyModuleAppearance(view.webContents, id).catch(error => {
    if (!view.webContents.isDestroyed()) console.error(`更新 ${id} 外观失败`, error.message);
  })));
}
const plannerBackups = findModule('planner') && createPlannerBackups({
  dataDir, sourceDir: path.join(root, findModule('planner').directory),
});
const notesStore = createNotesStore({
  dataDir: path.join(dataDir, 'notes'), moduleIds: modules.map((item) => item.id),
});
const englishStore = createEnglishStore({
  dataDir: path.join(dataDir, 'english'), moduleIds: modules.map((item) => item.id),
  seedArticles: require('./english-seed.cjs'),
});
const politicsStore = createPoliticsStore({
  dataDir: path.join(dataDir, 'politics'),
});
const learningStore = createWorkbenchLearningStore({ dataDir, moduleIds: modules.map(item => item.id) });
const learningService = createWorkbenchLearningService({ store: learningStore, notesStore, englishStore, modules, version: typeof app.getVersion === 'function' ? app.getVersion() : require('../package.json').version });
const feedbackAttachments = createFeedbackAttachments({ dataDir });
let feedbackContext = null;
let backend;
let backendClosed = false;
let backendShutdown = null;
let toolchainReady = Promise.resolve();
let labBridge;
let notesBridge;
let englishBridge;
let politicsBridge;
let plannerTasks;
let companion;
let boot;
let active = null;
let lastStudyModule = null; // 最近浏览的非随心记模块，供笔记关联“上次学习位置”
let generation = 0;
let quitting = false;
const views = new Map();
const plannerPages = new WeakMap();
const state = {
  active: null, dataDir, modules,
  status: Object.fromEntries(modules.map((item) => [item.id, { phase: 'idle' }])),
  toolchains: [], backendError: null, bootActive: false, bootLeaving: false, bootLastReason: null,
  settingsOpen: false, utilityOpen: null, utilityAnchor: null, opacityPreview: null, preferences: workbenchSettings.get(),
};
const chromeHeight = () => Math.round(82 * workbenchSettings.get().zoom / 100);
const shellOverlayOpen = () => state.settingsOpen || Boolean(state.utilityOpen);

function focusStudyPage() {
  if (boot?.isActive()) return;
  const moduleContents = views.get(active)?.webContents;
  const contents = state.status[active]?.phase === 'ready' && moduleContents && !moduleContents.isDestroyed()
    ? moduleContents : win.webContents;
  if (contents && !contents.isDestroyed()) contents.focus();
}

function setUtilityOpen(kind, anchor = null) {
  if (kind === state.utilityOpen || (kind && (state.settingsOpen || state.closing || boot?.isActive()))) return state.utilityOpen;
  const closingComputer = kind === null && state.utilityOpen === 'computer';
  state.utilityOpen = kind;
  state.utilityAnchor = kind === 'computer' ? anchor : null;
  layout();
  if (closingComputer && !win.webContents.isDestroyed()) win.webContents.focus();
  publish();
  if (kind) {
    if (utilityReady) utilityView.webContents.focus();
    else loadUtilityView();
  } else if (!state.settingsOpen && !closingComputer) focusStudyPage();
  return state.utilityOpen;
}

function loadUtilityView() {
  if (utilityLoad) return;
  const wc = utilityView.webContents;
  utilityLoad = wc.loadURL(utilityUrl).catch(error => {
    console.error('工具弹窗加载失败', error.message);
    setUtilityOpen(null);
  }).finally(() => { utilityLoad = null; });
}

function setSettingsOpen(open) {
  if (typeof open !== 'boolean') throw new Error('设置显示参数无效。');
  if (open && boot?.isActive()) return false;
  if (open) {
    state.utilityOpen = null;
    state.utilityAnchor = null;
  }
  state.settingsOpen = open;
  if (!open && state.opacityPreview !== null) { state.opacityPreview = null; void updateModuleAppearance(); }
  layout();
  publish();
  if (open) settingsView?.webContents.focus();
  else if (!state.utilityOpen) focusStudyPage();
  return open;
}

async function applyWorkbenchSettings() {
  const settings = workbenchSettings.get();
  if (state.utilityOpen === 'computer' && settings.zoom !== state.preferences.zoom) setUtilityOpen(null);
  state.preferences = settings;
  nativeTheme.themeSource = settings.theme;
  win.setAlwaysOnTop(settings.alwaysOnTop);
  win.webContents.setZoomFactor(settings.zoom / 100);
  for (const view of views.values()) if (!view.webContents.isDestroyed()) view.webContents.setZoomFactor(settings.zoom / 100);
  if (settingsView && !settingsView.webContents.isDestroyed()) settingsView.webContents.setZoomFactor(settings.zoom / 100);
  if (utilityView && !utilityView.webContents.isDestroyed()) utilityView.webContents.setZoomFactor(settings.zoom / 100);
  await updateModuleAppearance();
  await Promise.all([
    applyTextSize(win.webContents, settings.textSize),
    ...(settingsView ? [applyTextSize(settingsView.webContents, settings.textSize)] : []),
    ...(utilityView && utilityReady ? [applyTextSize(utilityView.webContents, settings.textSize)] : []),
    ...[...views.values()].map(view => applyTextSize(view.webContents, settings.textSize)),
    companion?.setTextSize(settings.textSize),
    companion?.applyTheme(),
  ]);
  layout();
  publish();
}

function publish() {
  state.active = active;
  state.assistantOpen = companion?.isOpen() ?? false;
  state.assistantWidth = companion?.width() ?? 0;
  state.assistantName = companion?.name() ?? 'cuin';
  state.bootActive = boot?.isActive() ?? false;
  state.bootLeaving = boot?.isLeaving() ?? false;
  state.bootLastReason = boot?.lastReason() ?? null;
  state.windowVisible = Boolean(win && !win.isDestroyed() && win.isVisible() && !win.isMinimized());
  state.windowFocused = Boolean(win && !win.isDestroyed() && win.isFocused());
  for (const [id, view] of views) syncPlaybackVisibility(id, view.webContents);
  if (win && !win.isDestroyed()) win.webContents.send('study:state', state);
  if (settingsView && !settingsView.webContents.isDestroyed()) settingsView.webContents.send('study:state', state);
  if (utilityView && !utilityView.webContents.isDestroyed()) utilityView.webContents.send('study:state', state);
}

function syncPlaybackVisibility(id, wc) {
  if (!playbackModules.has(id) || wc.isDestroyed() || wc.isLoadingMainFrame()) return;
  // A hidden WebContentsView may still report document.visibilityState as visible.
  const showing = active === id && state.status[id].phase === 'ready' &&
    state.windowVisible && !state.bootActive && !shellOverlayOpen() && !state.closing;
  if (playbackVisibility.get(wc) === showing) return;
  playbackVisibility.set(wc, showing);
  void wc.executeJavaScript(`{
    const root = document.documentElement;
    root.dataset.suiteActive = '${showing}';
    window.dispatchEvent(new Event('study-visibility-change'));
  }`).catch(error => {
    if (playbackVisibility.get(wc) === showing) playbackVisibility.delete(wc);
    if (!wc.isDestroyed() && !wc.isLoadingMainFrame()) console.error(`更新 ${id} 播放可见性失败`, error.message);
  });
}

function layout() {
  if (!win || win.isDestroyed()) return;
  const [width, height] = win.getContentSize();
  for (const [id, view] of views) {
    view.setVisible(id === active && state.status[id].phase === 'ready');
    view.setBounds({ x: 0, y: chromeHeight(), width: Math.max(1, width - (companion?.width() ?? 0)), height: Math.max(1, height - chromeHeight()) });
  }
  companion?.layout();
  if (utilityView) {
    // Keep the toolbar clickable while the native view covers the workspace.
    utilityView.setBounds({ x: 0, y: chromeHeight(), width, height: Math.max(1, height - chromeHeight()) });
    utilityView.setVisible(utilityReady && Boolean(state.utilityOpen));
    win.contentView.addChildView(utilityView);
  }
  if (settingsView) {
    settingsView.setBounds({ x: 0, y: 0, width, height });
    settingsView.setVisible(state.settingsOpen);
    win.contentView.addChildView(settingsView);
  }
  boot?.layout();
}

async function captureWorkbench({ includeImage = true } = {}) {
  const capturedActive = active;
  const item = findModule(active);
  if (active && state.status[active]?.phase !== 'ready') throw new Error('当前模块尚未加载完成，请稍后再截图。');
  const wc = views.get(active)?.webContents ?? win.webContents;
  const [width, height] = win.getContentSize();
  // loadURL may resolve before Chromium has submitted the first painted frame.
  await wc.executeJavaScript('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))');
  let picture;
  for (let attempt = 0; includeImage && attempt < 4; attempt++) {
    picture = await wc.capturePage(capturedActive ? undefined : {
      x: 0, y: chromeHeight(), width: width - (companion?.width() ?? 0), height: height - chromeHeight(),
    });
    if (picture.isEmpty()) continue;
    const pixels = picture.resize({ width: 64, height: 64 }).toBitmap();
    const colors = new Set();
    for (let index = 0; index < pixels.length; index += 4) colors.add(pixels.readUInt32LE(index));
    if (colors.size > 12) break;
    picture = null;
    await new Promise((resolve) => setTimeout(resolve, 180));
  }
  if (active !== capturedActive) throw new Error('截图时切换了学习模块，请重新截取当前页面。');
  if (includeImage && !picture) throw new Error('当前学习画面仍在载入，请稍后再次截图。');
  if (includeImage && picture.isEmpty()) throw new Error('未能截取当前工作台，请重试。');
  const details = await wc.executeJavaScript(`(() => {
    const visible = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    const editors = [...document.querySelectorAll('.cm-content, .monaco-editor .view-lines')]
      .filter(visible).map(el => el.innerText.slice(0, 10000));
    const selection = window.getSelection()?.toString().slice(0, 4000) || '';
    const scope = document.querySelector('main, #main, #root') || document.body;
    const text = [...scope.querySelectorAll('h1,h2,h3,p,pre,td,th,label,[role="alert"]')]
      .filter(visible).map(el => el.innerText).filter(Boolean).join('\\n').slice(0, 12000);
    return { title: document.title, route: location.pathname + location.search + location.hash, selection, editors, text };
  })()`);
  if (active !== capturedActive) throw new Error('读取页面时切换了学习模块，请重试。');
  const pageURL = wc.getURL();
  return { buffer: picture?.toJPEG(88), isCurrent: () => active === capturedActive && !wc.isDestroyed() && wc.getURL() === pageURL, context: {
    module: item?.name ?? '工作台总览', capturedAt: new Date().toISOString(), ...details,
  } };
}

function navigationPolicy(wc, entry, routes = []) {
  const allowed = (url) => allowedNavigation(entry, url, routes);
  wc.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (event, url) => {
    if (allowed(url)) return;
    event.preventDefault();
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
  });
  wc.on('will-redirect', (event, url) => { if (!allowed(url)) event.preventDefault(); });
  wc.on('will-attach-webview', (event) => event.preventDefault());
  wc.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.control || input.meta) && input.key === ',' && !input.alt && !input.isAutoRepeat) {
      event.preventDefault();
      setSettingsOpen(!state.settingsOpen);
      return;
    }
    if (state.utilityOpen && wc !== utilityView?.webContents && input.type === 'keyDown' && input.key === 'Escape' && !input.isAutoRepeat) {
      event.preventDefault();
      setUtilityOpen(null);
      return;
    }
    if (state.settingsOpen) return;
    if (input.type !== 'keyDown' || !input.alt) return;
    if (/^[0-9]$/.test(input.key) && (input.key === '0' || modules[Number(input.key) - 1])) {
      event.preventDefault();
      void openModule(input.key === '0' ? null : modules[Number(input.key) - 1].id);
    } else if (input.key === 'ArrowLeft' || input.key === 'ArrowRight') {
      event.preventDefault();
      navigate(input.key === 'ArrowLeft' ? 'back' : 'forward');
    }
  });
}

async function rememberLearningLocation(id, wc) {
  const item = findModule(id);
  if (!item || !wc || wc.isDestroyed() || typeof wc.getURL !== 'function') return;
  try {
    const url = new URL(wc.getURL());
    const entry = new URL(moduleUrl(root, item));

    if (url.protocol !== entry.protocol || url.host !== entry.host ||
        !allowedNavigation(entry.href, url.href, item.routing === 'document' ? item.routes : [])) return;
    const route = item.routing === 'document' ? url.pathname + url.search
      : (url.hash.slice(1) || (item.routing === 'view' ? '/today' : '/'));
    moduleUrl(root, item, route);
    await learningStore.rememberLocation({ moduleId: id, ...(route ? { route } : {}), label: item.name, updatedAt: new Date().toISOString() });
  } catch (error) { console.error('记录继续学习位置失败', error.message); }
}

async function learningOverview() {
  const result = await learningService.state();
  result.currentContext = { moduleId: active, version: app.getVersion() };
  result.overview = { ...result.overview, planner: { ready: false, todayCount: null, overdueCount: null, today: [] } };
  const planner = views.get('planner')?.webContents;
  if (planner && !planner.isDestroyed() && state.status.planner?.phase === 'ready') {
    try {
      const summary = await planner.executeJavaScript('typeof window.studyPlannerSummary === "function" ? window.studyPlannerSummary() : null');
      if (summary?.ready === true && Number.isSafeInteger(summary.todayCount) && summary.todayCount >= 0 &&
          Number.isSafeInteger(summary.overdueCount) && summary.overdueCount >= 0 && Array.isArray(summary.today)) {
        result.overview.planner = { ready: true, todayCount: summary.todayCount, overdueCount: summary.overdueCount,
          today: summary.today.slice(0, 5).filter(task => task && typeof task.id === 'string' && typeof task.title === 'string').map(task => ({
            id: task.id.slice(0, 100), title: task.title.slice(0, 200),
            ...(task.moduleId === 'math' && typeof task.route === 'string' && /^\/space\?snapshot=[a-zA-Z0-9_-]{1,80}$/.test(task.route)
              ? { moduleId: 'math', route: task.route } : { moduleId: 'planner', route: '/today' }),
            ...(Number.isFinite(task.estimatedMinutes) && task.estimatedMinutes >= 0 ? { estimatedMinutes: task.estimatedMinutes } : {}),
          })) };
      }
    } catch { result.overview.planner.message = '今日任务暂时无法读取，请打开学习计划查看。'; }
  }
  if (result.feedback?.screenshotToken) {
    try { result.feedbackScreenshot = feedbackAttachments.preview(result.feedback.screenshotToken); }
    catch { result.feedbackScreenshotError = '草稿截图暂时无法读取，请重新选择或移除。'; }
  }
  return result;
}

function navigate(action) {
  if (boot?.isActive() || state.settingsOpen) return;
  const view = views.get(active);
  if (!view) return;
  setUtilityOpen(null);
  const wc = view.webContents;
  if (action === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  else if (action === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  else if (action === 'reload') wc.reload();
}

async function openModule(id, route, complete = result => result) {
  if ((id !== null && !findModule(id)) || !validRoute(route)) throw new Error('模块或页面路径无效。');
  if (boot?.isActive()) return complete({ ok: false, message: '请先跳过或看完开屏动画。' });
  const item = findModule(id);
  const requestedUrl = item ? moduleUrl(root, item, route) : null;
  if (state.settingsOpen) setSettingsOpen(false);
  state.utilityOpen = null;
  state.utilityAnchor = null;
  const selection = ++generation;
  active = id;
  layout();
  if (id === null) { publish(); win.webContents.focus(); return complete({ ok: true }); }
  if (id && id !== 'notes') {
    lastStudyModule = id;
    // 导航状态不是数据写入；设置文件失败不应阻塞学习模块加载。
    try { workbenchSettings.remember(id); } catch (error) { console.error('保存上次模块失败', error.message); }
  }
  publish();
  if (id === 'codebench' && state.backendError) {
    state.status[id] = { phase: 'error', message: state.backendError };
    publish();
    return complete({ ok: false, message: state.backendError });
  }
  let view = views.get(id);
  const newView = !view || view.webContents.isDestroyed();
  if (newView) {
    const preload = id === 'codebench'
      ? path.join(benchPath, 'out-suite/preload/index.js')
      : id === 'structures' ? path.join(labPath, 'electron/preload.cjs')
        : id === 'c-visualizer' ? path.join(__dirname, 'c-syntax-preload.cjs')
        : id === 'planner' ? path.join(__dirname, 'planner-preload.cjs')
          : id === 'notes' ? path.join(__dirname, 'notes-preload.cjs')
          : id === 'english' ? path.join(__dirname, 'english-preload.cjs')
          : id === 'politics' ? path.join(__dirname, 'politics-preload.cjs')
            : id === 'math' ? path.join(__dirname, 'experiment-preload.cjs') : undefined;
    view = new WebContentsView({ webPreferences: {
      ...(preload ? { preload } : {}),
      contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true,
      webviewTag: false, backgroundThrottling: true,
    } });
    view.setBackgroundColor('#00000000');
    views.set(id, view);
    win.contentView.addChildView(view);
    companion?.raise();
    boot?.raise();
    view.setVisible(false);
    layout();
    const wc = view.webContents;
    if (id === 'planner') {
      plannerTasks.attach(wc);
      const page = { epoch: 0, load: null };
      plannerPages.set(wc, page);
      wc.on('did-start-navigation', (details, _url, inPlace, mainFrame) => {
        if ((details.isMainFrame ?? mainFrame) && !(details.isSameDocument ?? inPlace)) page.epoch++;
      });
      wc.on('render-process-gone', () => { page.epoch++; });
    }
    wc.on('did-navigate-in-page', (_event, _url, isMainFrame) => {
      if (isMainFrame !== false && active === id) void rememberLearningLocation(id, wc);
    });
    wc.on('did-finish-load', () => {
      playbackVisibility.delete(wc);
      syncPlaybackVisibility(id, wc);
      if (active === id) void rememberLearningLocation(id, wc);
      wc.setZoomFactor(workbenchSettings.get().zoom / 100);
      void applyModuleAppearance(wc, id, true).catch(error => console.error('加载模块外观失败', error.message));
      void applyTextSize(wc, workbenchSettings.get().textSize).catch(error => console.error('加载模块文字尺寸失败', error.message));
    });
    if (id === 'codebench') backend.trust(wc);
    navigationPolicy(wc, requestedUrl, item.routing === 'document' ? item.routes : []);
    wc.on('render-process-gone', (_event, details) => {
      if (id === 'planner' && views.get(id) !== view) return;
      state.status[id] = { phase: 'error', message: `页面进程退出（${details.reason}），请点击重新加载。` };
      if (active === id) view.setVisible(false);
      publish();
    });
    wc.on('did-fail-load', (_event, code, description, _url, isMainFrame) => {
      if (!isMainFrame || code === -3 || (id === 'planner' && views.get(id) !== view)) return;
      state.status[id] = { phase: 'error', message: `${description} (${code})` };
      view.setVisible(false);
      publish();
    });
  }
  const wc = view.webContents;
  const page = plannerPages.get(wc);
  const pendingLoad = page?.load;
  let epoch = pendingLoad?.epoch ?? page?.epoch;
  let loaded = pendingLoad ? await pendingLoad.promise : true;
  if (!newView && loaded && route && item.routing !== 'document' && (!page || page.epoch === epoch)) {
    await wc.executeJavaScript(`window.location.hash = ${JSON.stringify(route)}`);
  }
  if (!pendingLoad && (newView || state.status[id].phase === 'error' ||
      (route && item.routing === 'document' && wc.getURL() !== requestedUrl))) {
    // loadURL starts one new main-frame document. A later navigation must not inherit its waiters.
    const load = page ? { epoch: page.epoch + 1 } : null;
    if (load) epoch = load.epoch;
    const promise = (async () => {
      state.status[id] = { phase: 'loading' };
      publish();
      try {
        await wc.loadURL(newView || route ? requestedUrl : wc.getURL());
        await applyModuleAppearance(wc, id);
        await applyTextSize(wc, workbenchSettings.get().textSize);
        if (page && (wc.isDestroyed() || views.get(id) !== view || page.epoch !== load.epoch)) {
          // Do not leave the current view stuck in loading if this document was superseded.
          if (!wc.isDestroyed() && views.get(id) === view && state.status[id].phase === 'loading') {
            state.status[id] = { phase: 'error', message: '学习计划页面已变化，请重新打开。' };
            publish();
          }
          return false;
        }
        state.status[id] = { phase: 'ready' };
      } catch (err) {
        if (!page || views.get(id) === view) {
          state.status[id] = { phase: 'error', message: err.message };
          view.setVisible(false);
          publish();
        }
        return false;
      }
      publish();
      return true;
    })();
    if (load) page.load = Object.assign(load, { promise });
    try { loaded = await promise; }
    finally { if (load && page.load === load) page.load = null; }
  }
  const current = () => !page || (!wc.isDestroyed() && views.get(id) === view && page.epoch === epoch);
  const ok = loaded && state.status[id].phase === 'ready' && current();
  if (generation === selection && ok) {
    view.setVisible(true);
    if (!shellOverlayOpen()) wc.focus();
    // 原生视图切换未必触发 DOM focus/visibilitychange，显式通知笔记更新只读列表。
    if (id === 'notes') wc.send('notes:shown');
    void rememberLearningLocation(id, wc);
  }
  // Hand off synchronously so a task cannot cross a navigation between this check and the bridge.
  return complete({ ok: ok && current() });
}

function registerProtocol() {
  protocol.handle('study', async (request) => {
    const url = new URL(request.url);
    const item = findModule(url.hostname);
    const libraryAsset = item?.id === 'c-library' && url.pathname.startsWith('/library-data/');
    const assetPath = libraryAsset ? url.pathname.slice('/library-data'.length) : url.pathname;
    if (libraryAsset && assetPath !== '/catalog.json' && assetPath !== '/index.json' &&
        assetPath !== '/catalog-ds.json' && assetPath !== '/index-ds.json' &&
        !/^\/objects\/[a-f0-9]{64}\/[1-9]\d*\.webp$/.test(assetPath)) {
      return new Response('Not found', { status: 404 });
    }
    const directory = libraryAsset ? path.join(dataDir, 'c-library')
      : url.hostname === 'hub' ? path.join(__dirname, 'ui')
      : item && item.id !== 'codebench' ? path.dirname(path.join(root, item.directory, item.entry)) : null;
    if (!directory || !['GET', 'HEAD'].includes(request.method)) return new Response('Forbidden', { status: 403 });
    const filename = resolveAsset(directory, assetPath, { cleanUrls: item?.routing === 'document' });
    if (!filename) return new Response('Not found', { status: 404 });
    if (libraryAsset && !isInside(fs.realpathSync(dataDir), fs.realpathSync(filename))) {
      return new Response('Forbidden', { status: 403 });
    }
    const response = await net.fetch(pathToFileURL(filename).href);
    const headers = new Headers(response.headers);
    // 允许原项目已有的首屏主题脚本，按内容哈希授权，保持原有主题行为。
    const inlineHashes = filename.endsWith('.html')
      ? [...fs.readFileSync(filename, 'utf8').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
        .filter((match) => !/\bsrc\s*=/i.test(match[1]))
        .map((match) => `'sha256-${createHash('sha256').update(match[2].replace(/\r\n?/g, '\n')).digest('base64')}'`).join(' ')
      : '';
    headers.set('Content-Security-Policy', [
      "default-src 'self'", `script-src 'self' 'wasm-unsafe-eval' ${inlineHashes}`,
      "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:",
      "font-src 'self' data:", "connect-src 'self'", "worker-src 'self' blob:",
      "media-src 'self'",
      "object-src 'none'", "base-uri 'none'", "form-action 'none'",
    ].join('; '));
    return new Response(request.method === 'HEAD' ? null : response.body, { status: response.status, headers });
  });
}

function registerShellIpc() {
  plannerTasks = registerPlannerTasks({ ipcMain, getWebContents: () => views.get('planner')?.webContents });
  app.on('will-quit', () => plannerTasks.dispose());
  if (plannerBackups) registerPlannerBridge({ ipcMain, handler: plannerBackups, isTrusted: event => {
    const wc = views.get('planner')?.webContents;
    return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
      event.senderFrame.url.split('#')[0] === 'study://planner/index.html';
  } });
  const handle = (channel, callback) => ipcMain.handle(channel, (event, ...args) => {
    const trustedHub = event.sender === win?.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url === 'study://hub/index.html';
    const trustedSettings = event.sender === settingsView?.webContents && event.senderFrame === settingsView.webContents.mainFrame && event.senderFrame.url === 'study://hub/index.html?settings-overlay';
    const trustedUtility = utilityChannels.has(channel) && event.sender === utilityView?.webContents &&
      event.senderFrame === utilityView.webContents.mainFrame && event.senderFrame.url === utilityUrl;
    if (!trustedHub && !trustedSettings && !trustedUtility) throw new Error('拒绝不可信的工作台请求。');
    return callback(...args);
  });
  handle('study:get-state', () => state);
  handle('study:utility-open', (kind, expected, anchor) => {
    const validAnchor = kind === 'computer' ? Number.isFinite(anchor) && anchor >= 0 : anchor === undefined;
    if ((kind !== null && !utilityKinds.has(kind)) ||
        (expected !== undefined && (kind !== null || !utilityKinds.has(expected))) || !validAnchor) throw new Error('工具弹窗参数无效。');
    if (expected !== undefined && state.utilityOpen !== expected) return state.utilityOpen;
    return setUtilityOpen(kind === state.utilityOpen ? null : kind, anchor);
  });
  handle('study:settings-open', setSettingsOpen);
  handle('study:settings-preview', async (opacity) => {
    if (!state.settingsOpen || (opacity !== null && (!Number.isInteger(opacity) || opacity < 30 || opacity > 100 || opacity % 5 !== 0))) throw new Error('透明度预览参数无效。');
    state.opacityPreview = opacity;
    await updateModuleAppearance();
    publish();
  });
  handle('study:settings-save', async (patch) => {
    const settings = workbenchSettings.save(patch);
    if (Object.hasOwn(patch, 'uiOpacity')) state.opacityPreview = null;
    await applyWorkbenchSettings();
    return settings;
  });
  handle('study:learning-state', learningOverview);
  handle('study:learning-profile-save', profile => learningService.saveProfile(profile));
  handle('study:learning-search', query => learningService.search(query));
  handle('study:feedback-context', () => {
    feedbackContext = { moduleId: active, version: app.getVersion() };
    return { ...feedbackContext };
  });
  handle('study:feedback-save', async draft => {
    if (draft?.screenshotToken) feedbackAttachments.get(draft.screenshotToken);
    const savedDraft = learningStore.get().feedback;
    const clean = { ...draft };
    delete clean.moduleId;
    if (draft?.includeContext) {
      const moduleId = feedbackContext?.moduleId ||
        (savedDraft?.moduleId && draft.moduleId === savedDraft.moduleId ? savedDraft.moduleId : null);
      if (moduleId) clean.moduleId = moduleId;
    }
    return learningService.saveFeedback(clean);
  });
  handle('study:feedback-image', async () => {
    const selected = await dialog.showOpenDialog(win, { title: '选择要附加到反馈的截图', properties: ['openFile'],
      filters: [{ name: '截图（2 MB 以内）', extensions: ['png', 'jpg', 'jpeg'] }] });
    if (selected.canceled || selected.filePaths.length !== 1) return null;
    return feedbackAttachments.select(selected.filePaths[0]);
  });
  handle('study:feedback-export', async draft => {
    const screenshot = draft?.screenshotToken ? feedbackAttachments.get(draft.screenshotToken) : undefined;
    const savedDraft = learningStore.get().feedback;
    const priorModuleId = draft?.includeContext
      ? (feedbackContext?.moduleId || (savedDraft?.moduleId && draft.moduleId === savedDraft.moduleId ? savedDraft.moduleId : null)) : null;
    if (priorModuleId && !findModule(priorModuleId)) throw new Error('反馈中的学习模块已不再可用。');
    const context = draft?.includeContext ? { moduleId: priorModuleId, version: app.getVersion() } : null;
    const exported = await learningService.feedbackExport(draft, { screenshot, context });
    const selected = await dialog.showSaveDialog(win, { title: '导出本地内测反馈',
      defaultPath: path.join(exportDir, `study-feedback-${Date.now()}.json`), filters: [{ name: 'JSON 反馈文件', extensions: ['json'] }] });
    if (selected.canceled || !selected.filePath) return { canceled: true };
    if (!isInside(dataDir, selected.filePath)) throw new Error('反馈文件只能保存到本地学习数据目录内。');
    const temporary = `${selected.filePath}.${process.pid}.${createHash('sha256').update(String(Date.now())).digest('hex').slice(0, 12)}.tmp`;
    try {
      const fd = fs.openSync(temporary, 'wx', 0o600);
      try { fs.writeFileSync(fd, JSON.stringify(exported, null, 2), 'utf8'); fs.fsyncSync(fd); }
      finally { fs.closeSync(fd); }
      if (fs.existsSync(selected.filePath) && fs.lstatSync(selected.filePath).isSymbolicLink()) throw new Error('反馈文件不能是链接。');
      fs.renameSync(temporary, selected.filePath);
    } catch (error) { try { fs.rmSync(temporary, { force: true }); } catch {} throw error; }
    return { ok: true, path: selected.filePath };
  });
  ipcMain.handle('planner:open-source', (event, value) => {
    const wc = views.get('planner')?.webContents;
    if (!wc || event.sender !== wc || event.senderFrame !== wc.mainFrame ||
        event.senderFrame.url.split('#')[0] !== 'study://planner/index.html') throw new Error('拒绝不可信的任务来源请求。');
    const source = taskSource(value);
    return openModule(source.moduleId, source.route);
  });
  handle('study:open', (id, route) => openModule(id, route));
  handle('study:navigate', (action) => {
    if (!['back', 'forward', 'reload'].includes(action)) throw new Error('未知导航操作');
    navigate(action);
  });
  handle('study:reveal-data', () => shell.openPath(dataDir));
  handle('study:assistant', () => {
    setUtilityOpen(null);
    return companion.show(!companion.isOpen());
  });
  handle('study:boot-settings', () => boot.getSettings());
  handle('study:boot-save-settings', (patch) => boot.saveSettings(patch));
  handle('study:boot-replay', () => {
    setUtilityOpen(null);
    setSettingsOpen(false);
    return boot.start({ force: true });
  });
}

async function flushAndClose() {
  // 给编辑器的防抖自动保存留出时间，再等待各模块的真实持久化完成。
  await Promise.all([...views.values()].map(async (view) => {
    if (view.webContents.isDestroyed()) return;
    await view.webContents.executeJavaScript(`(async () => {
      document.activeElement?.blur();
      await new Promise((resolve) => setTimeout(resolve, 800));
      if (window.__studyToolsFlush) await window.__studyToolsFlush();
      window.dispatchEvent(new Event('beforeunload'));
    })()`);
  }));
  await labBridge?.drain();
  await notesBridge?.drain();
  await englishBridge?.drain();
  await politicsBridge?.drain();
  await learningStore.drain();
  await backend?.drain();
  await session.defaultSession.flushStorageData();
  // 数据库正常关闭完成后才销毁 renderer；失败继续交由现有 close 保护保留窗口。
  await backend?.shutdown();
  backendClosed = true;
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    registerProtocol();
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    session.defaultSession.on('will-download', (_event, item) => {
      const name = path.basename(item.getFilename());
      let destination = path.join(exportDir, name);
      if (fs.existsSync(destination)) destination = path.join(exportDir, `${Date.now()}-${name}`);
      item.setSavePath(destination);
      item.once('done', (_downloadEvent, status) => {
        if (status === 'completed') state.lastExport = destination;
        else state.lastExportError = `导出未完成：${status}`;
        publish();
      });
    });
    try {
      backend = require(path.join(benchPath, 'out-suite/main/study-backend.js')).startStudyBackend(benchPath, bundledToolchains);
      toolchainReady = backend.detectToolchains().then((list) => {
        // 复用已定位的 MSVC SDK 环境，使数据结构 Runner 也能直接使用本机 VS。
        // 仅影响本应用的子进程，系统和用户环境设置不变。
        const msvc = list.find((toolchain) => toolchain.kind === 'msvc-c');
        if (msvc?.env) {
          for (const key of ['PATH', 'INCLUDE', 'LIB', 'LIBPATH']) {
            if (msvc.env[key]) process.env[key] = msvc.env[key];
          }
        }
        state.toolchains = list.flatMap(({ languageIds, kind, program, version }) =>
          languageIds.map((language) => ({ language, compiler: kind, path: program, version })));
        publish();
      }).catch((err) => console.error('工具链探测失败', err));
    } catch (err) {
      state.backendError = err.message;
      console.error('编程练习初始化失败', err);
    }
    registerCSyntaxBridge({
      ipcMain, dataDir,
      getToolchains: async () => backend ? backend.detectToolchains() : [],
      isTrusted: (event) => {
        const wc = views.get('c-visualizer')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
          event.senderFrame.url.split('#')[0] === 'study://c-visualizer/index.html';
      },
    });
    const nativeC = registerNativeC({
      ipcMain, root, runtimeRoot: dataDir, dataDir: path.join(dataDir, 'c-runtime'),
      getToolchains: async () => backend ? backend.detectToolchains() : [],
      isTrusted: (event) => {
        const wc = views.get('c-visualizer')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame && event.senderFrame.url.split('#')[0] === 'study://c-visualizer/index.html';
      },
    });
    app.on('before-quit', () => nativeC.stop());
    const runner = require(path.join(labPath, 'electron/runner-core.cjs'));
    labBridge = registerLabBridge({
      ipcMain, dialog, runner, dataDir: path.join(dataDir, 'structures'), getWindow: () => win,
      prepareCompiler: () => toolchainReady, defaultCompiler: bundledToolchains?.['gcc-c'],
      isTrusted: (event) => {
        const wc = views.get('structures')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
          event.senderFrame.url.startsWith('study://structures/');
      },
    });
    // 随心记：跨学科笔记的存储、导出导入、模块跳转与复习任务入口。
    const studyContext = () => {
      const id = lastStudyModule ?? active;
      const item = findModule(id);
      if (!item) return null;
      const wc = views.get(id)?.webContents;
      let route;
      if (wc && !wc.isDestroyed()) {
        try {
          const url = new URL(wc.getURL());
          route = item.routing === 'document'
            ? url.pathname + url.search
            : (url.hash ? url.hash.slice(1) : undefined);
        } catch { route = undefined; }
      }
      return {
        moduleId: item.id, moduleName: item.name,
        ...(route ? { route } : {}),
        label: `${item.name}${route ? ' · 当前页面' : ''}`,
      };
    };
    // 复习任务仅通过受限领域命令进入 planner，由它确认主库提交。
    const createPlannerTask = async (draft) => {
      const payload = taskDraft(draft);
      return openModule('planner', undefined, result => {
        if (!result.ok) throw new Error(`学习计划未就绪：${result.message ?? ''}`);
        return plannerTasks.create(payload);
      });
    };
    const experimentBridge = registerExperimentBridge({
      ipcMain, notesStore, createPlannerTask,
      isTrusted: event => {
        const wc = views.get('math')?.webContents;
        if (!wc || event.sender !== wc || event.senderFrame !== wc.mainFrame) return false;
        try { const url = new URL(event.senderFrame.url); return url.protocol === 'study:' && url.host === 'math' && ['/lab', '/space'].includes(url.pathname); }
        catch { return false; }
      },
    });
    app.on('will-quit', () => experimentBridge.dispose());
    notesBridge = registerNotesBridge({
      ipcMain, store: notesStore, dialog,
      isTrusted: (event) => {
        const wc = views.get('notes')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
          event.senderFrame.url.split('#')[0] === 'study://notes/index.html';
      },
      manifest: modules,
      getStudyContext: studyContext,
      openModule: (id, route) => openModule(id, route),
      createPlannerTask,
      getWindow: () => win,
    });
    // 英语阅读：文章、词句与复习调度的存储、导出导入，以及随心记和学习计划的联动。
    // 智能辅助（翻译 / 检查 / 释义）通过惰性回调复用助手当前选择的模型连接；
    // 英语桥注册早于助手挂载，任务真正执行时才解析连接，初始化顺序安全。
    const englishAi = createEnglishAiService({ getLearning: () => companion?.learning ?? null });
    englishBridge = registerEnglishBridge({
      ipcMain, store: englishStore, dialog, clipboard,
      isTrusted: (event) => {
        const wc = views.get('english')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
          event.senderFrame.url.split('#')[0] === 'study://english/index.html';
      },
      manifest: modules,
      notesStore,
      createPlannerTask,
      openModule: (id, route) => openModule(id, route),
      getWindow: () => win,
      ai: englishAi,
    });
    // 政治理论：考点学习、闭卷回忆、复习调度与作答记录的存储和桥接，复用随心记／学习计划联动。
    politicsBridge = registerPoliticsBridge({
      textbooks: createTextbookLibrary({ dataDir, packaged: app.isPackaged }),
      ipcMain, store: politicsStore, dialog,
      isTrusted: (event) => {
        const wc = views.get('politics')?.webContents;
        return wc && event.sender === wc && event.senderFrame === wc.mainFrame &&
          event.senderFrame.url.split('#')[0] === 'study://politics/index.html';
      },
      manifest: modules,
      notesStore,
      createPlannerTask,
      openModule: (id, route) => openModule(id, route),
      getWindow: () => win,
    });
    win = new BrowserWindow({
      width: 1500, height: 960, minWidth: 1120, minHeight: 800, title: '学习工作台 · Study Tools',
      show: false, autoHideMenuBar: true, backgroundColor: '#0d111b',
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
        nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false },
    });
    // WebContentsView can retain DOM visibility on minimize; report native state.
    for (const event of ['focus', 'blur', 'show', 'hide', 'minimize', 'restore']) win.on(event, publish);
    registerShellIpc();
    settingsView = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
    } });
    settingsView.setBackgroundColor('#00000000');
    settingsView.setVisible(false);
    win.contentView.addChildView(settingsView);
    navigationPolicy(settingsView.webContents, 'study://hub/index.html?settings-overlay');
    settingsView.webContents.on('did-finish-load', publish);
    settingsView.webContents.on('did-finish-load', () => {
      void applyTextSize(settingsView.webContents, workbenchSettings.get().textSize).catch(error => console.error('加载设置文字尺寸失败', error.message));
    });
    settingsView.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace && state.opacityPreview !== null) {
        state.opacityPreview = null;
        void updateModuleAppearance();
        publish();
      }
    });
    settingsView.webContents.on('render-process-gone', () => setSettingsOpen(false));
    void settingsView.webContents.loadURL('study://hub/index.html?settings-overlay').catch(error => console.error('设置页面加载失败', error.message));
    utilityView = new WebContentsView({ webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true,
      nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false,
    } });
    utilityView.setBackgroundColor('#00000000');
    utilityView.setVisible(false);
    win.contentView.addChildView(utilityView);
    const utilityContents = utilityView.webContents;
    navigationPolicy(utilityContents, utilityUrl);
    utilityContents.on('did-finish-load', () => {
      utilityReady = true;
      const { zoom, textSize } = workbenchSettings.get();
      utilityContents.setZoomFactor(zoom / 100);
      void applyTextSize(utilityContents, textSize).catch(error => console.error('加载工具弹窗文字尺寸失败', error.message));
      layout();
      publish();
      if (state.utilityOpen) utilityContents.focus();
    });
    utilityContents.on('render-process-gone', () => {
      utilityReady = false;
      setUtilityOpen(null);
    });
    loadUtilityView();
    companion = mountAssistant({ win, ipcMain, dataDir, capture: captureWorkbench, navigationPolicy,
      canSpeak: () => !shellOverlayOpen() && !state.closing && !(boot?.isActive() ?? true),
      isObscured: () => state.settingsOpen || (state.utilityOpen !== null && state.utilityOpen !== 'computer'),
      chromeHeight,
      getTextSize: () => workbenchSettings.get().textSize,
      getTheme: () => workbenchSettings.get().theme,
      onChange: () => { layout(); publish(); } });
    boot = mountBootAnimation({ win, ipcMain, dataDir,
      onChange: () => { layout(); publish(); },
      restoreFocus: () => {
        const wc = views.get(active)?.webContents ?? win.webContents;
        if (!wc.isDestroyed()) wc.focus();
      },
    });
    boot.start();
    void applyWorkbenchSettings();
    navigationPolicy(win.webContents, 'study://hub/index.html');
    win.on('resize', () => {
      if (state.utilityOpen === 'computer') setUtilityOpen(null);
      else { layout(); publish(); }
    });
    win.once('ready-to-show', () => win.show());
    win.on('close', (event) => {
      if (quitting) return;
      event.preventDefault();
      if (state.closing) return;
      boot?.close();
      state.closing = true;
      publish();
      void flushAndClose().then(() => {
        quitting = true;
        companion?.close();
        if (settingsView && !settingsView.webContents.isDestroyed()) settingsView.webContents.close();
        if (!utilityContents.isDestroyed()) utilityContents.close();
        for (const view of views.values()) if (!view.webContents.isDestroyed()) view.webContents.close();
        win.close();
      }).catch((err) => {
        state.closing = false;
        publish();
        dialog.showErrorBox('保存学习数据失败', `工作台暂未退出，请重试。\n${err.message}`);
      });
    });
    win.webContents.on('did-finish-load', () => {
      win.webContents.setZoomFactor(workbenchSettings.get().zoom / 100);
      void applyTextSize(win.webContents, workbenchSettings.get().textSize).catch(error => console.error('加载工作台文字尺寸失败', error.message));
      // A renderer reload closes the native overlay so modules cannot stay hidden.
      if (state.settingsOpen) setSettingsOpen(false);
      if (state.utilityOpen) setUtilityOpen(null);
      publish();
    });
    void win.loadURL('study://hub/index.html').then(async () => {
      // Resolve the startup choice once, after the opening animation finishes.
      while (boot?.isActive() && !win.isDestroyed() && !state.closing) await new Promise(resolve => setTimeout(resolve, 100));
      if (win.isDestroyed() || state.closing) return;
      const id = workbenchSettings.startupModule();
      if (id) await openModule(id);
    }).catch(error => console.error('启动页面加载失败', error));
    console.log(`学习工作台已启动。数据目录：${dataDir}`);
  }).catch((err) => {
    console.error(err);
    dialog.showErrorBox('工作台启动失败', `${err.message}\n请在项目根目录执行 npm run build 后重试。`);
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', (event) => {
    if (!quitting && win && !win.isDestroyed()) { event.preventDefault(); win.close(); return; }
    if (backend && !backendClosed) {
      event.preventDefault();
      if (backendShutdown === null) {
        backendShutdown = backend.shutdown().then(() => {
          backendClosed = true;
          app.quit();
        }).catch((err) => {
          backendShutdown = null;
          quitting = false;
          state.closing = false;
          publish();
          dialog.showErrorBox('保存学习数据失败', `工作台暂未退出，请重试。\n${err.message}`);
        });
      }
      return;
    }
    labBridge?.shutdown();
  });
}
