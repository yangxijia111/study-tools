import { readAppSource } from './helpers/app-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { prepareBackupDirectory } from '../scripts/backup-paths.mjs';

process.env.TZ = 'Asia/Shanghai';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const appSource = readAppSource();
const backupsDir = path.join(__dirname, '.backup-artifacts');

test('fixed backup folder is created and legacy snapshots are preserved without overwriting newer files', () => {
  fs.mkdirSync(backupsDir, { recursive: true });
  const root = fs.mkdtempSync(path.join(backupsDir, 'directory-migration-'));
  const oldDirectory = path.join(root, 'backups');
  fs.mkdirSync(oldDirectory);
  fs.writeFileSync(path.join(oldDirectory, 'latest.json'), '{"tasks":["old"]}');
  fs.writeFileSync(path.join(oldDirectory, 'flowtask-backup-2026-09-01.json'), '{"tasks":[]}');
  const directory = prepareBackupDirectory(root);
  assert.equal(directory, path.join(root, 'backup'));
  assert.equal(fs.readFileSync(path.join(directory, 'latest.json'), 'utf8'), '{"tasks":["old"]}');
  fs.writeFileSync(path.join(directory, 'latest.json'), '{"tasks":["new"]}');
  prepareBackupDirectory(root);
  const count = fs.readdirSync(directory).length;
  prepareBackupDirectory(root);
  assert.equal(fs.readdirSync(directory).length, count, 'migration is idempotent');
  assert.equal(fs.readFileSync(path.join(directory, 'latest.json'), 'utf8'), '{"tasks":["new"]}');
  const preserved = fs.readdirSync(directory).find(name => name.startsWith('latest-legacy-'));
  assert.equal(fs.readFileSync(path.join(directory, preserved), 'utf8'), '{"tasks":["old"]}');
  assert.equal(fs.readFileSync(path.join(oldDirectory, 'latest.json'), 'utf8'), '{"tasks":["old"]}');
});

function backupPage() {
  const storage = new Map(), requests = [], messages = [], dialogs = [];
  let connected = true, pickerCalls = 0;
  const directory = path.join(__dirname, '..', 'backup');
  const locationNote = { textContent: '' };
  class Clock extends Date {
    constructor(...args) { super(...(args.length ? args : ['2026-09-26T04:00:00Z'])); }
  }
  const context = vm.createContext({
    Date: Clock, console, location: { origin: 'http://127.0.0.1:9999' },
    window: { showDirectoryPicker() { pickerCalls++; throw Error('Must not choose a directory'); } },
    document: {
      addEventListener() {}, getElementById: id => id === 'backup-location' ? locationNote : null,
      createElement: () => ({ style: {}, children: [], setAttribute() {}, addEventListener() {},
        append(...nodes) { this.children.push(...nodes); }, showModal() {} }),
      body: { append(dialog) { dialogs.push(dialog); } }
    },
    localStorage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, String(value))
    },
    fetch: async (endpoint, options) => {
      requests.push({ endpoint, options });
      if (!connected) throw Error('offline');
      return { ok: true, json: async () => ({ ok: true, directory, filename: 'test.json', path: path.join(directory, 'test.json') }) };
    },
    messages
  });
  vm.runInContext(appSource + `
    globalThis.manager = DailyBackupManager;
    DB._data = DB._exampleData();
    showToast = message => messages.push(message);
  `, context);
  return { context, manager: context.manager, storage, requests, messages, dialogs, directory, locationNote,
    setConnected(value) { connected = value; }, pickerCalls: () => pickerCalls };
}

for (const [reason, type] of [['manual', 'manual'], ['first_login', 'login'], ['10am_schedule', '10am']]) {
  test(`${reason} saves to the project service without requesting any directory`, async () => {
    const p = backupPage();
    const result = await p.manager.performBackup({ reason, type });
    assert.equal(result.ok, true);
    assert.equal(p.pickerCalls(), 0);
    assert.equal(p.requests[0].endpoint, '/api/backup');
    assert.equal(JSON.parse(p.requests[0].options.body).type, type);
    assert.ok(p.messages[0].includes(p.directory));
    assert.ok(p.locationNote.textContent.includes(p.directory));
  });
}

