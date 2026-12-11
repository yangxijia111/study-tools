'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { createEnglishStore, EXPORT_FORMAT } = require('../desktop/english-store.cjs');

const ROOT = path.resolve(__dirname, '..');
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]{3,63}$/;
const STORE_FORMAT = 'study-tools/english';
const STORE_VERSION = 2;

function isInside(root, target) {
  const relative = path.relative(path.resolve(root), path.resolve(target));
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function assertWorkspacePath(target, label) {
  const resolved = path.resolve(target);
  if (!isInside(ROOT, resolved)) throw new Error(`${label}必须位于当前工作区内`);
  for (let current = resolved; isInside(ROOT, current) && current !== ROOT; current = path.dirname(current)) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error(`${label}路径包含链接：${current}`);
    }
  }
  return resolved;
}

function sha256File(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function readJson(file, label, bytes) {
  if (!fs.existsSync(file)) throw new Error(`${label}不存在：${file}`);
  if (fs.lstatSync(file).isSymbolicLink()) throw new Error(`${label}不能是链接`);
  try {
    return JSON.parse((bytes ?? fs.readFileSync(file)).toString('utf8'));
  } catch (error) {
    throw new Error(`${label}不是有效JSON：${error.message}`);
  }
}

function normalizeArticleText(text) {
  return String(text ?? '')
    .normalize('NFKC')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/(?<=\p{L})\s*-\s*(?=\p{L})/gu, '-')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/\u2026/g, '...')
    .replace(/[\u3001]/g, ',')
    .replace(/[\u3002]/g, '.')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function stableKey(article) {
  return `${article.kind === 'excerpt' ? 'excerpt' : 'article'}|${normalizeArticleText(article.text)}`;
}

function runningWorkbenchProcesses() {
  let raw;
  try {
    raw = execFileSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,Name,CommandLine | ConvertTo-Json -Compress',
    ], { encoding: 'utf8', windowsHide: true, timeout: 10000 });
  } catch (error) {
    throw new Error(`无法查询工作台进程：${error.message}`);
  }
  return parseWorkbenchProcesses(raw);
}

function parseWorkbenchProcesses(raw) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('工作台进程查询结果为空，拒绝写入');
  let processes;
  try { processes = JSON.parse(raw); } catch (error) { throw new Error(`工作台进程查询结果无效：${error.message}`); }
  if (!Array.isArray(processes)) processes = [processes];
  if (!processes.length || processes.some((item) => !item || typeof item !== 'object' ||
      !Number.isInteger(item.ProcessId) || item.ProcessId < 0 ||
      typeof item.Name !== 'string' || !item.Name.trim() ||
      !(typeof item.CommandLine === 'string' || item.CommandLine === null))) {
    throw new Error('工作台进程查询结果无效，拒绝写入');
  }
  const rootText = ROOT.toLowerCase();
  const names = new Set(['electron.exe', 'studytools.exe', '学习工作台.exe']);
  return processes.filter((item) => {
    const name = String(item.Name ?? '').toLowerCase();
    const commandLine = String(item.CommandLine ?? '').toLowerCase();
    if (name === 'electron.exe') return commandLine.includes(rootText) || !commandLine;
    if (names.has(name)) return true;
    if (['node.exe', 'node'].includes(name) && commandLine.includes(rootText) &&
      /(scripts[\\/]start\.mjs|desktop[\\/]main\.cjs)/i.test(commandLine)) return true;
    return false;
  }).map((item) => ({ pid: item.ProcessId, name: item.Name, commandLine: item.CommandLine }));
}

function loadPackage(packPath, bytes) {
  const raw = readJson(packPath, '名句导入包', bytes);
  if (!raw || raw.format !== EXPORT_FORMAT || raw.version !== STORE_VERSION ||
      !Array.isArray(raw.articles) || !Array.isArray(raw.items) ||
      !Array.isArray(raw.translations) || !Array.isArray(raw.suggests)) {
    throw new Error('名句导入包格式或版本无效');
  }
  if (raw.articles.length < 1 || raw.articles.length > 1000 || raw.translations.length !== raw.articles.length || raw.items.length !== 0 || raw.suggests.length !== 0) {
    throw new Error('摘录导入包必须包含1至1000条摘录、对应译文且不含词句/建议');
  }
  const ids = new Set();
  for (const article of raw.articles) {
    if (!article || article.kind !== 'excerpt' || !ID_PATTERN.test(String(article.id)) ||
        typeof article.text !== 'string' || !article.text.trim() || !article.author || !article.source || typeof article.link !== 'string') {
      throw new Error('名句导入包包含无效摘录');
    }
    if (ids.has(article.id)) throw new Error(`名句导入包包含重复编号：${article.id}`);
    ids.add(article.id);
    const sourceLines = article.text.split('\n').filter((line) => line.trim());
    const target = raw.translations.find((entry) => entry.docId === article.id && entry.targetLang === 'zh-CN');
    if (!target || target.status !== 'complete' || Object.keys(target.paras ?? {}).length !== sourceLines.length) {
      throw new Error(`名句译文缺失或分行不匹配：${article.id}`);
    }
    const translationLines = Object.values(target.paras).map((entry) => String(entry.text ?? '').trim()).filter(Boolean);
    if (translationLines.length !== sourceLines.length) throw new Error(`名句译文为空：${article.id}`);
    for (const line of sourceLines) {
      const key = `sha256:${createHash('sha256').update(line.trim(), 'utf8').digest('hex').slice(0, 24)}`;
      if (!target.paras[key] || !String(target.paras[key].text ?? '').trim()) throw new Error(`名句译文段落键错误：${article.id}`);
    }
  }
  return raw;
}

