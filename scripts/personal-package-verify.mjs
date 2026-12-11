import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { assertRequiredRuntimeFiles, assertRuntimeFilesMatch, collectRuntimeFiles } from './runtime-manifest.mjs';

const workspace = fileURLToPath(new URL('..', import.meta.url));
const expectedModules = ['algorithms', 'c-visualizer', 'codebench', 'structures', 'math', 'planner', 'notes', 'english', 'politics', 'c-library', 'mini-games'];
const textbooks = [
  { file: '毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md', images: '毛概插图' },
  { file: '习近平新时代中国特色社会主义思想概论全文.md', images: '习概插图' },
];
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const validHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
function requireCheck(condition, code) {
  if (!condition) { const error = new Error(code); error.verificationCode = code; throw error; }
}
function within(root, candidate) {
  const relative = path.relative(root, candidate);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}
function safeRelative(value) {
  requireCheck(typeof value === 'string' && value.length > 0 && !/[\\:\x00-\x1f]/.test(value) &&
    !path.posix.isAbsolute(value) && value.split('/').every((part) => part && part !== '.' && part !== '..' && !/[. ]$/.test(part)), 'UNSAFE_PATH');
  return value;
}
function noLinks(target, allowMissing = false) {
  const absolute = path.resolve(target);
  let current = path.parse(absolute).root;
  for (const part of path.relative(current, absolute).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); }
    catch (error) { if (allowMissing && error.code === 'ENOENT') return absolute; throw error; }
    requireCheck(!stat.isSymbolicLink(), 'UNSAFE_PATH');
  }
  return absolute;
}
function beneath(root, relative) {
  return noLinks(path.join(root, ...safeRelative(relative).split('/')));
}
function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}
function metadata(file, maxBytes = 128 * 1024 * 1024) {
  noLinks(file);
  const before = fs.lstatSync(file, { bigint: true });
  requireCheck(before.isFile() && before.size <= BigInt(maxBytes), 'INVALID_METADATA');
  const bytes = fs.readFileSync(file);
  requireCheck(sameFile(before, fs.lstatSync(file, { bigint: true })), 'FILE_CHANGED');
  return bytes;
}

// 每个大文件只流式读取一次；对打开前后身份、大小和时间戳进行核对。
async function hashFile(file) {
  noLinks(file);
  const before = fs.lstatSync(file, { bigint: true });
  requireCheck(before.isFile(), 'UNSAFE_PATH');
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    requireCheck(sameFile(before, fs.fstatSync(fd, { bigint: true })), 'FILE_CHANGED');
    const hash = createHash('sha256');
    let sqlite = false, first = true;
    for await (const bytes of fs.createReadStream(file, { fd, autoClose: false })) {
      if (first) sqlite = bytes.subarray(0, 16).equals(Buffer.from('SQLite format 3\0'));
      first = false;
      hash.update(bytes);
    }
    noLinks(file);
    requireCheck(sameFile(before, fs.fstatSync(fd, { bigint: true })) && sameFile(before, fs.lstatSync(file, { bigint: true })), 'FILE_CHANGED');
    return { size: Number(before.size), sha256: hash.digest('hex'), sqlite };
  } finally { fs.closeSync(fd); }
}

function entriesMap(entries) {
  requireCheck(Array.isArray(entries) && entries.length > 0, 'INVALID_MANIFEST');
  const files = new Map();
  const folded = new Set();
  for (const entry of entries) {
    const name = safeRelative(entry?.file);
    const key = name.toLowerCase();
    requireCheck(!folded.has(key) && validHash(entry.sha256), 'INVALID_MANIFEST');
    folded.add(key); files.set(name, entry);
  }
  return files;
}
async function verifyFiles(root, files, checkSize) {
  // 文件集合与字节哈希分别验证，目录扫描不重复读取大型资料正文。
  assertRuntimeFilesMatch([...files.keys()], collectRuntimeFiles(root));
  const databases = [];
  let bytes = 0;
  for (const [name, entry] of files) {
    if (checkSize) requireCheck(Number.isSafeInteger(entry.size) && entry.size >= 0, 'INVALID_MANIFEST');
    const actual = await hashFile(beneath(root, name));
    requireCheck(actual.sha256 === entry.sha256.toLowerCase() && (!checkSize || actual.size === entry.size), 'FILE_HASH_MISMATCH');
    if (actual.sqlite && !/-(?:wal|shm|journal)$/i.test(name)) databases.push(name);
    bytes += actual.size;
  }
  return { files: files.size, bytes, databases };
}

