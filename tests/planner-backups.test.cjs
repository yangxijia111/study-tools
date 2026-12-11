'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPlannerBackups, registerPlannerBridge } = require('../desktop/planner-backups.cjs');
const { moduleUrl } = require('../desktop/module-routing.cjs');
const root = path.resolve(__dirname, '..');
const sourceDir = path.join(root, '2026_8-3_TODOList');
const planner = require('../modules.json').find(item => item.id === 'planner');

function fixture() {
  const parent = path.join(root, 'artifacts', 'planner-backup-tests');
  fs.mkdirSync(parent, { recursive: true });
  const dataDir = fs.mkdtempSync(path.join(parent, 'case-'));
  return { dataDir, handle: createPlannerBackups({ dataDir, sourceDir }),
    close: () => {
      assert.equal(path.dirname(fs.realpathSync(dataDir)), fs.realpathSync(parent));
      fs.rmSync(dataDir, { recursive: true, force: true });
    } };
}
const request = (route, data, origin = 'study://planner') => new Request(`study://planner${route}`, {
  method: data === undefined ? 'GET' : 'POST',
  headers: { origin, 'Content-Type': 'application/json' },
  ...(data === undefined ? {} : { body: JSON.stringify(data) }),
});

test('计划入口只接受已有视图，保持原学科快捷键顺序', () => {
  assert.equal(moduleUrl(root, planner, '/deadlines'), 'study://planner/index.html#/deadlines');
  assert.equal(moduleUrl(root, planner), 'study://planner/index.html');
  for (const route of ['/unknown', '/../../secret', '/today?code=1']) assert.throws(() => moduleUrl(root, planner, route));
  assert.equal(require('../modules.json')[4].id, 'math');
});

test('备份保存在独立数据目录，自动冲突不覆盖，手动替换保留旧档', async () => {
  const f = fixture();
  try {
    const a = { tasks: [{ id: 'a', title: '数学' }], meta: { version: 3 } };
    const first = await f.handle(request('/api/backup', { date: '2026-10-23', data: a, type: 'login' }));
    assert.equal(first.status, 200);
    const location = await (await f.handle(request('/api/backup/location'))).json();
    assert.equal(location.directory, path.join(f.dataDir, 'planner', 'backup'));
    const conflict = await f.handle(request('/api/backup', { date: '2026-10-23', data: { tasks: [] } }));
    assert.equal(conflict.status, 409);
    const latest = await (await f.handle(request('/backup/latest.json'))).json();
    assert.equal(latest.tasks[0].id, 'a');
    assert.equal((await f.handle(request('/api/backup', { date: '2026-10-23', data: { tasks: [] }, type: 'manual' }))).status, 200);
    assert.equal((await (await f.handle(request('/backup/latest.json'))).json()).tasks.length, 0);
    const list = await (await f.handle(request('/api/backups'))).json();
    assert(list.backups.some(item => item.filename.startsWith('flowtask-preserved-')));
    assert(list.backups.some(item => item.filename.startsWith('flowtask-conflict-')));
  } finally { f.close(); }
});

test('成功写入归档后按本地日期轮转，历史文件可从 archive 手动导入', async () => {
  const f = fixture();
  try {
    const { directory, archiveDirectory, backupKeepDays } = await (await f.handle(request('/api/backup/location'))).json();
    const configuredDays = Number(process.env.FLOWTASK_BACKUP_KEEP_DAYS);
    assert.equal(backupKeepDays, Number.isSafeInteger(configuredDays) && configuredDays > 0 ? configuredDays : 7);
    assert.equal(archiveDirectory, path.join(directory, 'archive'));

    const now = new Date();
    const dateAt = age => new Date(now.getFullYear(), now.getMonth(), now.getDate() - age, 12).toLocaleDateString('en-CA');
    const filename = (age, suffix = '') => `flowtask-backup-${dateAt(age)}${suffix}.json`;
    const current = { tasks: [{ id: 'current', title: '现有学习任务' }] };
    const old = { tasks: [{ id: 'historical', title: '可手动恢复的历史任务' }] };
    const seed = (name, data = old, secondsAgo = 0) => {
      const destination = path.join(directory, name);
      fs.writeFileSync(destination, JSON.stringify(data));
      const time = new Date(now.getTime() - secondsAgo * 1000);
      fs.utimesSync(destination, time, time);
    };
    const olderCopy = filename(1, '-login');
    const newerCopy = filename(1, '-1000');
    const expired = filename(backupKeepDays);
    const untouched = [filename(0, '-login'), filename(0, '-1000'), filename(backupKeepDays, '-manual'),
      filename(backupKeepDays, '-legacy-old'), 'flowtask-preserved-older.json', 'flowtask-conflict-safe.json',
      'flowtask-backup-2025-02-30.json', filename(-1)];
    seed(olderCopy, old, 20);
    seed(newerCopy, old, 10);
    seed(expired);
    untouched.forEach(name => seed(name));

    // An archive name can already be occupied by an independent historical snapshot.
    fs.mkdirSync(archiveDirectory);
    fs.writeFileSync(path.join(archiveDirectory, expired), JSON.stringify(current));
    const save = (data, options) => f.handle(request('/api/backup', { date: dateAt(0), data, ...options }));
    assert.equal((await save(current, { filename: 'latest.json' })).status, 200);
    assert.equal((await save({ tasks: [] }, { type: 'login' })).status, 409);
    assert(fs.existsSync(path.join(directory, expired)));
    assert.equal((await save(current, { type: 'manual' })).status, 200);

    const { backups } = await (await f.handle(request('/api/backups'))).json();
    const listed = backups.map(file => file.filename);
    assert(!listed.includes(olderCopy));
    assert(!listed.includes(expired));
    assert.equal(listed.includes(newerCopy), backupKeepDays > 1);
    assert(untouched.every(name => listed.includes(name)));
    assert(listed.includes('latest.json'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(archiveDirectory, expired), 'utf8')), current);
    const archived = fs.readdirSync(archiveDirectory).find(name => name.startsWith(expired.replace('.json', '-archive-')));
    assert(archived);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(archiveDirectory, archived), 'utf8')), old);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(archiveDirectory, olderCopy), 'utf8')), old);
  } finally { f.close(); }
});