test('offline manual backup never opens a picker or writes to a different project service', async () => {
  const p = backupPage(); p.setConnected(false);
  const result = await p.manager.performBackup({ reason: 'manual', interactive: true });
  assert.equal(result.ok, false);
  assert.equal(result.serviceUnavailable, true);
  assert.equal(p.pickerCalls(), 0);
  assert.deepEqual(p.requests.map(r => r.endpoint), ['/api/backup']);
  assert.match(p.messages[0], /start.bat/);
  assert.equal(p.storage.has('flowtask_last_daily_backup_date'), false);
});

test('failed automatic backups remain retryable and dates are marked only after saving', async () => {
  const p = backupPage(); p.setConnected(false);
  await p.manager.checkFirstLoginBackup();
  await p.manager.check10AmCatchup();
  assert.equal(p.storage.has('flowtask_first_login_backup_date'), false);
  assert.equal(p.storage.has('flowtask_10am_backup_date'), false);
  p.setConnected(true);
  await p.manager.checkFirstLoginBackup();
  await p.manager.check10AmCatchup();
  assert.equal(p.storage.get('flowtask_first_login_backup_date'), '2026-09-26');
  assert.equal(p.storage.get('flowtask_10am_backup_date'), '2026-09-26');
  const count = p.requests.length;
  await p.manager.checkFirstLoginBackup();
  await p.manager.check10AmCatchup();
  assert.equal(p.requests.length, count);
});

test('desktop retries a pending latest backup silently when localStorage writes fail', async () => {
  const p = backupPage();
  p.context.location = { protocol: 'study:', hostname: 'planner' };
  p.context.localStorage.setItem = () => { throw new Error('存储不可写'); };
  await p.manager.runAutomaticBackups();
  assert.equal(p.manager.readMarker('flowtask_first_login_backup_date'), p.manager.getTodayStr());
  assert.equal(p.manager.readMarker('flowtask_10am_backup_date'), p.manager.getTodayStr());

  let timer;
  p.context.setTimeout = callback => { timer = callback; return 1; };
  p.manager.scheduleBackup();
  p.setConnected(false);
  await timer();
  assert.match(p.locationNote.textContent, /工作台备份服务/);
  assert.doesNotMatch(p.locationNote.textContent, /start\.bat/);
  assert.equal(p.manager._pendingLatest, true);

  p.setConnected(true);
  await p.manager.runAutomaticBackups();
  const payloads = p.requests.map(request => JSON.parse(request.options.body));
  assert.deepEqual(payloads.map(payload => payload.filename), [
    `flowtask-backup-${p.manager.getTodayStr()}-login.json`,
    `flowtask-backup-${p.manager.getTodayStr()}-1000.json`,
    'latest.json', 'latest.json',
  ]);
  assert.equal(p.manager._pendingLatest, false);
  assert.deepEqual(p.messages, []);
});

test('exit backup waits for an active archive and snapshots the newest committed data', async () => {
  const p = backupPage();
  p.context.clearTimeout = () => {};
  const snapshots = [];
  let finishArchive;
  const archiveReady = new Promise(resolve => { finishArchive = resolve; });
  p.manager._writeToServer = async (_date, data, options) => {
    snapshots.push({ taskIds: data.tasks.map(task => task.id), filename: options.filename });
    if (snapshots.length === 1) await archiveReady;
    return { ok: true, filename: options.filename };
  };

  const archive = p.manager.performBackup({ quiet: true, type: 'login' });
  vm.runInContext("DB._data = { tasks: [{ id: 'newest-task' }] };", p.context);
  const exitBackup = p.manager.flushLatest();
  assert.equal(snapshots.length, 1);
  finishArchive();
  assert.equal((await archive).ok, true);
  assert.equal((await exitBackup).ok, true);
  assert.equal(snapshots[1].filename, 'latest.json');
  assert.deepEqual(Array.from(snapshots[1].taskIds), ['newest-task']);
});

test('settings and recovery show the absolute backup folder supplied by the service', async () => {
  const p = backupPage();
  await p.manager.refreshLocation();
  assert.ok(p.locationNote.textContent.includes(p.directory));
  await p.context.openRecoveryBackups();
  assert.ok(p.dialogs[0].children.some(node => node.textContent?.includes(p.directory)));
});

