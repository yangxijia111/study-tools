import { createRequire } from 'node:module';
import { run, root, modules, inside, localEnv } from './lib.mjs';
import path from 'node:path';

// npm 的缓存、Electron 下载与临时文件均限制在当前工作空间。
const require = createRequire(import.meta.url);
let npmCli;
try { npmCli = require.resolve('npm/bin/npm-cli.js'); }
catch { npmCli = path.join(path.dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js'); }
for (const item of modules) {
  if (item.entry === 'index.html') continue;
  console.log(`\n安装 ${item.original}（使用现有 lockfile）`);
  if (item.id === 'math') {
    await run(process.platform === 'win32' ? 'cmd.exe' : 'pnpm',
      process.platform === 'win32' ? ['/d', '/c', 'pnpm install --frozen-lockfile'] : ['install', '--frozen-lockfile'],
      { cwd: inside(item.directory), env: localEnv() });
    continue;
  }
  await run(process.execPath, [npmCli, 'ci', '--no-audit', '--no-fund'], {
    cwd: inside(item.directory), env: localEnv(),
  });
}
console.log(`\n依赖就绪。运行 npm start 启动学习工作台。\n${root}`);
