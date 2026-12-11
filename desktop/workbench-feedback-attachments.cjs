'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { isInside } = require('./paths.cjs');

const MAX_BYTES = 2 * 1024 * 1024;
const TOKEN = /^fbimg_[a-f0-9]{32}$/;
function imageMime(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    const width = bytes.readUInt32BE(16), height = bytes.readUInt32BE(20);
    if (width > 0 && height > 0 && width <= 12000 && height <= 12000 && width * height <= 40000000) return 'image/png';
  }
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 &&
      bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217) return 'image/jpeg';
  throw new Error('请选择有效的 PNG 或 JPG 截图；PNG 尺寸不能超过 12000 像素或 4000 万像素。');
}
function createFeedbackAttachments({ dataDir }) {
  const directory = path.join(dataDir, 'workbench-learning', 'attachments');
  function safeDirectory(create = false) {
    for (let folder = directory; isInside(dataDir, folder); folder = path.dirname(folder)) {
      if (fs.existsSync(folder) && fs.lstatSync(folder).isSymbolicLink()) throw new Error('反馈截图目录不能通过链接跳转。');
      if (folder === path.resolve(dataDir)) break;
    }
    if (create) fs.mkdirSync(directory, { recursive: true });
  }
  function get(token) {
    if (!TOKEN.test(token ?? '')) throw new Error('反馈截图编号无效。');
    safeDirectory();
    const file = path.join(directory, `${token}.json`);
    if (!fs.existsSync(file)) throw new Error('已选择的截图不存在，请重新选择或移除截图。');
    const stat = fs.lstatSync(file);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size > Math.ceil(MAX_BYTES * 4 / 3) + 2048) throw new Error('反馈截图文件无效。');
    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (record.token !== token || typeof record.name !== 'string' || record.name.length > 120 ||
        typeof record.dataBase64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(record.dataBase64)) throw new Error('反馈截图记录已损坏，请重新选择。');
    const bytes = Buffer.from(record.dataBase64, 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES || bytes.toString('base64') !== record.dataBase64 || imageMime(bytes) !== record.mime) throw new Error('反馈截图内容已损坏。');
    return { token, name: record.name, mime: record.mime, dataBase64: record.dataBase64 };
  }
  function select(file) {
    // 路径只来自主进程原生文件对话框，渲染页面只能持有不可猜的附件令牌。
    const stat = fs.statSync(file);
    if (!stat.isFile() || !stat.size || stat.size > MAX_BYTES) throw new Error('截图必须是 2 MB 以内的 PNG 或 JPG 文件。');
    const bytes = fs.readFileSync(file);
    if (bytes.length > MAX_BYTES) throw new Error('截图在读取期间超过 2 MB，请重新选择。');
    const mime = imageMime(bytes);
    const token = `fbimg_${randomBytes(16).toString('hex')}`;
    const name = path.basename(file).replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) || '截图';
    const record = { token, name, mime, dataBase64: bytes.toString('base64') };
    safeDirectory(true);
    let storedBytes = 0, storedCount = 0;
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (!/^fbimg_[a-f0-9]{32}\.json$/.test(entry.name)) continue;
      if (entry.isSymbolicLink()) throw new Error('反馈截图文件不能通过链接跳转。');
      if (entry.isFile()) { storedCount++; storedBytes += fs.statSync(path.join(directory, entry.name)).size; }
    }
    if (storedCount >= 30 || storedBytes + Buffer.byteLength(JSON.stringify(record)) > 60 * 1024 * 1024) {
      throw new Error('本地反馈截图已达 30 张或 60 MB 上限，请先导出并整理旧截图后重试。');
    }
    const target = path.join(directory, `${token}.json`), temporary = `${target}.tmp`;
    try { fs.writeFileSync(temporary, JSON.stringify(record), { flag: 'wx' }); fs.renameSync(temporary, target); }
    finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
    return preview(record);
  }
  function preview(record) {
    return { token: record.token, name: record.name, mime: record.mime, previewUrl: `data:${record.mime};base64,${record.dataBase64}` };
  }
  return { select, get, preview: token => preview(get(token)) };
}
module.exports = { createFeedbackAttachments, imageMime, MAX_BYTES };
