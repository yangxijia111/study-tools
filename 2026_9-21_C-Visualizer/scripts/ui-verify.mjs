// 交互改动真机验证（v1.2 之后）：运行直达结果 / 调试按钮 / 输出面板位置 / 黑夜模式
// 通过 CDP（原生 WebSocket）驱动 headless Chrome；用法：node scripts/ui-verify.mjs [baseUrl]
import { spawn } from 'node:child_process';

const BASE = process.argv[2] ?? 'http://localhost:4173/';
const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = 9224;

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--headless=new',
  '--no-first-run',
  '--no-default-browser-check',
  '--user-data-dir=' + process.env.TEMP + '/cv-ui-verify-profile',
  'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWsUrl() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const tabs = await res.json();
      const page = tabs.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* chrome 尚未就绪 */ }
    await sleep(300);
  }
  throw new Error('无法连接 Chrome CDP');
}

let ws;
let msgId = 0;
const pending = new Map();

function send(method, params, sessionId) {
  const id = ++msgId;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
}

let sessionId;
async function evl(expr) {
  const r = await send('Runtime.evaluate', {
    expression: expr,
    awaitPromise: true,
    returnByValue: true,
  }, sessionId);
  if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text));
  return r.result.value;
}

const fail = (msg) => { throw new Error(msg); };

