import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { inside, modules as projectModules, root } from './lib.mjs';
import { assertPackagedApp, packagedE2eEnv } from './packaged-e2e-options.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// 本脚本只操作工作区 artifacts 内的新包副本和新隔离目录，证据不保存业务原文。
const require = createRequire(path.join(root, projectModules[0].directory, 'package.json'));
const hash = value => createHash('sha256').update(value).digest('hex');
const catalogs = ['catalog.json', 'catalog-ds.json'];
const books = [
  { id: 'maodang', file: '毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md', images: '毛概插图' },
  { id: 'xigai', file: '习近平新时代中国特色社会主义思想概论全文.md', images: '习概插图' },
];
const offlineEndpoint = 'http://127.0.0.1:1';

class CheckFailure extends Error {
  constructor(code) { super(code); this.code = code; }
}
const demand = (condition, code) => { if (!condition) throw new CheckFailure(code); };
const within = (parent, child) => {
  const relative = path.relative(parent, child);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
};
const canonical = value => {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
};
const same = (left, right) => JSON.stringify(canonical(left)) === JSON.stringify(canonical(right));

export function parsePersonalStateArguments(args) {
  const result = {};
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--help' || argument === '-h') { demand(args.length === 1, 'ARGUMENTS'); return { help: true }; }
    const split = argument.indexOf('=');
    const flag = split === -1 ? argument : argument.slice(0, split);
    const key = ({ '--portable-dir': 'portableDir', '--report-dir': 'reportDir' })[flag];
    demand(key && !Object.hasOwn(result, key), 'ARGUMENTS');
    const value = split === -1 ? args[++index] : argument.slice(split + 1);
    demand(typeof value === 'string' && value.length > 0 && !value.startsWith('--'), 'ARGUMENTS');
    result[key] = value;
  }
  demand(result.portableDir && result.reportDir, 'ARGUMENTS');
  return result;
}

function safeArtifact(input) {
  demand(typeof input === 'string' && !/[\x00-\x1f]/.test(input) && !input.split(/[\\/]/).includes('..'), 'PATH');
  const target = inside(input);
  demand(within(inside('artifacts'), target), 'PATH');
  return target;
}

function inventory(directory) {
  demand(fs.lstatSync(directory).isDirectory() && !fs.lstatSync(directory).isSymbolicLink(), 'COPY_PATH');
  const entries = [];
  let files = 0, bytes = 0, directories = 0;
  const visit = (current, relative = '') => {
    for (const name of fs.readdirSync(current).sort()) {
      const filename = path.join(current, name);
      const item = relative ? `${relative}/${name}` : name;
      const info = fs.lstatSync(filename);
      demand(!info.isSymbolicLink(), 'COPY_LINK');
      if (info.isDirectory()) { directories++; entries.push(['directory', item]); visit(filename, item); }
      else {
        demand(info.isFile(), 'COPY_TYPE');
        const digest = createHash('sha256');
        const descriptor = fs.openSync(filename, 'r');
        try {
          const buffer = Buffer.allocUnsafe(1024 * 1024);
          let length;
          while ((length = fs.readSync(descriptor, buffer, 0, buffer.length, null)) > 0) digest.update(buffer.subarray(0, length));
        } finally { fs.closeSync(descriptor); }
        entries.push(['file', item, info.size, digest.digest('hex')]);
        files++; bytes += info.size;
      }
    }
  };
  visit(directory);
  return { files, bytes, directories, sha256: hash(JSON.stringify(entries)) };
}

function copyNew(source, destination) {
  inside(source); inside(destination);
  demand(!fs.existsSync(destination), 'COPY_EXISTS');
  const before = inventory(source);
  const copy = (from, to) => {
    const info = fs.lstatSync(from);
    demand(!info.isSymbolicLink(), 'COPY_LINK');
    if (info.isDirectory()) {
      fs.mkdirSync(to, { mode: 0o700 });
      for (const name of fs.readdirSync(from)) copy(path.join(from, name), path.join(to, name));
    } else {
      demand(info.isFile(), 'COPY_TYPE');
      fs.copyFileSync(from, to, fs.constants.COPYFILE_EXCL);
    }
  };
  copy(source, destination);
  demand(same(before, inventory(source)) && same(before, inventory(destination)), 'COPY_CHANGED');
  return before;
}

