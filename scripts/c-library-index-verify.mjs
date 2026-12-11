// 学习资料库索引校验（分学科）：逐条检查学科、页码、文件名、摘录，检查重复项与全页覆盖。
// 用法：node scripts/c-library-index-verify.mjs [--catalog=路径 --index=路径]
// 退出码 0 = 通过；1 = 存在问题。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { inside } from './lib.mjs';
import { TOPICS, TYPES, PAGE_STATUS, ALIASES, SUBJECTS, pageBody, buildIndex } from './c-library-index-build.mjs';

// 去除全部空白后比对，兼容摘录“合并 PDF 换行空格”的口径。
const squash = (text) => String(text).replace(/\s+/g, '');

function verifyLibrary(catalog, index, { rebuild = true } = {}) {
  const problems = [];
  const warn = [];
  const docs = new Map((catalog.documents ?? []).map((doc) => [doc.name, doc]));
  const pages = index.pages ?? {};
  const subject = catalog.subject ?? index.subject ?? 'C 语言';
  const config = SUBJECTS[subject];
  if (!config) problems.push(`未知学科：${subject}`);
  // 别名以 index.aliases 为准；缺失时回退到构建脚本内置的真实库别名。
  const aliasMap = (index.aliases && typeof index.aliases === 'object' && !Array.isArray(index.aliases))
    ? index.aliases : config.aliases;
  const table = config.table;

  // 1. 基本结构
  if (index.version !== 2) problems.push(`index.version 应为 2，实际 ${index.version}`);
  if (index.subject !== subject) problems.push(`index.subject 应为 ${subject}，实际 ${index.subject}`);
  if (!Array.isArray(index.entries)) problems.push('index.entries 不是数组');
  if (!Array.isArray(index.topics)) problems.push('index.topics 不是数组');
  if (!pages || typeof pages !== 'object') problems.push('index.pages 缺失');

  // 2. 别名一致性：内容哈希、页数、状态继承
  for (const [alias, canonical] of Object.entries(aliasMap)) {
    const aliasDoc = docs.get(alias);
    const canonicalDoc = docs.get(canonical);
    if (!aliasDoc || !canonicalDoc) { problems.push(`别名 ${alias}/${canonical} 不在目录中`); continue; }
    if (aliasDoc.object !== canonicalDoc.object) problems.push(`别名 ${alias} 与 ${canonical} 内容哈希不一致`);
    if (aliasDoc.pages.length !== canonicalDoc.pages.length) problems.push(`别名 ${alias} 页数不一致`);
    const aliasPages = pages[alias];
    const basePages = pages[canonical];
    if (!aliasPages || !basePages) problems.push(`别名 ${alias} 缺少页状态记录`);
    else {
      if (aliasPages.aliasOf !== canonical) problems.push(`别名 ${alias} 的 aliasOf 应为 ${canonical}`);
      if (JSON.stringify(aliasPages.status) !== JSON.stringify(basePages.status)) problems.push(`别名 ${alias} 页状态未继承 ${canonical}`);
    }
  }

  // 3. 全页覆盖：每份文档每页都有状态，且状态与条目一致
  let pagesCataloged = 0;
  let pagesNoBody = 0;
  let pagesReview = 0;
  const catalogedPages = new Set(); // 'file#page'
  for (const doc of catalog.documents ?? []) {
    const record = pages[doc.name];
    if (!record) { problems.push(`${doc.name} 缺少页状态记录`); continue; }
    if (record.pages !== doc.pages.length) problems.push(`${doc.name} 页状态页数 ${record.pages} 与目录 ${doc.pages.length} 不一致`);
    if (!Array.isArray(record.status) || record.status.length !== doc.pages.length) {
      problems.push(`${doc.name} 页状态数组长度不等于页数`);
      continue;
    }
    record.status.forEach((status, index) => {
      if (!PAGE_STATUS.includes(status)) problems.push(`${doc.name} 第 ${index + 1} 页状态非法：${status}`);
      else if (status === '已编目') {
        pagesCataloged += 1;
        catalogedPages.add(`${doc.name}#${index + 1}`);
      } else if (status === '无实质正文') pagesNoBody += 1;
      else pagesReview += 1;
    });
    // 无实质正文/需人工查看的页面必须真的没有可编目正文；
    // TABLE 里显式标 review 的页面（封面、标题图页）允许带少量非复习文字。
    record.status.forEach((status, index) => {
      if (status === '已编目') return;
      const body = pageBody(doc.pages[index] ?? '');
      if (body.length >= 20 && table[doc.name]?.[index + 1] !== 'review') {
        problems.push(`${doc.name} 第 ${index + 1} 页标记 ${status} 但正文有 ${body.length} 字`);
      }
    });
  }
  const aliasNames = new Set(Object.keys(aliasMap));
  if (pages && typeof pages === 'object') {
    const expectedKeys = catalog.documents.map((doc) => doc.name).sort().join(',');
    const actualKeys = Object.keys(pages).sort().join(',');
    if (expectedKeys !== actualKeys) problems.push('index.pages 覆盖的文档与目录不一致');
  }

  // 4. 逐条检查
  const seenIds = new Set();
  const seenEntries = new Map();
  const usedTopics = new Set();
  const usedFiles = new Set();
  for (const entry of index.entries ?? []) {
    const where = `条目 ${entry.id ?? '(无 id)'}`;
    if (!entry.id || seenIds.has(entry.id)) problems.push(`${where} id 缺失或重复`);
    seenIds.add(entry.id);
    if (entry.subject !== subject) problems.push(`${where} 学科应为 ${subject}，实际 ${entry.subject}`);
    if (!docs.has(entry.file)) { problems.push(`${where} 文件名不在目录中：${entry.file}`); continue; }
    if (aliasNames.has(entry.file)) problems.push(`${where} 引用了别名文件 ${entry.file}（内容只编目一次）`);
    usedFiles.add(entry.file);
    const doc = docs.get(entry.file);
    if (!Number.isInteger(entry.page) || entry.page < 1 || entry.page > doc.pages.length) {
      problems.push(`${where} 页码越界：${entry.file} 第 ${entry.page} 页（共 ${doc.pages.length} 页）`);
      continue;
    }
    if (!TYPES.includes(entry.type)) problems.push(`${where} 类型非法：${entry.type}`);
    if (!TOPICS[entry.topic] && !config.topics[entry.topic]) problems.push(`${where} 主题未登记：${entry.topic}`);
    else {
      usedTopics.add(entry.topic);
      if (entry.topic.length < 3 || ['c 语言', '知识点', '资料', '内容'].includes(squash(entry.topic).toLowerCase())) {
        problems.push(`${where} 主题过于宽泛：${entry.topic}`);
      }
    }
    if (entry.note !== undefined && (typeof entry.note !== 'string' || !entry.note.trim())) {
      problems.push(`${where} note 必须是非空字符串（用于标记疑似资料错误）`);
    }
    if (!catalogedPages.has(`${entry.file}#${entry.page}`)) {
      problems.push(`${where} 指向的页面未标记为已编目：${entry.file} 第 ${entry.page} 页`);
    }
    const quote = String(entry.quote ?? '');
    if (squash(quote).length < 10) problems.push(`${where} 摘录过短`);
    else {
      const body = squash(pageBody(doc.pages[entry.page - 1] ?? ''));
      const probe = squash(quote).replace(/……$/, '');
      if (!body.includes(probe)) problems.push(`${where} 摘录在原文中找不到：${entry.file} 第 ${entry.page} 页`);
    }
    const dedupeKey = `${entry.file}#${entry.page}#${squash(entry.quote)}`;
    if (seenEntries.has(dedupeKey)) problems.push(`${where} 与 ${seenEntries.get(dedupeKey)} 重复（同文件同页同摘录）`);
    seenEntries.set(dedupeKey, where);
  }
  if (pagesCataloged === 0 && (index.entries ?? []).length) problems.push('存在条目但没有任何页面标记为已编目');

  // 5. 主题/板块统计与 stats 一致性
  const topicIds = new Set((index.topics ?? []).map((topic) => topic.id));
  if (topicIds.size !== (index.topics ?? []).length) problems.push('index.topics 存在重复 id');
  for (const topic of index.topics ?? []) {
    if (!config.topics[topic.id]) problems.push(`index.topics 引用未登记主题：${topic.id}`);
    if (topic.count !== (index.entries ?? []).filter((entry) => entry.topic === topic.id).length) {
      problems.push(`主题 ${topic.id} 的 count 与条目数不一致`);
    }
  }
  for (const topicId of usedTopics) {
    if (!topicIds.has(topicId)) problems.push(`主题 ${topicId} 有条目但未收录进 index.topics`);
  }
  for (const topicId of Object.keys(config.topics)) {
    if (!usedTopics.has(topicId) && topicIds.has(topicId)) warn.push(`主题 ${topicId} 已登记但当前没有条目`);
  }
  if (index.groups && Array.isArray(index.groups)) {
    const groupNames = new Set(index.groups.map((group) => group.name));
    for (const topic of index.topics ?? []) {
      if (topic.group && !groupNames.has(topic.group)) problems.push(`主题 ${topic.id} 的板块 ${topic.group} 不在 index.groups 中`);
    }
  }
  if (index.stats) {
    if (index.stats.entries !== (index.entries ?? []).length) problems.push('stats.entries 与条目数不一致');
    if (index.stats.documents !== (catalog.documents ?? []).length) problems.push('stats.documents 与目录文档数不一致');
    if (index.stats.subject !== subject) problems.push(`stats.subject 应为 ${subject}`);
    const totalPages = (catalog.documents ?? []).reduce((sum, doc) => sum + doc.pages.length, 0);
    if (index.stats.pages !== totalPages) problems.push('stats.pages 与目录总页数不一致');
    const coverage = index.stats.coverage ?? {};
    if (coverage['已编目'] !== pagesCataloged) problems.push('stats.coverage.已编目 与页状态不一致');
    if (coverage['无实质正文'] !== pagesNoBody) problems.push('stats.coverage.无实质正文 与页状态不一致');
    if (coverage['需人工查看'] !== pagesReview) problems.push('stats.coverage.需人工查看 与页状态不一致');
    const statusSum = pagesCataloged + pagesNoBody + pagesReview;
    if (statusSum !== totalPages) problems.push(`页状态总数 ${statusSum} 不等于总页数 ${totalPages}`);
  }

  // 6. 资料指纹：阅读器据此检测同名替换/增删，必须与目录完全一致
  if (!index.documents || typeof index.documents !== 'object' || Array.isArray(index.documents)) {
    problems.push('index.documents 缺失（阅读器据此检测资料变更）');
  } else {
    const expectedDocs = new Map((catalog.documents ?? []).map((doc) => [doc.name, doc]));
    const actualKeys = Object.keys(index.documents).sort();
    const expectedKeys = [...expectedDocs.keys()].sort();
    if (JSON.stringify(actualKeys) !== JSON.stringify(expectedKeys)) {
      problems.push('index.documents 覆盖的文档与目录不一致');
    } else {
      for (const [name, doc] of expectedDocs) {
        const meta = index.documents[name] ?? {};
        if (meta.object !== doc.object) problems.push(`index.documents[${name}] object 与目录不一致`);
        if (meta.pages !== doc.pages.length) problems.push(`index.documents[${name}] 页数与目录不一致`);
      }
    }
  }
  if (index.catalogHash !== undefined) {
    const digest = createHash('sha256').update(JSON.stringify(catalog)).digest('hex');
    if (index.catalogHash !== digest) problems.push('index.catalogHash 与当前 catalog.json 不一致');
  }

  // 7. 与重建结果比对（防止 index.json 与 TABLE 脱节；合成样例无 TABLE 覆盖，可关闭）
  if (rebuild) {
    const { index: rebuilt, problems: buildProblems } = buildIndex(catalog, { now: index.generatedAt ?? undefined });
    if (buildProblems.length) problems.push(...buildProblems.map((item) => `重建校验：${item}`));
    else if (JSON.stringify(rebuilt) !== JSON.stringify(index)) {
      problems.push('index.json 与按 TABLE 重建的结果不一致，请重新运行构建脚本');
    }
  }

  return { ok: problems.length === 0, problems, warnings: warn, stats: index.stats ?? null, entryFiles: [...usedFiles].sort() };
}

export { verifyLibrary, squash };

function main() {
  const args = Object.fromEntries(process.argv.slice(2)
    .filter((item) => item.startsWith('--'))
    .map((item) => {
      const eq = item.indexOf('=');
      return eq < 0 ? [item.slice(2), true] : [item.slice(2, eq), item.slice(eq + 1)];
    }));
  const catalogPath = args.catalog ? inside(args.catalog) : inside('.study-tools-data', 'c-library', 'catalog.json');
  const indexPath = args.index ? inside(args.index) : inside('.study-tools-data', 'c-library', 'index.json');
  const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const result = verifyLibrary(catalog, index);
  console.log(JSON.stringify(result, null, 2));
  if (!result.ok) process.exit(1);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
