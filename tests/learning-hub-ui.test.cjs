'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'desktop/ui/learning.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'desktop/ui/index.html'), 'utf8');
const app = fs.readFileSync(path.join(root, 'desktop/ui/app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'desktop/ui/learning.css'), 'utf8');
const copy = (value) => JSON.parse(JSON.stringify(value));
const tick = () => new Promise((resolve) => setImmediate(resolve));

function helperFixture() {
  const context = vm.createContext({ window: {}, location: { search: '?settings-overlay' }, URLSearchParams, setTimeout, clearTimeout });
  vm.runInContext(source, context);
  return context.window.studyToolsLearningHelpers;
}

function fakeTimers() {
  let id = 0;
  const pending = new Map();
  return {
    setTimer(callback) { const key = ++id; pending.set(key, callback); return key; },
    clearTimer(key) { pending.delete(key); },
    size() { return pending.size; },
    run() {
      const callbacks = [...pending.values()];
      pending.clear();
      return callbacks.map((callback) => callback());
    },
  };
}

class Node {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.listeners = new Map();
    this.attributes = new Map();
    this.dataset = {};
    this.value = '';
    this.checked = false;
    this.disabled = false;
    this.hidden = false;
    this.open = false;
    this.className = '';
    this._text = '';
    this.focused = false;
  }
  get textContent() { return this._text + this.children.map((child) => child.textContent).join(''); }
  set textContent(value) { this._text = String(value); this.children = []; }
  set innerHTML(_value) { throw new Error('动态内容不能通过 innerHTML 注入。'); }
  get childElementCount() { return this.children.length; }
  append(...nodes) { this.children.push(...nodes); }
  addEventListener(name, callback) {
    if (!this.listeners.has(name)) this.listeners.set(name, []);
    this.listeners.get(name).push(callback);
  }
  dispatch(name, values = {}) {
    const event = { target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...values };
    for (const callback of this.listeners.get(name) || []) callback(event);
    if (name === 'cancel' && !event.defaultPrevented) this.close();
    return event;
  }
  click() { if (!this.disabled) this.dispatch('click'); }
  focus() { this.focused = true; }
  scrollIntoView() { this.scrolled = true; }
  setAttribute(name, value) { this.attributes.set(name, String(value)); }
  hasAttribute(name) { return this.attributes.has(name); }
  removeAttribute(name) { this.attributes.delete(name); }
  querySelector(selector) {
    for (const child of this.children) {
      if (selector.startsWith('.') && child.className.split(' ').includes(selector.slice(1))) return child;
      const match = child.querySelector(selector);
      if (match) return match;
    }
    return null;
  }
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatch('close'); }
  getBoundingClientRect() { return { left: 20, top: 20, right: 580, bottom: 650 }; }
}