// 所有修改仅发生在测试 profile；先迁移配置再封锁默认值，避免旧版设置重新引入远程端点。
function offlineAssistant(profile) {
  const directory = path.join(profile, 'assistant');
  fs.mkdirSync(directory, { recursive: true });
  const settingsFile = path.join(directory, 'settings.json');
  const settings = fs.existsSync(settingsFile) ? JSON.parse(fs.readFileSync(settingsFile, 'utf8')) : {};
  demand(settings && typeof settings === 'object' && !Array.isArray(settings), 'OFFLINE_CONFIG');
  const registry = require(path.join(root, 'desktop/assistant-registry.cjs'));
  Object.assign(settings, registry.migrateRegistry(settings), { schemaVersion: 3 });
  let endpoints = 0, files = 0, disabled = 0;
  const replace = value => {
    if (!value || typeof value !== 'object') return;
    for (const key of Object.keys(value)) {
      if (/^(?:baseUrl|keyBaseUrl|apiBaseUrl|endpoint|apiEndpoint|apiUrl|url)$/i.test(key)) {
        value[key] = offlineEndpoint; endpoints++;
      } else replace(value[key]);
    }
  };
  for (const list of [settings.providers, settings.connections]) {
    for (const item of list) { item.baseUrl = offlineEndpoint; item.enabled = false; disabled++; }
  }
  replace(settings);
  fs.writeFileSync(settingsFile, `${JSON.stringify(settings, null, 2)}\n`, { mode: 0o600 });
  files++;
  const visit = directoryPath => {
    for (const name of fs.readdirSync(directoryPath)) {
      const filename = path.join(directoryPath, name);
      if (filename === settingsFile) continue;
      const info = fs.lstatSync(filename);
      demand(!info.isSymbolicLink(), 'OFFLINE_CONFIG');
      if (info.isDirectory()) {
        if (name === 'model-config-backups') visit(filename);
      } else if (/^(?:settings(?:-before-providers)?\.json(?:\.next)?|.+\.json(?:\.next)?)$/i.test(name)
          && (path.basename(directoryPath) === 'model-config-backups' || /^settings/.test(name))) {
        const data = JSON.parse(fs.readFileSync(filename, 'utf8'));
        replace(data);
        fs.writeFileSync(filename, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 });
        files++;
      }
    }
  };
  visit(directory);
  demand(settings.providers.every(item => item.baseUrl === offlineEndpoint && item.enabled === false)
    && settings.connections.every(item => item.baseUrl === offlineEndpoint && item.enabled === false), 'OFFLINE_CONFIG');
  return { status: 'offline-test-only', files, endpointFields: endpoints, disabledEntries: disabled };
}

// 同一计数函数在 Node 与渲染器使用，只有数字离开渲染器。
export function recordCounts(kind, data) {
  const list = key => Array.isArray(data?.[key]) ? data[key] : [];
  if (kind === 'english') return {
    articles: list('articles').length,
    deletedArticles: list('articles').filter(item => item.deletedAt).length,
    items: list('items').length,
    deletedItems: list('items').filter(item => item.deletedAt).length,
    translations: list('translations').length,
    suggests: list('suggests').length,
  };
  if (kind === 'notes') return {
    notes: list('notes').length,
    deletedNotes: list('notes').filter(item => item.deletedAt).length,
    attachments: list('notes').reduce((total, item) => total + (Array.isArray(item.attachments) ? item.attachments.length : 0), 0),
  };
  if (kind === 'politics') return {
    pointStates: Object.keys(data?.pointStates ?? {}).length,
    recallAnswers: list('recallAnswers').length,
    quizAnswers: list('quizAnswers').length,
    shortAnswers: list('shortAnswers').length,
    materialWork: list('materialWork').length,
    structureResults: list('structureResults').length,
  };
  throw new Error('COUNTS_KIND');
}

function catalogCounts(data) {
  demand(Array.isArray(data?.documents), 'LIBRARY_SCHEMA');
  return { documents: data.documents.length, pages: data.documents.reduce((sum, item) => sum + (Array.isArray(item.pages) ? item.pages.length : 0), 0) };
}

