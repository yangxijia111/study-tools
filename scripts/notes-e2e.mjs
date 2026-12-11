import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { root, benchDir, modules, inside, localEnv, buildsReady } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 随心记源码桌面验收：真实启动工作台，覆盖新建、编辑、搜索、回收恢复、
// 图片、保存失败保护、关联跳转、复习任务、JSON 备份，以及 Markdown 导入/分栏/安全预览/原文导出。
// 仅模拟原生对话框；Markdown 的导入确认、编辑、保存、模式切换与导出均通过正式 UI 完成。
if (!buildsReady()) throw new Error('请先执行 npm run build。');
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const executablePath = benchRequire('electron');
const reportDir = inside('artifacts/notes-e2e');
const profileArg = 'artifacts/notes-e2e/profile';
const profileDir = inside('artifacts/notes-e2e/profile');
// 测试使用隔离数据目录，绝不触碰真实 .study-tools-data。
fs.rmSync(profileDir, { recursive: true, force: true });
fs.mkdirSync(reportDir, { recursive: true });
const PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
const results = [];
const logs = [];
const pageErrors = [];
const markdownNetworkRequests = [];
const markdownGeometry = [];
const markdownTitle = 'AI 生成学习笔记：动态规划';
const markdownSource = [
  `# ${markdownTitle}`,
  '',
  '这是一份 AI 生成的中文笔记，包含 **最优子结构** 与 `dp[i]`，用于原文往返校验。',
  '',
  '## 状态与转移',
  '',
  '| 概念 | 含义 |',
  '| --- | --- |',
  '| 状态 | 前 i 项的最优解 |',
  '| 转移 | 比较选择与不选择 |',
  '',
  '- 确定状态',
  '- 推导转移',
  '',
  '1. 明确边界',
  '2. 验证答案',
  '',
  '- [x] 理解状态',
  '- [ ] 完成练习',
  '',
  '```javascript',
  'const dp = [0, 1];',
  'console.log("中文代码与 <标签> 保留", dp[1]);',
  '```',
  '',
  '$$',
  String.raw`dp[i] = \max(dp[i-1], dp[i-2] + w_i)`,
  '$$',
  '',
  '> 复习提示：先验证边界，再考虑优化。',
  '',
].join('\n');
const splitAddition = '\n## 分栏同步验证\n\n输入后 **即时渲染成功**，中文与标点原样保留。\n';
const markdownSavedSource = markdownSource + splitAddition;
const markdownFile = path.join(reportDir, 'ai-study-note.md');
const unsafeMarkdownFile = path.join(reportDir, 'unsafe-preview.markdown');
const markdownExportFile = path.join(reportDir, 'ai-study-note-export.md');
const exportFile = path.join(reportDir, 'notes-export.studynotes.json');
const unsafeMarkdownSource = [
  '# 不可信 Markdown 安全验证',
  '',
  '正常中文与 **安全内容仍可读**。',
  '',
  '<script>window.__notesMarkdownXss = "script"</script>',
  '<img src="https://notes-e2e.invalid/html-image.png" onerror="window.__notesMarkdownXss = \'onerror\'">',
  '<svg onload="window.__notesMarkdownXss = \'svg\'"><a xlink:href="javascript:alert(1)">恶意 SVG</a></svg>',
  '<iframe src="https://notes-e2e.invalid/frame"></iframe>',
  '<a href="jav&#x61;script:alert(1)" onclick="window.__notesMarkdownXss = \'click\'">编码危险链接</a>',
  '',
  '[危险脚本](javascript:alert%281%29)',
  '',
  '[危险数据](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '',
  '[本地文件](file:///C:/Windows/win.ini)',
  '',
  '![远程图片](https://notes-e2e.invalid/markdown-image.png)',
  '',
  '![协议相对图片](//notes-e2e.invalid/protocol-image.png)',
  '',
].join('\n');
// 文件均留在现有 artifacts 子目录；清掉本轮输出，防止把历史导出误当作本次成功。
fs.writeFileSync(markdownFile, markdownSource, 'utf8');
fs.writeFileSync(unsafeMarkdownFile, unsafeMarkdownSource, 'utf8');
for (const file of [exportFile, markdownExportFile]) fs.rmSync(file, { force: true });
let importedMarkdownId;
let application;

async function check(name, fn) {
  const started = Date.now();
  try {
    const detail = await fn();
    results.push({ name, ok: true, durationMs: Date.now() - started, detail });
    console.log(`PASS ${name}`, detail === undefined ? '' : JSON.stringify(detail));
    return detail;
  } catch (err) {
    results.push({ name, ok: false, error: err.stack });
    throw err;
  }
}

// 快照只读取隔离 profile，用于证明导入预览及取消没有创建或修改笔记文件。
function snapshotNotesFiles(directory = path.join(profileDir, 'notes')) {
  if (!fs.existsSync(directory)) return [];
  return fs.readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? snapshotNotesFiles(file) : [{
      file: path.relative(profileDir, file), dataBase64: fs.readFileSync(file).toString('base64'),
    }];
  });
}

