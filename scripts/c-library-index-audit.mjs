// 语义启发式审计：对索引每条，检查摘录是否包含主题标签中的实词关键词。
// 关键词缺席 => 进入人工复核清单（结构性校验放行、需人工对照原页的条目）。
// 只读。用法：node scripts/c-library-index-audit.mjs [--catalog=路径 --index=路径]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inside } from './lib.mjs';
import { SUBJECTS, pageBody } from './c-library-index-build.mjs';

const squash = (text) => String(text).replace(/\s+/g, '');

// 停用词：概括性词组里的虚词，不作为关键词。
const STOP = new Set(['与', '和', '或', '的', '及', '等', '（', '）', '(', ')', '、']);

function keywords(label) {
  return label
    .replace(/（[^）]*）/g, ' ')
    .split(/[\s、/／·，,]+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && !STOP.has(word));
}

export function auditLibrary(catalog, index) {
  const subject = catalog.subject ?? index.subject ?? 'C 语言';
  const topics = (SUBJECTS[subject] ?? SUBJECTS['C 语言']).topics;
  const docs = new Map((catalog.documents ?? []).map((doc) => [doc.name, doc]));
  const suspects = [];
  const pageTopics = new Map();
  for (const entry of index.entries ?? []) {
    const pageKey = `${entry.file}#${entry.page}`;
    if (!pageTopics.has(pageKey)) pageTopics.set(pageKey, new Set());
    pageTopics.get(pageKey).add(entry.topic);
  }
  for (const entry of index.entries ?? []) {
    const label = topics[entry.topic]?.label ?? entry.topic;
    const words = keywords(label);
    if (!words.length) continue;
    const quote = squash(entry.quote);
    const doc = docs.get(entry.file);
    const body = squash(pageBody(doc?.pages[entry.page - 1] ?? ''));
    const missed = words.filter((word) => !quote.includes(word));
    if (missed.length) {
      suspects.push({
        id: entry.id, file: entry.file, page: entry.page, topic: entry.topic, label,
        missed,
        headCut: quote.length <= 96 && body.startsWith(quote.replace(/……$/, '').slice(0, 12)),
        multiTopic: pageTopics.get(`${entry.file}#${entry.page}`).size > 1,
        quote: String(entry.quote).slice(0, 60),
      });
    }
  }
  return {
    subject,
    total: (index.entries ?? []).length,
    suspects: suspects.length,
    list: suspects,
  };
}

function main() {
  const args = Object.fromEntries(process.argv.slice(2)
    .filter((item) => item.startsWith('--'))
    .map((item) => {
      const eq = item.indexOf('=');
      return eq < 0 ? [item.slice(2), true] : [item.slice(2, eq), item.slice(eq + 1)];
    }));
  const indexPath = args.index ? inside(args.index) : inside('.study-tools-data', 'c-library', 'index.json');
  const catalogPath = args.catalog ? inside(args.catalog) : inside('.study-tools-data', 'c-library', 'catalog.json');
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const result = auditLibrary(catalog, index);
  fs.writeFileSync(inside('artifacts', 'study-library-inventory', `index-audit-${result.subject === 'C 语言' ? 'c' : 'ds'}.json`),
    JSON.stringify(result, null, 2), 'utf8');
  console.log(JSON.stringify({ subject: result.subject, total: result.total, suspects: result.suspects }, null, 2));
  for (const item of result.list) {
    console.log(`${item.id} ${item.file} p${item.page} [${item.label}] 缺:${item.missed.join(',')}${item.headCut ? ' 页首截取' : ''}${item.multiTopic ? ' 同页多主题' : ''}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