test('DailyBackupManager exists and initialises safely without throwing', () => {
  const context = vm.createContext({
    console: { warn() {}, log() {}, error() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    localStorage: new Map()
  });
  context.localStorage.getItem = key => context.localStorage.get(key) ?? null;
  context.localStorage.setItem = (k, v) => context.localStorage.set(k, String(v));

  vm.runInContext(appSource + `
    globalThis.DailyBackupManager = DailyBackupManager;
    globalThis.DB = DB;
  `, context);

  assert.ok(context.DailyBackupManager);
  assert.equal(typeof context.DailyBackupManager.getTodayStr(), 'string');
  assert.match(context.DailyBackupManager.getTodayStr(), /^\d{4}-\d{2}-\d{2}$/);
  context.DailyBackupManager.scheduleBackup(10);
});

test('DailyBackupManager: first login triggers backup, subsequent opens do not', async () => {
  const storage = new Map();
  const backupsTriggered = [];
  const context = vm.createContext({
    console: { warn() {}, log() {}, error() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v))
    },
    backupsTriggered
  });

  vm.runInContext(appSource + `
    globalThis.DailyBackupManager = DailyBackupManager;
    DailyBackupManager.performBackup = (opts) => {
      backupsTriggered.push(opts);
      return Promise.resolve({ ok: true });
    };
  `, context);

  const today = context.DailyBackupManager.getTodayStr();

  // 1. 每日首次登录：触发首次登录备份
  await context.DailyBackupManager.checkFirstLoginBackup();
  assert.equal(backupsTriggered.length, 1, 'First login must trigger backup');
  assert.equal(backupsTriggered[0].type, 'login');
  assert.equal(backupsTriggered[0].reason, 'first_login');
  assert.equal(storage.get('flowtask_first_login_backup_date'), today);

  // 2. 当天后续再次点开/刷新页面（"后面点开就不备份了"）：不重复触发备份
  await context.DailyBackupManager.checkFirstLoginBackup();
  await context.DailyBackupManager.checkFirstLoginBackup();
  assert.equal(backupsTriggered.length, 1, 'Subsequent opens on the same day must NOT trigger another backup');
});

test('DailyBackupManager: 10:00 scheduled backup triggers even if morning first-login backup already occurred', async () => {
  const storage = new Map();
  const backupsTriggered = [];
  const context = vm.createContext({
    console: { warn() {}, log() {}, error() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    localStorage: {
      getItem: k => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v))
    },
    backupsTriggered
  });

  vm.runInContext(appSource + `
    globalThis.DailyBackupManager = DailyBackupManager;
    DailyBackupManager.performBackup = (opts) => {
      backupsTriggered.push(opts);
      return Promise.resolve({ ok: true });
    };
  `, context);

  const today = context.DailyBackupManager.getTodayStr();
  // 早上首次登录已经发生并记录
  storage.set('flowtask_first_login_backup_date', today);

  // 10:00 定时备份检查
  storage.delete('flowtask_10am_backup_date');
  await context.DailyBackupManager.check10AmCatchup();
  const currentHour = new Date().getHours();
  if (currentHour >= 10) {
    assert.equal(backupsTriggered.length, 1, '10am backup must not be blocked by first-login backup');
    assert.equal(backupsTriggered[0].type, '10am');
    assert.equal(storage.get('flowtask_10am_backup_date'), today);
  }
});

test('scripts/backup_task.mjs runs successfully and creates daily backup', () => {
  const scriptPath = path.join(__dirname, '../scripts/backup_task.mjs');
  assert.equal(fs.existsSync(scriptPath), true);
  fs.mkdirSync(backupsDir, { recursive: true });
  fs.writeFileSync(path.join(backupsDir, 'latest.json'), JSON.stringify({tasks:[{id:'scheduled-test',title:'schedule'}],meta:{version:3}}));
  const output = execSync(`node "${scriptPath}"`, { encoding: 'utf8', env: {...process.env,FLOWTASK_TEST_MODE:'1'} });
  assert.ok(output.includes('自动备份') || output.includes('完成') || output.includes('成功'));

  const today = new Date().toISOString().slice(0, 10);
  const backupFile = path.join(backupsDir, `flowtask-backup-${today}.json`);
  const backup10AmFile = path.join(backupsDir, `flowtask-backup-${today}-1000.json`);
  assert.equal(fs.existsSync(backupFile), true);
  assert.equal(fs.existsSync(backup10AmFile), true);
  assert.equal(JSON.parse(fs.readFileSync(backup10AmFile, 'utf8')).tasks.length, 1);
});