async function offlineCounts(profile) {
  const result = {};
  for (const kind of ['english', 'notes', 'politics']) {
    const filename = path.join(profile, kind, `${kind}.json`);
    result[kind] = recordCounts(kind, fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {});
  }
  result.library = catalogs.map(filename => catalogCounts(JSON.parse(fs.readFileSync(path.join(profile, 'c-library', filename), 'utf8'))));
  const databaseFile = path.join(profile, 'codebench', 'cuincodebench.db');
  demand(fs.existsSync(databaseFile), 'SQLITE_MISSING');
  const { DatabaseSync } = await import('node:sqlite');
  const database = new DatabaseSync(databaseFile, { readOnly: true });
  try {
    database.exec('PRAGMA query_only = ON');
    result.code = {
      problems: Number(database.prepare('SELECT COUNT(*) AS count FROM problems').get().count),
      submissions: Number(database.prepare('SELECT COUNT(*) AS count FROM submissions').get().count),
      visibleSubmissions: Number(database.prepare('SELECT COUNT(*) AS count FROM submissions s JOIN problems p ON p.id = s.problem_id').get().count),
    };
    // 所有表只查条数；表名在证据中也只保留哈希。
    result.codeTables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all().map(({ name }) => ({
      tableHash: hash(name),
      records: Number(database.prepare(`SELECT COUNT(*) AS count FROM "${name.replaceAll('"', '""')}"`).get().count),
    })).sort((a, b) => a.tableHash.localeCompare(b.tableHash));
  } finally { database.close(); }
  return result;
}

