import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { prepareBackupDirectory, writeBackupSnapshot } from './backup-paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const TEST_MODE = process.env.FLOWTASK_TEST_MODE === '1';
const BACKUPS_DIR = prepareBackupDirectory(ROOT_DIR, TEST_MODE);
const LOG_FILE = path.join(BACKUPS_DIR, 'backup.log');

if (!fs.existsSync(BACKUPS_DIR)) {
  fs.mkdirSync(BACKUPS_DIR, { recursive: true });
}

function log(msg) {
  const line = `[${new Date().toLocaleString('zh-CN', { hour12: false })}] ${msg}\n`;
  console.log(line.trim());
  try {
    fs.appendFileSync(LOG_FILE, line, 'utf8');
  } catch {}
}

function showWindowsNotification(title, message) {
  if (TEST_MODE) return;
  const psScript = `
    [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] > $null
    $template = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)
    $textNodes = $template.GetElementsByTagName("text")
    $textNodes.Item(0).AppendChild($template.CreateTextNode("${title.replace(/"/g, '`"')}")) > $null
    $textNodes.Item(1).AppendChild($template.CreateTextNode("${message.replace(/"/g, '`"')}")) > $null
    $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier("FlowTask 待办清单")
    $notification = [Windows.UI.Notifications.ToastNotification]::new($template)
    $notifier.Show($notification)
  `.replace(/\r?\n\s+/g, ' ');

  exec(`powershell -NoProfile -ExecutionPolicy Bypass -Command "${psScript}"`, () => {});
}

// Snappy Decompressor for LevelDB blocks
function snappyDecompress(data) {
  let pos = 0;
  let length = 0;
  let shift = 0;
  while (pos < data.length) {
    const b = data[pos++];
    length |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  const out = [];
  while (pos < data.length) {
    const tag = data[pos++];
    const elemType = tag & 0x03;
    if (elemType === 0) {
      let lenTag = tag >> 2;
      let litLen = 0;
      if (lenTag < 60) litLen = lenTag + 1;
      else if (lenTag === 60) litLen = data[pos++] + 1;
      else if (lenTag === 61) { litLen = (data[pos] | (data[pos + 1] << 8)) + 1; pos += 2; }
      else if (lenTag === 62) { litLen = (data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16)) + 1; pos += 3; }
      else if (lenTag === 63) { litLen = (data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16) | (data[pos + 3] << 24)) + 1; pos += 4; }
      for (let i = 0; i < litLen; i++) out.push(data[pos++]);
    } else if (elemType === 1) {
      const copyLen = ((tag >> 2) & 0x07) + 4;
      const offset = ((tag >> 5) << 8) | data[pos++];
      for (let i = 0; i < copyLen; i++) out.push(out[out.length - offset]);
    } else if (elemType === 2) {
      const copyLen = (tag >> 2) + 1;
      const offset = data[pos] | (data[pos + 1] << 8);
      pos += 2;
      for (let i = 0; i < copyLen; i++) out.push(out[out.length - offset]);
    } else if (elemType === 3) {
      const copyLen = (tag >> 2) + 1;
      const offset = data[pos] | (data[pos + 1] << 8) | (data[pos + 2] << 16) | (data[pos + 3] << 24);
      pos += 4;
      for (let i = 0; i < copyLen; i++) out.push(out[out.length - offset]);
    }
  }
  return Buffer.from(out);
}

function readVarint(buf, pos) {
  let res = 0;
  let shift = 0;
  while (pos < buf.length) {
    const b = buf[pos++];
    res |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
  }
  return [res, pos];
}

function extractFromChromeLevelDb() {
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return null;
  const levelDbDir = path.join(localAppData, 'Google', 'Chrome', 'User Data', 'Default', 'Local Storage', 'leveldb');
  if (!fs.existsSync(levelDbDir)) return null;

  const files = fs.readdirSync(levelDbDir).filter(f => f.endsWith('.ldb') || f.endsWith('.log'));
  for (const f of files) {
    const filePath = path.join(levelDbDir, f);
    try {
      const buf = fs.readFileSync(filePath);
      if (!buf.includes(Buffer.from('flowtask_v2'))) continue;

      if (f.endsWith('.ldb') && buf.length >= 48) {
        // SSTable parse
        const footer = buf.subarray(buf.length - 48);
        let p = 0;
        const [metaOff, p1] = readVarint(footer, p);
        const [metaSize, p2] = readVarint(footer, p1);
        const [idxOff, p3] = readVarint(footer, p2);
        const [idxSize] = readVarint(footer, p3);

        const idxData = buf.subarray(idxOff, idxOff + idxSize);
        const idxCtype = buf[idxOff + idxSize];
        const decompIdx = idxCtype === 1 ? snappyDecompress(idxData) : idxData;

        const numRestarts = decompIdx.readUInt32LE(decompIdx.length - 4);
        let ip = 0;
        let lastKey = Buffer.alloc(0);
        const blocks = [];
        while (ip < decompIdx.length - 4 - 4 * numRestarts) {
          const [shared, pA] = readVarint(decompIdx, ip);
          const [unshared, pB] = readVarint(decompIdx, pA);
          const [valLen, pC] = readVarint(decompIdx, pB);
          const key = Buffer.concat([lastKey.subarray(0, shared), decompIdx.subarray(pC, pC + unshared)]);
          ip = pC + unshared;
          const val = decompIdx.subarray(ip, ip + valLen);
          ip += valLen;
          lastKey = key;
          const [bOff, v1] = readVarint(val, 0);
          const [bSize] = readVarint(val, v1);
          blocks.push([bOff, bSize]);
        }

        for (const [bOff, bSize] of blocks) {
          try {
            const rawBlock = buf.subarray(bOff, bOff + bSize);
            const ctype = buf[bOff + bSize];
            const d = ctype === 1 ? snappyDecompress(rawBlock) : rawBlock;
            if (!d.includes(Buffer.from('flowtask_v2'))) continue;

            const nRes = d.readUInt32LE(d.length - 4);
            let dp = 0;
            let lk = Buffer.alloc(0);
            while (dp < d.length - 4 - 4 * nRes) {
              const [sh, d1] = readVarint(d, dp);
              const [unsh, d2] = readVarint(d, d1);
              const [vl, d3] = readVarint(d, d2);
              const entryKey = Buffer.concat([lk.subarray(0, sh), d.subarray(d3, d3 + unsh)]);
              dp = d3 + unsh;
              const entryVal = d.subarray(dp, dp + vl);
              dp += vl;
              lk = entryKey;

              if (entryKey.includes(Buffer.from('flowtask_v2'))) {
                const prefix = entryVal[0];
                const contentBuf = entryVal.subarray(1);
                let decoded = null;
                if (prefix === 0) decoded = contentBuf.toString('utf16le');
                else if (prefix === 1) decoded = contentBuf.toString('utf8');
                else {
                  try { decoded = contentBuf.toString('utf16le'); }
                  catch { decoded = contentBuf.toString('utf8'); }
                }
                if (decoded) {
                  const parsed = JSON.parse(decoded);
                  if (parsed && Array.isArray(parsed.tasks)) return parsed;
                }
              }
            }
          } catch {}
        }
      }
    } catch {}
  }
  return null;
}

async function runBackup() {
  const today = new Date().toISOString().slice(0, 10);
  const backupFilename = `flowtask-backup-${today}-1000.json`;
  const compatFilename = `flowtask-backup-${today}.json`;
  const backupPath = path.join(BACKUPS_DIR, backupFilename);
  const latestPath = path.join(BACKUPS_DIR, 'latest.json');

  log(`[Windows 10:00 计划任务] 正在执行每日固定时间自动备份: ${backupFilename}`);

  let snapshotData = null;
  let sourceDesc = '';

  // 1. Check if server is running and already completed today's 10:00 backup
  try {
    const res = TEST_MODE ? null : await fetch('http://127.0.0.1:8766/api/backup/status?date=' + today + '&type=10am', { signal: AbortSignal.timeout(1500) });
    if (res?.ok) {
      const status = await res.json();
      const alreadyHas10AmFile = fs.existsSync(backupPath);
      // Only skip if 10am fixed backup itself was already completed today
      if (alreadyHas10AmFile) {
        log(`本地服务已存在今日 10:00 定时备份 (${status.size} 字节)`);
        showWindowsNotification('FlowTask 待办清单', `10:00 定时备份已确认：${backupFilename}`);
        return;
      }
    }
  } catch {}

  // The migrated main lives in IndexedDB. Legacy Chrome localStorage may be
  // stale; archive only the snapshot explicitly exported by the running app.
  if (!snapshotData && fs.existsSync(latestPath)) {
    try {
      const latestRaw = fs.readFileSync(latestPath, 'utf8');
      const parsed = JSON.parse(latestRaw);
      if (parsed && Array.isArray(parsed.tasks)) {
        snapshotData = parsed;
        sourceDesc = '历史最新快照 latest.json';
      }
    } catch {}
  }

  if (snapshotData) {
    if (snapshotData.tasks.length === 0) {
      const hasPopulatedHistory = fs.readdirSync(BACKUPS_DIR, { withFileTypes: true }).some(entry => {
        if (!entry.isFile() || !entry.name.startsWith('flowtask-') || !entry.name.endsWith('.json')) return false;
        try { return JSON.parse(fs.readFileSync(path.join(BACKUPS_DIR, entry.name), 'utf8')).tasks?.length > 0; }
        catch { return false; }
      });
      if (hasPopulatedHistory) {
        log('检测到空清单与已有非空备份冲突，未生成覆盖性定时备份；请核对浏览器地址。');
        return;
      }
    }
    const jsonStr = JSON.stringify(snapshotData, null, 2);
    writeBackupSnapshot(BACKUPS_DIR, backupFilename, jsonStr);
    writeBackupSnapshot(BACKUPS_DIR, compatFilename, jsonStr);
    writeBackupSnapshot(BACKUPS_DIR, 'latest.json', jsonStr);
    log(`✅ 自动备份成功！来源: ${sourceDesc}, 文件: ${backupFilename}, 任务数: ${snapshotData.tasks.length}`);
    showWindowsNotification('FlowTask 待办清单', `10:00 自动备份完成：已保存 ${snapshotData.tasks.length} 项日程至 ${BACKUPS_DIR}`);
  } else {
    log(`⚠️ 未发现网页导出的 latest.json；请打开网页并执行备份。未读取旧浏览器库或创建空备份。`);
  }
}

runBackup().catch(err => {
  log(`❌ 备份任务异常: ${err.message}`);
});