test('serve.mjs /api/backup operations (login, 10am, and compatibility)', async (t) => {
  process.env.FLOWTASK_TEST_MODE = '1';
  const { server } = await import('../serve.mjs');
  if (!server.listening) await once(server, 'listening');
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  t.after(() => {
    try { server.close(); } catch {}
  });
  const location = await (await fetch(`${endpoint}/api/backup/location`)).json();
  assert.equal(location.directory, backupsDir);
  const health = await (await fetch(`${endpoint}/api/health`)).json();
  assert.equal(health.app, 'FlowTask');
  assert.equal(health.mode, 'test');
  assert.equal(health.backupDirectory, location.directory);

  const testDate = '2026-09-99';
  const loginFilename = `flowtask-backup-${testDate}-login.json`;
  const scheduledFilename = `flowtask-backup-${testDate}-1000.json`;
  const baseFilename = `flowtask-backup-${testDate}.json`;

  const loginFile = path.join(backupsDir, loginFilename);
  const scheduledFile = path.join(backupsDir, scheduledFilename);
  const baseFile = path.join(backupsDir, baseFilename);

  // Clean up beforehand if exists
  if (fs.existsSync(loginFile)) fs.unlinkSync(loginFile);
  if (fs.existsSync(scheduledFile)) fs.unlinkSync(scheduledFile);
  if (fs.existsSync(baseFile)) fs.unlinkSync(baseFile);

  const samplePayload = {
    tasks: [
      { id: 'test-1', title: '双轨备份测试任务', status: 'active', priority: 1, createdAt: '2026-09-14T00:00:00.000Z' }
    ],
    projects: [
      { id: 'proj-1', name: '工作', color: '#7c6af7', createdAt: '2026-09-14T00:00:00.000Z' }
    ]
  };

  // Establish this test's canonical snapshot even if another test left a
  // different task set in the isolated test backup folder.
  const baselineRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: samplePayload, type: 'manual' })
  });
  assert.equal(baselineRes.status, 200);

  // 1. Post login backup
  const loginRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: samplePayload, type: 'login' })
  });
  assert.equal(loginRes.status, 200);
  const loginJson = await loginRes.json();
  assert.equal(loginJson.ok, true);
  assert.equal(loginJson.filename, loginFilename);
  assert.equal(loginJson.path, loginFile);
  assert.equal(loginJson.directory, location.directory);
  assert.equal(fs.existsSync(loginFile), true, 'Login backup file was not created');

  // Status check for login
  const statusAfterLoginRes = await fetch(`${endpoint}/api/backup/status?date=${testDate}&type=login`);
  assert.equal(statusAfterLoginRes.status, 200);
  const statusAfterLoginJson = await statusAfterLoginRes.json();
  assert.equal(statusAfterLoginJson.hasLoginBackup, true);
  assert.equal(statusAfterLoginJson.has10AmBackup, false);

  // 2. Post 10am scheduled backup
  const schedRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: samplePayload, type: '10am' })
  });
  assert.equal(schedRes.status, 200);
  const schedJson = await schedRes.json();
  assert.equal(schedJson.ok, true);
  assert.equal(schedJson.filename, scheduledFilename);
  assert.equal(fs.existsSync(scheduledFile), true, '10am backup file was not created');
  assert.equal(fs.existsSync(baseFile), true, 'Base compat backup file was not created');

  // Status check after 10am
  const statusAfter10AmRes = await fetch(`${endpoint}/api/backup/status?date=${testDate}`);
  assert.equal(statusAfter10AmRes.status, 200);
  const statusAfter10AmJson = await statusAfter10AmRes.json();
  assert.equal(statusAfter10AmJson.hasLoginBackup, true);
  assert.equal(statusAfter10AmJson.has10AmBackup, true);

  const manual = await (await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: samplePayload, type: 'manual' })
  })).json();
  assert.equal(manual.directory, location.directory);
  assert.equal(manual.path, path.join(backupsDir, `flowtask-backup-${testDate}-manual.json`));
  assert.deepEqual(JSON.parse(fs.readFileSync(manual.path, 'utf8')), samplePayload);

  // A newly opened, empty browser origin must not replace a populated backup.
  const emptyLoginRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: { tasks: [] }, type: 'login' })
  });
  assert.equal(emptyLoginRes.status, 409);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backupsDir, 'latest.json'), 'utf8')), samplePayload);
  assert.deepEqual(JSON.parse(fs.readFileSync(loginFile, 'utf8')), samplePayload);

  const separateOrigin = { ...samplePayload, tasks: [{ ...samplePayload.tasks[0], id: 'other-origin' }] };
  const separateRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: separateOrigin, type: '10am' })
  });
  assert.equal(separateRes.status, 409);
  const separateJson = await separateRes.json();
  assert.deepEqual(JSON.parse(fs.readFileSync(separateJson.path, 'utf8')), separateOrigin);
  assert.deepEqual(JSON.parse(fs.readFileSync(scheduledFile, 'utf8')), samplePayload);

  const expanded = { ...samplePayload, tasks: [...samplePayload.tasks, { ...samplePayload.tasks[0], id: 'test-2' }] };
  const expandedRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: expanded, type: 'login' })
  });
  assert.equal(expandedRes.status, 200);
  const oldHash = createHash('sha256').update(JSON.stringify(samplePayload, null, 2)).digest('hex');
  const preserved = path.join(backupsDir, `flowtask-preserved-${oldHash}.json`);
  assert.deepEqual(JSON.parse(fs.readFileSync(preserved, 'utf8')), samplePayload);
  assert.deepEqual(JSON.parse(fs.readFileSync(loginFile, 'utf8')), expanded);

  const deletedNormally = { ...expanded, tasks: [expanded.tasks[0]], deletedTasks: [{ id: 'deletion-1', task: expanded.tasks[1] }] };
  const deletionRes = await fetch(`${endpoint}/api/backup`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date: testDate, data: deletedNormally, filename: 'latest.json' })
  });
  assert.equal(deletionRes.status, 200);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backupsDir, 'latest.json'), 'utf8')), deletedNormally);

  // Clean up test files
  if (fs.existsSync(loginFile)) fs.unlinkSync(loginFile);
  if (fs.existsSync(scheduledFile)) fs.unlinkSync(scheduledFile);
  if (fs.existsSync(baseFile)) fs.unlinkSync(baseFile);
});