function readNotesStore() {
  return JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
}

async function markdownEvidence(page, name) {
  const screenshot = `${name}.png`;
  await page.screenshot({ path: path.join(reportDir, screenshot) });
  // 只读几何与可见性证据；不调用业务函数、不修改 DOM、表单、存储或事件。
  const dom = await page.evaluate(() => {
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        x: rect.x, y: rect.y, right: rect.right, bottom: rect.bottom,
        width: rect.width, height: rect.height,
        visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none',
        clientWidth: element.clientWidth, scrollWidth: element.scrollWidth,
      };
    };
    return {
      viewport: { width: innerWidth, height: innerHeight },
      document: { width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth },
      tabs: Object.fromEntries(['edit', 'split', 'preview'].map((mode) => [mode,
        document.querySelector(`#tab-${mode}`)?.getAttribute('aria-selected') ?? null])),
      selectedNoteId: document.querySelector('.note-item[aria-current="true"]')?.getAttribute('data-id') ?? null,
      status: document.querySelector('#save-status')?.textContent,
      toast: document.querySelector('#toast')?.textContent,
      editor: box('#editor'), body: box('.editor-body'), source: box('#note-body'), preview: box('#body-preview'),
      dialog: box('#dlg-import'), exportButton: box('#btn-export-markdown'),
    };
  });
  const record = { name, screenshot, ...dom };
  markdownGeometry.push(record);
  fs.writeFileSync(path.join(reportDir, 'markdown-geometry.json'), JSON.stringify(markdownGeometry, null, 2));
  return record;
}

function assertMarkdownLayout(geometry) {
  assert(geometry.document.scrollWidth <= geometry.document.width + 1, '页面不应产生横向溢出');
  for (const [name, box] of [['源码栏', geometry.source], ['预览栏', geometry.preview]]) {
    assert(box?.visible, `${name}应可见`);
    assert(box.width >= 160 && box.height >= 80, `${name}应有可操作的可见区域`);
    assert(box.x >= -1 && box.right <= geometry.viewport.width + 1, `${name}应位于窗口横向范围内`);
    assert(box.y < geometry.viewport.height && box.bottom > 0, `${name}应与当前视口相交`);
  }
  const source = geometry.source;
  const preview = geometry.preview;
  const overlapX = Math.min(source.right, preview.right) - Math.max(source.x, preview.x);
  const overlapY = Math.min(source.bottom, preview.bottom) - Math.max(source.y, preview.y);
  assert(overlapX <= 1 || overlapY <= 1, '源码栏与预览栏不应相互遮挡');
  assert(geometry.preview.scrollWidth <= geometry.preview.clientWidth + 1, '预览内容不应撑破预览栏');
}

async function launch() {
  const app = await _electron.launch({
    executablePath, args: [root, `--study-data=${profileArg}`], cwd: root, env: localEnv(), timeout: 30000,
  });
  // 环境准备阶段一次配置原生选择/保存对话框队列；不模拟 IPC 或导入确认结果。
  await app.evaluate(({ dialog }, files) => {
    const state = {
      open: [files.backup, files.markdown, files.markdown, files.unsafe],
      save: [files.backup, files.markdownExport], calls: [],
    };
    globalThis.__notesE2eDialogs = state;
    dialog.showOpenDialog = async (...args) => {
      const filePath = state.open.shift();
      if (!filePath) throw new Error('测试未配置更多原生打开对话框');
      state.calls.push({ type: 'open', filePath, filters: args.at(-1)?.filters ?? [] });
      return { canceled: false, filePaths: [filePath] };
    };
    dialog.showSaveDialog = async (...args) => {
      const filePath = state.save.shift();
      if (!filePath) throw new Error('测试未配置更多原生保存对话框');
      state.calls.push({ type: 'save', filePath, filters: args.at(-1)?.filters ?? [] });
      return { canceled: false, filePath };
    };
  }, { backup: exportFile, markdown: markdownFile, unsafe: unsafeMarkdownFile, markdownExport: markdownExportFile });
  app.process().stdout?.on('data', (data) => logs.push(data.toString()));
  app.process().stderr?.on('data', (data) => logs.push(data.toString()));
  app.context().on('page', (page) => {
    page.on('request', (request) => {
      if (request.url().includes('notes-e2e.invalid')) markdownNetworkRequests.push(request.url());
    });
    page.on('pageerror', (error) => pageErrors.push({ url: page.url(), message: error.message }));
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(`\n[renderer ${page.url()}] ${message.text()}`);
    });
  });
  return app;
}

async function getModulePage(id) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const page = application.context().pages().find((p) => p.url().startsWith(`study://${id}/`));
    if (page) { await page.waitForLoadState('domcontentloaded'); return page; }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`没有发现 ${id} 的页面。页面：${application.context().pages().map((p) => p.url()).join(', ')}`);
}

async function openNotes(hub) {
  const result = await hub.evaluate(() => window.studyTools.open('notes'));
  assert.equal(result.ok, true);
  const page = await getModulePage('notes');
  await page.waitForSelector('#root .notes-app');
  return page;
}