async function page(overrides = {}, stateOverrides = {}, overlay = false) {
  const timers = fakeTimers();
  const nodes = new Map();
  const subjects = [];
  for (const match of html.matchAll(/<([a-z][\w-]*)\b([^>]*\bid="([^"]+)"[^>]*)>/gi)) {
    const node = new Node(match[1]);
    node.id = match[3];
    node.hidden = /\bhidden(?:\s|>|$)/.test(match[2]);
    const value = match[2].match(/\bvalue="([^"]*)"/);
    if (value) node.value = value[1];
    nodes.set(node.id, node);
  }
  for (const match of html.matchAll(/<input\b[^>]*name="learning-subject"[^>]*value="([^"]+)"[^>]*>/g)) {
    const node = new Node('input'); node.value = match[1]; subjects.push(node);
  }
  const document = {
    documentElement: new Node('html'),
    createElement: (tag) => new Node(tag),
    querySelector(selector) {
      if (!selector.startsWith('#')) throw new Error(`未模拟选择器：${selector}`);
      const node = nodes.get(selector.slice(1));
      if (!node) throw new Error(`选择器未接入 HTML：${selector}`);
      return node;
    },
    querySelectorAll(selector) {
      if (selector === '[name="learning-subject"]') return subjects;
      if (selector === '[name="learning-subject"]:checked') return subjects.filter((node) => node.checked);
      throw new Error(`未模拟列表选择器：${selector}`);
    },
  };
  const calls = { open: [], utility: [], savedFeedback: [], exportedFeedback: [], profiles: [], capture: 0, search: [] };
  const modules = [{ id: 'notes', name: '随心记' }, { id: 'english', name: '英语阅读' }, { id: 'planner', name: '学习计划' }, { id: 'math', name: '数学实验室' }];
  const shell = { active: null, modules, utilityOpen: null };
  let onState;
  const state = {
    profile: null, lastLocation: { moduleId: 'notes', route: '/?note=n_demo', label: '链表复习' }, feedback: null,
    overview: {
      planner: { ready: true, todayCount: 1, overdueCount: 0, today: [{ id: 't_demo', title: '复习链表', route: '/today', estimatedMinutes: 20 }] },
      english: { dueCount: 3, recentArticle: { id: 'a_demo', title: 'Daily reading', route: '/read?article=a_demo' } },
    },
    ...stateOverrides,
  };
  const api = {
    learningState: async () => state,
    open: async (id, route) => { calls.open.push({ id, route }); },
    getState: async () => shell,
    onState: callback => { onState = callback; },
    showUtility: async (kind, expected) => {
      calls.utility.push(kind);
      if (expected !== undefined && shell.utilityOpen !== expected) return shell.utilityOpen;
      shell.utilityOpen = shell.utilityOpen === kind ? null : kind;
      render(shell.active);
      return shell.utilityOpen;
    },
    feedbackContext: async () => ({ moduleId: shell.active, version: '1.0.0' }),
    saveFeedback: async (draft) => { calls.savedFeedback.push(copy(draft)); state.feedback = copy(draft); return { feedback: draft }; },
    exportFeedback: async (draft) => { calls.exportedFeedback.push(copy(draft)); return { ok: true }; },
    captureFeedback: async () => { calls.capture++; return { token: `fbimg_${'a'.repeat(32)}`, name: '问题截图.png', mime: 'image/png', previewUrl: 'data:image/png;base64,AAAA' }; },
    saveLearningProfile: async (profile) => { calls.profiles.push(copy(profile)); state.profile = copy(profile); return { profile }; },
    searchLearning: async (query) => { calls.search.push(query); return []; },
    ...overrides,
  };
  const context = vm.createContext({ window: { studyTools: api }, document, location: { search: overlay ? '?utility-overlay' : '' }, URLSearchParams,
    setTimeout: timers.setTimer, clearTimeout: timers.clearTimer });
  vm.runInContext(source, context);
  function render(active) {
    shell.active = active;
    if (overlay) onState(shell);
    else context.window.learningHub.render(shell);
  }
  render(null);
  await tick();
  return { nodes, get: (id) => nodes.get(id), subjects, state, api, calls, context, timers, render };
}

test('总览入口沿用旧选择器，学习卡片紧接 hero 且对话框适配有限视口', () => {
  for (const selector of ['search', 'module-grid', 'tool-grid', 'no-results', 'guide', 'learning-profile-dialog', 'feedback-dialog']) {
    assert.ok(html.includes(`id="${selector}"`), selector);
  }
  const hero = html.indexOf('hero-corner');
  const snapshot = html.indexOf('id="learning-snapshot"');
  const modules = html.indexOf('aria-labelledby="modules-heading"');
  assert.ok(hero < snapshot && snapshot < modules);
  assert.match(html, /id="search"[^>]*maxlength="100"/);
  assert.match(html, /id="feedback-include-context"(?![^>]*checked)/);
  assert.match(html, /id="feedback-toggle"[^>]*aria-label="提交使用反馈"/);
  assert.match(app, /card\.dataset\.search\.includes\(query\)/);
  assert.match(app, /window\.learningHub\?\.render\(state\)/);
  assert.match(css, /grid-template-columns:\s*1\.08fr 1fr 1fr/);
  assert.match(css, /max-height:\s*min\(740px, calc\(100vh - 32px\)\)/);
  assert.match(css, /\.learning-dialog-body\s*\{[^}]*min-height:\s*0[^}]*overflow-y:\s*auto/);
  assert.match(css, /min-width:\s*0/);
  assert.match(html, /按 Enter 可快速创建普通任务/);
  assert.match(html, /三维实验保存为命名快照/);
  assert.match(html, /结束前最后一帧快照/);
});

