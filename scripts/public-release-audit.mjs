import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const PROJECT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPORT_DIRECTORY = '.cache/public-release-audit';
const DEFAULT_MAX_BYTES = 4 * 1024 * 1024;
const TEXT_EXTENSIONS = new Set('js mjs cjs ts tsx jsx json jsonl ndjson yaml yml toml ini cfg conf config env properties npmrc gitignore gitattributes md mdx txt text log csv tsv xml html htm css scss less svg sql sh bash zsh ps1 bat cmd c cc cpp cxx h hpp py rs go java cs rb php vue svelte lock patch diff map srt vtt'.split(' '));
const BINARY_EXTENSIONS = new Set('db sqlite sqlite3 db3 db-wal db-shm sqlite-wal sqlite-shm zip 7z rar gz bz2 xz tar exe dll so dylib node wasm png jpg jpeg gif webp ico avif mp4 mov webm mp3 wav ogg flac pdf doc docx ppt pptx xls xlsx ttf otf woff woff2 p12 pfx jks keystore'.split(' '));
const PRIVATE_DIRECTORY = /(?:^|\/)(?:\.study-tools-data|\.task-backups|desktop-profile|user-data|userData|BrowserProfiles?|browser-profile|IndexedDB|Local Storage|Session Storage|Cookies|backup-real)(?:\/|$)/i;
const GENERATED_DIRECTORY = /(?:^|\/)(?:node_modules|\.next|\.nuxt|dist|out-suite|build|coverage|\.cache|artifacts|release|deliverables|\.venv|venv|vendor|renders?|render-cache|\.render|Videos)(?:\/|$)/i;
const SCAN_LIMITATIONS = [
  '本工具是有边界的静态检查器，不等同于 gitleaks 等专业工具；零命中不能证明不存在秘密。',
  '不输出匹配值、源码片段、敏感 URI 或秘密指纹；仅保存位置、类别和统计。',
  '真实学习库、浏览器资料、数据库和私人备份只盘点存在及 tracked 状态，不解析内容；压缩包、Office、PDF、媒体和二进制不解包、不 OCR、不解密。',
  '所有被忽略的文件只盘点路径类别，不读取正文；已跟踪/拟上传文本仍扫描，但私人数据目录始终不解析。超出大小上限的文本不扫描，跳过项有计数。',
  '历史覆盖全部本地 refs 与 HEAD 可达对象，另覆盖 index blob；不覆盖远端未抓取 refs、reflog-only、不可达/已清理对象、外部 Git LFS 内容或子模块内部历史。',
  '文件名根据 Git 枚举，嵌套仓库目录条目不递归；.git 元数据不作为工作区内容枚举。提交说明、作者身份、tree/tag 消息不作为文本扫描。',
  '通用密码、PII、私有地址属于启发式识别；凭据命中是候选，并未联网验证有效性。likely-synthetic-fixture 需要测试脚手架和可读/合成标记的组合证据，仍保留位置供复核；任意格式令牌、分段/混淆/编码秘密和自然语言姓名需要人工复核。Git 作者身份本身也可能包含姓名/邮箱。',
  '.gitignore 只影响未跟踪文件枚举，不会移除已跟踪、暂存区或历史中的敏感文件。',
  '供应商域名不在内置常见列表只生成 info 待核项，不能据此认定为作者私人代理或非官方服务；需核实供应商官方文档。',
];