// 此函数也可在无业务脚本的冻结浏览器副本中执行，绝不将原始键值或图片传回 Node。
async function storageSnapshot(options) {
  const stable = value => {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
    return value;
  };
  const digest = async value => {
    const input = typeof value === 'string' ? new TextEncoder().encode(value) : value;
    return [...new Uint8Array(await crypto.subtle.digest('SHA-256', input))].map(byte => byte.toString(16).padStart(2, '0')).join('');
  };
  const jsonHash = value => digest(JSON.stringify(stable(value)));
  const ensure = value => { if (!value) throw new Error('STORAGE_SCHEMA'); };
  const databases = (await indexedDB.databases()).filter(item => item.name);
  const open = name => new Promise((resolve, reject) => {
    const metadata = databases.find(item => item.name === name);
    if (!metadata) { resolve(null); return; }
    const request = indexedDB.open(name, metadata.version);
    request.onupgradeneeded = () => { request.transaction.abort(); reject(new Error('STORAGE_UPGRADE')); };
    request.onerror = () => reject(new Error('STORAGE_OPEN'));
    request.onblocked = () => reject(new Error('STORAGE_BLOCKED'));
    request.onsuccess = () => resolve(request.result);
  });
  const read = (database, store, method, key) => new Promise((resolve, reject) => {
    const transaction = database.transaction(store, 'readonly');
    const request = key === undefined ? transaction.objectStore(store)[method]() : transaction.objectStore(store)[method](key);
    let result;
    request.onsuccess = () => { result = request.result; };
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = transaction.onabort = () => reject(new Error('STORAGE_READ'));
  });
  if (options.kind === 'wallpaper') {
    const raw = localStorage.getItem('studyTools.wallpaper.v1');
    const settings = raw === null ? null : JSON.parse(raw);
    const selected = settings?.background ?? null;
    const database = await open('studyTools.wallpaper.images.v1');
    let items = [];
    if (database) {
      try { ensure(database.objectStoreNames.contains('images')); items = await read(database, 'images', 'getAll'); }
      finally { database.close(); }
    }
    const images = [];
    for (const item of items) {
      ensure(typeof item.id === 'string' && item.source instanceof Blob && typeof item.image === 'string' && /^data:image\/jpeg;base64,/i.test(item.image));
      const originalBytes = await item.source.arrayBuffer();
      const croppedBytes = Uint8Array.from(atob(item.image.slice(item.image.indexOf(',') + 1)), character => character.charCodeAt(0));
      const croppedBlob = new Blob([croppedBytes], { type: 'image/jpeg' });
      const original = await createImageBitmap(item.source);
      const cropped = await createImageBitmap(croppedBlob);
      try {
        ensure(original.width > 0 && original.height > 0 && cropped.width > 0 && cropped.height > 0);
        ensure(item.crop && ['x', 'y', 'zoom'].every(key => Number.isFinite(item.crop[key])));
        images.push({
          idHash: await digest(item.id),
          original: { sha256: await digest(originalBytes), bytes: originalBytes.byteLength, width: original.width, height: original.height },
          cropped: { sha256: await digest(await croppedBlob.arrayBuffer()), bytes: croppedBlob.size, width: cropped.width, height: cropped.height },
          cropHash: await jsonHash(item.crop),
        });
      } finally { original.close(); cropped.close(); }
    }
    images.sort((a, b) => a.idHash.localeCompare(b.idHash));
    const persisted = { selectionPresent: raw !== null, settingsHash: await digest(raw ?? ''), selectionHash: await jsonHash(selected), images };
    if (!options.dom) return { persisted, applied: null };

    // dataset 只能证明选择标记；实际显示的背景和 poster 必须绑定同一裁剪内容。
    const layer = document.getElementById('workspace-wallpaper');
    const video = document.getElementById('workspace-wallpaper-video');
    const background = layer ? getComputedStyle(layer).backgroundImage : '';
    const videoStyle = video ? getComputedStyle(video) : null;
    const videoActive = Boolean(videoStyle && Number(videoStyle.opacity) > 0 && videoStyle.display !== 'none' && videoStyle.visibility !== 'hidden');
    const binding = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^\s)"']+))\s*\)$/i.exec(background);
    const backgroundUrl = binding ? binding[1] ?? binding[2] ?? binding[3] : null;
    const base = new URL(document.baseURI);
    const localUrl = value => {
      if (typeof value !== 'string' || !value) return null;
      try {
        const url = new URL(value, base);
        if (url.protocol === 'data:') return /^data:image\//i.test(url.href) ? url.href : null;
        const origin = url.protocol === 'blob:' ? new URL(url.pathname) : url;
        return origin.protocol === base.protocol && origin.host === base.host ? url.href : null;
      } catch { return null; }
    };
    const resource = async value => {
      const url = localUrl(value);
      if (!url) return null;
      try {
        const response = await fetch(url, { cache: 'no-store' });
        if (!response.ok) return null;
        const blob = await response.blob();
        if (!blob.size) return null;
        const bitmap = await createImageBitmap(blob);
        try {
          if (!(bitmap.width > 0 && bitmap.height > 0)) return null;
          return { sha256: await digest(await blob.arrayBuffer()), bytes: blob.size, width: bitmap.width, height: bitmap.height };
        } finally { bitmap.close(); }
      } catch { return null; }
    };
    const rendered = { background: null, poster: null };
    const effective = selected ?? 'crimson-night';
    const markerMatches = document.documentElement.dataset.wallpaper === effective;
    let applied = false;
    if (effective === 'gradient') {
      // 渐变没有图片资源，必须检查计算样式，且不能被视频层盖住。
      applied = markerMatches && Boolean(layer) && /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i.test(background)
        && !/url\(/i.test(background) && !videoActive;
      if (applied) rendered.background = { sha256: await digest(background), bytes: new TextEncoder().encode(background).byteLength };
    } else if (['crimson-night', 'crimson-voyage', 'silver-mist'].includes(effective)) {
      const expectedPoster = new URL(`./assets/wallpapers/${effective}-poster.jpg`, base).href;
      const expectedVideo = new URL(`./assets/wallpapers/${effective}.mp4`, base).href;
      if (markerMatches && layer && video && localUrl(backgroundUrl) === expectedPoster && localUrl(video.poster) === expectedPoster
          && (!videoActive || localUrl(video.currentSrc || video.src) === expectedVideo)) {
        rendered.background = await resource(backgroundUrl);
        rendered.poster = await resource(video.poster);
        applied = Boolean(rendered.background && rendered.poster && rendered.background.sha256 === rendered.poster.sha256);
      }
    } else if (typeof effective === 'string' && /^custom-[0-9a-f-]{36}$/.test(effective)) {
      const selectedHash = await digest(effective);
      const selectedImage = images.find(item => item.idHash === selectedHash);
      if (markerMatches && layer && video && selectedImage && !videoActive) {
        rendered.background = await resource(backgroundUrl);
        rendered.poster = await resource(video.poster);
        const matches = actual => actual && ['sha256', 'bytes', 'width', 'height'].every(key => actual[key] === selectedImage.cropped[key]);
        applied = Boolean(matches(rendered.background) && matches(rendered.poster));
      }
    }
    return { persisted, applied, rendered };
  }
  const metadata = [];
  let tasks = null;
  for (const item of databases) {
    const database = await open(item.name);
    try {
      const stores = [];
      for (const store of [...database.objectStoreNames].sort()) {
        stores.push({ storeHash: await digest(store), records: await read(database, store, 'count') });
      }
      metadata.push({ databaseHash: await digest(item.name), version: database.version, stores });
      if (options.kind === 'planner' && item.name === 'flowtask-primary' && database.objectStoreNames.contains('state')) {
        const current = await read(database, 'state', 'get', 'current');
        if (current) { ensure(Array.isArray(current.data?.tasks)); tasks = { count: current.data.tasks.length, sha256: await jsonHash(current.data.tasks) }; }
      }
    } finally { database.close(); }
  }
  metadata.sort((a, b) => a.databaseHash.localeCompare(b.databaseHash));
  const local = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index), value = localStorage.getItem(key);
    local.push({ keyHash: await digest(key), valueHash: await digest(value), characters: value.length });
  }
  local.sort((a, b) => a.keyHash.localeCompare(b.keyHash));
  return { databases: metadata, local, tasks };
}

