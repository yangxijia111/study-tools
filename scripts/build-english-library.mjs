import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputPath = '2026_10-24_FlashEnglish/content/reading-library.js';
// 公开版仅分发本次新写的虚构示例，来源说明不伪造外部链接。
export const definitions = [
  { id: 'sample-shared-desk', filename: '20261211000000001_共享桌面示例.flashenglish.json', level: 'A1-A2', topic: '示例·小组复习', summary: '自写虚构课堂示例，含5张词卡与中文译文；难度为教学估计。' },
  { id: 'sample-window-pot', filename: '20261211000000002_窗边花盆示例.flashenglish.json', level: 'A1-A2', topic: '示例·观察记录', summary: '自写虚构课堂示例，含5张词卡与中文译文；难度为教学估计。' },
];
export function validatePack(pack, filename, ids = new Set()) {
  if (pack?.format !== 'study-tools/english-export' || pack.version !== 2) throw new Error(`${filename}：内容包格式无效`);
  if (!Array.isArray(pack.articles) || pack.articles.length !== 1 || !Array.isArray(pack.items) || pack.items.length !== 5 ||
      !Array.isArray(pack.translations) || pack.translations.length !== 1 || !Array.isArray(pack.suggests) || pack.suggests.length) throw new Error(`${filename}：示例文章、词卡或译文数量无效`);
  const article = pack.articles[0];
  if (['title', 'text', 'author', 'source'].some(key => typeof article[key] !== 'string' || !article[key].trim()) ||
      article.source.length > 200 || typeof article.link !== 'string' || (article.link && !article.link.startsWith('https://')) ||
      !article.tags?.includes('示例')) throw new Error(`${filename}：文章正文、来源或示例标示无效`);
  if (Object.keys(article.progress ?? {}).length !== 1 || article.progress.offset !== 0) throw new Error(`${filename}：不能包含实际阅读进度`);
  for (const record of [...pack.articles, ...pack.items]) {
    if (typeof record.id !== 'string' || !record.id || ids.has(record.id)) throw new Error(`${filename}：内容编号缺失或重复`);
    ids.add(record.id);
  }
  for (const item of pack.items) {
    const c = item.context;
    if (!item.text?.trim() || !item.meaning?.trim() || !item.note?.trim() || c?.articleId !== article.id ||
        !Number.isInteger(c.start) || !Number.isInteger(c.end) || c.start < 0 || c.end <= c.start || c.end > article.text.length ||
        article.text.slice(c.start, c.end) !== item.text || !c.sentence?.includes(item.text) || !article.text.includes(c.sentence)) throw new Error(`${filename}：词卡释义或UTF-16定位无效`);
    if (Object.keys(item.review ?? {}).length !== 1 || item.review.box !== 0) throw new Error(`${filename}：不能包含实际复习状态`);
  }
  const translation = pack.translations[0];
  if (translation.docId !== article.id || translation.targetLang !== 'zh-CN' || translation.status !== 'complete' ||
      !Object.values(translation.paras ?? {}).length || Object.values(translation.paras).some(value => !value.text?.trim())) throw new Error(`${filename}：中文译文无效`);
}
export async function loadReadingLibrary(root = projectRoot) {
  const ids = new Set(definitions.map(value => value.id));
  const library = [];
  for (const { filename, ...definition } of definitions) {
    const pack = JSON.parse(await readFile(path.join(root, 'content/english', filename), 'utf8'));
    validatePack(pack, filename, ids);
    library.push({ ...definition, title: pack.articles[0].title, pack });
  }
  return library;
}
export function renderReadingLibrary(library) {
  const data = JSON.stringify(library, null, 2).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return '// 自动生成：node scripts/build-english-library.mjs；仅含公开版自写示例。\n'
    + '(function (root, factory) {\n  if (typeof module === "object" && module.exports) module.exports = factory();\n  else root.FE_READING_LIBRARY = factory();\n})(typeof window !== "undefined" ? window : globalThis, function () {\n  return ' + data + ';\n});\n';
}
async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || args.some(arg => arg !== '--check')) throw new Error('用法：node scripts/build-english-library.mjs [--check]');
  const expected = renderReadingLibrary(await loadReadingLibrary());
  const target = path.join(projectRoot, outputPath);
  let current;
  try { current = await readFile(target, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (args.includes('--check')) {
    if (current !== expected) { console.error('英语离线库缺失或已过期'); process.exitCode = 1; }
    else console.log('英语示例离线库检查通过：2篇、10张词卡、2份中文译文；未写入文件。');
  } else if (current !== expected) {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, expected, 'utf8');
    console.log('已生成英语示例离线库。');
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main().catch(error => { console.error(error.message); process.exitCode = 1; });
