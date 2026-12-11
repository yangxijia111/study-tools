'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { isInside } = require('./paths.cjs');

const MAX_BYTES = 50 * 1024 * 1024;
const validFilename = name => typeof name === 'string' && /^(?:latest|flowtask-[\w.-]+)\.json$/.test(name) && !name.includes('..');

function backupKeepDays() {
  const days = Number(process.env.FLOWTASK_BACKUP_KEEP_DAYS);
  return Number.isSafeInteger(days) && days > 0 ? days : 7;
}

function archiveBackup(source, archiveDirectory) {
  const original = fs.lstatSync(source);
  if (!original.isFile()) return;
  const name = path.basename(source);
  const target = path.join(archiveDirectory, name);
  const contents = fs.readFileSync(source);
  const copyAndVerify = destination => {
    try {
      fs.copyFileSync(source, destination, fs.constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    return fs.lstatSync(destination).isFile() && contents.equals(fs.readFileSync(destination));
  };
  if (!copyAndVerify(target)) {
    const hash = createHash('sha256').update(contents).digest('hex');
    const alternate = path.join(archiveDirectory, `${path.basename(name, '.json')}-archive-${hash}.json`);
    if (!copyAndVerify(alternate)) throw new Error('无法核对历史备份副本');
  }
  const remaining = fs.lstatSync(source);
  if (remaining.isFile() && remaining.ino === original.ino && remaining.dev === original.dev &&
      remaining.size === original.size && remaining.mtimeMs === original.mtimeMs) fs.unlinkSync(source);
}

function rotateDailyBackups(directory, archiveDirectory) {
  const today = Date.parse(`${new Date().toLocaleDateString('en-CA')}T00:00:00Z`);
  const keepDays = backupKeepDays();
  const groups = new Map();
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const match = /^flowtask-backup-(\d{4}-\d{2}-\d{2})(?:-(?:login|1000))?\.json$/.exec(entry.name);
    if (!match) continue;
    const date = new Date(`${match[1]}T00:00:00Z`);
    const age = (today - date.getTime()) / 86400000;
    if (!Number.isFinite(age) || age <= 0 || date.toISOString().slice(0, 10) !== match[1]) continue;
    const source = path.join(directory, entry.name);
    const stat = fs.lstatSync(source);
    if (!stat.isFile()) continue;
    const group = groups.get(age) || [];
    group.push({ source, mtime: stat.mtimeMs });
    groups.set(age, group);
  }

  const expired = Array.from(groups, ([age, group]) => group.sort((a, b) => b.mtime - a.mtime || a.source.localeCompare(b.source))
    .slice(age >= keepDays ? 0 : 1)).flat();
  if (!expired.length) return;
  if (!fs.lstatSync(archiveDirectory, { throwIfNoEntry: false })) fs.mkdirSync(archiveDirectory);
  if (!fs.lstatSync(archiveDirectory).isDirectory() || !isInside(fs.realpathSync(directory), fs.realpathSync(archiveDirectory))) {
    throw new Error('历史备份目录不能通过链接跳转');
  }
  for (const { source } of expired) {
    try { archiveBackup(source, archiveDirectory); }
    catch (error) { console.warn(`学习计划历史备份归档失败（${path.basename(source)}）：${error.message}`); }
  }
}

function createPlannerBackups({ dataDir, sourceDir }) {
  const directory = path.resolve(dataDir, 'planner', 'backup');
  const archiveDirectory = path.join(directory, 'archive');
  const builtHelpers = path.join(sourceDir, 'out-suite/desktop-backup.mjs');
  const helpers = import(pathToFileURL(fs.existsSync(builtHelpers) ? builtHelpers : path.join(sourceDir, 'scripts/backup-paths.mjs')).href);
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
  const safeDirectory = () => {
    if (!isInside(dataDir, directory)) throw new Error('备份目录超出数据范围');
    for (let folder = directory; isInside(dataDir, folder); folder = path.dirname(folder)) {
      if (fs.existsSync(folder) && fs.lstatSync(folder).isSymbolicLink()) throw new Error('备份目录不能通过链接跳转');
      if (folder === path.resolve(dataDir)) break;
    }
    fs.mkdirSync(directory, { recursive: true });
  };
  const read = filename => {
    if (!validFilename(filename)) throw new Error('备份文件名无效');
    const file = path.join(directory, filename);
    if (!fs.existsSync(file)) return null;
    if (fs.lstatSync(file).isSymbolicLink() || !isInside(fs.realpathSync(directory), fs.realpathSync(file))) throw new Error('备份文件不能通过链接跳转');
    return fs.readFileSync(file, 'utf8');
  };
  async function body(request) {
    const reader = request.body?.getReader();
    if (!reader) throw new Error('备份内容为空');
    const parts = [];
    let bytes = 0;
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > MAX_BYTES) { await reader.cancel(); throw new Error('备份超过 50 MB，未覆盖已有文件'); }
      parts.push(Buffer.from(next.value));
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  }

  return async function plannerResponse(request) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const referrer = request.referrer || request.headers.get('referer');
    let trustedReferrer = false;
    try { const ref = new URL(referrer); trustedReferrer = ref.protocol === 'study:' && ref.host === 'planner'; } catch {}
    if (url.protocol !== 'study:' || url.host !== 'planner' ||
      (origin ? origin !== 'study://planner' : !trustedReferrer)) return json({ ok: false, error: '拒绝跨模块备份请求' }, 403);
    if (!['GET', 'POST', 'HEAD'].includes(request.method)) return json({ ok: false, error: '请求方法无效' }, 405);
    try {
      safeDirectory();
      const { saveImmutableSnapshot, writeBackupSnapshot, wouldLoseTasks } = await helpers;
      if (url.pathname === '/api/backup/location' && request.method === 'GET') {
        return json({ ok: true, directory, relativeDirectory: 'backup', archiveDirectory, backupKeepDays: backupKeepDays() });
      }
      if (url.pathname === '/api/backups' && request.method === 'GET') {
        const backups = fs.readdirSync(directory).filter(validFilename).map(filename => {
          read(filename);
          const stat = fs.statSync(path.join(directory, filename));
          return { filename, size: stat.size, mtime: stat.mtime.toISOString() };
        }).sort((a, b) => b.mtime.localeCompare(a.mtime));
        return json({ ok: true, backups });
      }
      if (url.pathname === '/api/backup/status' && request.method === 'GET') {
        const date = url.searchParams.get('date') || new Date().toLocaleDateString('en-CA');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: '日期无效' }, 400);
        const type = url.searchParams.get('type');
        const filename = `flowtask-backup-${date}${type === 'login' ? '-login' : type === '10am' || type === 'scheduled' ? '-1000' : ''}.json`;
        const raw = read(filename);
        return json({ ok: true, exists: raw !== null, filename, date,
          hasLoginBackup: read(`flowtask-backup-${date}-login.json`) !== null,
          has10AmBackup: read(`flowtask-backup-${date}-1000.json`) !== null,
          size: raw === null ? 0 : Buffer.byteLength(raw) });
      }
      if (url.pathname.startsWith('/backup/') && ['GET', 'HEAD'].includes(request.method)) {
        const filename = decodeURIComponent(url.pathname.slice('/backup/'.length));
        const raw = read(filename);
        if (raw === null) return json({ ok: false, error: '没有此备份' }, 404);
        return new Response(request.method === 'HEAD' ? null : raw, {
          headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
        });
      }
      if (url.pathname !== '/api/backup' || request.method !== 'POST') return json({ ok: false, error: '未知备份请求' }, 404);
      const payload = await body(request);
      const data = payload?.data ?? payload;
      if (!data || !Array.isArray(data.tasks)) return json({ ok: false, error: '备份必须是有效的 FlowTask 快照' }, 400);
      const date = payload.date || new Date().toLocaleDateString('en-CA');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ ok: false, error: '日期无效' }, 400);
      const type = payload.type || data._backupType;
      if (type && !['login', 'first_login', '10am', 'scheduled', 'manual'].includes(type)) return json({ ok: false, error: '备份类型无效' }, 400);
      const suffix = type === 'login' || type === 'first_login' ? '-login' : type === '10am' || type === 'scheduled' ? '-1000' : type === 'manual' ? '-manual' : '';
      const filename = payload.filename ?? data._filename ?? `flowtask-backup-${date}${suffix}.json`;
      if (!validFilename(filename)) return json({ ok: false, error: '备份文件名无效' }, 400);
      const content = JSON.stringify(data, null, 2);
      const latest = read('latest.json');
      if (type !== 'manual' && latest && wouldLoseTasks(JSON.parse(latest), data)) {
        const conflict = saveImmutableSnapshot(directory, 'flowtask-conflict', content);
        return json({ ok: false, error: '清单缺少已有备份中的任务，已另存冲突副本，未覆盖原备份。请核对数据后再手动备份。', path: conflict }, 409);
      }
      writeBackupSnapshot(directory, filename, content);
      if (type === '10am' || type === 'scheduled') writeBackupSnapshot(directory, `flowtask-backup-${date}.json`, content);
      writeBackupSnapshot(directory, 'latest.json', content);
      if (filename !== 'latest.json') {
        try { rotateDailyBackups(directory, archiveDirectory); }
        catch (error) { console.warn(`学习计划历史备份轮转失败：${error.message}`); }
      }
      return json({ ok: true, directory, filename, path: path.join(directory, filename), tasksCount: data.tasks.length, type: type || 'standard', time: new Date().toISOString() });
    } catch (error) { return json({ ok: false, error: error.message }, 400); }
  };
}

function registerPlannerBridge({ ipcMain, handler, isTrusted }) {
  ipcMain.handle('planner:backup', async (event, input) => {
    if (!isTrusted(event)) throw new Error('拒绝不可信的计划备份请求');
    if (!input || typeof input.path !== 'string' || !/^\/(?:api\/backup(?:s|\/(?:location|status))?|backup\/[\w.-]+\.json)(?:\?[^#]*)?$/.test(input.path) ||
      !['GET', 'POST', 'HEAD'].includes(input.method) ||
      (input.body !== undefined && (typeof input.body !== 'string' || Buffer.byteLength(input.body) > MAX_BYTES))) throw new Error('计划备份请求无效');
    const response = await handler(new Request(`study://planner${input.path}`, {
      method: input.method, headers: { origin: 'study://planner', 'Content-Type': 'application/json' },
      ...(input.method === 'POST' ? { body: input.body } : {}),
    }));
    return { status: response.status, body: await response.text() };
  });
}

module.exports = { createPlannerBackups, registerPlannerBridge };
