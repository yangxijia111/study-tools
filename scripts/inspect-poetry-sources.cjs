'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve('artifacts/english-quotes/20261204130142703/sources-poetry');
for (const directory of fs.readdirSync(root)) {
  const file = path.join(root, directory, 'source.html');
  if (!fs.existsSync(file)) continue;
  const html = fs.readFileSync(file, 'utf8');
  const title = (html.match(/<meta property="og:title" content="([^"]*)"/i) || [])[1] || directory;
  const body = (html.match(/<div class="field field--body">([\s\S]*?)<\/div>/i) || [])[1] || '';
  const text = body
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&rsquo;/g, '’')
    .replace(/&lsquo;/g, '‘')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&nbsp;/g, ' ')
    .replace(/&#8217;/g, '’')
    .replace(/&#8212;/g, '—')
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
  console.log(`--- ${title} [${directory}] ---\n${text.slice(0, 2000)}`);
}