function inside(base, candidate) {
  const relative = path.relative(base, candidate);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function safePath(value) {
  return String(value).replaceAll('\\', '/').replace(/[\u0000-\u001f\u007f]/g, '?')
    .replace(/(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/[^\s]+/gi, '[敏感URI位置已隐藏]')
    .replace(/(?:gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{50,255}|sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{20,255})/g, '[凭据文件名已隐藏]');
}

function trustedExecutable(name, root) {
  const suffixes = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const part of (process.env.PATH || '').split(path.delimiter)) {
    if (!part || !path.isAbsolute(part.replace(/^"|"$/g, ''))) continue;
    for (const suffix of suffixes) {
      const candidate = path.resolve(part.replace(/^"|"$/g, ''), name + suffix);
      try {
        const resolved = fs.realpathSync(candidate);
        if (inside(PROJECT, resolved) || inside(root, resolved)) continue;
        if (fs.statSync(resolved).isFile()) return resolved;
      } catch { /* 只使用项目外已安装的可执行文件，不运行下载目录内容。 */ }
    }
  }
  return null;
}

function gitEnvironment() {
  const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', GIT_NO_REPLACE_OBJECTS: '1', GIT_NO_LAZY_FETCH: '1', LC_ALL: 'C' };
  for (const key of Object.keys(env)) {
    if (/^GIT_(?:DIR|WORK_TREE|INDEX_FILE|COMMON_DIR|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|CONFIG_PARAMETERS|CONFIG_COUNT|CONFIG_KEY_\d+|CONFIG_VALUE_\d+)$/.test(key)) delete env[key];
  }
  return env;
}

function makeGit(root) {
  const executable = trustedExecutable('git', root);
  if (!executable) throw new Error('未找到工作区外可信的 Git 可执行文件');
  const prefix = ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-c', 'core.quotePath=false', '-C', root];
  const env = gitEnvironment();
  const warnings = [];
  function run(args, input) {
    const result = spawnSync(executable, [...prefix, ...args], { env, input, encoding: null, maxBuffer: 256 * 1024 * 1024, windowsHide: true, timeout: 120000 });
    if (result.stderr?.length) warnings.push({ command: args[0], lines: result.stderr.toString().trim().split('\n').length });
    if (result.status !== 0 || result.error) throw new Error(`Git 只读命令失败（${args[0]}，退出码 ${result.status ?? '启动失败'}）`);
    return result.stdout;
  }
  return { run, executable, prefix, env, warnings };
}

function nullItems(buffer) {
  return buffer.toString('utf8').split('\0').filter(Boolean);
}

function increment(object, key, amount = 1) {
  object[key] = (object[key] || 0) + amount;
}

function extension(file) {
  return path.posix.extname(file).slice(1).toLowerCase();
}

export function classifyPath(file) {
  const base = path.posix.basename(file);
  if (PRIVATE_DIRECTORY.test(file)) return 'private-runtime-data';
  if (/\.(?:db|sqlite3?|db3)(?:-(?:wal|shm))?$/i.test(file)) return 'database';
  if (/(?:^|\/)(?:\.env(?:\.[^/]*)?|\.npmrc|\.pypirc|credentials(?:\.[^/]*)?|secrets?(?:\.[^/]*)?|id_rsa|id_ed25519)$/i.test(file) || /\.(?:pem|key|p12|pfx|jks|keystore)$/i.test(file)) return 'credential-or-private-config';
  if (/(?:^|\/)node_modules\//.test(file)) return 'dependency';
  if (/(?:^|\/)\.cache\//.test(file)) return 'cache';
  if (/(?:^|\/)(?:release|deliverables|artifacts)\//.test(file)) return 'release-or-artifact';
  if (/\.(?:zip|7z|rar|gz|xz|bz2|tar)$/i.test(file)) return 'archive';
  if (/\.(?:pdf|docx?|pptx?|xlsx?)$/i.test(file)) return 'document-container';
  if (BINARY_EXTENSIONS.has(extension(file))) return 'binary-or-media';
  if (TEXT_EXTENSIONS.has(extension(file)) || /^\.(?:gitignore|gitattributes|editorconfig)$/.test(base)) return 'text-source-or-document';
  return 'other';
}

export function isExampleValue(value) {
  const v = value.trim();
  const markerless = v.replace(/^(?:sk-(?:(?:proj|svcacct)-)?|gh[pousr]_|github_pat_|glpat-|Bearer\s+)/i, '');
  const fixtureMarker = /(?:^|[-_])(?:example|sample|dummy|fake|mock|fixture|e2e|placeholder|not[-_]a[-_]real|for[-_]tests?|test[-_]only)(?:[-_]|$)/i.test(markerless);
  return !v || fixtureMarker || /^(?:null|undefined|none|false|true|n\/a|password|passwd|secret|token|api[-_]?key|bearer|user|pass|changeme|change[-_]me|replace[-_]me|redacted|removed|masked|not[-_]set)$/i.test(v)
    || /^(?:your|example|sample|dummy|fake|test|mock|placeholder|redacted|replace|change[-_]?me|not[-_]a[-_]real)(?:[-_ .]|$)/i.test(v)
    || /^(?:sk-(?:(?:proj|svcacct)-)?|gh[pousr]_|github_pat_|glpat-)(?:example|sample|dummy|fake|test|mock|placeholder|your)(?:[-_ .]|$)/i.test(v)
    || /(?:EXAMPLE|PLACEHOLDER|REDACTED)/.test(v)
    || /^(?:<[^>]+>|\$\{[^}]+\}|\*+|x{3,}|0{3,}|1{3,}|a{6,}|[•]+)$/i.test(v)
    || /^(?:abc123|123456|abcdef|0123456789){1,20}$/i.test(v)
    || v === 'AKIAIOSFODNN7EXAMPLE';
}

function entropy(value) {
  const counts = new Map();
  for (const char of value) counts.set(char, (counts.get(char) || 0) + 1);
  let result = 0;
  for (const count of counts.values()) { const p = count / value.length; result -= p * Math.log2(p); }
  return result;
}

function validIdentityNumber(value) {
  const weights = [7, 9, 10, 5, 8, 4, 2, 1, 6, 3, 7, 9, 10, 5, 8, 4, 2];
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += Number(value[i]) * weights[i];
  return '10X98765432'[sum % 11] === value[17].toUpperCase();
}

export function scanText(text, file = '') {
  const findings = [];
  const examples = [];
  let referencesSuppressed = 0;
  const seen = new Set();
  function record(category, severity, confidence, line, example = false) {
    const key = `${category}:${line}:${example}`;
    if (seen.has(key)) return;
    seen.add(key);
    (example ? examples : findings).push({ category, severity: example ? 'info' : severity, confidence: example ? 'explicit-placeholder' : confidence, line });
  }
  const strongRules = [
    ['credential.aws-access-key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
    ['credential.github-token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,255}|github_pat_[A-Za-z0-9_]{50,255})\b/g],
    ['credential.gitlab-token', /\bglpat-[A-Za-z0-9_-]{20,255}\b/g],
    ['credential.provider-key', /\bsk-(?:(?:proj|svcacct)-)?[A-Za-z0-9_-]{20,255}\b/g],
    ['credential.google-key', /\bAIza[A-Za-z0-9_-]{35}\b/g],
    ['credential.slack-token', /\bxox[baprs]-[A-Za-z0-9-]{20,255}\b/g],
    ['credential.stripe-live-key', /\b(?:sk|rk)_live_[A-Za-z0-9]{16,255}\b/g],
    ['credential.jwt', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g],
  ];
  const lines = text.split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const lineNumber = index + 1;
    for (const [category, regex] of strongRules) {
      regex.lastIndex = 0;
      for (const match of line.matchAll(regex)) record(category, 'high', 'strong-format', lineNumber, isExampleValue(match[0]));
    }
    const assignment = /["']?\b([A-Za-z_][A-Za-z0-9_-]{0,95})["']?\s*(?::|=)\s*(?:"((?:\\.|[^"\\\r\n])*)"|'((?:\\.|[^'\\\r\n])*)'|([^\s,;#}]{1,1024}))/g;
    for (const match of line.matchAll(assignment)) {
      const name = match[1];
      const normalizedName = name.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
      if (!/(?:apikey|accesstoken|authtoken|refreshtoken|clientsecret|secretkey|encryptedkey|password|passwd|pwd|secret|token)$/.test(normalizedName)) continue;
      const value = match[2] ?? match[3] ?? match[4] ?? '';
      const quoted = match[2] !== undefined || match[3] !== undefined;
      if (isExampleValue(value)) { record('credential.assignment', 'high', 'assignment-context', lineNumber, true); continue; }
      const codeFile = /\.(?:[cm]?js|[jt]sx?|py|cs|java|rs|go|vue|html|svelte)$/i.test(file);
      if ((!quoted && codeFile) || (!quoted && /[()\[\]`]|^\//.test(value))) { referencesSuppressed++; continue; }
      if (/^(?:process\.env\.|import\.meta\.env\.|os\.environ|Deno\.env|\$\{|\$env:|<|(?:options|settings|config|args|body|request|payload|env|data|state|this)\.)/.test(value) || (!quoted && /^[A-Za-z_$][\w.$]*(?:\??\.[\w.$]+)*$/.test(value) && !/(?:^|\/)\.(?:env|npmrc|pypirc)(?:\.|$)|\.(?:env|ini|conf|cfg|yaml|yml|properties)$/i.test(file))) { referencesSuppressed++; continue; }
      if (/^(?:string|boolean|number|function|object|input|hidden|text|application\/json)$/i.test(value)) { referencesSuppressed++; continue; }
      const password = /password|passwd|(?:^|_)pwd$/i.test(name);
      const encrypted = /encrypted|cipher|dpapi|protected/i.test(name);
      if ((password && value.length >= 4) || (value.length >= 16 && entropy(value) >= 3)) record(encrypted ? 'credential.encrypted-value' : 'credential.assignment', 'high', password ? 'literal-password-context' : 'literal-and-entropy', lineNumber);
    }
    for (const match of line.matchAll(/\b(?:https?|postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis|amqps?):\/\/([^\s/:@]+):([^\s/@]+)@([^\s/]+)/gi)) {
      const attackUrlFixture = /^(?:localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0)$/.test(match[1]) && /^\d{2,5}$/.test(match[2]) && /(?:evil|example|\.invalid|\.test)/i.test(match[3]);
      record('credential.uri-userinfo', 'high', 'credential-uri', lineNumber, isExampleValue(match[2]) || attackUrlFixture);
    }
    for (const match of line.matchAll(/\bBearer\s+([A-Za-z0-9_.-]{16,512})/gi)) record('credential.bearer', 'high', 'authorization-context', lineNumber, isExampleValue(match[1]));
    for (const match of line.matchAll(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi)) {
      if (/@(?:example\.(?:com|org|net)|example|invalid|localhost|test)(?:\b|$)|@[^\s]+\.(?:invalid|test|example)$/i.test(match[0])) record('personal-information.email', 'medium', 'email-format', lineNumber, true);
      else record('personal-information.email', 'medium', 'email-format-needs-review', lineNumber);
    }
    if (/(?<!\d)1[3-9]\d{9}(?!\d)/.test(line)) record('personal-information.phone', 'medium', 'phone-format-needs-review', lineNumber);
    for (const match of line.matchAll(/(?<!\d)[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[\dXx](?!\d)/g)) {
      if (validIdentityNumber(match[0])) record('personal-information.identity-number', 'high', 'format-and-checksum', lineNumber);
    }
    if (/(?:\b[A-Za-z]:[\\/]+(?:Users|Documents and Settings|Desktop)[\\/]|\/(?:Users|home)\/[^/\s"'<>]+)/i.test(line)) record('absolute-path.personal', 'medium', 'path-format', lineNumber);
    else if (/\b[A-Za-z]:[\\/]+[^\s"'<>|]+/.test(line)) record('absolute-path.system-or-project', 'info', 'path-format', lineNumber);
    for (const match of line.matchAll(/\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|127(?:\.\d{1,3}){3}|169\.254(?:\.\d{1,3}){2})\b/g)) {
      if (match[0].split('.').some(part => Number(part) > 255)) continue;
      const loopback = match[0].startsWith('127.');
      record(loopback ? 'network.loopback' : 'network.private-address', loopback ? 'info' : 'medium', 'private-ip-range', lineNumber);
    }
    if (/\b(?:fc|fd)[a-f0-9]{2}:(?:[a-f0-9]{0,4}:){1,6}[a-f0-9]{0,4}\b/i.test(line) || /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:internal|lan|local)\b/i.test(line)) record('network.private-address', 'medium', 'private-host-format', lineNumber);
    if (/(?:assistant|english-ai|model|provider)/i.test(file) && /(?:baseUrl|base_url|BASE_URL|apiEndpoint|API_ENDPOINT)\s*[:=]/.test(line)) {
      for (const match of line.matchAll(/https?:\/\/[^\s"'`<>),]+/g)) {
        try {
          const endpoint = new URL(match[0]);
          // Agnes 官方文档 overview 的快速开始明确列出该精确 API 域名，不能将陌生供应商推断为私服。
          const publicProvider = endpoint.hostname === 'apihub.agnes-ai.com' || /(?:^|\.)(?:openai\.com|deepseek\.com|anthropic\.com|siliconflow\.cn|googleapis\.com|aliyuncs\.com|openrouter\.ai|moonshot\.cn|moonshot\.ai|bigmodel\.cn|volces\.com|tencentcloudapi\.com|groq\.com|mistral\.ai|x\.ai|github\.com|example\.(?:com|org|net)|invalid|test)$/.test(endpoint.hostname);
          const local = /^(?:localhost|127\.|0\.0\.0\.0)/.test(endpoint.hostname);
          if (!publicProvider && !local) record('configuration.provider-preset-needs-verification', 'info', 'not-in-common-provider-list-not-proof-of-private-service', lineNumber);
        } catch { /* 无效 URL 只交由其他格式规则处理。 */ }
      }
    }
    if (/-----BEGIN (?:RSA |EC |DSA |OPENSSH |ENCRYPTED )?PRIVATE KEY-----/.test(line)) {
      const body = lines.slice(index + 1, index + 5).filter(item => /^[A-Za-z0-9+/=]{40,}$/.test(item));
      record(body.length >= 2 ? 'credential.private-key' : 'configuration.private-key-marker', body.length >= 2 ? 'critical' : 'info', body.length >= 2 ? 'pem-body-present' : 'marker-only-needs-review', lineNumber);
    }
    if (/^version https:\/\/git-lfs\.github\.com\/spec\/v1\s*$/.test(line)) record('coverage.external-lfs-content', 'medium', 'lfs-pointer-only', lineNumber);
  }
  const fixtureFile = /(?:^|\/)(?:tests?|e2e)(?:\/|$)|(?:-e2e|\.test|\.spec)\.[cm]?[jt]sx?$/.test(file);
  const fixtureScaffold = /fetchImpl|createServer|mockFetch|fakeFetch|safeStorage|encryptString|SYNTHETIC_SECRET|mkdtemp/.test(text);
  for (const finding of findings) {
    if (!finding.category.startsWith('credential.')) continue;
    finding.assessment = 'requires-review';
    const sourceLine = lines[finding.line - 1];
    const readableToken = /(?:sk-|Bearer\s+)(?:[a-z]{2,}-){2,}[a-z]{2,}|sk-(?:1234567890|0123456789|abcdefghijklmnopqrstuvwxyz|abcdefghij)|SYNTHETIC_SECRET/.test(sourceLine);
    const fixtureWords = /(?:^|[-_ ])(?:test|verification|dummy|mock|fixture|refresh|encrypted|cipher|fake)(?:[-_ ]|$)/i.test(sourceLine);
    if (fixtureFile && fixtureScaffold && (readableToken || fixtureWords)) finding.assessment = 'likely-synthetic-fixture';
  }
  return { findings, examples, referencesSuppressed };
}

export function decodeText(buffer, file = '') {
  const ext = extension(file);
  if (BINARY_EXTENSIONS.has(ext)) return { reason: 'binary-extension' };
  if (buffer.subarray(0, 15).toString('ascii') === 'SQLite format 3') return { reason: 'database-magic' };
  const known = TEXT_EXTENSIONS.has(ext) || /(?:^|\/)\.[\w-]+$/.test(file);
  const sample = buffer.subarray(0, 8192);
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: buffer.subarray(2).toString('utf16le'), encoding: 'utf16le' };
  if (buffer[0] === 0xfe && buffer[1] === 0xff) {
    if (buffer.length % 2) return { reason: 'invalid-utf16' };
    const swapped = Buffer.from(buffer.subarray(2));
    swapped.swap16();
    return { text: swapped.toString('utf16le'), encoding: 'utf16be' };
  }
  if (sample.includes(0)) return { reason: 'binary-null-byte' };
  let controls = 0;
  for (const byte of sample) if (byte < 9 || (byte > 13 && byte < 32)) controls++;
  if (sample.length && controls / sample.length > 0.01) return { reason: 'binary-control-byte' };
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { text, encoding: 'utf8', classification: known ? 'known-text-suffix' : 'text-bytes' };
  } catch { return { reason: 'unsupported-or-invalid-encoding' }; }
}

function pathFinding(file) {
  if (PRIVATE_DIRECTORY.test(file)) return { category: 'private-data.runtime-file', severity: 'high', confidence: 'path-presence-only' };
  if (/\.(?:db|sqlite3?|db3)(?:-(?:wal|shm))?$/i.test(file)) return { category: 'private-data.database', severity: 'high', confidence: 'path-presence-only' };
  if (/(?:^|\/)(?:id_rsa|id_ed25519)$/.test(file) || /\.(?:p12|pfx|jks|keystore)$/i.test(file)) return { category: 'private-data.key-container', severity: 'high', confidence: 'path-presence-only' };
  if (/(?:^|\/)(?:\.env(?:\.[^/]*)?|credentials(?:\.[^/]*)?|secrets?(?:\.[^/]*)?)$/i.test(file) && !/(?:example|sample|template|test)/i.test(path.posix.basename(file))) return { category: 'configuration.possible-private-file', severity: 'medium', confidence: 'path-presence-only' };
  if (/(?:^|\/)(?:\.npmrc|\.pypirc)$/.test(file)) return { category: 'configuration.package-manager', severity: 'info', confidence: 'path-presence-only' };
  if (/(?:^|\/)(?:release|deliverables|artifacts)\//.test(file) && /\.(?:zip|7z|rar|db|sqlite3?)$/i.test(file)) return { category: 'private-data.distribution-container', severity: 'medium', confidence: 'uninspected-container' };
  return null;
}

function guardOutput(root, requested) {
  const directory = path.join(root, REPORT_DIRECTORY);
  const target = requested ? path.resolve(root, requested) : path.join(directory, `audit-${new Date().toISOString().replace(/[-:.]/g, '')}.json`);
  if (!inside(directory, target) || path.extname(target).toLowerCase() !== '.json') throw new Error('报告只允许写入工作区 .cache/public-release-audit/ 内的 JSON 文件');
  let cursor = root;
  for (const part of path.relative(root, target).split(path.sep)) {
    cursor = path.join(cursor, part);
    try { if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error('报告路径不能经过符号链接'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return target;
}

function emptyCoverage() {
  return { selected: 0, scannedText: 0, scannedBytes: 0, encodings: {}, skipped: {}, skippedSamples: {} };
}

function skip(coverage, reason, file) {
  increment(coverage.skipped, reason);
  const samples = coverage.skippedSamples[reason] ||= [];
  if (samples.length < 8) samples.push(safePath(file));
}

async function scanBlobBatch(git, metadata, onBlob) {
  if (!metadata.length) return;
  await new Promise((resolve, reject) => {
    const child = spawn(git.executable, [...git.prefix, 'cat-file', '--batch'], { env: git.env, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let pending = Buffer.alloc(0);
    let current = null;
    let done = 0;
    let settled = false;
    const timer = setTimeout(() => { child.kill(); fail(new Error('Git blob 读取超过时间限制')); }, 120000);
    function fail(error) { if (!settled) { settled = true; clearTimeout(timer); child.kill(); reject(error); } }
    child.on('error', () => fail(new Error('无法启动 Git blob 只读读取')));
    child.stdin.on('error', () => fail(new Error('Git blob 输入失败')));
    child.stdout.on('data', chunk => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      try {
        while (true) {
          if (!current) {
            const newline = pending.indexOf(10);
            if (newline < 0) break;
            const header = pending.subarray(0, newline).toString('ascii').split(' ');
            pending = pending.subarray(newline + 1);
            const expected = metadata[done];
            if (!expected || header[0] !== expected.oid || header[1] !== 'blob' || Number(header[2]) !== expected.size) throw new Error('Git blob 响应与目录不一致');
            current = expected;
          }
          if (pending.length < current.size + 1) break;
          onBlob(current, pending.subarray(0, current.size));
          pending = pending.subarray(current.size + 1);
          current = null;
          done++;
        }
      } catch { fail(new Error('Git blob 处理失败，未输出内容')); }
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (!settled) {
        settled = true;
        if (code !== 0 || done !== metadata.length || pending.length || current) reject(new Error('Git blob 读取不完整'));
        else resolve();
      }
    });
    child.stdin.end(metadata.map(item => item.oid).join('\n') + '\n');
  });
}

export async function audit(options = {}) {
  const root = fs.realpathSync(path.resolve(options.root || PROJECT));
  if (!inside(PROJECT, root)) throw new Error('审计目标必须位于当前项目内');
  const output = guardOutput(root, options.output);
  const maxTextBytes = options.maxTextBytes ?? DEFAULT_MAX_BYTES;
  if (!Number.isSafeInteger(maxTextBytes) || maxTextBytes < 1024 || maxTextBytes > 64 * 1024 * 1024) throw new Error('文本大小上限须在 1024 至 67108864 字节之间');
  const git = makeGit(root);
  const gitTop = fs.realpathSync(git.run(['rev-parse', '--show-toplevel']).toString().trim());
  if (gitTop !== root) throw new Error('审计目标必须是 Git 工作树根目录');
  const beforeRefs = git.run(['for-each-ref', '--format=%(refname)\t%(objectname)\t%(objecttype)']).toString();
  const beforeIndex = git.run(['ls-files', '--stage', '-z']);
  const beforeHead = git.run(['rev-parse', 'HEAD']).toString().trim();
  const trackedStages = nullItems(beforeIndex).map(item => {
    const tab = item.indexOf('\t');
    const [mode, oid, stage] = item.slice(0, tab).split(' ');
    return { mode, oid, stage: Number(stage), path: item.slice(tab + 1) };
  });
  const tracked = new Set(trackedStages.map(item => item.path));
  const candidates = new Set(nullItems(git.run(['ls-files', '--others', '--exclude-standard', '-z'])));
  const ignored = new Set(nullItems(git.run(['ls-files', '--others', '--ignored', '--exclude-standard', '-z'])));
  const trackedIgnored = new Set(nullItems(git.run(['ls-files', '--cached', '--ignored', '--exclude-standard', '-z'])));
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    root: '.',
    tool: { name: 'public-release-audit', builtinStaticScanner: true, professionalScannerEquivalent: false, gitleaks: { available: false, executedScan: false } },
    policy: { maxTextBytes, networkUsed: false, historyReadOnly: true, sensitiveValuesIncluded: false, gitignoreRemovesTrackedOrHistory: false },
    inventory: { tracked: tracked.size, trackedMatchingIgnoreRules: trackedIgnored.size, trackedIgnoredPaths: [...trackedIgnored].map(safePath), uploadCandidatesUntracked: candidates.size, ignored: ignored.size, totalGitVisibleEntries: tracked.size + candidates.size + ignored.size, categories: {}, directoryEntries: 0 },
    history: { refs: [], commits: 0, reachableObjects: 0, reachableBlobs: 0, reachableBlobBytes: 0, pathAliases: 0, unmappedBlobs: 0, indexBlobs: 0, shallow: false, objectTypes: {} },
    coverage: { worktree: emptyCoverage(), objects: emptyCoverage() },
    findings: [],
    explicitExamples: { count: 0, byCategory: {}, locations: [] },
    suppression: { variableOrTypeReferences: 0 },
    integrity: {},
    limitations: SCAN_LIMITATIONS,
    errors: [],
  };
  const gitleaks = trustedExecutable('gitleaks', root);
  if (gitleaks) {
    const probe = spawnSync(gitleaks, ['version'], { cwd: path.dirname(gitleaks), encoding: 'utf8', windowsHide: true, timeout: 10000, maxBuffer: 16384 });
    report.tool.gitleaks.available = probe.status === 0;
    report.tool.gitleaks.version = probe.status === 0 ? ((probe.stdout || '').match(/\b\d+\.\d+\.\d+\b/)?.[0] || '版本未识别') : null;
  }
  const findingsSeen = new Set();
  function addFinding(finding) {
    const clean = { ...finding, path: safePath(finding.path || '[无路径对象]') };
    const key = [clean.scope, clean.path, clean.line, clean.category, clean.blob].join(':');
    if (!findingsSeen.has(key)) { findingsSeen.add(key); report.findings.push(clean); }
  }
  function applyScan(buffer, file, location, coverage) {
    const decoded = decodeText(buffer, file);
    if (decoded.reason) { skip(coverage, decoded.reason, file); return; }
    coverage.scannedText++;
    coverage.scannedBytes += buffer.length;
    increment(coverage.encodings, decoded.encoding);
    const result = scanText(decoded.text, file);
    for (const finding of result.findings) addFinding({ ...location, ...finding });
    report.suppression.variableOrTypeReferences += result.referencesSuppressed;
    for (const example of result.examples) {
      report.explicitExamples.count++;
      increment(report.explicitExamples.byCategory, example.category);
      if (report.explicitExamples.locations.length < 100) report.explicitExamples.locations.push({ ...location, ...example, path: safePath(file) });
    }
  }
  for (const [status, files] of [['tracked', tracked], ['upload-candidate', candidates], ['ignored', ignored]]) {
    for (const file of files) {
      const category = classifyPath(file);
      const counts = report.inventory.categories[category] ||= { tracked: 0, 'upload-candidate': 0, ignored: 0 };
      counts[status]++;
      if (file.endsWith('/')) report.inventory.directoryEntries++;
      const pathRisk = pathFinding(file);
      if (pathRisk) addFinding({ scope: 'worktree', path: file, line: null, status, tracked: status === 'tracked', ...pathRisk });
      const coverage = report.coverage.worktree;
      coverage.selected++;
      if (file === REPORT_DIRECTORY || file.startsWith(`${REPORT_DIRECTORY}/`)) { skip(coverage, 'audit-evidence', file); continue; }
      if (PRIVATE_DIRECTORY.test(file)) { skip(coverage, 'private-runtime-not-parsed', file); continue; }
      if (status === 'ignored') { skip(coverage, GENERATED_DIRECTORY.test(file) ? 'ignored-dependency-or-generated' : 'ignored-inventory-only', file); continue; }
      if (category === 'database') { skip(coverage, 'database-not-parsed', file); continue; }
      if (BINARY_EXTENSIONS.has(extension(file))) { skip(coverage, 'binary-extension', file); continue; }
      const absolute = path.resolve(root, file);
      if (!inside(root, absolute)) { skip(coverage, 'outside-workspace-path', file); continue; }
      try {
        const stat = fs.lstatSync(absolute);
        if (stat.isSymbolicLink()) { skip(coverage, 'symlink-not-followed', file); continue; }
        if (!stat.isFile()) { skip(coverage, 'non-regular-or-nested-repository', file); continue; }
        if (!inside(root, fs.realpathSync(absolute))) { skip(coverage, 'ancestor-symlink-outside-workspace', file); continue; }
        if (stat.size > maxTextBytes) { skip(coverage, 'text-size-limit', file); continue; }
        const buffer = fs.readFileSync(absolute);
        if (buffer.length > maxTextBytes) { skip(coverage, 'text-size-limit', file); continue; }
        applyScan(buffer, file, { scope: 'worktree', path: file, status, tracked: status === 'tracked' }, coverage);
      } catch (error) {
        const reason = error.code === 'ENOENT' ? 'missing-tracked-or-raced-file' : 'unreadable-file';
        skip(coverage, reason, file);
        report.errors.push({ scope: 'worktree', path: safePath(file), category: reason });
      }
    }
  }
  const refs = beforeRefs.trim().split('\n').filter(Boolean).map(line => {
    const [name, oid, type] = line.split('\t');
    return { name: safePath(name), object: oid.slice(0, 12), type };
  });
  report.history.refs = refs;
  report.history.shallow = git.run(['rev-parse', '--is-shallow-repository']).toString().trim() === 'true';
  const commitIds = git.run(['rev-list', '--all', 'HEAD']).toString().trim().split('\n').filter(Boolean);
  report.history.commits = commitIds.length;
  const aliases = new Map();
  function alias(oid, file, commit, inIndex = false, mode = '', treeReference = null) {
    const map = aliases.get(oid) || new Map();
    const record = map.get(file) || { path: file, commitExamples: [], commitOccurrences: 0, inIndex: false, mode, treeRefExamples: [] };
    if (commit) { record.commitOccurrences++; if (record.commitExamples.length < 3) record.commitExamples.push(commit.slice(0, 12)); }
    if (treeReference && record.treeRefExamples.length < 3) record.treeRefExamples.push(treeReference);
    record.inIndex ||= inIndex;
    map.set(file, record);
    aliases.set(oid, map);
  }
  for (const commit of commitIds) {
    for (const entry of nullItems(git.run(['ls-tree', '-r', '-z', '--full-tree', commit]))) {
      const tab = entry.indexOf('\t');
      const [mode, type, oid] = entry.slice(0, tab).split(' ');
      if (type === 'blob') alias(oid, entry.slice(tab + 1), commit, false, mode);
      else if (type === 'commit') addFinding({ scope: 'history', path: entry.slice(tab + 1), line: null, commitExamples: [commit.slice(0, 12)], category: 'coverage.submodule-history', severity: 'medium', confidence: 'gitlink-only' });
    }
  }
  for (const refLine of beforeRefs.trim().split('\n').filter(Boolean)) {
    const [refName, refOid, refType] = refLine.split('\t');
    const peeledType = refType === 'tag' ? git.run(['cat-file', '-t', `${refOid}^{}`]).toString().trim() : refType;
    if (peeledType !== 'tree') continue;
    for (const entry of nullItems(git.run(['ls-tree', '-r', '-z', '--full-tree', refOid]))) {
      const tab = entry.indexOf('\t');
      const [mode, type, oid] = entry.slice(0, tab).split(' ');
      if (type === 'blob') alias(oid, entry.slice(tab + 1), null, false, mode, { name: safePath(refName), object: refOid.slice(0, 12) });
    }
  }
  for (const entry of trackedStages) if (entry.mode !== '160000' && !/^0+$/.test(entry.oid)) alias(entry.oid, entry.path, null, true, entry.mode);
  const allOids = new Set(git.run(['rev-list', '--objects', '--all', '--no-object-names', 'HEAD']).toString().trim().split('\n').filter(Boolean));
  report.history.reachableObjects = allOids.size;
  const reachableOids = new Set(allOids);
  for (const oid of aliases.keys()) allOids.add(oid);
  const metadata = git.run(['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'], [...allOids].join('\n') + '\n').toString().trim().split('\n').filter(Boolean).map(line => {
    const [oid, type, size] = line.split(' ');
    if (!['blob', 'tree', 'commit', 'tag'].includes(type) || !Number.isSafeInteger(Number(size))) throw new Error('Git 存在缺失或无法读取的对象');
    return { oid, type, size: Number(size) };
  });
  report.history.indexBlobs = new Set(trackedStages.filter(item => item.mode !== '160000' && !/^0+$/.test(item.oid)).map(item => item.oid)).size;
  const selectedBlobs = [];
  for (const object of metadata) {
    if (reachableOids.has(object.oid)) increment(report.history.objectTypes, object.type);
    if (object.type !== 'blob') continue;
    if (reachableOids.has(object.oid)) { report.history.reachableBlobs++; report.history.reachableBlobBytes += object.size; }
    const locations = [...(aliases.get(object.oid)?.values() || [])];
    report.history.pathAliases += locations.length;
    if (!locations.length) report.history.unmappedBlobs++;
    for (const location of locations) {
      const risk = pathFinding(location.path);
      if (risk) addFinding({ scope: location.commitExamples.length || location.treeRefExamples?.length ? 'history' : 'index', path: location.path, line: null, blob: object.oid.slice(0, 12), commitExamples: location.commitExamples, treeRefExamples: location.treeRefExamples, commitOccurrences: location.commitOccurrences, inIndex: location.inIndex, ...risk });
    }
    const coverage = report.coverage.objects;
    coverage.selected++;
    const representative = locations.find(item => !PRIVATE_DIRECTORY.test(item.path) && !BINARY_EXTENSIONS.has(extension(item.path)) && !/\.(?:db|sqlite3?)(?:-(?:wal|shm))?$/i.test(item.path));
    const file = representative?.path || locations[0]?.path || '[无路径对象]';
    if (locations.length && locations.every(item => PRIVATE_DIRECTORY.test(item.path))) { skip(coverage, 'private-runtime-not-parsed', file); continue; }
    if (locations.length && !representative) { skip(coverage, 'binary-or-database-extension', file); continue; }
    if (object.size > maxTextBytes) { skip(coverage, 'text-size-limit', file); continue; }
    selectedBlobs.push({ ...object, locations, file });
  }
  await scanBlobBatch(git, selectedBlobs, (object, buffer) => {
    const decoded = decodeText(buffer, object.file);
    const coverage = report.coverage.objects;
    if (decoded.reason) { skip(coverage, decoded.reason, object.file); return; }
    coverage.scannedText++;
    coverage.scannedBytes += buffer.length;
    increment(coverage.encodings, decoded.encoding);
    const result = scanText(decoded.text, object.file);
    report.suppression.variableOrTypeReferences += result.referencesSuppressed;
    for (const finding of result.findings) {
      for (const location of object.locations.length ? object.locations : [{ path: '[无路径对象]', commitExamples: [], commitOccurrences: 0, inIndex: false }]) {
        if (PRIVATE_DIRECTORY.test(location.path)) continue;
        addFinding({ scope: location.commitExamples.length || location.treeRefExamples?.length ? 'history' : location.inIndex ? 'index' : 'history-unmapped', path: location.path, blob: object.oid.slice(0, 12), commitExamples: location.commitExamples, treeRefExamples: location.treeRefExamples, commitOccurrences: location.commitOccurrences, inIndex: location.inIndex, ...finding });
      }
    }
    for (const example of result.examples) {
      report.explicitExamples.count++;
      increment(report.explicitExamples.byCategory, example.category);
      if (report.explicitExamples.locations.length < 100) report.explicitExamples.locations.push({ scope: 'object', path: safePath(object.file), blob: object.oid.slice(0, 12), ...example });
    }
  });
  report.integrity = {
    refsUnchanged: beforeRefs === git.run(['for-each-ref', '--format=%(refname)\t%(objectname)\t%(objecttype)']).toString(),
    indexEntriesUnchanged: beforeIndex.equals(git.run(['ls-files', '--stage', '-z'])),
    headUnchanged: beforeHead === git.run(['rev-parse', 'HEAD']).toString().trim(),
  };
  report.summary = { findings: report.findings.length, bySeverity: {}, byCategory: {}, byScope: {}, credentialFindings: 0, credentialFindingsInHistoryOrIndex: 0, likelyFixtureCredentialFindings: 0, unreviewedCredentialFindings: 0, credentialValidityVerified: false, piiOrPathFindings: 0, errors: report.errors.length, status: 'review-required' };
  for (const finding of report.findings) {
    increment(report.summary.bySeverity, finding.severity);
    increment(report.summary.byCategory, finding.category);
    increment(report.summary.byScope, finding.scope);
    if (finding.category.startsWith('credential.')) {
      report.summary.credentialFindings++;
      increment(report.summary, finding.assessment === 'likely-synthetic-fixture' ? 'likelyFixtureCredentialFindings' : 'unreviewedCredentialFindings');
      if (finding.scope !== 'worktree') report.summary.credentialFindingsInHistoryOrIndex++;
    }
    if (/^(?:personal-information|absolute-path)\./.test(finding.category)) report.summary.piiOrPathFindings++;
  }
  report.coverage.gitWarnings = { commandCount: git.warnings.length, lineCount: git.warnings.reduce((sum, warning) => sum + warning.lines, 0), details: git.warnings, limitation: 'Git 枚举的警告仅计数，不输出原始内容；无法访问的忽略目录可能未枚举，不可据此声称逐文件完整盘点。' };
  const incomplete = report.errors.length || Object.values(report.integrity).some(value => !value) || report.history.shallow;
  report.summary.status = incomplete ? 'incomplete' : report.findings.length ? 'review-required' : 'no-matches-within-limits';
  for (const coverage of [report.coverage.worktree, report.coverage.objects]) coverage.accountedFor = coverage.scannedText + Object.values(coverage.skipped).reduce((sum, count) => sum + count, 0) === coverage.selected;
  guardOutput(root, output);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  guardOutput(root, output);
  fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return { report, output: path.relative(root, output).replaceAll('\\', '/') };
}

function help() {
  return [
    '本地公开发布脱敏审计（不联网、不修改 Git 历史、不显示秘密）',
    '用法：node scripts/public-release-audit.mjs [--output=<path>] [--max-text-bytes=<bytes>]',
    '      [--root=<工作区内的 Git 根目录>] [--help]',
    '默认审计脚本所在项目；报告仅可写入目标根目录的 .cache/public-release-audit/，已存在文件拒绝覆盖。',
    '退出码：0=范围内无命中；1=需要人工复核；2=未完成或参数/读取错误。',
    '输出仅含统计和报告位置。gitleaks 仅探测本地可用性，不下载、不自动执行专业扫描。',
    ...SCAN_LIMITATIONS,
  ].join('\n');
}

export async function main(args = process.argv.slice(2)) {
  if (args.includes('--help') || args.includes('-h')) { console.log(help()); return 0; }
  const options = {};
  for (const argument of args) {
    const equal = argument.indexOf('=');
    const key = argument.slice(0, equal);
    const value = argument.slice(equal + 1);
    if (equal < 0 || !value || !['--output', '--max-text-bytes', '--root'].includes(key)) throw new Error('参数无效，请使用 --help 查看支持的参数');
    if (key === '--output') options.output = value;
    if (key === '--root') options.root = value;
    if (key === '--max-text-bytes') options.maxTextBytes = Number(value);
  }
  const { report, output } = await audit(options);
  console.log(JSON.stringify({ report: safePath(output), status: report.summary.status, inventory: { tracked: report.inventory.tracked, uploadCandidatesUntracked: report.inventory.uploadCandidatesUntracked, ignored: report.inventory.ignored }, history: { refs: report.history.refs.length, commits: report.history.commits, blobs: report.history.reachableBlobs }, summary: report.summary, integrity: report.integrity }));
  return report.summary.status === 'incomplete' ? 2 : report.findings.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    const known = /^(?:未找到工作区外可信|报告只允许|报告路径不能|审计目标必须|文本大小上限须|参数无效|Git |无法启动 Git)/.test(error.message || '');
    console.error(JSON.stringify({ status: 'failed', category: error.code === 'EEXIST' ? 'report-already-exists' : 'audit-error', message: known ? error.message : '审计未完成；未输出原始错误或敏感内容' }));
    process.exitCode = 2;
  });
}