test('历史归档目录不允许通过联接转移资料，主备份可继续完成', async () => {
  const f = fixture();
  try {
    const { directory, archiveDirectory } = await (await f.handle(request('/api/backup/location'))).json();
    const target = path.join(f.dataDir, 'unrelated');
    fs.mkdirSync(target);
    fs.symlinkSync(target, archiveDirectory, 'junction');
    for (const suffix of ['', '-login']) fs.writeFileSync(path.join(directory, `flowtask-backup-2000-01-01${suffix}.json`), '{"tasks":[]}');
    const date = new Date().toLocaleDateString('en-CA');
    assert.equal((await f.handle(request('/api/backup', { date, data: { tasks: [] }, type: 'manual' }))).status, 200);
    assert.deepEqual(fs.readdirSync(target), []);
    assert(fs.existsSync(path.join(directory, 'flowtask-backup-2000-01-01-login.json')));
  } finally { f.close(); }
});

test('备份服务拒绝跨模块访问、穿越文件名与无效快照', async () => {
  const f = fixture();
  try {
    for (const origin of ['study://math', 'https://example.com', 'null']) {
      assert.equal((await f.handle(request('/api/backup', { tasks: [] }, origin))).status, 403);
    }
    assert(!fs.existsSync(path.join(f.dataDir, 'planner')));
    for (const filename of ['../data.json', 'C:\\data.json', 'latest.json/other', 'anything.json']) {
      assert.equal((await f.handle(request('/api/backup', { data: { tasks: [] }, filename }))).status, 400, filename);
    }
    assert.equal((await f.handle(request('/api/backup', { tasks: 'invalid' }))).status, 400);
    assert.equal((await f.handle(request('/backup/%2e%2e%2flatest.json'))).status, 400);
    assert.equal((await f.handle(request('/backup/latest.json'))).status, 404);
  } finally { f.close(); }
});

test('工作空间内部的目录联接也不能重定向备份写入', async () => {
  const f = fixture();
  try {
    const target = path.join(f.dataDir, 'unrelated');
    fs.mkdirSync(target);
    fs.mkdirSync(path.join(f.dataDir, 'planner'));
    fs.symlinkSync(target, path.join(f.dataDir, 'planner', 'backup'), 'junction');
    assert.equal((await f.handle(request('/api/backup', { tasks: [] }))).status, 400);
    assert.deepEqual(fs.readdirSync(target), []);
  } finally { f.close(); }
});

test('桌面通道校验调用方、方法和载荷，不接受其他模块或任意文件请求', async () => {
  const handlers = new Map();
  let calls = 0;
  registerPlannerBridge({ ipcMain: { handle: (name, callback) => handlers.set(name, callback) },
    isTrusted: event => event === 'planner-main-frame',
    handler: async () => { calls++; return new Response('{"ok":true}', { status: 200 }); } });
  const handler = handlers.get('planner:backup');
  const valid = { path: '/api/backup/location', method: 'GET' };
  await assert.rejects(handler('math-main-frame', valid), /不可信/);
  for (const input of [{ path: '/other/file.json', method: 'GET' }, { path: '/api/backup', method: 'DELETE' }, { path: '/api/backup', method: 'POST', body: {} }]) {
    await assert.rejects(handler('planner-main-frame', input), /无效/);
  }
  assert.equal(calls, 0);
  assert.deepEqual(await handler('planner-main-frame', valid), { status: 200, body: '{"ok":true}' });
});
