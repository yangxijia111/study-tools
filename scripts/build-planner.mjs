import fs from 'node:fs';
import path from 'node:path';
import { inside } from './lib.mjs';

export function buildPlanner(item) {
  const source = inside(item.directory);
  const output = inside(item.directory, 'out-suite');
  fs.mkdirSync(output, { recursive: true });
  // Only authored web resources enter the desktop build. Personal backups,
  // development tools and the original HTTP/scheduled services stay outside it.
  for (const filename of ['app.js', 'style.css']) {
    fs.copyFileSync(inside(item.directory, filename), inside(item.directory, 'out-suite', filename));
  }
  const copySources = (relative) => {
    fs.mkdirSync(inside(item.directory, 'out-suite', relative), { recursive: true });
    for (const entry of fs.readdirSync(inside(item.directory, relative), { withFileTypes: true })) {
      const next = path.join(relative, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`TodoList 资源不能通过链接跳转：${next}`);
      if (entry.isDirectory()) copySources(next);
      else if (entry.isFile() && /\.(?:js|css)$/.test(entry.name)) {
        fs.copyFileSync(inside(item.directory, next), inside(item.directory, 'out-suite', next));
      }
    }
  };
  copySources('src');
  fs.copyFileSync(inside(item.directory, 'scripts/backup-paths.mjs'), inside(item.directory, 'out-suite', 'desktop-backup.mjs'));
  let html = fs.readFileSync(path.join(source, 'index.html'), 'utf8');
  // Use the native font stack offline; no Google Fonts request in the desktop app.
  html = html.replace(/\s*<link\b[^>]*https:\/\/fonts\.(?:googleapis|gstatic)\.com[^>]*>/g, '');
  html = html.replace('</head>', '<link rel="stylesheet" href="src/ui/workbench.css">\n</head>');
  html = html.replace('</body>', '<script src="src/ui/workbench.js"></script>\n</body>');
  html = html.replace('<script src="app.js">', '<script src="src/ui/workbench-transport.js"></script>\n<script src="app.js">');
  fs.writeFileSync(inside(item.directory, 'out-suite', 'index.html'), html);
}
