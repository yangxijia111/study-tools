import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

// 与 desktop/politics-textbooks.cjs 的运行时白名单保持一致，不导入其外部默认路径。
export const TEXTBOOK_SPECS = Object.freeze([
  Object.freeze({ id: 'maodang', file: '毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md', images: '毛概插图' }),
  Object.freeze({ id: 'xigai', file: '习近平新时代中国特色社会主义思想概论全文.md', images: '习概插图' }),
]);

const messages = {
  INVALID_ARGUMENT: '参数无效，需要显式绝对路径和离线确认。',
  OFFLINE_CONFIRMATION_REQUIRED: '必须先由调用方确认应用及其写入进程已停止。',
  DESTINATION_EXISTS: '目标或数据清单已存在，拒绝覆盖。',
  UNSAFE_PATH: '路径越界、链接或文件类型不受支持。',
  SOURCE_CHANGED: '源数据在快照期间发生变化，快照失败。',
  INVALID_SENSITIVE_CONFIG: '敏感配置不是受支持的有效 JSON，快照失败。',
  TEXTBOOK_SOURCE_REQUIRED: '缺少教材，请显式提供只读教材源。',
  INVALID_TEXTBOOK_REFERENCE: '教材插图引用不符合白名单或引用不完整。',
  TEXTBOOK_CHANGED: '教材源在快照期间发生变化，快照失败。',
  DESTINATION_MISMATCH: '目标副本未通过文件完整性校验。',
  IO_FAILURE: '快照文件操作失败；详情不含源路径或文件正文。',
};

export class PersonalDataSnapshotError extends Error {
  constructor(code) {
    super(messages[code] || messages.IO_FAILURE);
    this.name = 'PersonalDataSnapshotError';
    this.code = Object.hasOwn(messages, code) ? code : 'IO_FAILURE';
  }
}

function fail(code) { throw new PersonalDataSnapshotError(code); }
function safeError(error) {
  return error instanceof PersonalDataSnapshotError ? error : new PersonalDataSnapshotError('IO_FAILURE');
}
function sha256(bytes) { return createHash('sha256').update(bytes).digest('hex'); }
function sortByFile(entries) { return entries.sort((a, b) => a.file < b.file ? -1 : a.file > b.file ? 1 : 0); }
function fingerprint(entries) {
  return sha256(JSON.stringify(sortByFile([...entries]).map(({ file, size, sha256: hash, type }) =>
    type === 'directory' ? { file, type } : { file, size, sha256: hash })));
}
function relativePath(value) {
  if (typeof value !== 'string' || !value || /[\\:\x00-\x1f]/.test(value) ||
      path.posix.isAbsolute(value) || value.split('/').some(part => !part || part === '.' || part === '..')) fail('UNSAFE_PATH');
  return value;
}
function absolutePath(value) {
  if (typeof value !== 'string' || !value || /[\x00-\x1f]/.test(value) || !path.isAbsolute(value) ||
      value.split(/[\\/]/).some(part => part === '..')) fail('INVALID_ARGUMENT');
  return path.resolve(value);
}
function isWithin(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}
function beneath(root, relative) {
  const target = path.join(root, ...relativePath(relative).split('/'));
  if (!isWithin(root, target)) fail('UNSAFE_PATH');
  return target;
}
function lstatOptional(file) {
  try { return fs.lstatSync(file, { bigint: true }); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
function assertAncestors(file, allowMissing = false) {
  const root = path.parse(file).root;
  let current = root;
  for (const part of path.relative(root, file).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = lstatOptional(current);
    if (!stat && allowMissing) return;
    if (!stat || stat.isSymbolicLink() || (current !== file && !stat.isDirectory())) fail('UNSAFE_PATH');
  }
}
function sameIdentity(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function readRegular(root, relative, { bytes = false, changedCode = 'SOURCE_CHANGED' } = {}) {
  const file = beneath(root, relative);
  assertAncestors(file);
  const before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink()) fail('UNSAFE_PATH');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    if (!sameIdentity(before, fs.fstatSync(fd, { bigint: true }))) fail(changedCode);
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    const chunks = [];
    let size = 0;
    for (;;) {
      const length = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!length) break;
      hash.update(buffer.subarray(0, length));
      if (bytes) chunks.push(Buffer.from(buffer.subarray(0, length)));
      size += length;
    }
    assertAncestors(file);
    if (!sameIdentity(before, fs.fstatSync(fd, { bigint: true })) ||
        !sameIdentity(before, fs.lstatSync(file, { bigint: true })) || BigInt(size) !== before.size) fail(changedCode);
    return { file: relative, size, sha256: hash.digest('hex'), ...(bytes ? { bytes: Buffer.concat(chunks) } : {}) };
  } finally { fs.closeSync(fd); }
}