async function frozenStorage(application, frozenBrowser) {
  const snapshots = {};
  for (const [kind, origin] of [['wallpaper', 'hub'], ['planner', 'planner'], ['games', 'mini-games']]) {
    const script = `(${storageSnapshot.toString()})(${JSON.stringify({ kind, dom: false })})`;
    snapshots[kind] = await application.evaluate(async ({ BrowserWindow, session }, args) => {
      const probeSession = session.fromPath(args.directory, { cache: false });
      probeSession.protocol.handle('study', () => new Response('<!doctype html><html><head><meta charset="UTF-8"></head><body></body></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
      const window = new BrowserWindow({ show: false, webPreferences: { session: probeSession, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      try {
        await window.loadURL(`study://${args.origin}/index.html`);
        return await window.webContents.executeJavaScript(args.script);
      } finally {
        window.destroy();
        probeSession.protocol.unhandle('study');
        probeSession.flushStorageData();
      }
    }, { directory: frozenBrowser, origin, script });
  }
  return snapshots;
}

async function bridgeCounts(page, kind) {
  const bridge = ({ english: 'flashEnglish', notes: 'studyNotes', politics: 'studyPolitics' })[kind];
  demand(bridge, 'BRIDGE_KIND');
  return page.evaluate(`(async () => {
    const bridge = window[${JSON.stringify(bridge)}];
    if (!bridge || typeof bridge.list !== 'function') throw new Error('BRIDGE_MISSING');
    const data = await bridge.list();
    return (${recordCounts.toString()})(${JSON.stringify(kind)}, data);
  })()`);
}

async function codeCounts(page) {
  return page.evaluate(async () => {
    const problems = await window.api.listProblems({ keyword: '', difficulty: 'all', tag: 'all' });
    if (!problems?.ok || !Array.isArray(problems.data)) throw new Error('CODE_BRIDGE');
    let submissions = 0;
    for (let offset = 0; ; offset += 100) {
      const result = await window.api.listSubmissions({ limit: 100, offset });
      if (!result?.ok || !Array.isArray(result.data)) throw new Error('CODE_BRIDGE');
      submissions += result.data.length;
      if (result.data.length < 100) break;
      if (offset >= 10000000) throw new Error('CODE_PAGINATION');
    }
    return { problems: problems.data.length, visibleSubmissions: submissions };
  });
}

async function libraryCounts(page) {
  return page.evaluate(async files => {
    const result = [];
    for (const file of files) {
      const response = await fetch(`library-data/${file}`, { cache: 'no-store' });
      if (!response.ok) throw new Error('LIBRARY_READ');
      const data = await response.json();
      if (!Array.isArray(data.documents)) throw new Error('LIBRARY_SCHEMA');
      result.push({ documents: data.documents.length, pages: data.documents.reduce((sum, item) => sum + (Array.isArray(item.pages) ? item.pages.length : 0), 0) });
    }
    return result;
  }, catalogs);
}

async function textbookChecks(page, profile) {
  const result = [];
  for (const book of books) {
    const filename = path.join(profile, 'politics', 'textbooks', book.file);
    const source = fs.readFileSync(filename, 'utf8');
    const images = [...new Set([...source.matchAll(/!\[[^\]]*\]\(\s*(?:<([^>]+)>|([^\s)]+))(?:\s+[^)]*)?\s*\)/g)].map(match => decodeURIComponent(match[1] || match[2])))];
    const references = images.map(reference => {
      demand(reference.startsWith(`${book.images}/`), 'TEXTBOOK_REFERENCE');
      const name = reference.slice(book.images.length + 1);
      demand(/^[a-f0-9]+\.(?:jpg|jpeg|png|webp)$/i.test(name), 'TEXTBOOK_REFERENCE');
      const bytes = fs.readFileSync(path.join(profile, 'politics', 'textbooks', book.images, name));
      return { name, sha256: hash(bytes), bytes: bytes.length };
    });
    const actual = await page.evaluate(async ({ id, references }) => {
      const digest = async bytes => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(byte => byte.toString(16).padStart(2, '0')).join('');
      const body = await window.studyPolitics.textbook(id);
      if (typeof body !== 'string' || !body.trim()) throw new Error('TEXTBOOK_BODY');
      const images = [];
      for (const reference of references) {
        const value = await window.studyPolitics.textbookImage(id, reference.name);
        if (typeof value !== 'string' || !value.startsWith('data:image/')) throw new Error('TEXTBOOK_IMAGE');
        const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(value);
        if (!match) throw new Error('TEXTBOOK_IMAGE');
        const blob = new Blob([Uint8Array.from(atob(match[2]), character => character.charCodeAt(0))], { type: match[1] });
        const bitmap = await createImageBitmap(blob);
        try { images.push({ sha256: await digest(await blob.arrayBuffer()), bytes: blob.size, width: bitmap.width, height: bitmap.height }); }
        finally { bitmap.close(); }
      }
      return { bodyHash: await digest(new TextEncoder().encode(body)), characters: body.length, images };
    }, { id: book.id, references });
    demand(actual.bodyHash === hash(source) && actual.characters === source.length, 'TEXTBOOK_BODY');
    demand(actual.images.length === references.length && actual.images.every((image, index) => image.sha256 === references[index].sha256 && image.bytes === references[index].bytes && image.width > 0 && image.height > 0), 'TEXTBOOK_IMAGE');
    result.push({ status: 'passed', ...actual });
  }
  return result;
}

async function bounded(promise, milliseconds, code) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new CheckFailure(code)), milliseconds); })]); }
  finally { clearTimeout(timer); }
}