test('纯 helpers 保留合法档案、拒绝超限，未就绪与未知计数不会伪造为零', () => {
  const helpers = helperFixture();
  assert.deepEqual(copy(helpers.normalizeProfile({ exam: ' 期末 ', subjects: ['数学', '数学', '英语'], chapter: '导数', minutes: '60', skipped: false })),
    { exam: '期末', subjects: ['数学', '英语'], chapter: '导数', minutes: 60, skipped: false });
  assert.throws(() => helpers.normalizeProfile({ exam: 'a'.repeat(81) }), /80/);
  assert.throws(() => helpers.normalizeProfile({ chapter: 'a'.repeat(121) }), /120/);
  assert.throws(() => helpers.normalizeProfile({ minutes: 1500 }), /1440/);
  assert.throws(() => helpers.normalizeProfile({ minutes: 2.5 }), /整数/);
  const normalized = copy(helpers.normalizeOverview({ planner: { todayCount: null }, english: { dueCount: null } }));
  assert.equal(normalized.planner.ready, false);
  assert.equal(normalized.planner.todayCount, null);
  assert.equal(normalized.planner.overdueCount, null);
  assert.equal(normalized.english.dueCount, null);
  assert.equal(helpers.normalizeOverview({ planner: { ready: 1 } }).planner.ready, false);
});

test('内容结果仅允许 notes/english 内部资源，拒绝外部跳转并保留稳定 ID', () => {
  const helpers = helperFixture();
  const safe = { id: 'n_demo', title: '<img src=x onerror=1>', snippet: '<script>x</script>', type: 'note', source: '随心记', moduleId: 'notes', route: '/?note=n_demo' };
  const results = helpers.normalizeSearchResults([safe, { ...safe, route: '//evil.test' }, { ...safe, route: 'https://evil.test' },
    { ...safe, moduleId: 'other' }, { ...safe, route: '/read\\secret' }]);
  assert.equal(results.length, 1);
  assert.equal(results[0].title, safe.title);
  assert.equal(results[0].id, 'n_demo');
  assert.equal(results[0].route, '/?note=n_demo');
});

test('搜索防抖减少请求，旧查询完成和旧失败都不能覆盖新结果', async () => {
  const helpers = helperFixture();
  const timers = fakeTimers();
  const states = [];
  const pending = new Map();
  const controller = helpers.createSearchController({
    search: (query) => new Promise((resolve, reject) => pending.set(query, { resolve, reject })),
    render: (state) => states.push(state), setTimer: timers.setTimer, clearTimer: timers.clearTimer,
  });
  controller.request('链');
  assert.equal(states.at(-1).phase, 'short');
  assert.equal(timers.size(), 0);
  controller.request('链表');
  controller.request('链表复习');
  assert.equal(timers.size(), 1);
  const first = timers.run()[0];
  controller.request('英语');
  const second = timers.run()[0];
  pending.get('英语').resolve([{ id: 'a_demo', title: '英语阅读', type: 'article', source: '英语阅读', moduleId: 'english', route: '/read?article=a_demo' }]);
  await second;
  pending.get('链表复习').resolve([{ id: 'n_old', title: '旧结果', type: 'note', source: '随心记', moduleId: 'notes', route: '/?note=n_old' }]);
  await first;
  assert.equal(states.at(-1).query, '英语');
  assert.equal(states.at(-1).results[0].id, 'a_demo');
  controller.request('旧错误'); const failed = timers.run()[0];
  controller.request('新错误'); const latest = timers.run()[0];
  pending.get('旧错误').reject(new Error('过时失败')); await failed;
  assert.equal(states.at(-1).phase, 'loading');
  pending.get('新错误').reject(new Error('当前失败')); await latest;
  assert.equal(states.at(-1).phase, 'error');
  controller.request('未完成'); const obsolete = timers.run()[0];
  controller.request('x'.repeat(101));
  assert.equal(states.at(-1).phase, 'too-long');
  assert.equal(timers.size(), 0);
  pending.get('未完成').resolve([]); await obsolete;
  assert.equal(states.at(-1).phase, 'too-long', '超长输入也必须使先前请求失效');
  controller.request('');
  assert.equal(states.at(-1).phase, 'idle');
});

