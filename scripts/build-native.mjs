import path from 'node:path';
import { run, benchDir, inside } from './lib.mjs';

if (process.platform !== 'win32') {
  console.log('Windows 原生执行器仅在 Windows 下构建。');
} else {
  inside('.cache/tmp/ccb-launcher-build');
  inside(path.join(benchDir, 'native/bin'));
  await run(process.execPath, [path.join(benchDir, 'scripts/build-launcher.mjs')], { cwd: benchDir });
}