function exclusion(relative) {
  // 仅 Chromium 已知缓存目录；业务目录中同名 Cache、Dawn 等均保留。
  const profile = 'browser/(?:Default/|Profile \\d+/|Partitions/[^/]+/)?';
  if (new RegExp(`^${profile}(?:Cache|Code Cache|GPUCache|Dawn|DawnCache|DawnWebGPUCache|DawnGraphiteCache|Crashpad)$`, 'i').test(relative)) return 'regenerable-browser-cache';
  if (/^browser\/(?:SingletonLock|SingletonCookie|SingletonSocket|lockfile)$/i.test(relative)) return 'process-lock';
  if (new RegExp(`^${profile}(?:Local Storage/leveldb|IndexedDB/[^/]+\\.leveldb|Session Storage)/LOCK$`, 'i').test(relative)) return 'process-lock';
  return '';
}
function assertExcludedTree(file) {
  const stat = fs.lstatSync(file);
  if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) fail('UNSAFE_PATH');
  if (stat.isDirectory()) for (const entry of fs.readdirSync(file)) {
    relativePath(entry);
    assertExcludedTree(path.join(file, entry));
  }
}
function inventory(root, { exclude = true } = {}) {
  assertAncestors(root);
  if (!fs.lstatSync(root).isDirectory()) fail('UNSAFE_PATH');
  const files = [], directories = [], exclusions = [];
  function walk(relative = '') {
    const current = relative ? beneath(root, relative) : root;
    assertAncestors(current);
    for (const name of fs.readdirSync(current).sort()) {
      relativePath(name);
      const file = relative ? `${relative}/${name}` : name;
      const target = beneath(root, file);
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile())) fail('UNSAFE_PATH');
      const reason = exclude ? exclusion(file) : '';
      if (reason) {
        assertExcludedTree(target);
        exclusions.push({ file, reason });
      } else if (stat.isDirectory()) {
        directories.push({ file, type: 'directory' });
        walk(file);
      } else files.push(readRegular(root, file));
    }
    assertAncestors(current);
  }
  walk();
  sortByFile(files); sortByFile(directories); sortByFile(exclusions);
  return { files, directories, exclusions, fingerprint: fingerprint([...directories, ...files]) };
}
function sensitiveConfig(file) {
  return /^assistant\/(?:settings(?:-before-providers)?\.json|model-config-backups\/[^/]+\.json)(?:\.next)?$/i.test(file);
}
const credentialNames = new Set([
  'encryptedkey', 'apikey', 'apitoken', 'token', 'accesstoken', 'refreshtoken', 'idtoken',
  'authtoken', 'bearertoken', 'sessiontoken', 'authorization', 'xapikey', 'clientsecret',
  'apisecret', 'secretkey', 'password',
]);
function sanitizeSettings(bytes) {
  let value;
  try { value = JSON.parse(bytes.toString('utf8')); }
  catch { fail('INVALID_SENSITIVE_CONFIG'); }
  const object = item => item !== null && typeof item === 'object' && !Array.isArray(item);
  if (!object(value) || (value.schemaVersion !== undefined && ![1, 2, 3].includes(value.schemaVersion))) fail('INVALID_SENSITIVE_CONFIG');
  for (const field of ['providers', 'connections']) if (Object.hasOwn(value, field) &&
      (!Array.isArray(value[field]) || value[field].some(item => !object(item)))) fail('INVALID_SENSITIVE_CONFIG');
  for (const field of ['provider', 'connection']) if (Object.hasOwn(value, field) && !object(value[field])) fail('INVALID_SENSITIVE_CONFIG');
  const removedFields = [];
  function clean(item, prefix = '', depth = 0) {
    if (depth > 128) fail('INVALID_SENSITIVE_CONFIG');
    if (!item || typeof item !== 'object') return;
    for (const key of Object.keys(item)) {
      const field = Array.isArray(item) ? `${prefix}[${key}]` : `${prefix ? `${prefix}.` : ''}${key}`;
      // 精确匹配凭据名，maxTokens、budget_tokens、inputTokens 等计数保持原值。
      if (credentialNames.has(key.replace(/[-_]/g, '').toLowerCase())) {
        removedFields.push(field);
        delete item[key];
      } else clean(item[key], field, depth + 1);
    }
  }
  clean(value);
  return { bytes: removedFields.length ? Buffer.from(`${JSON.stringify(value, null, 2)}\n`) : bytes, removedFields };
}
function sourceMatch(actual, expected, code = 'SOURCE_CHANGED') {
  if (!expected || actual.size !== expected.size || actual.sha256 !== expected.sha256) fail(code);
}
function imageReferences(markdown, book) {
  const references = new Set();
  function add(raw) {
    let reference;
    try { reference = decodeURIComponent(raw); } catch { fail('INVALID_TEXTBOOK_REFERENCE'); }
    if (!new RegExp(`^${book.images}/[a-f0-9]+\\.(?:jpg|jpeg|png|webp)$`, 'i').test(reference) || /[\\:\x00-\x1f?#]/.test(reference)) fail('INVALID_TEXTBOOK_REFERENCE');
    relativePath(reference);
    references.add(reference);
  }
  function linkTarget(raw) {
    const match = raw.trim().match(/^(?:<([^>]+)>|([^\s]+?))(?:\s+["'][^\r\n]*["'])?$/);
    if (!match) fail('INVALID_TEXTBOOK_REFERENCE');
    return match[1] || match[2];
  }
  let remaining = markdown.replace(/(!?)\[[^\]\r\n]*\]\(([^)\r\n]*)\)/g, (whole, image, raw) => {
    const target = linkTarget(raw);
    if (image || /\.(?:png|jpe?g|webp)(?:[?#]|$)/i.test(target)) add(target);
    return '';
  });
  const definitions = new Map();
  const label = value => value.trim().replace(/\s+/g, ' ').toLowerCase();
  for (const match of markdown.matchAll(/^ {0,3}\[([^\]]+)\]:\s*(.+)$/gm)) definitions.set(label(match[1]), linkTarget(match[2]));
  remaining = remaining.replace(/!\[([^\]\r\n]*)\]\[([^\]\r\n]*)\]/g, (_whole, alt, id) => {
    const target = definitions.get(label(id || alt));
    if (!target) fail('INVALID_TEXTBOOK_REFERENCE');
    add(target); return '';
  });
  remaining = remaining.replace(/!\[([^\]\r\n]+)\](?!\s*\()/g, (_whole, id) => {
    const target = definitions.get(label(id));
    if (!target) fail('INVALID_TEXTBOOK_REFERENCE');
    add(target); return '';
  });
  if (/(^|[^\\])!\[/.test(remaining)) fail('INVALID_TEXTBOOK_REFERENCE');
  for (const match of markdown.matchAll(/<img\b[^>]*>/gi)) {
    if (/\bsrcset\s*=/i.test(match[0])) fail('INVALID_TEXTBOOK_REFERENCE');
    const source = match[0].match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!source) fail('INVALID_TEXTBOOK_REFERENCE');
    add(source[1] ?? source[2] ?? source[3]);
  }
  return [...references].sort();
}
function textbookPlan(source, textbooksSource, sourceFiles) {
  const index = new Map(sourceFiles.map(entry => [entry.file, entry]));
  const supplemental = new Map(), books = [];
  function choose(relative) {
    const file = `politics/textbooks/${relative}`;
    if (index.has(file)) {
      const actual = readRegular(source, file, { bytes: true });
      sourceMatch(actual, index.get(file));
      return { ...actual, origin: 'data-source' };
    }
    if (!textbooksSource) fail('TEXTBOOK_SOURCE_REQUIRED');
    if (!lstatOptional(beneath(textbooksSource, relative))) fail('INVALID_TEXTBOOK_REFERENCE');
    const actual = readRegular(textbooksSource, relative, { bytes: true, changedCode: 'TEXTBOOK_CHANGED' });
    const entry = { file, relative, size: actual.size, sha256: actual.sha256, origin: 'textbooks-source' };
    supplemental.set(file, entry);
    return { ...entry, bytes: actual.bytes };
  }
  for (const book of TEXTBOOK_SPECS) {
    const markdown = choose(book.file);
    const images = imageReferences(markdown.bytes.toString('utf8'), book);
    for (const image of images) choose(image);
    books.push({ id: book.id, origin: markdown.origin, images: images.length });
  }
  return { supplemental: sortByFile([...supplemental.values()]), books };
}
function makeDirectories(root, relative) {
  const folder = beneath(root, relative);
  assertAncestors(folder, true);
  fs.mkdirSync(folder, { recursive: true, mode: 0o700 });
  assertAncestors(folder);
}
function persistManifest(fd, manifest) {
  const bytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`);
  fs.ftruncateSync(fd, 0);
  let written = 0;
  while (written < bytes.length) written += fs.writeSync(fd, bytes, written, bytes.length - written, written);
  fs.fsyncSync(fd);
}

/**
 * destination 是包根下全新的 .study-tools-data；清单独立于应用 release-manifest。
 * 调用方负责停机确认，本模块不猜测进程状态、不修改源或解密任何密钥。
 * onProgress 仅收到阶段名，供主控汇报进度，也便于合成测试确定性注入源变动。
 */
export async function createPersonalDataSnapshot(options = {}) {
  let manifestFd;
  const manifest = {
    version: 1, kind: 'study-tools-personal-data', status: 'in-progress', complete: false,
    dataDirectory: '.study-tools-data', createdAt: new Date().toISOString(),
    sourceFingerprint: null, source: { files: 0, bytes: 0, fingerprintBefore: null, fingerprintAfter: null },
    changes: [], textbooksAdded: [], files: [], exclusions: [],
  };
  try {
    if (options.offlineConfirmed !== true) fail('OFFLINE_CONFIRMATION_REQUIRED');
    const source = absolutePath(options.source), destination = absolutePath(options.destination);
    const textbooksSource = options.textbooksSource === undefined ? null : absolutePath(options.textbooksSource);
    const packageRoot = path.dirname(destination), manifestFile = path.join(packageRoot, 'data-manifest.json');
    if (path.basename(destination) !== '.study-tools-data' || isWithin(source, packageRoot) ||
        isWithin(destination, source) || (textbooksSource && (isWithin(destination, textbooksSource) || isWithin(textbooksSource, destination)))) fail('UNSAFE_PATH');
    if (options.onProgress !== undefined && typeof options.onProgress !== 'function') fail('INVALID_ARGUMENT');
    assertAncestors(source); assertAncestors(packageRoot, true);
    if (!fs.lstatSync(source).isDirectory()) fail('UNSAFE_PATH');
    if (textbooksSource) { assertAncestors(textbooksSource); if (!fs.lstatSync(textbooksSource).isDirectory()) fail('UNSAFE_PATH'); }
    if (lstatOptional(destination) || lstatOptional(manifestFile)) fail('DESTINATION_EXISTS');
    fs.mkdirSync(packageRoot, { recursive: true, mode: 0o700 });
    assertAncestors(packageRoot);
    manifestFd = fs.openSync(manifestFile, 'wx', 0o600);
    persistManifest(manifestFd, manifest);
    fs.mkdirSync(destination, { mode: 0o700 });
    const before = inventory(source);
    manifest.sourceFingerprint = before.fingerprint;
    manifest.source = { files: before.files.length, bytes: before.files.reduce((sum, entry) => sum + entry.size, 0), fingerprintBefore: before.fingerprint, fingerprintAfter: null };
    manifest.exclusions = before.exclusions;
    await options.onProgress?.({ phase: 'source-inventoried' });
    const sanitized = new Map();
    for (const entry of before.files.filter(entry => sensitiveConfig(entry.file))) {
      const original = readRegular(source, entry.file, { bytes: true });
      sourceMatch(original, entry);
      const clean = sanitizeSettings(original.bytes);
      sanitized.set(entry.file, clean.bytes);
      if (clean.removedFields.length) manifest.changes.push({ file: entry.file, removedFields: clean.removedFields });
    }
    const textbooks = textbookPlan(source, textbooksSource, before.files);
    manifest.textbooks = { books: textbooks.books };
    for (const { file } of before.directories) makeDirectories(destination, file);
    const expected = new Map();
    for (const entry of before.files) {
      assertAncestors(beneath(source, entry.file));
      const parent = path.posix.dirname(entry.file);
      if (parent !== '.') makeDirectories(destination, parent);
      const target = beneath(destination, entry.file);
      assertAncestors(target, true);
      const clean = sanitized.get(entry.file);
      if (clean) fs.writeFileSync(target, clean, { flag: 'wx', mode: 0o600 });
      else {
        fs.copyFileSync(beneath(source, entry.file), target, fs.constants.COPYFILE_EXCL);
        sourceMatch(readRegular(source, entry.file), entry);
      }
      const output = readRegular(destination, entry.file, { changedCode: 'DESTINATION_MISMATCH' });
      sourceMatch(output, clean ? { size: clean.length, sha256: sha256(clean) } : entry, 'DESTINATION_MISMATCH');
      expected.set(entry.file, output);
    }
    for (const entry of textbooks.supplemental) {
      makeDirectories(destination, path.posix.dirname(entry.file));
      const original = readRegular(textbooksSource, entry.relative, { changedCode: 'TEXTBOOK_CHANGED' });
      sourceMatch(original, entry, 'TEXTBOOK_CHANGED');
      fs.copyFileSync(beneath(textbooksSource, entry.relative), beneath(destination, entry.file), fs.constants.COPYFILE_EXCL);
      const output = readRegular(destination, entry.file, { changedCode: 'DESTINATION_MISMATCH' });
      sourceMatch(output, entry, 'DESTINATION_MISMATCH');
      expected.set(entry.file, output);
      manifest.textbooksAdded.push({ ...output, origin: 'textbooks-source' });
    }
    await options.onProgress?.({ phase: 'copied' });
    const after = inventory(source);
    manifest.source.fingerprintAfter = after.fingerprint;
    if (before.fingerprint !== after.fingerprint) fail('SOURCE_CHANGED');
    for (const entry of textbooks.supplemental) sourceMatch(readRegular(textbooksSource, entry.relative, { changedCode: 'TEXTBOOK_CHANGED' }), entry, 'TEXTBOOK_CHANGED');
    const output = inventory(destination, { exclude: false });
    if (output.files.length !== expected.size) fail('DESTINATION_MISMATCH');
    for (const entry of output.files) sourceMatch(entry, expected.get(entry.file), 'DESTINATION_MISMATCH');
    manifest.files = output.files;
    manifest.destinationFingerprint = output.fingerprint;
    manifest.status = 'complete'; manifest.complete = true; manifest.completedAt = new Date().toISOString();
    persistManifest(manifestFd, manifest);
    return manifest;
  } catch (error) {
    const failure = safeError(error);
    if (manifestFd !== undefined) {
      manifest.status = 'failed'; manifest.complete = false;
      manifest.failedAt = new Date().toISOString();
      manifest.error = { code: failure.code, message: failure.message };
      try { persistManifest(manifestFd, manifest); }
      catch { /* 保留此前的进行中凭据，绝不声明成功。 */ }
    }
    throw failure;
  } finally { if (manifestFd !== undefined) fs.closeSync(manifestFd); }
}

export function parseSnapshotArguments(args) {
  const options = {};
  const names = new Map([['--source', 'source'], ['--destination', 'destination'], ['--textbooks-source', 'textbooksSource']]);
  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === '--offline-confirmed') {
      if (options.offlineConfirmed) fail('INVALID_ARGUMENT');
      options.offlineConfirmed = true;
    } else if (names.has(argument)) {
      const field = names.get(argument), value = args[++index];
      if (Object.hasOwn(options, field) || !value || value.startsWith('--')) fail('INVALID_ARGUMENT');
      options[field] = value;
    } else fail('INVALID_ARGUMENT');
  }
  if (!options.source || !options.destination) fail('INVALID_ARGUMENT');
  return options;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  if (process.argv.length === 3 && ['--help', '-h'].includes(process.argv[2])) {
    process.stdout.write('用法：node scripts/personal-data-snapshot.mjs --source <绝对数据根> --destination <包根/.study-tools-data> --offline-confirmed [--textbooks-source <只读教材源绝对路径>]\n目标与包根 data-manifest.json 必须不存在；调用方须先确认所有应用写入进程已停止。\n');
  } else {
    try {
      const result = await createPersonalDataSnapshot(parseSnapshotArguments(process.argv.slice(2)));
      process.stdout.write(`${JSON.stringify({ status: result.status, files: result.files.length, credentialsChanged: result.changes.length, textbooksAdded: result.textbooksAdded.length })}\n`);
    } catch (error) {
      const failure = safeError(error);
      process.stderr.write(`${JSON.stringify({ status: 'failed', code: failure.code, message: failure.message })}\n`);
      process.exitCode = 1;
    }
  }
}
