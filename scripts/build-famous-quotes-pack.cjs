'use strict';
// 本次新写的公开演示摘录与中文译文；不收录外部作品或已有现代译文。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const timestamp = '2026-12-11T00:00:00.000Z';
const hash = text => createHash('sha256').update(text, 'utf8').digest('hex');
const rows = [
  ['sample_excerpt_01', '示例：检查一小步', 'Write one small test before you add a larger feature.\nA clear result can guide the next change.', '添加较大的功能之前，先写一个小测试。\n清楚的结果能为下一次修改指路。'],
  ['sample_excerpt_02', '示例：留一个问题', 'Leave a question beside the page you want to revisit.\nTomorrow, try to answer it before you read again.', '在想重读的页面旁留一个问题。\n明天再次阅读之前，先试着回答它。'],
];
const articles = rows.map(([id, title, text]) => ({ id, kind: 'excerpt', title, text, origText: null,
  author: '公开版示例编写（AI辅助，2026-12-11）', source: '本次新写的演示短句及中文译文；非名人名句或外部作品摘录。',
  link: '', sourceRef: null, tags: ['示例', '自写短句'], createdAt: timestamp, updatedAt: timestamp, deletedAt: null }));
const translations = rows.map(([docId, , text, chinese]) => ({ docId, targetLang: 'zh-CN', sourceLang: 'en',
  docHash: `sha256:${hash(text)}`, status: 'complete', failed: [],
  paras: Object.fromEntries(text.split('\n').map((line, i) => [`sha256:${hash(line.trim()).slice(0, 24)}`, { text: chinese.split('\n')[i], source: 'user', updatedAt: timestamp }])),
  createdAt: timestamp, updatedAt: timestamp }));
const pack = { format: 'study-tools/english-export', version: 2, exportedAt: timestamp, articles, items: [], translations, suggests: [] };
if (require.main === module) {
  const output = path.resolve(__dirname, '../2026_10-24_FlashEnglish/content/famous-quotes-v1.json');
  fs.writeFileSync(output, `${JSON.stringify(pack, null, 2)}\n`);
  console.log(`已生成公开版自写短句示例：${articles.length}条；含本次新写的中文译文。`);
}
module.exports = { pack };