test('总览显示具体资源、今日列表与复习数，所有入口复用模块导航', async () => {
  const p = await page();
  assert.equal(p.get('learning-today-count').textContent, '1');
  assert.equal(p.get('learning-due-count').textContent, '3');
  assert.match(p.get('learning-today-list').textContent, /复习链表.*打开今日任务/);
  p.get('learning-last-location').children[0].click();
  p.get('learning-due-list').children.at(-1).click();
  assert.deepEqual(p.calls.open, [{ id: 'notes', route: '/?note=n_demo' }, { id: 'english', route: '/read?article=a_demo' }]);
  p.state.overview.planner = { ready: false, todayCount: null, today: [] };
  await p.context.window.learningHub.refresh();
  assert.equal(p.get('learning-today-count').textContent, '—');
  assert.match(p.get('learning-today-list').textContent, /暂时不可用/);
});

test('今日实验任务从总览直达受控快照资源', async () => {
  const p = await page();
  p.state.overview.planner = { ready: true, todayCount: 1, overdueCount: 0,
    today: [{ id: 'task_snapshot', title: '复习马鞍面', moduleId: 'math', route: '/space?snapshot=space_demo' }] };
  await p.context.window.learningHub.refresh();
  p.get('learning-today-list').children[0].click();
  await tick();
  assert.deepEqual(p.calls.open.at(-1), { id: 'math', route: '/space?snapshot=space_demo' });
});

test('搜索 UI 以文本显示用户内容并区分来源、类型、稳定 ID 与空/失败态', async () => {
  let failure = false;
  const p = await page({ searchLearning: async () => {
    if (failure) throw new Error('索引不可用');
    return [{ id: 'n_demo', title: '<img src=x onerror=1>', snippet: '<script>alert(1)</script>', type: 'note', source: '本地随心记', moduleId: 'notes', route: '/?note=n_demo' }];
  } });
  p.get('search').value = '链表'; p.get('search').dispatch('input');
  assert.match(p.get('content-search-status').textContent, /正在搜索/);
  await Promise.all(p.timers.run());
  assert.match(p.get('content-search-results').textContent, /<img src=x onerror=1>/);
  assert.match(p.get('content-search-results').textContent, /笔记\s*· 随心记 · 来源：本地随心记/);
  assert.match(p.get('content-search-results').textContent, /ID n_demo/);
  p.get('content-search-results').children[0].children[0].click();
  assert.equal(p.calls.open.at(-1).route, '/?note=n_demo');
  failure = true; p.get('search').dispatch('input'); await Promise.all(p.timers.run());
  assert.match(p.get('content-search-status').textContent, /失败.*索引不可用/);
  assert.equal(p.get('content-search-retry').hidden, false);
  p.get('search').value = ''; p.get('search').dispatch('input');
  assert.equal(p.get('content-search').hidden, true);
});

