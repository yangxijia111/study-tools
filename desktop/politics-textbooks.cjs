'use strict';
// 只读取用户指定的教材转换稿和其中明确引用的插图，不提供任意文件访问。
const fs = require('node:fs');
const path = require('node:path');
const books = Object.freeze({
  maodang: { file: '毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md', images: '毛概插图' },
  xigai: { file: '习近平新时代中国特色社会主义思想概论全文.md', images: '习概插图' },
});
function spec(id) {
  if (!Object.hasOwn(books, id)) throw new Error('未知教材');
  return books[id];
}
function readBook(base, id) {
  const book = spec(id);
  try { return fs.readFileSync(path.join(base, book.file), 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') throw new Error(`未找到本地教材，请检查教材目录：${base}`); throw error; }
}
function readImage(base, id, name) {
  const book = spec(id);
  if (typeof name !== 'string' || !/^[a-f0-9]+\.(?:jpg|jpeg|png|webp)$/i.test(name)) throw new Error('无效的插图名称');
  const reference = `${book.images}/${name}`;
  if (!readBook(base, id).includes(`](${reference})`)) throw new Error('插图不属于该教材');
  const folder = fs.realpathSync(path.join(base, book.images));
  const target = fs.realpathSync(path.join(folder, name));
  if (path.dirname(target).toLowerCase() !== folder.toLowerCase()) throw new Error('插图路径无效');
  const bytes = fs.readFileSync(target);
  if (bytes.length > 10 * 1024 * 1024) throw new Error('插图文件过大');
  const ext = path.extname(name).slice(1).toLowerCase().replace('jpg', 'jpeg');
  return `data:image/${ext};base64,${bytes.toString('base64')}`;
}
function createTextbookLibrary({ dataDir, packaged, sourceDirectory = process.env.STUDY_TOOLS_TEXTBOOKS_DIR }) {
  const local = path.join(dataDir, 'politics', 'textbooks');
  function directory(id) {
    return packaged || !sourceDirectory || fs.existsSync(path.join(local, spec(id).file))
      ? local : path.resolve(sourceDirectory);
  }
  return {
    readBook: (id) => readBook(directory(id), id),
    readImage: (id, name) => readImage(directory(id), id, name),
  };
}
module.exports = { createTextbookLibrary };