function planImport({ packPath, dataDir }) {
  const packBytes = fs.readFileSync(packPath);
  const raw = loadPackage(packPath, packBytes);
  const storeFile = path.join(dataDir, 'english.json');
  const storeBytes = fs.readFileSync(storeFile);
  const current = readJson(storeFile, '英语数据文件', storeBytes);
  if (current.format !== STORE_FORMAT || current.version !== STORE_VERSION ||
      !Array.isArray(current.articles) || !Array.isArray(current.items) ||
      !Array.isArray(current.translations) || !Array.isArray(current.suggests)) {
    throw new Error('真实英语库必须已经是schema v2');
  }
  const existingById = new Map(current.articles.map((article) => [article.id, article]));
  const existingText = new Set(current.articles.filter((article) => !article.deletedAt).map(stableKey));
  const selected = [];
  const selectedText = new Set();
  const skipped = [];
  const conflicts = [];
  for (const article of raw.articles) {
    const existing = existingById.get(article.id);
    if (existing) {
      if (stableKey(existing) !== stableKey(article) || existing.kind !== article.kind) conflicts.push(article.id);
      else skipped.push(article.id);
      continue;
    }
    const key = stableKey(article);
    if (existingText.has(key) || selectedText.has(key)) {
      skipped.push(article.id);
      continue;
    }
    selected.push(article);
    selectedText.add(key);
  }
  if (conflicts.length) throw new Error(`固定编号已存在但正文不同，拒绝整批导入：${conflicts.join(', ')}`);
  const selectedIds = new Set(selected.map((article) => article.id));
  const translations = raw.translations.filter((entry) => selectedIds.has(entry.docId));
  const bundle = { ...raw, articles: selected, translations, items: [], suggests: [] };
  return {
    raw, current, bundle, selected, skipped, conflicts, storeFile,
    packSha256: createHash('sha256').update(packBytes).digest('hex'),
    storeSha256: createHash('sha256').update(storeBytes).digest('hex'),
  };
}

function deepClone(value) { return JSON.parse(JSON.stringify(value)); }

function assertOldDataUnchanged(before, after) {
  for (const key of ['articles', 'items', 'translations', 'suggests', 'reviewedLog']) {
    const expected = key === 'articles' ? after.articles.slice(0, before.articles.length) :
      key === 'items' ? after.items.slice(0, before.items.length) :
      key === 'translations' ? after.translations.filter((entry) => before.translations.some((old) => old.docId === entry.docId && old.targetLang === entry.targetLang)).slice(0, before.translations.length) :
      key === 'suggests' ? after.suggests.filter((entry) => before.suggests.some((old) => old.docId === entry.docId)).slice(0, before.suggests.length) : after[key];
    if (JSON.stringify(before[key]) !== JSON.stringify(expected)) throw new Error(`旧数据字段被修改：${key}`);
  }
  for (const key of Object.keys(before)) {
    if (['savedAt', 'articles', 'items', 'translations', 'suggests', 'reviewedLog'].includes(key)) continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) throw new Error(`旧数据顶层字段被修改：${key}`);
  }
}