async function normalClose(application) {
  await bounded(application.close(), 60000, 'NORMAL_CLOSE_TIMEOUT');
  const process = application.process();
  demand(process.exitCode === 0, 'NORMAL_CLOSE_EXIT');
}

export async function runPersonalStateE2e(options) {
  const portableDir = safeArtifact(options.portableDir);
  const reportParent = safeArtifact(options.reportDir);
  demand(/[\u3400-\u9fff]/.test(path.relative(inside('artifacts'), portableDir)), 'CHINESE_PORTABLE_PATH');
  const seed = inside(portableDir, '.study-tools-data');
  const executable = inside(portableDir, 'StudyTools.exe');
  demand(fs.statSync(executable).isFile() && fs.statSync(seed).isDirectory(), 'PACKAGE_MISSING');
  demand(!within(seed, reportParent), 'REPORT_PATH');
  const manifest = JSON.parse(fs.readFileSync(inside(portableDir, 'resources/app/modules.json'), 'utf8'));
  demand(Array.isArray(manifest) && manifest.length === 11 && new Set(manifest.map(item => item.id)).size === 11
    && manifest.every(item => projectModules.some(known => known.id === item.id)), 'MODULE_MANIFEST');
  const id = `${Date.now()}-${randomBytes(5).toString('hex')}`;
  fs.mkdirSync(reportParent, { recursive: true });
  const reportDir = inside(reportParent, `personal-state-${id}`);
  fs.mkdirSync(reportDir, { mode: 0o700 });
  const runParent = inside(portableDir, `.ps-${id}`);
  fs.mkdirSync(path.dirname(runParent), { recursive: true });
  fs.mkdirSync(runParent, { mode: 0o700 });
  const profile = inside(runParent, 'profile');
  const report = { version: 1, status: 'running', checks: [], sessions: [], privacy: { screenshots: 0, rawLogs: 0, privateValues: 0 } };
  const check = (condition, code) => { report.checks.push({ code, status: condition ? 'passed' : 'failed' }); demand(condition, code); };
  const evidenceFile = path.join(reportDir, 'results.json');
  let application;
  let stage = 'COPY';
  try {
    report.copy = copyNew(seed, profile);
    stage = 'OFFLINE_CONFIG';
    report.offline = offlineAssistant(profile);
    const frozenBrowser = inside(runParent, 'frozen-browser');
    copyNew(inside(profile, 'browser'), frozenBrowser);
    stage = 'BASELINE_COUNTS';
    const baseline = await offlineCounts(profile);
    report.before = baseline;
    let frozen, previous;
    const { _electron } = require('playwright');
    for (let pass = 0; pass < 2; pass++) {
      stage = `LAUNCH_${pass + 1}`;
      const sessionReport = { counts: {}, modules: [], remoteRequestsBlocked: 0, status: 'running' };
      report.sessions.push(sessionReport);
      application = await _electron.launch({
        executablePath: executable,
        args: [`--study-data=${profile}`, '--proxy-server=http://127.0.0.1:1', '--proxy-bypass-list=<-loopback>', '--host-resolver-rules=MAP * ~NOTFOUND'],
        cwd: root,
        env: packagedE2eEnv(true),
        timeout: 60000,
      });
      // Chromium 自启动即使用不可达代理；Node 助手在启动前已禁用且端点被封锁。
      await application.context().route(/^(?:https?|wss?):\/\//i, route => { sessionReport.remoteRequestsBlocked++; return route.abort('blockedbyclient'); });
      await assertPackagedApp(application, portableDir);
      const hub = await waitForBoot(application, 60000);
      const identity = await hub.evaluate(() => window.studyTools.getState());
      check(identity.backendError === null && path.resolve(identity.dataDir) === profile, `PROFILE_${pass + 1}`);
      if (pass === 0) {
        stage = 'FROZEN_STORAGE';
        const defaultStorage = await application.evaluate(({ session }) => session.defaultSession.storagePath);
        demand(typeof defaultStorage === 'string' && within(path.join(profile, 'browser'), defaultStorage), 'BROWSER_STORAGE_PATH');
        const frozenStoragePath = inside(frozenBrowser, path.relative(path.join(profile, 'browser'), defaultStorage));
        frozen = await bounded(frozenStorage(application, frozenStoragePath), 60000, 'FROZEN_STORAGE_TIMEOUT');
        report.storageBefore = frozen;
      }
      stage = `WALLPAPER_${pass + 1}`;
      let wallpaper;
      const deadline = Date.now() + 20000;
      do {
        wallpaper = await hub.evaluate(storageSnapshot, { kind: 'wallpaper', dom: true });
        if (wallpaper.applied) break;
        await new Promise(resolve => setTimeout(resolve, 100));
      } while (Date.now() < deadline);
      sessionReport.wallpaper = wallpaper;
      check(wallpaper.applied && same(frozen.wallpaper.persisted, wallpaper.persisted), `WALLPAPER_${pass + 1}`);
      const pages = {};
      for (const item of manifest) {
        stage = `MODULE_${item.id.toUpperCase().replaceAll('-', '_')}_${pass + 1}`;
        const opened = await hub.evaluate(id => window.studyTools.open(id), item.id);
        check(opened?.ok === true, `OPEN_${item.id}_${pass + 1}`);
        const deadline = Date.now() + 45000;
        let page;
        while (Date.now() < deadline) {
          page = application.context().pages().find(candidate => item.id === 'codebench'
            ? candidate.url().startsWith('file:') && candidate.url().includes(item.directory)
            : candidate.url().startsWith(`study://${item.id}/`));
          if (page) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        demand(page, 'MODULE_PAGE');
        await page.waitForLoadState('domcontentloaded');
        const selector = item.routing === 'document' ? 'main' : item.id === 'planner' ? '#app:not([inert])' : item.id === 'politics' ? '#app > *' : '#root > *';
        await page.waitForSelector(selector, { timeout: 45000 });
        pages[item.id] = page;
        sessionReport.modules.push({ id: item.id, status: 'passed' });
        if (['english', 'notes', 'politics'].includes(item.id)) {
          const counts = await bridgeCounts(page, item.id);
          sessionReport.counts[item.id] = counts;
          check(same(counts, baseline[item.id]), `COUNTS_${item.id}_${pass + 1}`);
        } else if (item.id === 'codebench') {
          const counts = await codeCounts(page);
          sessionReport.counts.code = counts;
          check(counts.problems === baseline.code.problems && counts.visibleSubmissions === baseline.code.visibleSubmissions, `COUNTS_code_${pass + 1}`);
        } else if (item.id === 'c-library') {
          await page.waitForFunction(() => document.querySelector('#search')?.disabled === false, null, { timeout: 45000 });
          const counts = await libraryCounts(page);
          sessionReport.counts.library = counts;
          check(same(counts, baseline.library), `COUNTS_library_${pass + 1}`);
        }
        if (item.id === 'planner') {
          sessionReport.planner = await page.evaluate(storageSnapshot, { kind: 'planner' });
          if (frozen.planner.tasks) check(same(frozen.planner.tasks, sessionReport.planner.tasks), `PLANNER_${pass + 1}`);
        }
        if (item.id === 'mini-games') {
          sessionReport.games = await page.evaluate(storageSnapshot, { kind: 'games' });
          check(same(frozen.games, sessionReport.games), `GAMES_${pass + 1}`);
        }
        if (item.id === 'politics' && pass === 0) {
          stage = 'TEXTBOOKS';
          sessionReport.textbooks = await textbookChecks(page, profile);
          check(sessionReport.textbooks.length === 2, 'TEXTBOOKS');
        }
      }
      sessionReport.wallpaperAfter = await hub.evaluate(storageSnapshot, { kind: 'wallpaper', dom: true });
      check(same(sessionReport.wallpaper.persisted, sessionReport.wallpaperAfter.persisted) && sessionReport.wallpaperAfter.applied, `WALLPAPER_AFTER_${pass + 1}`);
      if (previous) {
        check(same(previous.counts, sessionReport.counts), 'RESTART_COUNTS');
        check(same(previous.wallpaper.persisted, sessionReport.wallpaper.persisted), 'RESTART_WALLPAPER');
        check(same(previous.planner.tasks, sessionReport.planner.tasks), 'RESTART_PLANNER');
        check(same(previous.games, sessionReport.games), 'RESTART_GAMES');
      }
      stage = `CLOSE_${pass + 1}`;
      await normalClose(application);
      application = null;
      sessionReport.normalClose = true;
      stage = `OFFLINE_COUNTS_${pass + 1}`;
      sessionReport.after = await offlineCounts(profile);
      check(same(baseline, sessionReport.after), `OFFLINE_COUNTS_${pass + 1}`);
      sessionReport.status = 'passed';
      previous = sessionReport;
    }
    stage = 'SEED_UNCHANGED';
    check(same(report.copy, inventory(seed)), 'SEED_UNCHANGED');
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.failure = { code: error instanceof CheckFailure ? error.code : stage };
  } finally {
    if (application) {
      try { await normalClose(application); report.cleanup = { status: 'normal-close' }; }
      catch {
        application.process().kill();
        report.cleanup = { status: 'forced-close', normalClose: false };
      }
    }
    fs.writeFileSync(evidenceFile, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  }
  return { status: report.status, reportDir, profile, checks: report.checks.length, failure: report.failure };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parsePersonalStateArguments(process.argv.slice(2));
    if (options.help) {
      process.stdout.write('用法：node scripts/personal-state-e2e.mjs --portable-dir <artifacts下中文包副本> --report-dir <artifacts下证据父目录>\n仅使用新建隔离profile；证据父目录可以存在，自动创建新子目录。实际运行将启动包内Electron两次。\n');
    } else {
      const result = await runPersonalStateE2e(options);
      // 路径仅通过 API 返回主控，标准输出也不包含私人文件名或原始错误。
      process.stdout.write(`${JSON.stringify({ status: result.status, checks: result.checks, failure: result.failure })}\n`);
      if (result.status !== 'passed') process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ status: 'failed', code: error instanceof CheckFailure ? error.code : 'SETUP' })}\n`);
    process.exitCode = 1;
  }
}