test('导航和工具入口分别显示各自的 IPC 错误', async () => {
  const opened = [];
  const p = await page({ open: async (id, route) => {
    opened.push({ id, route });
    return { ok: false, message: '模拟导航失败' };
  }, showUtility: async () => { throw new Error('模拟弹窗失败'); } });

  p.get('learning-last-location').children[0].click(); await tick();
  assert.equal(p.get('toast').hidden, false);
  assert.equal(p.get('toast').textContent, '模拟导航失败');

  p.render('notes');
  p.get('global-search-toggle').click(); await tick();
  assert.equal(p.get('search').focused, false);
  assert.equal(p.get('toast').textContent, '模拟弹窗失败');

  p.get('global-help-toggle').click(); await tick();
  assert.equal(p.get('guide').open, false);
  assert.equal(p.get('toast').textContent, '模拟弹窗失败');
  assert.deepEqual(opened, [{ id: 'notes', route: '/?note=n_demo' }]);
});

test('反馈在当前模块立即打开，只有主动勾选来源、选择截图后才附上', async () => {
  let finishContext;
  const p = await page({ feedbackContext: () => new Promise(resolve => { finishContext = resolve; }) }, {}, true);
  p.render('english');
  void p.api.showUtility('feedback');
  assert.equal(p.get('feedback-dialog').open, true);
  assert.equal(p.get('feedback-actual').focused, true);
  assert.deepEqual(p.calls.open, []);
  finishContext({ moduleId: 'english', version: '1.0.0' }); await tick();
  assert.equal(p.get('feedback-include-context').checked, false);
  assert.equal(p.calls.capture, 0);
  p.get('feedback-save').click(); await tick();
  assert.equal(p.calls.savedFeedback[0].includeContext, false);
  assert.equal(p.calls.savedFeedback[0].screenshotToken, null);
  assert.equal(Object.hasOwn(p.calls.savedFeedback[0], 'moduleId'), false);
  p.get('feedback-goal').value = '想复习'; p.get('feedback-goal').dispatch('input');
  p.get('feedback-actual').value = '找不到入口'; p.get('feedback-actual').dispatch('input');
  p.get('feedback-include-context').checked = true;
  p.get('feedback-capture').click(); await tick();
  assert.equal(p.calls.capture, 1);
  p.get('feedback-save').click(); await tick();
  const draft = p.calls.savedFeedback.at(-1);
  assert.equal(draft.moduleId, 'english');
  assert.match(draft.screenshotToken, /^fbimg_/);
  assert.equal(Object.hasOwn(draft, 'screenshot'), false);
  assert.equal(Object.hasOwn(draft, 'previewUrl'), false);
  p.get('feedback-screenshot-remove').click();
  p.get('feedback-save').click(); await tick();
  assert.equal(p.calls.savedFeedback.at(-1).screenshotToken, null);
});

test('反馈导出只要求反馈内容，取消与保存失败保留输入', async () => {
  const p = await page({ exportFeedback: async (draft) => { p.calls.exportedFeedback.push(copy(draft)); return { canceled: true }; },
    saveFeedback: async () => { throw new Error('磁盘只读'); } }, {}, true);
  await p.api.showUtility('feedback'); await tick();
  p.get('feedback-export').click(); await tick();
  assert.equal(p.calls.exportedFeedback.length, 0);
  assert.match(p.get('feedback-status').textContent, /请填写反馈内容/);
  p.get('feedback-summary').value = '保留草稿'; p.get('feedback-summary').dispatch('input');
  p.get('feedback-actual').value = '出现错误'; p.get('feedback-actual').dispatch('input');
  p.get('feedback-save').click(); await tick();
  assert.match(p.get('feedback-status').textContent, /失败.*磁盘只读/);
  assert.equal(p.get('feedback-summary').value, '保留草稿');
  p.get('feedback-export').click(); await tick();
  assert.match(p.get('feedback-status').textContent, /已取消导出/);
  p.get('feedback-dialog').dispatch('cancel');
  assert.equal(p.get('feedback-dialog').open, false);
  await p.api.showUtility('feedback'); await tick();
  assert.equal(p.get('feedback-summary').value, '保留草稿');
});