test('DailyBackupManager: automatic backups (first_login/10am) never call showDirectoryPicker without user gesture', async () => {
  let pickerCalled = false;
  const toasts = [];
  const context = vm.createContext({
    console: { warn() {}, log() {}, error() {} },
    document: { addEventListener() {}, getElementById() { return null; } },
    localStorage: new Map(),
    fetch: () => Promise.reject(new Error('Server offline')),
    window: {
      showDirectoryPicker: () => {
        pickerCalled = true;
        throw new Error("Failed to execute 'showDirectoryPicker' on 'Window': Must be handling a user gesture to show a file picker.");
      }
    },
    navigator: {
      userActivation: { isActive: false }
    },
    showToast: (msg, type) => toasts.push({ msg, type })
  });
  context.localStorage.getItem = key => context.localStorage.get(key) ?? null;
  context.localStorage.setItem = (k, v) => context.localStorage.set(k, String(v));

  vm.runInContext(appSource + `
    globalThis.DailyBackupManager = DailyBackupManager;
    globalThis.DB = DB;
  `, context);

  // Background first login backup should NOT trigger showDirectoryPicker
  const res = await context.DailyBackupManager.performBackup({ quiet: false, reason: 'first_login', type: 'login' });
  assert.equal(pickerCalled, false, 'Automatic backup must NEVER invoke showDirectoryPicker');
  assert.equal(res.ok, false);
  assert.equal(res.serviceUnavailable, true);

  // No error toast about showDirectoryPicker
  assert.equal(toasts.some(t => t.msg.includes('showDirectoryPicker')), false);
});
