'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const routes = require('../2026_10-24_FlashEnglish/route.js');

test('英语深链接保留具体文章编号，兼容原有视图', () => {
  assert.deepEqual(routes.parse('#/read?article=a_sample'), { view: 'read', articleId: 'a_sample', invalid: false });
  for (const view of ['read', 'excerpts', 'vocab', 'review', 'trash']) {
    assert.deepEqual(routes.parse(`#/${view}`), { view, articleId: null, invalid: false });
  }
  assert.equal(routes.format('read', 'a_sample'), '#/read?article=a_sample');
  assert.equal(routes.format('review', 'a_sample'), '#/review');
});

test('英语深链接拒绝外链、越界编号和重复查询参数', () => {
  for (const hash of ['#/read?article=../secret', '#/read?article=https://example.com', '#/trash?article=a_sample',
    '#/read?article=a_sample&article=b_sample', '#/read?other=a_sample', '#//example.com', '#/read?article=abc']) {
    assert.equal(routes.parse(hash).invalid, true, hash);
  }
  assert.throws(() => routes.format('unknown', 'a_sample'), /页面无效/);
});
