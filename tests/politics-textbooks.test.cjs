'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { createTextbookLibrary } = require('../desktop/politics-textbooks.cjs');

const bookName = '毛泽东思想和中国特色社会主义理论体系概论（2023年版）全文.md';

function fixture(t) {
  const parent = path.join(__dirname, '..', '.cache', 'textbook-tests');
  fs.mkdirSync(parent, { recursive: true });
  const root = fs.mkdtempSync(path.join(parent, 'case-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return { root, dataDir: path.join(root, 'data'), sourceDirectory: path.join(root, 'source') };
}

function writeBook(directory, body) {
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, bookName), body, 'utf8');
}

test('本地教材优先于显式开发资料目录', (t) => {
  const { dataDir, sourceDirectory } = fixture(t);
  writeBook(path.join(dataDir, 'politics', 'textbooks'), '本地示例教材');
  writeBook(sourceDirectory, '外部示例教材');
  const library = createTextbookLibrary({ dataDir, packaged: false, sourceDirectory });
  assert.equal(library.readBook('maodang'), '本地示例教材');
});

test('开发环境缺少本地教材时可使用显式目录', (t) => {
  const { dataDir, sourceDirectory } = fixture(t);
  writeBook(sourceDirectory, '外部示例教材');
  const library = createTextbookLibrary({ dataDir, packaged: false, sourceDirectory });
  assert.equal(library.readBook('maodang'), '外部示例教材');
  assert.throws(() => library.readBook('unknown'), /未知教材/);
});

test('打包环境不回退外部目录，教材仍由用户数据目录提供', (t) => {
  const { dataDir, sourceDirectory } = fixture(t);
  writeBook(sourceDirectory, '外部示例教材');
  const library = createTextbookLibrary({ dataDir, packaged: true, sourceDirectory });
  assert.throws(() => library.readBook('maodang'), /未找到本地教材/);
});

test('未配置外部目录时仅查找用户数据目录', (t) => {
  const { dataDir } = fixture(t);
  const library = createTextbookLibrary({ dataDir, packaged: false, sourceDirectory: '' });
  assert.throws(() => library.readBook('maodang'), (error) => {
    assert.ok(error.message.includes(path.join(dataDir, 'politics', 'textbooks')));
    return true;
  });
});

test('显式目录中的插图仍须通过教材引用和文件名校验', (t) => {
  const { dataDir, sourceDirectory } = fixture(t);
  const imageName = 'abc123.png';
  writeBook(sourceDirectory, `示例 ![图](毛概插图/${imageName})`);
  const images = path.join(sourceDirectory, '毛概插图');
  fs.mkdirSync(images);
  fs.writeFileSync(path.join(images, imageName), Buffer.from('synthetic-image'));
  const library = createTextbookLibrary({ dataDir, packaged: false, sourceDirectory });
  assert.equal(library.readImage('maodang', imageName), `data:image/png;base64,${Buffer.from('synthetic-image').toString('base64')}`);
  assert.throws(() => library.readImage('maodang', 'def456.png'), /插图不属于该教材/);
  assert.throws(() => library.readImage('maodang', '../abc123.png'), /无效的插图名称/);
});