const pasteImage = (page, name = '粘贴图.png') => page.evaluate(({ b64, fileName }) => {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const file = new File([bytes], fileName, { type: 'image/png' });
  const data = new DataTransfer();
  data.items.add(file);
  document.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
}, { b64: PNG_BASE64, fileName: name });

const dropImage = (page, name = '拖入图.png') => page.evaluate(({ b64, fileName }) => {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
  const file = new File([bytes], fileName, { type: 'image/png' });
  const data = new DataTransfer();
  data.items.add(file);
  document.dispatchEvent(new DragEvent('dragenter', { dataTransfer: data, bubbles: true, cancelable: true }));
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
}, { b64: PNG_BASE64, fileName: name });

try {
  application = await launch();
  const hub = await waitForBoot(application);
  await hub.waitForSelector('.module-card');

  await check('总览：随心记与六个既有模块并列展示', async () => {
    assert.equal(await hub.locator('.module-card').count(), modules.length);
    const card = hub.locator('.module-card[data-id="notes"]');
    await expect(card).toBeVisible();
    assert.equal(await hub.locator('#tabs button[data-module="notes"]').count(), 1);
    await hub.locator('#search').fill('随心记');
    // 后续新增模块的简介也可能包含「随心记」字样，只要求随心记自身卡片可见且唯一。
    assert.equal(await hub.locator('.module-card[data-id="notes"]:visible').count(), 1);
    await hub.locator('#search').fill('');
    return { modules: modules.length };
  });

  let notes = await openNotes(hub);
  console.log('环境准备完成：已隔离 profile、准备 Markdown 文件并模拟原生对话框；开始正式 UI 验证。');
  await check('随心记：空状态与首篇笔记（公式、代码块、标签）', async () => {
    await expect(notes.locator('#empty-list')).toBeVisible();
    await notes.locator('#btn-new').click();
    await expect(notes.locator('#editor')).toBeVisible();
    await notes.locator('#note-title').fill('KMP 失配指针');
    await notes.locator('#note-body').fill('next[j] 表示失配时模式串的回退位置。\n```\nif (s[i] != p[j]) j = next[j];\n```\n$$\nnext[j] = max\\{ k : p[0..k) = p[j-k..j) \\}\n$$\n> 复杂度均摊 O(n+m)');
    await notes.locator('#note-tags').fill('算法 #复习 KMP');
    await notes.locator('#note-subject').selectOption('编程');
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    await expect(notes.locator('.note-item .item-title')).toContainText('KMP 失配指针');
    return { saved: true };
  });

  await check('随心记：剪贴板粘贴与拖拽图片进入待保存区', async () => {
    await pasteImage(notes, '粘贴图.png');
    await expect(notes.locator('.attach-thumb', { hasText: '粘贴图.png' })).toBeVisible();
    await dropImage(notes, '拖入图.png');
    await expect(notes.locator('.attach-thumb', { hasText: '拖入图.png' })).toBeVisible();
    await notes.getByRole('button', { name: '保存', exact: true }).click();
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    assert.equal(await notes.locator('.attach-thumb').count(), 2);
    await notes.screenshot({ path: path.join(reportDir, 'editor.png') });
    return { attachments: 2 };
  });

  await check('随心记：真实磁盘写入失败时草稿与图片完整保留，恢复后可保存', async () => {
    const storeFile = path.join(profileDir, 'notes', 'notes.json');
    assert.ok(fs.existsSync(storeFile), '前置：notes.json 已存在');
    fs.chmodSync(storeFile, 0o444); // Windows 上只读属性会让替换改名的写入失败
    try {
      await notes.locator('#note-title').fill('KMP 失配指针（编辑中）');
      await expect(notes.locator('#save-status')).toHaveText(/保存失败/, { timeout: 8000 });
      await expect(notes.locator('#save-banner')).toBeVisible();
      assert.equal(await notes.locator('.attach-thumb').count(), 2, '附件不应消失');
      assert((await notes.locator('#note-body').inputValue()).includes('next[j]'), '正文草稿保留');
      assert((await notes.locator('#note-title').inputValue()).includes('编辑中'), '标题草稿保留');
    } finally {
      fs.chmodSync(storeFile, 0o666);
    }
    await notes.getByRole('button', { name: '重试保存' }).click();
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    await expect(notes.locator('.note-item .item-title')).toContainText('KMP 失配指针（编辑中）');
    return { draftKept: true, retried: true };
  });

  await check('随心记：第二篇笔记、标题/标签搜索与学科筛选', async () => {
    await notes.locator('#btn-new').click();
    await notes.locator('#note-title').fill('泰勒展开与误差界');
    await notes.locator('#note-body').fill('$$\nf(x) = \\sum f^{(k)}(a)/k! (x-a)^k\n$$\n余项用拉格朗日形式估计。');
    await notes.locator('#note-tags').fill('高数 期中');
    await notes.locator('#note-subject').selectOption('数学');
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    assert.equal(await notes.locator('.note-item').count(), 2);
    await notes.locator('#search-input').fill('泰勒');
    assert.equal(await notes.locator('.note-item:visible').count(), 1);
    await notes.locator('#search-input').fill('KMP');
    assert.equal(await notes.locator('.note-item:visible').count(), 1);
    await notes.locator('#search-input').fill('');
    await notes.locator('#subject-filter').selectOption('数学');
    assert.equal(await notes.locator('.note-item:visible').count(), 1);
    await notes.locator('#subject-filter').selectOption('all');
    assert.equal(await notes.locator('.note-item:visible').count(), 2);
    return { notes: 2 };
  });

  await check('随心记：预览渲染公式与代码块，切换模块保留编辑状态', async () => {
    await notes.locator('.note-item', { hasText: '泰勒展开' }).click();
    await notes.locator('#tab-preview').click();
    await expect(notes.locator('.body-preview .pv-formula')).toBeVisible();
    await expect(notes.locator('.body-preview pre code')).toHaveCount(0);
    await notes.locator('.note-item', { hasText: 'KMP' }).click();
    await notes.locator('#tab-preview').click();
    await expect(notes.locator('.body-preview pre code')).toBeVisible();
    assert((await notes.locator('.body-preview').innerText()).includes('next[j]'));
    // 切到学习计划再回来，未保存的输入仍在（视图不销毁）。
    await notes.locator('#tab-edit').click();
    await notes.locator('#note-body').fill('next[j] 表示失配时模式串的回退位置。（切换模块前补充）');
    await hub.evaluate(() => window.studyTools.open('planner'));
    await hub.evaluate(() => window.studyTools.open('notes'));
    await expect(notes.locator('#note-body')).toHaveValue(/切换模块前补充/, { timeout: 8000 });
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    return { preview: true, preserved: true };
  });

  await check('随心记：捕获上次学习位置、保存关联并跳转到对应章节', async () => {
    await hub.evaluate(() => window.studyTools.open('structures', '/course/3'));
    const structures = await getModulePage('structures');
    await structures.waitForTimeout(400);
    await openNotes(hub);
    await notes.locator('.note-item', { hasText: 'KMP' }).click();
    await notes.getByRole('button', { name: '关联上次学习位置' }).click();
    assert.equal(await notes.locator('#link-module').inputValue(), 'structures');
    assert.equal(await notes.locator('#link-route').inputValue(), '/course/3');
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    // 快捷入口路由同样可用：数据结构 → 系统课程。
    await notes.locator('#link-route').selectOption({ label: '系统课程' });
    await notes.getByRole('button', { name: '↗ 打开' }).click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 10000 }).toBe('structures');
    const jumped = await getModulePage('structures');
    await jumped.waitForTimeout(300);
    assert(jumped.url().includes('#/course'), jumped.url());
    return { captured: '/course/3', jumpedTo: jumped.url() };
  });

  await check('随心记：复习任务先确认再保存，真实写入学习计划', async () => {
    await openNotes(hub);
    await notes.locator('.note-item', { hasText: 'KMP' }).click();
    await notes.getByRole('button', { name: '＋ 添加复习任务' }).click();
    const dialog = notes.locator('#dlg-review');
    await expect(dialog).toBeVisible();
    await expect(notes.locator('#review-title')).toHaveValue('复习：KMP 失配指针（编辑中）');
    await notes.locator('#review-priority').selectOption('2');
    const due = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
    await notes.locator('#review-due').fill(due);
    await notes.locator('#review-confirm').click();
    await expect.poll(() => hub.evaluate(() => window.studyTools.getState().then((state) => state.active)), { timeout: 15000 }).toBe('planner');
    const planner = await getModulePage('planner');
    const created = await planner.evaluate((title) => {
      const DBRef = DB;
      const task = DBRef.tasks.find((item) => item.title === title);
      return task ? { id: task.id, priority: task.priority, dueDate: task.dueDate ?? null, done: !!task.done } : null;
    }, '复习：KMP 失配指针（编辑中）');
    assert(created, '学习计划中找不到生成的任务');
    assert.equal(created.priority, 2);
    assert.equal(created.dueDate, due);
    return created;
  });

  await check('随心记：回收站删除、恢复与彻底删除', async () => {
    await openNotes(hub);
    const before = await notes.locator('.note-item').count();
    await notes.locator('.note-item', { hasText: '泰勒展开' }).click();
    await notes.getByRole('button', { name: '移入回收站' }).click();
    await expect(notes.locator('.note-item')).toHaveCount(before - 1, { timeout: 8000 });
    await notes.locator('#tab-trash').click();
    const trashed = notes.locator('.note-item', { hasText: '泰勒展开' });
    await expect(trashed).toBeVisible();
    await notes.screenshot({ path: path.join(reportDir, 'trash.png') });
    await trashed.getByRole('button', { name: '恢复', exact: true }).click();
    await expect(trashed).toHaveCount(0, { timeout: 8000 });
    await notes.locator('#tab-list').click();
    await expect(notes.locator('.note-item', { hasText: '泰勒展开' })).toBeVisible();
    // 再走一遍彻底删除路径，并核对磁盘状态。
    await notes.locator('.note-item', { hasText: '泰勒展开' }).click();
    await notes.getByRole('button', { name: '移入回收站' }).click();
    await expect(notes.locator('.note-item')).toHaveCount(before - 1, { timeout: 8000 });
    await notes.locator('#tab-trash').click();
    notes.once('dialog', (dialogEvent) => dialogEvent.accept());
    await notes.locator('.note-item', { hasText: '泰勒展开' }).getByRole('button', { name: '彻底删除' }).click();
    await expect(notes.locator('.note-item', { hasText: '泰勒展开' })).toHaveCount(0, { timeout: 8000 });
    const storeRaw = JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
    assert.equal(storeRaw.notes.filter((note) => note.title.includes('泰勒')).length, 0, '磁盘上应已彻底删除');
    await notes.locator('#tab-list').click();
    return { restored: true, purged: true };
  });

  await check('随心记：导出包含图片，导入先预览再确认且不覆盖现有笔记', async () => {
    await openNotes(hub);
    await notes.locator('#btn-export').click();
    await expect.poll(() => fs.existsSync(exportFile) ? fs.statSync(exportFile).size : 0, { timeout: 10000 }).toBeGreaterThan(100);
    const bundle = JSON.parse(fs.readFileSync(exportFile, 'utf8'));
    assert.equal(bundle.format, 'study-tools/notes-export');
    const withImage = bundle.notes.find((note) => note.title.includes('KMP'));
    assert(withImage?.attachments?.length >= 2, '导出应包含图片');
    assert(withImage.attachments.some((file) => file.dataBase64 === PNG_BASE64), '图片字节应原样导出');
    const beforeCount = await notes.locator('.note-item').count();
    const beforeStore = JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
    await notes.locator('#btn-import').click();
    await expect(notes.locator('#dlg-import')).toBeVisible();
    await expect(notes.locator('#import-summary')).toContainText(`${bundle.notes.length} 条笔记`);
    await expect(notes.locator('#import-summary')).toContainText('新副本');
    await notes.locator('#import-confirm').click();
    await expect(notes.locator('.note-item')).toHaveCount(beforeCount + bundle.notes.length, { timeout: 10000 });
    const afterStore = JSON.parse(fs.readFileSync(path.join(profileDir, 'notes', 'notes.json'), 'utf8'));
    const afterById = new Map(afterStore.notes.map((note) => [note.id, note]));
    for (const note of beforeStore.notes) {
      const same = afterById.get(note.id);
      assert(same, `导入不应改动现有笔记：${note.title}`);
      assert.deepEqual(same, note, `导入不应改动现有笔记内容：${note.title}`);
    }
    await notes.screenshot({ path: path.join(reportDir, 'imported.png') });
    return { exported: bundle.notes.length, attachments: withImage.attachments.length, importedCopies: bundle.notes.length };
  });

  await check('随心记 Markdown：导入确认前与取消后均不落盘', async () => {
    await expect(notes.locator('#save-status')).toHaveText(/已保存|无修改/);
    const beforeCount = await notes.locator('.note-item').count();
    const beforeFiles = snapshotNotesFiles();
    const beforeSource = await notes.locator('#note-body').inputValue();
    await markdownEvidence(notes, 'markdown-01-before-import');
    await notes.locator('#btn-import').click();
    await expect(notes.locator('#dlg-import')).toBeVisible();
    await expect(notes.locator('#import-summary')).toContainText(path.basename(markdownFile));
    await expect(notes.locator('#import-titles')).toContainText(markdownTitle);
    assert.deepEqual(snapshotNotesFiles(), beforeFiles, '预览导入信息不应写入笔记目录');
    await expect(notes.locator('.note-item')).toHaveCount(beforeCount);
    await markdownEvidence(notes, 'markdown-02-import-confirmation');
    await notes.locator('#import-cancel').click();
    await expect(notes.locator('#dlg-import')).not.toBeVisible();
    await expect(notes.locator('.note-item')).toHaveCount(beforeCount);
    assert.equal(await notes.locator('#note-body').inputValue(), beforeSource, '取消导入应保留当前笔记原文');
    assert.deepEqual(snapshotNotesFiles(), beforeFiles, '取消导入不应创建笔记或附件文件');
    await markdownEvidence(notes, 'markdown-03-import-canceled');
    return { beforeCount, filesUnchanged: true };
  });

  await check('随心记 Markdown：UI 确认导入后自动打开完整语义预览', async () => {
    const beforeStore = readNotesStore();
    await notes.locator('#btn-import').click();
    await expect(notes.locator('#dlg-import')).toBeVisible();
    await expect(notes.locator('#import-titles')).toContainText(markdownTitle);
    await markdownEvidence(notes, 'markdown-04-before-confirm');
    await notes.locator('#import-confirm').click();
    await expect(notes.locator('#dlg-import')).not.toBeVisible();
    await expect(notes.locator('.note-item')).toHaveCount(beforeStore.notes.length + 1);
    // 不额外点击笔记或预览按钮，以便真实验证 importConfirm 的 noteId 自动选中行为。
    await expect(notes.locator('#note-title')).toHaveValue(markdownTitle);
    await expect(notes.locator('#tab-preview')).toHaveAttribute('aria-selected', 'true');
    await expect(notes.locator('#tab-edit')).toHaveAttribute('aria-selected', 'false');
    await expect(notes.locator('#tab-split')).toHaveAttribute('aria-selected', 'false');
    await expect(notes.locator('#note-body')).not.toBeVisible();
    const preview = notes.locator('#body-preview');
    await expect(preview).toBeVisible();
    await expect(preview.locator('h1')).toHaveText(markdownTitle);
    await expect(preview.locator('strong', { hasText: '最优子结构' })).toBeVisible();
    await expect(preview.locator('table')).toHaveCount(1);
    await expect(preview.locator('table th')).toHaveText(['概念', '含义']);
    await expect(preview.locator('table td')).toHaveText(['状态', '前 i 项的最优解', '转移', '比较选择与不选择']);
    await expect(preview.locator('ol > li')).toHaveText(['明确边界', '验证答案']);
    await expect(preview.locator('ul > li')).toHaveCount(4);
    const tasks = preview.locator('input[type="checkbox"]');
    await expect(tasks).toHaveCount(2);
    await expect(tasks.nth(0)).toBeChecked();
    await expect(tasks.nth(1)).not.toBeChecked();
    await expect(preview.locator('pre code.language-javascript')).toContainText('console.log("中文代码与 <标签> 保留", dp[1]);');
    await expect(preview).toContainText(String.raw`dp[i] = \max(dp[i-1], dp[i-2] + w_i)`);
    await expect(preview.locator('blockquote')).toContainText('复习提示');
    assert.equal(await notes.locator('#note-body').inputValue(), markdownSource, '导入不得重写 Markdown 原文');
    const afterStore = readNotesStore();
    const beforeIds = new Set(beforeStore.notes.map((note) => note.id));
    const added = afterStore.notes.filter((note) => !beforeIds.has(note.id));
    assert.equal(added.length, 1);
    assert.equal(added[0].body, markdownSource);
    importedMarkdownId = added[0].id;
    await expect(notes.locator('.note-item[aria-current="true"]')).toHaveAttribute('data-id', importedMarkdownId);
    for (const original of beforeStore.notes) {
      assert.deepEqual(afterStore.notes.find((note) => note.id === original.id), original, 'Markdown 导入不得改动既有笔记');
    }
    await markdownEvidence(notes, 'markdown-05-imported-preview');
    return { noteId: importedMarkdownId, semanticMarkdown: true, sourceUnchanged: true };
  });

  await check('随心记 Markdown：三态切换与分栏真实输入同步渲染', async () => {
    await notes.locator('#tab-edit').click();
    await expect(notes.locator('#tab-edit')).toHaveAttribute('aria-selected', 'true');
    await expect(notes.locator('#note-body')).toBeVisible();
    await expect(notes.locator('#body-preview')).not.toBeVisible();
    await markdownEvidence(notes, 'markdown-06-edit');
    await notes.locator('#tab-split').click();
    await expect(notes.locator('#tab-split')).toHaveAttribute('aria-selected', 'true');
    await expect(notes.locator('#tab-edit')).toHaveAttribute('aria-selected', 'false');
    await expect(notes.locator('#tab-preview')).toHaveAttribute('aria-selected', 'false');
    await expect(notes.locator('#note-body')).toBeVisible();
    await expect(notes.locator('#body-preview')).toBeVisible();
    await markdownEvidence(notes, 'markdown-07-split-before-input');
    await notes.locator('#note-body').fill(markdownSavedSource);
    // 不切换页签、不刷新页面：新增内容必须在当前可见预览里同步出现。
    await expect(notes.locator('#body-preview h2', { hasText: '分栏同步验证' })).toBeVisible();
    await expect(notes.locator('#body-preview strong', { hasText: '即时渲染成功' })).toBeVisible();
    assert.equal(await notes.locator('#note-body').inputValue(), markdownSavedSource);
    await notes.locator('#body-preview h2', { hasText: '分栏同步验证' }).scrollIntoViewIfNeeded();
    await markdownEvidence(notes, 'markdown-08-split-live-input');
    return { mode: 'split', livePreview: true };
  });

  await check('随心记 Markdown：显式保存、切换笔记重开后原文一致', async () => {
    await notes.locator('#btn-save').click();
    await expect(notes.locator('#save-status')).toHaveText(/已保存/, { timeout: 8000 });
    await expect.poll(() => readNotesStore().notes.find((note) => note.id === importedMarkdownId)?.body).toBe(markdownSavedSource);
    await markdownEvidence(notes, 'markdown-09-saved');
    await notes.locator('.note-item', { hasText: 'KMP' }).first().click();
    await expect(notes.locator('#note-title')).toHaveValue(/KMP/);
    await markdownEvidence(notes, 'markdown-10-switched-away');
    await notes.locator(`.note-item[data-id="${importedMarkdownId}"]`).click();
    await expect(notes.locator('#note-title')).toHaveValue(markdownTitle);
    await notes.locator('#tab-edit').click();
    await expect(notes.locator('#note-body')).toHaveValue(markdownSavedSource);
    await markdownEvidence(notes, 'markdown-11-reopened-source');
    await notes.locator('#tab-preview').click();
    await expect(notes.locator('#body-preview h2', { hasText: '分栏同步验证' })).toBeVisible();
    await markdownEvidence(notes, 'markdown-12-reopened-preview');
    return { originalSourcePreserved: true };
  });

  await check('随心记 Markdown：导出文件与已保存原文逐字节一致', async () => {
    await expect(notes.locator('#btn-export-markdown')).toBeVisible();
    await markdownEvidence(notes, 'markdown-13-before-export');
    await notes.locator('#btn-export-markdown').click();
    await expect(notes.locator('#toast')).toBeVisible();
    await expect(notes.locator('#toast')).toContainText(/已导出|导出成功/);
    await markdownEvidence(notes, 'markdown-14-export-feedback');
    await expect.poll(() => fs.existsSync(markdownExportFile) ? fs.statSync(markdownExportFile).size : 0).toBe(Buffer.byteLength(markdownSavedSource));
    assert.deepEqual(fs.readFileSync(markdownExportFile), Buffer.from(markdownSavedSource, 'utf8'), '导出应为 UTF-8 原文，不添加标题、围栏、BOM 或换行');
    const calls = await application.evaluate(() => globalThis.__notesE2eDialogs.calls);
    const markdownPick = calls.find((call) => call.type === 'open' && call.filePath === markdownFile);
    const extensions = markdownPick?.filters.flatMap((filter) => filter.extensions) ?? [];
    for (const extension of ['md', 'markdown', 'json']) assert(extensions.includes(extension), `原生导入对话框应支持 ${extension}`);
    return { file: path.relative(root, markdownExportFile), bytes: fs.statSync(markdownExportFile).size, identical: true };
  });

  await check('随心记 Markdown：宽窄窗口分栏无溢出或遮挡，保留截图及几何证据', async () => {
    const window = await application.browserWindow(hub);
    const originalBounds = await window.evaluate((browserWindow) => browserWindow.getBounds());
    try {
      await notes.locator('#tab-split').click();
      await expect(notes.locator('#tab-split')).toHaveAttribute('aria-selected', 'true');
      for (const [name, width, height] of [['wide', 1600, 1000], ['narrow', 1120, 800]]) {
        await window.evaluate((browserWindow, bounds) => browserWindow.setSize(bounds.width, bounds.height), { width, height });
        await expect.poll(async () => (await window.evaluate((browserWindow) => browserWindow.getBounds())).width).toBe(width);
        await expect(notes.locator('#note-body')).toBeVisible();
        await expect(notes.locator('#body-preview strong', { hasText: '即时渲染成功' })).toBeVisible();
        const geometry = await markdownEvidence(notes, `markdown-15-split-${name}`);
        assertMarkdownLayout(geometry);
        assert.equal(geometry.tabs.split, 'true');
      }
    } finally {
      await window.evaluate((browserWindow, bounds) => browserWindow.setBounds(bounds), originalBounds);
    }
    return { geometryFile: 'markdown-geometry.json', screenshots: ['markdown-15-split-wide.png', 'markdown-15-split-narrow.png'], visualReview: '待主控读取截图验收' };
  });

  await check('随心记 Markdown：恶意 HTML、危险链接与远程图片安全处理', async () => {
    const beforeCount = await notes.locator('.note-item').count();
    await notes.locator('#btn-import').click();
    await expect(notes.locator('#dlg-import')).toBeVisible();
    await expect(notes.locator('#import-summary')).toContainText(path.basename(unsafeMarkdownFile));
    await markdownEvidence(notes, 'markdown-16-unsafe-confirmation');
    await notes.locator('#import-confirm').click();
    await expect(notes.locator('#dlg-import')).not.toBeVisible();
    await expect(notes.locator('.note-item')).toHaveCount(beforeCount + 1);
    await expect(notes.locator('#tab-preview')).toHaveAttribute('aria-selected', 'true');
    const preview = notes.locator('#body-preview');
    await expect(preview).toBeVisible();
    await expect(preview.locator('strong')).toContainText('安全内容仍可读');
    await expect(preview.locator('script, iframe, object, embed, svg, math, form, style, link, meta, base')).toHaveCount(0);
    const safety = await preview.evaluate((element) => ({
      scriptRan: window.__notesMarkdownXss ?? null,
      eventAttributes: [...element.querySelectorAll('*')].flatMap((node) => [...node.attributes]
        .filter((attribute) => /^on/i.test(attribute.name) || attribute.name === 'srcdoc')
        .map((attribute) => `${node.tagName}.${attribute.name}`)),
      dangerousUrls: [...element.querySelectorAll('*')].flatMap((node) => [...node.attributes]
        .filter((attribute) => ['href', 'src', 'xlink:href', 'action', 'formaction'].includes(attribute.name))
        .filter((attribute) => /^(?:javascript|vbscript|data|file|blob):/i.test(attribute.value.replace(/[\u0000-\u0020\u007f-\u009f]/g, '')))
        .map((attribute) => `${node.tagName}.${attribute.name}=${attribute.value}`)),
      remoteImages: [...element.querySelectorAll('img')].map((image) => ({ src: image.getAttribute('src'), srcset: image.getAttribute('srcset') }))
        .filter((image) => /^(?:https?:)?\/\//i.test(image.src ?? '') || image.srcset),
      cssRemoteUrls: [...element.querySelectorAll('[style]')].map((node) => node.getAttribute('style')).filter((style) => /url\s*\(/i.test(style)),
    }));
    assert.deepEqual(safety, { scriptRan: null, eventAttributes: [], dangerousUrls: [], remoteImages: [], cssRemoteUrls: [] }, '危险内容应被清除，或仅以无执行能力的文本/占位提示呈现');
    assert.deepEqual(markdownNetworkRequests, [], '不应向远程图片或 iframe 地址发出请求');
    assert.equal(await notes.locator('#note-body').inputValue(), unsafeMarkdownSource, '只清理预览，不应改写 Markdown 原文');
    await markdownEvidence(notes, 'markdown-17-unsafe-preview');
    return { ...safety, remoteRequests: markdownNetworkRequests.length, sourceUnchanged: true };
  });

  await check('随心记：关闭重启后笔记、标签与图片完整恢复', async () => {
    await application.close();
    application = await launch();
    const nextHub = await waitForBoot(application);
    notes = await openNotes(nextHub);
    await notes.locator('.note-item', { hasText: 'KMP' }).first().click();
    await expect(notes.locator('#note-title')).toHaveValue(/KMP 失配指针/);
    assert((await notes.locator('#note-body').inputValue()).includes('next[j]'));
    assert((await notes.locator('#note-tags').inputValue()).includes('kmp'));
    const thumbs = notes.locator('.attach-thumb img');
    const count = await thumbs.count();
    assert(count >= 2, `应有至少 2 张图片，实际 ${count}`);
    for (let index = 0; index < count; index++) {
      await expect.poll(async () => thumbs.nth(index).evaluate((img) => img.naturalWidth), { timeout: 10000 }).toBeGreaterThan(0);
    }
    assert.equal(await notes.locator('#link-module').inputValue(), 'structures', '关联应随笔记恢复');
    await notes.screenshot({ path: path.join(reportDir, 'restarted.png') });
    return { notesRestored: true, imagesLoaded: count };
  });

  await check('随心记 Markdown：关闭重启后原文及语义预览完整恢复', async () => {
    await notes.locator(`.note-item[data-id="${importedMarkdownId}"]`).click();
    await expect(notes.locator('#note-title')).toHaveValue(markdownTitle);
    await notes.locator('#tab-edit').click();
    await expect(notes.locator('#note-body')).toHaveValue(markdownSavedSource);
    assert.equal(readNotesStore().notes.find((note) => note.id === importedMarkdownId)?.body, markdownSavedSource);
    await markdownEvidence(notes, 'markdown-18-restarted-source');
    await notes.locator('#tab-preview').click();
    await expect(notes.locator('#body-preview h1')).toHaveText(markdownTitle);
    await expect(notes.locator('#body-preview strong', { hasText: '即时渲染成功' })).toBeVisible();
    await markdownEvidence(notes, 'markdown-19-restarted-preview');
    return { sourceRestored: true, previewRestored: true };
  });

  await check('随心记：小窗口布局不产生横向溢出', async () => {
    await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(1120, 800));
    const overflow = await notes.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert.equal(overflow, false);
    await notes.screenshot({ path: path.join(reportDir, 'small-window.png') });
    return { width: 1120, overflow: false };
  });

  await check('运行期间无未捕获页面异常', () => assert.deepEqual(pageErrors, []));
} catch (err) {
  console.error(err);
  process.exitCode = 1;
  if (application) {
    const notes = application.context().pages().find((page) => page.url().startsWith('study://notes/'));
    if (notes && !notes.isClosed()) {
      try { await markdownEvidence(notes, 'markdown-failure'); } catch (captureError) { logs.push(String(captureError)); }
    }
  }
} finally {
  if (application) {
    try { await application.close(); } catch (closeError) { logs.push(String(closeError)); }
  }
  fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify({
    date: new Date().toISOString(), results, pageErrors, markdownNetworkRequests,
    markdownEvidence: { geometry: 'markdown-geometry.json', screenshots: markdownGeometry.map((item) => item.screenshot), visualReview: '截图已保存；需主控读取后完成视觉验收' },
  }, null, 2));
  fs.writeFileSync(path.join(reportDir, 'app.log'), logs.join(''));
}