async function runImport({ packPath, dataDir, backupDir, apply = false }, { queryProcesses = runningWorkbenchProcesses } = {}) {
  const resolvedPack = assertWorkspacePath(packPath, '导入包');
  const resolvedData = assertWorkspacePath(dataDir, '数据目录');
  if (!fs.existsSync(resolvedData) || !fs.statSync(resolvedData).isDirectory()) throw new Error('数据目录不存在');
  const resolvedStore = assertWorkspacePath(path.join(resolvedData, 'english.json'), '英语数据文件');
  const lockPath = path.join(resolvedData, '.english-quotes-import.lock');
  let lockFd;
  let lockIdentity;
  let backupPath;
  try {
    // 正式导入从读取计划前开始互斥，空计划也由同一锁保护。
    if (apply) {
      lockFd = fs.openSync(lockPath, 'wx');
      lockIdentity = fs.fstatSync(lockFd);
    }
    const plan = planImport({ packPath: resolvedPack, dataDir: resolvedData });
    const previewStore = createEnglishStore({ dataDir: resolvedData, moduleIds: ['english', 'notes', 'planner'] });
    const parsed = previewStore.parseImport(plan.bundle);
    await previewStore.drain();
    const result = {
      mode: apply ? 'apply' : 'dry-run', packSha256: plan.packSha256,
      requested: plan.raw.articles.length, selected: plan.selected.length,
      skipped: plan.skipped.length, translations: parsed.bundle.translations.length,
      preview: parsed.preview,
    };
    if (!apply || plan.selected.length === 0) return result;
    if (!backupDir) throw new Error('--apply必须提供--backup-dir');
    const resolvedBackup = assertWorkspacePath(backupDir, '备份目录');
    const assertStopped = () => {
      const processes = queryProcesses();
      if (!Array.isArray(processes)) throw new Error('工作台进程查询结果无效，拒绝写入');
      if (processes.length) throw new Error(`工作台仍在运行，拒绝写入：${JSON.stringify(processes)}`);
    };
    assertStopped();
    const beforeBytes = fs.readFileSync(resolvedStore);
    const beforeHash = createHash('sha256').update(beforeBytes).digest('hex');
    const before = deepClone(plan.current);
    if (beforeHash !== plan.storeSha256) throw new Error('数据快照已偏离导入计划，拒绝写入');
    fs.mkdirSync(resolvedBackup, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    backupPath = path.join(resolvedBackup, `english-${stamp}-${process.pid}.json`);
    fs.writeFileSync(backupPath, beforeBytes, { flag: 'wx' });
    const backupHash = sha256File(backupPath);
    if (backupHash !== beforeHash) throw new Error('备份字节校验失败');
    assertStopped();
    if (sha256File(resolvedStore) !== plan.storeSha256) throw new Error('写入前数据已发生变化，拒绝覆盖');
    const store = createEnglishStore({ dataDir: resolvedData, moduleIds: ['english', 'notes', 'planner'] });
    const applied = await store.applyImport(parsed.bundle);
    await store.drain();
    const after = readJson(resolvedStore, '写入后的英语数据文件');
    assertOldDataUnchanged(before, after);
    const newIds = after.articles.filter((article) => plan.selected.some((item) => item.id === article.id)).map((article) => article.id);
    if (newIds.length !== plan.selected.length) throw new Error('写入后的摘录数量与预期不符');
    result.applied = applied;
    result.newIds = newIds;
    result.backupPath = backupPath;
    result.backupSha256 = backupHash;
    result.beforeSha256 = beforeHash;
    result.afterSha256 = sha256File(resolvedStore);
    result.afterCounts = { articles: after.articles.length, excerpts: after.articles.filter((article) => article.kind === 'excerpt' && !article.deletedAt).length, items: after.items.length, translations: after.translations.length, suggests: after.suggests.length, reviewedDays: Object.keys(after.reviewedLog ?? {}).length };
    return result;
  } catch (error) {
    if (backupPath && fs.existsSync(backupPath)) {
      error.message += `；已有备份：${backupPath}；未自动回滚`;
      error.backupPath = backupPath;
    }
    throw error;
  } finally {
    if (lockFd !== undefined) {
      try {
        const currentLock = fs.lstatSync(lockPath);
        if (lockIdentity && currentLock.dev === lockIdentity.dev && currentLock.ino === lockIdentity.ino) fs.unlinkSync(lockPath);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      } finally { fs.closeSync(lockFd); }
    }
  }
}

function parseArgs(argv) {
  const args = { packPath: path.join(ROOT, '2026_10-24_FlashEnglish', 'content', 'famous-quotes-v1.json'), dataDir: path.join(ROOT, '.study-tools-data', 'english'), apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--apply') args.apply = true;
    else if (arg === '--pack') args.packPath = path.resolve(ROOT, argv[++i]);
    else if (arg === '--data-dir') args.dataDir = path.resolve(ROOT, argv[++i]);
    else if (arg === '--backup-dir') args.backupDir = path.resolve(ROOT, argv[++i]);
    else throw new Error(`未知参数：${arg}`);
  }
  if (args.apply && !args.backupDir) throw new Error('--apply必须提供--backup-dir');
  return args;
}

if (require.main === module) {
  runImport(parseArgs(process.argv.slice(2))).then((result) => {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  }).catch((error) => {
    process.stderr.write(`英语名句导入失败：${error.message}\n`);
    process.exitCode = 1;
  });
}

module.exports = { ROOT, normalizeArticleText, loadPackage, planImport, runImport, runningWorkbenchProcesses, parseWorkbenchProcesses, parseArgs };
