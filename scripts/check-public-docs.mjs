import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, 'README.md');
const source = fs.readFileSync(file, 'utf8');
const errors = [];

function inspectMarkdown(text, label) {
  const headings = new Set();
  const repeated = new Map();
  const prose = [];
  let fence;
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (marker) {
      if (!fence) fence = { character: marker[1][0], length: marker[1].length, line: index + 1 };
      else if (marker[1][0] === fence.character && marker[1].length >= fence.length && !marker[2].trim()) fence = undefined;
      continue;
    }
    if (fence) continue;
    prose.push(line);
    const title = line.match(/^#{1,6}\s+(.+?)\s*#*$/)?.[1];
    if (!title) continue;
    const base = title.toLowerCase().replace(/<[^>]*>/g, '').replace(/[^\p{L}\p{N}\p{M}_\-\s]/gu, '').replace(/\s/g, '-');
    const count = repeated.get(base) ?? 0;
    repeated.set(base, count + 1);
    headings.add(count ? `${base}-${count}` : base);
  }
  if (fence) errors.push(`${label}:${fence.line} 的代码块未闭合`);
  return { headings, prose: prose.join('\n') };
}

const markdown = inspectMarkdown(source, 'README.md');
if (!source.includes('[中文](#中文) | [English](#english)')) errors.push('缺少指定的中英文跳转');
if (!markdown.headings.has('中文') || !markdown.headings.has('english')) errors.push('中英文跳转缺少目标标题');
const localLinks = new Set();
let linkCount = 0;
let imageCount = 0;
for (const match of markdown.prose.matchAll(/(!?)\[[^\]]*\]\((?:<([^>]+)>|([^\s)]+))(?:\s+"[^"]*")?\)/g)) {
  linkCount++;
  if (match[1]) imageCount++;
  const target = match[2] ?? match[3];
  if (/^https?:\/\//i.test(target)) {
    try { new URL(target); } catch { errors.push(`无效的网络链接：${target}`); }
    continue;
  }
  if (/^(?:[a-z]+:|\/)/i.test(target)) {
    errors.push('README 包含本机绝对路径或不支持的链接协议');
    continue;
  }
  const hash = target.indexOf('#');
  const pathname = hash < 0 ? target : target.slice(0, hash);
  const fragment = hash < 0 ? '' : decodeURIComponent(target.slice(hash + 1));
  if (!pathname) {
    if (fragment && !markdown.headings.has(fragment)) errors.push(`不存在的 README 锚点：${fragment}`);
    continue;
  }
  const resolved = path.resolve(root, decodeURIComponent(pathname));
  const relative = path.relative(root, resolved);
  if (relative.startsWith(`..${path.sep}`) || relative === '..' || path.isAbsolute(relative)) {
    errors.push('README 本地链接超出工作区');
    continue;
  }
  if (!fs.existsSync(resolved)) {
    errors.push(`本地链接不存在：${pathname}`);
    continue;
  }
  localLinks.add(relative.replaceAll('\\', '/'));
  if (fragment && /\.md$/i.test(resolved)) {
    const referenced = inspectMarkdown(fs.readFileSync(resolved, 'utf8'), pathname);
    if (!referenced.headings.has(fragment)) errors.push(`文档锚点不存在：${pathname}#${fragment}`);
  }
}

// 即使文件已被跟踪，也检查新的公开快照是否会排除它。
if (localLinks.size) {
  const ignored = spawnSync('git', ['check-ignore', '--no-index', '--stdin', '-z'], {
    cwd: root, input: [...localLinks].join('\0') + '\0', encoding: 'utf8', windowsHide: true,
  });
  if (ignored.error || ![0, 1].includes(ignored.status)) errors.push('无法核实 README 链接的忽略规则');
  else for (const ignoredPath of ignored.stdout.split('\0').filter(Boolean)) errors.push(`README 链接被公开忽略规则排除：${ignoredPath}`);
}
const scripts = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).scripts ?? {};
const commands = new Set([...source.matchAll(/\bnpm\s+run\s+([\w:-]+)/g)].map(match => match[1]));
if (/\bnpm\s+start\b/.test(source)) commands.add('start');
if (/\bnpm\s+test\b/.test(source)) commands.add('test');
for (const command of commands) if (!Object.hasOwn(scripts, command)) errors.push(`package.json 未定义 npm 脚本：${command}`);

const result = {
  createdAt: new Date().toISOString(), ok: errors.length === 0,
  scope: 'README 本地链接、锚点、代码围栏、忽略规则与根 npm 脚本；外链仅校验 URL 语法，未请求网络',
  links: linkCount, images: imageCount, localTargets: localLinks.size,
  checkedScripts: [...commands].sort(), errors,
};
const destination = path.join(root, '.cache', 'public-release-audit', 'docs-check.json');
fs.mkdirSync(path.dirname(destination), { recursive: true });
fs.writeFileSync(destination, JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
if (!result.ok) process.exitCode = 1;