test('学习档案可跳过并能修改，简单分配明确说明且保存失败保留草稿', async () => {
  const p = await page();
  p.get('learning-profile-open').click();
  assert.equal(p.get('learning-profile-dialog').open, true);
  p.get('learning-exam').value = 'a'.repeat(81);
  p.get('learning-minutes').value = '2000';
  p.get('learning-profile-skip').click(); await tick();
  assert.equal(p.calls.profiles[0].skipped, true);
  assert.equal(p.get('learning-profile-dialog').open, false);
  p.get('learning-profile-open').click();
  p.subjects[0].checked = p.subjects[1].checked = true;
  p.get('learning-minutes').value = '60'; p.get('learning-minutes').dispatch('input');
  assert.match(p.get('learning-profile-suggestion').textContent, /透明建议.*30 分钟\/科/);
  p.get('learning-exam').value = '期末';
  p.get('learning-profile-save').click(); await tick();
  assert.equal(p.calls.profiles.at(-1).skipped, false);
  assert.equal(p.get('learning-profile-dialog').open, true, '保存成功后保留弹窗，方便继续查看和修改档案');
  assert.match(p.get('learning-profile-status').textContent, /已保存在本机/);
  p.api.saveLearningProfile = async () => { throw new Error('保存不可用'); };
  p.get('learning-exam').value = '新的考试';
  p.get('learning-profile-save').click(); await tick();
  assert.match(p.get('learning-profile-status').textContent, /保存失败/);
  assert.equal(p.get('learning-exam').value, '新的考试');
  p.get('learning-profile-dialog').dispatch('cancel');
  assert.equal(p.get('learning-profile-dialog').open, false);
});

test('草稿截图预览不可用时保留令牌，明确移除后才清空', async () => {
  const token = `fbimg_${'b'.repeat(32)}`;
  const p = await page({}, { feedback: { goal: '目标', actual: '实际', impact: 'medium', includeContext: true, moduleId: 'english', screenshotToken: token },
    feedbackScreenshotError: '草稿截图暂时无法读取，请重新选择或移除。' }, true);
  await p.api.showUtility('feedback'); await tick();
  assert.match(p.get('feedback-screenshot-preview').textContent, /预览暂不可用/);
  assert.match(p.get('feedback-status').textContent, /重新选择或移除/);
  p.get('feedback-save').click(); await tick();
  assert.equal(p.calls.savedFeedback.at(-1).screenshotToken, token);
  p.get('feedback-screenshot-remove').click();
  p.get('feedback-save').click(); await tick();
  assert.equal(p.calls.savedFeedback.at(-1).screenshotToken, null);
});

test('顶栏调用浮层开关，搜索与帮助切换无需导航', async () => {
  const p = await page();
  p.render('notes');
  p.get('global-search-toggle').click();
  assert.equal(p.get('global-search-toggle').attributes.get('aria-expanded'), 'true');
  p.get('global-help-toggle').click();
  assert.equal(p.get('global-search-toggle').attributes.get('aria-expanded'), 'false');
  assert.equal(p.get('global-help-toggle').attributes.get('aria-expanded'), 'true');
  assert.deepEqual(p.calls.utility, ['search', 'help']);
  assert.deepEqual(p.calls.open, []);

  const overlay = await page({}, {}, true);
  await overlay.api.showUtility('search');
  assert.equal(overlay.get('global-search-dialog').open, true);
  assert.equal(overlay.get('global-search-input').focused, true);
  await overlay.api.showUtility('help');
  assert.equal(overlay.get('global-search-dialog').open, false);
  assert.equal(overlay.get('global-help-body').children[0].id, 'guide-content');
  assert.equal(overlay.get('global-help-dialog').open, true);
  overlay.get('global-help-close').click();
  assert.equal(overlay.get('global-help-dialog').open, false);
});
