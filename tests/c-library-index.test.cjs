// C 语言知识库索引校验的合成样例测试：不依赖真实资料，验证校验器能放行正确样例、拦截篡改。
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const catalog = require(path.join(__dirname, '..', 'scripts', 'c-library-fixtures', 'synthetic-catalog.json'));
const index = require(path.join(__dirname, '..', 'scripts', 'c-library-fixtures', 'synthetic-index.json'));
const semanticIndex = require(path.join(__dirname, '..', 'scripts', 'c-library-fixtures', 'synthetic-semantic-index.json'));

async function loadVerify() {
  return import('../scripts/c-library-index-verify.mjs');
}

async function loadAudit() {
  return import('../scripts/c-library-index-audit.mjs');
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

test('合成目录与索引通过校验', async () => {
  const { verifyLibrary } = await loadVerify();
  const result = verifyLibrary(catalog, index, { rebuild: false });
  assert.deepEqual(result.problems, [], '不应有问题：' + JSON.stringify(result.problems));
  assert.equal(result.ok, true);
  assert.equal(result.stats.pages, 14);
  assert.equal(result.stats.coverage['已编目'], 6);
  assert.equal(result.stats.subject, 'C 语言');
});

test('学科不一致被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const dsCatalog = { ...catalog, subject: '数据结构' };
  const result = verifyLibrary(dsCatalog, index, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('index.subject 应为')));
  const entryTampered = clone(index);
  entryTampered.entries[0].subject = '数据结构';
  const second = verifyLibrary(catalog, entryTampered, { rebuild: false });
  assert.equal(second.ok, false);
  assert.ok(second.problems.some((item) => item.includes('条目 e001 学科应为')));
});

test('摘录在页上但与主题无关：结构校验放行、语义审计拦截', async () => {
  // 语义反例：摘录确实存在于所指页面（结构合法），但与条目标题无关。
  // 结构性校验器无法识别此类错误（本测试锁定该局限），必须由语义审计 + 人工原页复核拦截。
  const { verifyLibrary } = await loadVerify();
  const result = verifyLibrary(catalog, semanticIndex, { rebuild: false });
  assert.deepEqual(result.problems, [], '结构校验应放行：' + JSON.stringify(result.problems));
  assert.equal(result.ok, true);

  const { auditLibrary } = await loadAudit();
  const audit = auditLibrary(catalog, semanticIndex);
  const flagged = audit.list.find((item) => item.id === 'e004');
  assert.ok(flagged, '语义审计应标记 e004（课后习题主题却摘录 main 函数正文）');
  assert.ok(flagged.missed.length > 0);
});

test('页码越界被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const tampered = clone(index);
  tampered.entries[0].page = 99;
  const result = verifyLibrary(catalog, tampered, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('页码越界')));
});

test('摘录不在原文中被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const tampered = clone(index);
  tampered.entries[1].quote = '这句原话并不存在于资料页里';
  const result = verifyLibrary(catalog, tampered, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('摘录在原文中找不到')));
});

test('页面未编目却有条目指向被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const tampered = clone(index);
  tampered.pages['示例讲义-上.pdf'].status[4] = '需人工查看';
  const result = verifyLibrary(catalog, tampered, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('未标记为已编目')));
});

test('引用别名文件与重复条目被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const tampered = clone(index);
  tampered.entries[0].file = '示例讲义-下.pdf';
  tampered.entries.push(clone(tampered.entries[0]));
  const result = verifyLibrary(catalog, tampered, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('别名文件')));
  assert.ok(result.problems.some((item) => item.includes('重复')));
});

test('别名页状态与正主不一致被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const tampered = clone(index);
  tampered.pages['示例讲义-下.pdf'].status[0] = '无实质正文';
  const result = verifyLibrary(catalog, tampered, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('未继承')));
});

test('资料指纹与目录不一致被拦截', async () => {
  const { verifyLibrary } = await loadVerify();
  const replaced = clone(index);
  // 同名 PDF 内容被替换（object 变化）
  replaced.documents['示例讲义-上.pdf'].object = '0'.repeat(64);
  let result = verifyLibrary(catalog, replaced, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('object 与目录不一致')));

  // 资料增删导致指纹集合不一致
  const missing = clone(index);
  delete missing.documents['示例图册.pdf'];
  result = verifyLibrary(catalog, missing, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('覆盖的文档与目录不一致')));

  // 指纹字段整体缺失
  const absent = clone(index);
  delete absent.documents;
  result = verifyLibrary(catalog, absent, { rebuild: false });
  assert.equal(result.ok, false);
  assert.ok(result.problems.some((item) => item.includes('index.documents 缺失')));
});