async function main() {
  const wsUrl = await getWsUrl();
  ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message));
      else p.resolve(m.result);
    }
  };

  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Page.enable', {}, sessionId);
  await send('Page.navigate', { url: BASE }, sessionId);
  await sleep(3000); // 等待加载 + worker 预热

  // ---- 1. 初始状态：运行 + 调试按钮并排，均可用 ----
  const btns = await evl(`(() => {
    const b = [...document.querySelectorAll('.controls button')];
    return b.map((x) => ({ text: x.textContent.trim(), title: x.title, disabled: x.disabled }));
  })()`);
  console.log('控制按钮:', JSON.stringify(btns));
  if (!btns.some((b) => b.text.includes('运行') && !b.disabled)) fail('缺少可用的「运行」按钮');
  if (!btns.some((b) => b.text.includes('调试') && !b.disabled)) fail('缺少可用的「调试」按钮');

  // ---- 2. 布局：输出面板在左栏（编辑器下方、控制流上方），不在底栏右下角 ----
  const layout = await evl(`(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right }; };
    const editor = document.querySelector('.editor-wrap');
    const output = document.querySelector('.output-panel');
    const flow = document.querySelector('.left-col > .panel:not(.output-panel)');
    const bottom = document.querySelector('.bottombar');
    return { editor: r(editor), output: r(output), flow: r(flow), bottom: r(bottom) };
  })()`);
  console.log('布局:', JSON.stringify(layout));
  if (layout.output.top < layout.editor.bottom - 2) fail('输出面板不在编辑器下方');
  if (layout.output.bottom > layout.flow.top + 2) fail('输出面板不在控制流上方');
  if (layout.output.bottom > layout.bottom.top + 2) fail('输出面板仍位于底栏区域（右下角问题未解决）');

  // ---- 3. 写入带 printf 的程序并点击「运行」：直达最终结果（最后一步 + 输出可见） ----
  await evl(`(() => {
    const cm = document.querySelector('.cm-content');
    cm.focus();
    document.execCommand('selectAll');
    document.execCommand('insertText', false, 'int main() {\\n  int a = 1;\\n  int b = 2;\\n  if (a < b) {\\n    a++;\\n  }\\n  printf("%d", a);\\n  return 0;\\n}');
    return true;
  })()`);
  await sleep(200);
  await evl(`[...document.querySelectorAll('.controls button')].find((b) => b.textContent.includes('运行')).click(); true`);
  await sleep(2500);
  const afterRun = await evl(`(() => ({
    indicator: document.querySelector('.step-indicator')?.textContent ?? null,
    output: document.querySelector('.output-pre')?.textContent ?? null,
    outputVisible: !!document.querySelector('.output-pre'),
    desc: document.querySelector('.step-desc')?.textContent?.slice(0, 40) ?? null,
    nextDisabled: [...document.querySelectorAll('button')].find((b) => b.title === '下一步')?.disabled ?? null,
    prevDisabled: [...document.querySelectorAll('button')].find((b) => b.title === '上一步')?.disabled ?? null,
    error: document.querySelector('.error-banner')?.textContent ?? null,
  }))()`);
  console.log('运行后:', JSON.stringify(afterRun));
  if (afterRun.error) fail('出现错误横幅: ' + afterRun.error);
  const m1 = /第 (\d+) \/ (\d+) 步/.exec(afterRun.indicator ?? '');
  if (!m1) fail('步骤指示器异常: ' + afterRun.indicator);
  if (Number(m1[1]) !== Number(m1[2])) fail(`运行未直达最后一步（第 ${m1[1]} / ${m1[2]} 步）`);
  if (!(afterRun.output ?? '').includes('2')) fail('输出面板未显示 printf 结果: ' + afterRun.output);
  if (afterRun.nextDisabled !== true) fail('最后一步时「下一步」应禁用');
  if (afterRun.prevDisabled !== false) fail('最后一步时「上一步」应可用');

  // ---- 4. 点击「调试」：从第 1 步开始，可单步 ----
  await evl(`[...document.querySelectorAll('.controls button')].find((b) => b.textContent.includes('调试')).click(); true`);
  await sleep(2500);
  const afterDebug = await evl(`document.querySelector('.step-indicator')?.textContent ?? null`);
  console.log('调试后:', afterDebug);
  if (!/第 1 \/ \d+ 步/.test(afterDebug)) fail('调试未停在第 1 步: ' + afterDebug);
  await evl(`[...document.querySelectorAll('button')].find((b) => b.title === '下一步').click(); true`);
  await sleep(200);
  const afterNext = await evl(`document.querySelector('.step-indicator')?.textContent ?? null`);
  console.log('下一步后:', afterNext);
  if (!/第 2 \/ \d+ 步/.test(afterNext)) fail('单步失败: ' + afterNext);

  // ---- 5. 黑夜模式：切换 + 持久化 + 编辑器主题联动 ----
  // 先归零到已知状态：显式写入 light 偏好并重新加载（避免依赖测试机的系统偏好）
  await evl(`localStorage.setItem('cv-theme', 'light'); true`);
  await send('Page.navigate', { url: BASE }, sessionId);
  await sleep(2500);
  const themeBefore = await evl(`document.documentElement.dataset.theme ?? null`);
  const bodyBgBefore = await evl(`getComputedStyle(document.body).backgroundColor`);
  if (themeBefore !== 'light') fail('写入 light 偏好后未回到浅色: ' + themeBefore);
  await evl(`[...document.querySelectorAll('button')].find((b) => b.title.includes('白天 / 黑夜')).click(); true`);
  await sleep(300);
  const dark = await evl(`(() => ({
    attr: document.documentElement.dataset.theme ?? null,
    bodyBg: getComputedStyle(document.body).backgroundColor,
    panelBg: getComputedStyle(document.querySelector('.topbar')).backgroundColor,
    editorBg: getComputedStyle(document.querySelector('.cm-editor')).backgroundColor,
    stored: localStorage.getItem('cv-theme'),
    toggleText: [...document.querySelectorAll('button')].find((b) => b.title.includes('白天 / 黑夜'))?.textContent.trim() ?? null,
  }))()`);
  console.log('黑夜模式:', JSON.stringify(dark), '（切换前:', themeBefore, bodyBgBefore, '）');
  if (dark.attr !== 'dark') fail('data-theme 未切换为 dark');
  if (dark.stored !== 'dark') fail('偏好未持久化到 localStorage');
  const lum = (c) => { const [r, g, b] = c.match(/\d+/g).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  if (lum(dark.bodyBg) >= 80) fail('body 背景仍为浅色: ' + dark.bodyBg);
  if (lum(dark.panelBg) >= 120) fail('顶栏背景仍为浅色: ' + dark.panelBg);
  if (lum(dark.editorBg) >= 120) fail('编辑器未跟随暗色: ' + dark.editorBg);

  // 刷新后偏好保持
  await send('Page.navigate', { url: BASE }, sessionId);
  await sleep(2500);
  const themeAfterReload = await evl(`document.documentElement.dataset.theme ?? null`);
  console.log('刷新后主题:', themeAfterReload);
  if (themeAfterReload !== 'dark') fail('刷新后黑夜偏好丢失');

  // 切回白天
  await evl(`[...document.querySelectorAll('button')].find((b) => b.title.includes('白天 / 黑夜')).click(); true`);
  await sleep(200);
  const backLight = await evl(`({ attr: document.documentElement.dataset.theme, bg: getComputedStyle(document.body).backgroundColor, stored: localStorage.getItem('cv-theme') })`);
  console.log('切回白天:', JSON.stringify(backLight));
  if (backLight.attr !== 'light') fail('未能切回白天');
  if (lum(backLight.bg) <= 150) fail('切回白天后背景仍暗: ' + backLight.bg);

  console.log('UI VERIFY PASS');
}

main()
  .catch((e) => { console.error('UI VERIFY FAIL:', e.message); process.exitCode = 1; })
  .finally(() => {
    try { chrome.kill(); } catch { /* ignore */ }
  });
