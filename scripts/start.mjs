import path from 'node:path';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { root, benchDir, run, localEnv } from './lib.mjs';
import { buildModules } from './build.mjs';

const args = process.argv.slice(2);
const require = createRequire(path.join(benchDir, 'package.json'));
const executable = require('electron');
if (!fs.existsSync(executable)) throw new Error('Electron 未安装完整，请运行 npm run setup。');
await buildModules({ incremental: !args.includes('--build') });
await run(executable, [root, ...args.filter(arg => arg !== '--build')], {
  env: localEnv(),
  windowsHide: false,
});
