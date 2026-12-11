import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepareBackupDirectory, saveImmutableSnapshot, writeBackupSnapshot, wouldLoseTasks } from './scripts/backup-paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = __dirname;
const BACKUPS_DIR = prepareBackupDirectory(ROOT_DIR, process.env.FLOWTASK_TEST_MODE === '1');
const PORT = process.env.FLOWTASK_TEST_MODE === '1' ? 0 : 8766;
const HOST = '127.0.0.1';

// Ensure backups directory exists
if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res, statusCode, payload) {
  setCorsHeaders(res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', chunk => {
      data += chunk;
      if (data.length > 50 * 1024 * 1024) { // 50MB protection
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  setCorsHeaders(res);

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { app: 'FlowTask', mode: process.env.FLOWTASK_TEST_MODE === '1' ? 'test' : 'production', root: ROOT_DIR, backupDirectory: BACKUPS_DIR, backupSafetyVersion: 1 });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/backup/location') {
    sendJson(res, 200, { ok: true, directory: BACKUPS_DIR, relativeDirectory: path.relative(ROOT_DIR, BACKUPS_DIR) });
    return;
  }

  // API: Backup status
  if (req.method === 'GET' && pathname === '/api/backup/status') {
    const queryDate = url.searchParams.get('date');
    const queryType = url.searchParams.get('type');
    const targetDate = queryDate && /^\d{4}-\d{2}-\d{2}$/.test(queryDate)
      ? queryDate
      : new Date().toISOString().slice(0, 10);

    const loginFile = `flowtask-backup-${targetDate}-login.json`;
    const scheduled10AmFile = `flowtask-backup-${targetDate}-1000.json`;
    const defaultFile = `flowtask-backup-${targetDate}.json`;

    const hasLoginBackup = fs.existsSync(path.join(BACKUPS_DIR, loginFile));
    const has10AmBackup = fs.existsSync(path.join(BACKUPS_DIR, scheduled10AmFile)) ||
      fs.existsSync(path.join(BACKUPS_DIR, defaultFile));

    let filename = defaultFile;
    if (queryType === 'login') filename = loginFile;
    else if (queryType === '10am' || queryType === 'scheduled') {
      filename = fs.existsSync(path.join(BACKUPS_DIR, scheduled10AmFile)) ? scheduled10AmFile : defaultFile;
    }

    const filepath = path.join(BACKUPS_DIR, filename);
    const exists = fs.existsSync(filepath);
    let mtime = null;
    let size = 0;
    if (exists) {
      const stat = fs.statSync(filepath);
      mtime = stat.mtime.toISOString();
      size = stat.size;
    }
    sendJson(res, 200, {
      ok: true,
      exists,
      filename,
      mtime,
      size,
      date: targetDate,
      hasLoginBackup,
      has10AmBackup
    });
    return;
  }

  // API: List backups
  if (req.method === 'GET' && pathname === '/api/backups') {
    try {
      const files = fs.readdirSync(BACKUPS_DIR)
        .filter(f => (f.startsWith('flowtask-') || f === 'latest.json') && f.endsWith('.json'))
        .map(f => {
          const stat = fs.statSync(path.join(BACKUPS_DIR, f));
          return { filename: f, size: stat.size, mtime: stat.mtime.toISOString() };
        })
        .sort((a, b) => b.filename.localeCompare(a.filename));
      sendJson(res, 200, { ok: true, backups: files });
    } catch (err) {
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // API: Save daily backup
  if (req.method === 'POST' && pathname === '/api/backup') {
    try {
      const raw = await readBody(req);
      if (!raw) {
        sendJson(res, 400, { ok: false, error: 'Empty payload' });
        return;
      }
      let parsed = JSON.parse(raw);
      let date = new Date().toISOString().slice(0, 10);
      let payloadData = parsed;
      let backupType = null;
      let explicitFilename = null;

      // Support { date: "YYYY-MM-DD", data: {...}, type: "login"|"10am"|"manual", filename: "..." } or direct {...}
      if (parsed && typeof parsed === 'object' && parsed.data && Array.isArray(parsed.data.tasks)) {
        if (parsed.date && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date)) {
          date = parsed.date;
        }
        if (typeof parsed.type === 'string') backupType = parsed.type;
        if (typeof parsed.filename === 'string') explicitFilename = path.basename(parsed.filename);
        payloadData = parsed.data;
      } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) {
        if (typeof parsed._backupType === 'string') backupType = parsed._backupType;
        if (typeof parsed._filename === 'string') explicitFilename = path.basename(parsed._filename);
      }

      if (!payloadData || typeof payloadData !== 'object' || !Array.isArray(payloadData.tasks)) {
        sendJson(res, 400, { ok: false, error: 'Invalid FlowTask snapshot format' });
        return;
      }

      let filename = `flowtask-backup-${date}.json`;
      if (explicitFilename) {
        filename = explicitFilename;
      } else if (backupType === 'login' || backupType === 'first_login') {
        filename = `flowtask-backup-${date}-login.json`;
      } else if (backupType === '10am' || backupType === 'scheduled') {
        filename = `flowtask-backup-${date}-1000.json`;
      } else if (backupType === 'manual') {
        filename = `flowtask-backup-${date}-manual.json`;
      }

      const filepath = path.join(BACKUPS_DIR, filename);
      const content = JSON.stringify(payloadData, null, 2);

      const latestPath = path.join(BACKUPS_DIR, 'latest.json');
      if (backupType !== 'manual' && fs.existsSync(latestPath)) {
        if (fs.lstatSync(latestPath).isSymbolicLink()) throw new Error('备份文件不能是符号链接');
        let previous;
        try { previous = JSON.parse(fs.readFileSync(latestPath, 'utf8')); } catch {}
        if (wouldLoseTasks(previous, payloadData)) {
          const conflictPath = saveImmutableSnapshot(BACKUPS_DIR, 'flowtask-conflict', content);
          sendJson(res, 409, { ok: false, error: '当前清单缺少已有备份中的任务；已单独保存这份数据，原备份未被覆盖。请核对浏览器地址和恢复文件。', path: conflictPath });
          return;
        }
      }

      writeBackupSnapshot(BACKUPS_DIR, filename, content);

      // If this is a 10am or scheduled backup, also maintain the base flowtask-backup-YYYY-MM-DD.json
      if (backupType === '10am' || backupType === 'scheduled' || filename === `flowtask-backup-${date}.json`) {
        const baseFilepath = path.join(BACKUPS_DIR, `flowtask-backup-${date}.json`);
        if (baseFilepath !== filepath) {
          writeBackupSnapshot(BACKUPS_DIR, path.basename(baseFilepath), content);
        }
      }
      
      // Also update latest pointer for easy reference
      writeBackupSnapshot(BACKUPS_DIR, 'latest.json', content);

      console.log(`[Backup] Saved ${filename} (${payloadData.tasks.length} tasks, ${Buffer.byteLength(content)} bytes, type: ${backupType || 'standard'})`);
      sendJson(res, 200, {
        ok: true,
        filename,
        path: path.join(BACKUPS_DIR, filename),
        directory: BACKUPS_DIR,
        tasksCount: payloadData.tasks.length,
        type: backupType || 'standard',
        time: new Date().toISOString()
      });
    } catch (err) {
      console.error('[Backup Error]', err);
      sendJson(res, 500, { ok: false, error: err.message });
    }
    return;
  }

  // Static files serving
  let targetPath = pathname === '/' ? '/index.html' : pathname;
  // Prevent directory traversal
  const safePath = path.normalize(path.join(ROOT_DIR, targetPath));
  if (!safePath.startsWith(ROOT_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(safePath) && fs.statSync(safePath).isFile()) {
    const ext = path.extname(safePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    fs.createReadStream(safePath).pipe(res);
  } else {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  }
});

server.on('error', error => {
  console.error(error.code === 'EADDRINUSE'
    ? `启动失败：${HOST}:${PORT} 端口已被占用。请关闭旧服务或测试服务，再运行 start.bat。`
    : `本地服务错误：${error.message}`);
  process.exitCode = 1;
});

server.listen(PORT, HOST, () => {
  console.log(`FlowTask 本地服务已就绪: http://${HOST}:${server.address().port}`);
  console.log(`每日备份存储目录: ${BACKUPS_DIR}`);
});

export { server };
