'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { searchNotes } = require('../2026_10-24_QuickNotes/search.js');

const note = (id, fields = {}) => ({ id, title: '', body: '', tags: [], subject: '数学', updatedAt: '2026-10-01', ...fields });
const ids = hits => hits.map(hit => hit.note.id);
const marks = (text, ranges) => ranges.map(([from, to]) => text.slice(from, to));

test('terms can match different fields and every term is required', () => {
  const notes = [
    note('one', { title: 'Taylor 余项', body: '计算上界', tags: ['期末'], link: { label: '第六章' } }),
    note('two', { title: 'Taylor', body: '计算上界', tags: ['错题'] }),
  ];
  const [hit] = searchNotes(notes, { query: 'tAYLOR　上界\t期末 数学  六章' });
  assert.equal(hit.note, notes[0]);
  assert.deepEqual(marks(hit.note.title, hit.titleRanges), ['Taylor']);
  assert.deepEqual(marks(hit.snippet, hit.snippetRanges), ['上界']);
  assert.deepEqual(hit.matchedTags, ['期末']);
  assert.deepEqual(hit.bodyMatch, [2, 4]);
  assert.equal(hit.subjectMatched, true);
  assert.equal(hit.linkMatched, true);
  assert.deepEqual(searchNotes(notes, { query: 'Taylor 期末 缺少' }), []);
});

test('hash searches exact tags while unprefixed terms allow partial tags', () => {
  const notes = [
    note('exact', { tags: ['KMP'], body: '作业' }),
    note('longer', { tags: ['KMP算法'], body: '作业' }),
    note('body', { body: '#KMP 作业' }),
  ];
  assert.deepEqual(ids(searchNotes(notes, { query: '#kmp 作业' })), ['exact']);
  const [hit] = searchNotes(notes, { query: '#Kmp' });
  assert.deepEqual(hit.matchedTags, ['KMP']);
  assert.equal(hit.bodyMatch, null);
  assert.deepEqual(ids(searchNotes(notes, { query: 'KmP' })), ['exact', 'longer', 'body']);
});

test('title and tag matches outrank a newer body hit, ties retain date order', () => {
  const notes = Object.freeze([
    Object.freeze(note('body', { body: '期末', updatedAt: '2026-11-06' })),
    Object.freeze(note('title', { title: '期末', updatedAt: '2026-11-04' })),
    Object.freeze(note('tag', { tags: Object.freeze(['期末']), updatedAt: '2026-11-05' })),
  ]);
  assert.deepEqual(ids(searchNotes(notes, { query: '期末' })), ['tag', 'title', 'body']);
  assert.deepEqual(ids(searchNotes(notes, {})), ['body', 'tag', 'title']);
  assert.deepEqual(notes.map(item => item.id), ['body', 'title', 'tag']);
});

test('both views apply the subject filter and trash orders by deletion time', () => {
  const notes = [
    note('active', { body: '例题' }),
    note('fresh', { body: '例题', subject: '自学', deletedAt: '2026-11-11' }),
    note('old', { body: '例题', subject: '自学', updatedAt: '2026-11-09', deletedAt: '2026-11-10' }),
    note('other', { body: '例题', deletedAt: '2026-11-12' }),
  ];
  assert.deepEqual(ids(searchNotes(notes, { subject: '数学' })), ['active']);
  assert.deepEqual(ids(searchNotes(notes, { trash: true, subject: '自学', query: '例题' })), ['fresh', 'old']);
  assert.deepEqual(ids(searchNotes(notes, { trash: true })), ['other', 'fresh', 'old']);
  assert.deepEqual(searchNotes(notes, { trash: true, query: '不存在' }), []);
});

test('late snippets use raw source positions, highlight repeated words and keep Unicode intact', () => {
  const body = 'İ'.repeat(118) + '\r\n🌙 标记 (x) 🌙 标记' + '🌙'.repeat(85);
  const [hit] = searchNotes([note('late', { title: 'İ(x) 示例', body })], { query: '标记 (X)' });
  assert.ok(hit.snippet.startsWith('…') && hit.snippet.endsWith('…'));
  assert.ok(hit.snippet.isWellFormed());
  const start = body.indexOf('标记');
  assert.deepEqual(hit.bodyMatch, [start, start + 2]);
  assert.equal(body.slice(hit.snippetStart, hit.snippetStart + hit.snippet.length - 2), hit.snippet.slice(1, -1));
  assert.deepEqual(marks(hit.snippet, hit.snippetRanges), ['标记', '(x)', '标记']);
  assert.deepEqual(marks(hit.note.title, hit.titleRanges), ['(x)']);
});

test('overlapping terms, literal punctuation and a phrase longer than the excerpt', () => {
  const [literal] = searchNotes([note('literal', { title: 'C++ [x] 迭代法', body: 'C++ [x] 迭代法' })], { query: '[X] c++ 迭代 代法 迭代' });
  assert.deepEqual(marks(literal.snippet, literal.snippetRanges), ['C++', '[x]', '迭代法']);
  const phrase = '标'.repeat(140);
  const body = '序'.repeat(120) + phrase + '末';
  const [long] = searchNotes([note('long', { body })], { query: phrase });
  assert.deepEqual(long.bodyMatch, [120, 260]);
  assert.match(marks(long.snippet, long.snippetRanges)[0], /^标+$/);
});

test('a hit at the end starts in the first visible line of a narrow result', () => {
  const body = '前文较长。'.repeat(120) + '文末标记';
  const [hit] = searchNotes([note('tail', { body })], { query: '文末标记' });
  assert.ok(hit.snippet.startsWith('…'));
  assert.ok(hit.snippet.endsWith('文末标记'));
  assert.ok(hit.snippetRanges[0][0] <= 13);
  assert.deepEqual(marks(hit.snippet, hit.snippetRanges), ['文末标记']);
});

test('an edited note immediately uses the revised body for the same query', () => {
  const current = note('edited', { body: '第一版 KMP' });
  assert.deepEqual(searchNotes([current], { query: 'kmp' })[0].bodyMatch, [4, 7]);
  current.body = '第二版更新内容';
  assert.deepEqual(searchNotes([current], { query: 'kmp' }), []);
  assert.deepEqual(searchNotes([current], { query: '更新' })[0].bodyMatch, [3, 5]);
});

test('legacy notes can lack optional fields and an empty filter does not search', () => {
  const [hit] = searchNotes([null, { id: 'legacy' }], { query: '\t ' });
  assert.equal(hit.note.id, 'legacy');
  assert.equal(hit.bodyMatch, null);
  assert.equal(hit.snippet, '（无正文）');
  assert.deepEqual(hit.snippetRanges, []);
  const [spaced] = searchNotes([note('spaced', { body: '\n'.repeat(200) + '课程笔记' })]);
  assert.match(spaced.snippet, /课程笔记/);
  assert.equal(spaced.snippetStart, 200);
  assert.equal(searchNotes([note('blank', { body: '\r\n  ' })])[0].snippet, '（无正文）');
  assert.deepEqual(searchNotes([hit.note], { query: 'x' }), []);
  assert.deepEqual(searchNotes(null), []);
});