function verifyTextbooks(dataRoot, files) {
  let images = 0;
  for (const spec of textbooks) {
    const name = `politics/textbooks/${spec.file}`;
    requireCheck(files.has(name), 'TEXTBOOK_MISSING');
    const text = metadata(beneath(dataRoot, name), 32 * 1024 * 1024).toString('utf8');
    const references = [...text.matchAll(/!\[[^\]]*\]\(([^)\r\n]+)\)/g)].map((match) => match[1]);
    for (const reference of references) {
      requireCheck(reference.startsWith(`${spec.images}/`) && /^[a-f0-9]+\.(?:jpe?g|png|webp)$/i.test(reference.slice(spec.images.length + 1)), 'TEXTBOOK_REFERENCE_INVALID');
      const image = `politics/textbooks/${reference}`;
      requireCheck(files.has(image) && fs.statSync(beneath(dataRoot, image)).size > 0, 'TEXTBOOK_IMAGE_MISSING');
      images++;
    }
    requireCheck(!/<img\b/i.test(text), 'TEXTBOOK_REFERENCE_INVALID');
  }
  return { books: textbooks.length, imageReferences: images };
}
function verifyLibrary(dataRoot, files) {
  let documents = 0, pageReferences = 0;
  for (const name of ['c-library/catalog.json', 'c-library/catalog-ds.json']) {
    requireCheck(files.has(name), 'LIBRARY_CATALOG_MISSING');
    const catalog = JSON.parse(metadata(beneath(dataRoot, name)).toString('utf8'));
    requireCheck(Array.isArray(catalog.documents) && catalog.documents.length > 0, 'LIBRARY_CATALOG_INVALID');
    for (const doc of catalog.documents) {
      requireCheck(validHash(doc?.object) && Array.isArray(doc.pages) && doc.pages.length > 0 && doc.pages.every((page) => typeof page === 'string'), 'LIBRARY_CATALOG_INVALID');
      for (let page = 1; page <= doc.pages.length; page++) {
        const image = `c-library/objects/${doc.object}/${page}.webp`;
        requireCheck(files.has(image) && fs.statSync(beneath(dataRoot, image)).size > 0, 'LIBRARY_PAGE_MISSING');
        pageReferences++;
      }
      documents++;
    }
  }
  return { catalogs: 2, documents, pageReferences };
}
async function verifySqlite(dataRoot, files, detected) {
  requireCheck(files.has('codebench/cuincodebench.db'), 'SQLITE_MISSING');
  const databases = [...new Set([...detected, ...[...files.keys()].filter((name) => /\.(?:db|sqlite|sqlite3)$/i.test(name))])];
  requireCheck(databases.length > 0, 'SQLITE_MISSING');
  const { DatabaseSync } = await import('node:sqlite');
  const cache = path.join(workspace, '.cache', 'qa-verification');
  noLinks(cache, true);
  fs.mkdirSync(cache, { recursive: true });
  noLinks(cache);
  const temp = fs.mkdtempSync(path.join(cache, 'sqlite-'));
  try {
    for (const [index, name] of databases.entries()) {
      // SQLite 可在只读打开 WAL 时创建副文件，因此仅检查工作区内的隔离副本。
      const target = path.join(temp, String(index), 'data.db');
      fs.mkdirSync(path.dirname(target));
      for (const suffix of ['', '-wal', '-shm', '-journal']) {
        if (files.has(name + suffix)) fs.copyFileSync(beneath(dataRoot, name + suffix), target + suffix, fs.constants.COPYFILE_EXCL);
      }
      const database = new DatabaseSync(target, { readOnly: true, enableExtensions: false });
      try {
        database.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF;');
        const rows = database.prepare('PRAGMA integrity_check').all();
        requireCheck(rows.length === 1 && Object.values(rows[0])[0] === 'ok', 'SQLITE_INTEGRITY_FAILED');
      } finally { database.close(); }
    }
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  return { databases: databases.length };
}

export async function verifyPersonalPackage({ portableDir, dataManifest }) {
  const report = { schema: 'study-tools-personal-package-verification/1', runId: randomUUID(), startedAt: new Date().toISOString(), ok: false, checks: [] };
  async function check(name, action) {
    try { const details = await action(); report.checks.push({ name, ok: true, ...details }); return details; }
    catch (error) { report.checks.push({ name, ok: false, code: error.verificationCode || 'READ_ONLY_CHECK_FAILED' }); return null; }
  }
  let portable, appRoot, dataRoot, appFiles, dataFiles, detectedDatabases = [];
  const paths = await check('paths', () => {
    requireCheck(typeof portableDir === 'string' && typeof dataManifest === 'string', 'INVALID_ARGUMENT');
    portable = noLinks(path.resolve(portableDir));
    appRoot = beneath(portable, 'resources/app');
    dataRoot = beneath(portable, '.study-tools-data');
    requireCheck(fs.statSync(portable).isDirectory() && fs.statSync(appRoot).isDirectory() && fs.statSync(dataRoot).isDirectory(), 'UNSAFE_PATH');
    noLinks(path.resolve(dataManifest));
    return {};
  });
  if (paths) {
    await check('application-manifest', async () => {
      const bytes = metadata(beneath(portable, 'release-manifest.json'));
      appFiles = entriesMap(JSON.parse(bytes.toString('utf8')).files);
      const moduleText = metadata(beneath(appRoot, 'modules.json')).toString('utf8');
      assertRequiredRuntimeFiles([...appFiles.keys()], moduleText);
      const modules = JSON.parse(moduleText);
      requireCheck(modules.length === expectedModules.length && new Set(modules.map((module) => module.id)).size === expectedModules.length && expectedModules.every((id) => modules.some((module) => module.id === id)), 'MODULE_SET_MISMATCH');
      for (const module of modules) {
        for (const route of module.routing === 'document' ? module.routes || [] : []) {
          const base = path.posix.dirname(module.entry);
          const clean = route === '/' ? 'index.html' : route.replace(/^\//, '');
          const entry = path.posix.extname(clean) ? clean : `${clean}.html`;
          requireCheck(appFiles.has(`${module.directory}/${base === '.' ? '' : `${base}/`}${safeRelative(entry)}`), 'MODULE_ENTRY_MISSING');
        }
      }
      const verified = await verifyFiles(appRoot, appFiles, false);
      const counts = { files: verified.files, bytes: verified.bytes };
      const exe = await hashFile(beneath(portable, 'StudyTools.exe'));
      return { ...counts, modules: modules.length, manifestSha256: digest(bytes), exeSha256: exe.sha256 };
    });
    await check('data-manifest', async () => {
      const bytes = metadata(path.resolve(dataManifest));
      const manifest = JSON.parse(bytes.toString('utf8'));
      requireCheck(manifest.version === 1 && manifest.kind === 'study-tools-personal-data' && manifest.status === 'complete' && manifest.complete === true && manifest.dataDirectory === '.study-tools-data', 'DATA_MANIFEST_INCOMPLETE');
      requireCheck(validHash(manifest.sourceFingerprint) && manifest.sourceFingerprint === manifest.source?.fingerprintBefore && manifest.sourceFingerprint === manifest.source?.fingerprintAfter, 'SOURCE_FINGERPRINT_MISMATCH');
      requireCheck(Number.isSafeInteger(manifest.source.files) && manifest.source.files >= 0 && Number.isSafeInteger(manifest.source.bytes) && manifest.source.bytes >= 0 && ['changes', 'textbooksAdded', 'exclusions'].every((name) => Array.isArray(manifest[name])), 'INVALID_MANIFEST');
      dataFiles = entriesMap(manifest.files);
      const { databases, ...counts } = await verifyFiles(dataRoot, dataFiles, true);
      detectedDatabases = databases;
      for (const entry of manifest.textbooksAdded) {
        const actual = dataFiles.get(safeRelative(entry?.file));
        requireCheck(entry.origin === 'textbooks-source' && actual && actual.size === entry.size && actual.sha256 === entry.sha256, 'TEXTBOOK_MANIFEST_MISMATCH');
      }
      return { ...counts, manifestSha256: digest(bytes) };
    });
    if (report.checks.find((item) => item.name === 'data-manifest')?.ok) {
      await check('textbook-references', () => verifyTextbooks(dataRoot, dataFiles));
      await check('library-page-references', () => verifyLibrary(dataRoot, dataFiles));
      await check('sqlite-integrity', () => verifySqlite(dataRoot, dataFiles, detectedDatabases));
    }
  }
  report.finishedAt = new Date().toISOString();
  report.ok = report.checks.length === 6 && report.checks.every((item) => item.ok);
  return report;
}

export function parseVerificationArgs(args) {
  const options = {};
  const names = new Map([['--portable-dir', 'portableDir'], ['--data-manifest', 'dataManifest'], ['--output', 'output']]);
  for (let index = 0; index < args.length; index++) {
    const [flag, ...inline] = args[index].split('=');
    requireCheck(names.has(flag) && !Object.hasOwn(options, names.get(flag)), 'INVALID_ARGUMENT');
    const value = inline.length ? inline.join('=') : args[++index];
    requireCheck(typeof value === 'string' && value.length > 0 && !value.startsWith('--'), 'INVALID_ARGUMENT');
    options[names.get(flag)] = path.resolve(value);
  }
  requireCheck(options.portableDir && options.dataManifest && options.output, 'INVALID_ARGUMENT');
  requireCheck(within(workspace, options.output) && !within(options.portableDir, options.output) && options.output !== options.dataManifest, 'UNSAFE_OUTPUT');
  return options;
}
async function main() {
  try {
    const options = parseVerificationArgs(process.argv.slice(2));
    noLinks(path.dirname(options.output), true);
    fs.mkdirSync(path.dirname(options.output), { recursive: true });
    noLinks(path.dirname(options.output));
    const fd = fs.openSync(options.output, 'wx');
    try {
      const report = await verifyPersonalPackage(options);
      fs.writeFileSync(fd, `${JSON.stringify(report, null, 2)}\n`);
      process.stdout.write(`${JSON.stringify({ ok: report.ok, checks: report.checks.length, failures: report.checks.filter((item) => !item.ok).map(({ name, code }) => ({ name, code })) })}\n`);
      if (!report.ok) process.exitCode = 1;
    } finally { fs.closeSync(fd); }
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, code: error.verificationCode || 'VERIFICATION_IO_FAILED' })}\n`);
    process.exitCode = 1;
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
