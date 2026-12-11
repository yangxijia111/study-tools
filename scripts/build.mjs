import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { benchDir, modules, nodeTool, inside, localEnv } from './lib.mjs';
import { buildPlanner } from './build-planner.mjs';
import { buildCacheDirectory, buildInputHash, buildOutputHash, invalidateBuild, isBuildCurrent, saveBuild } from './build-state.mjs';

async function buildModule(item) {
  inside(item.directory, 'out-suite');
  console.log(`\n构建 ${item.original}`);
  if (item.id === 'codebench') {
    await nodeTool(item.directory, 'electron-vite', 'bin/electron-vite.js', ['build', '--config', 'electron.suite.config.ts']);
  } else if (item.id === 'planner') {
    buildPlanner(item);
  } else if (item.id === 'math') {
    await nodeTool(item.directory, 'next', 'dist/bin/next', ['build', '--webpack'], {
      env: localEnv({ STUDY_TOOLS_BUILD: '1', NEXT_TELEMETRY_DISABLED: '1' }),
    });
  } else {
    const config = ['algorithms', 'structures'].includes(item.id) ? ['--config', 'vite.suite.config.ts'] : [];
    await nodeTool(item.directory, 'vite', 'bin/vite.js', ['build', '--outDir', 'out-suite', ...config]);
  }
}

async function acquireBuildLock(directory) {
  // Electron Builder already installs this lock utility with CodeBench. The
  // standalone planner can also be built before that module is installed.
  const require = createRequire(path.join(benchDir, 'package.json'));
  let lockFile;
  try { lockFile = require.resolve('proper-lockfile'); }
  catch (error) {
    if (error.code !== 'MODULE_NOT_FOUND') throw error;
    return undefined;
  }
  // Use the existing workspace path checks, including the lock's write target.
  const lock = require(inside(lockFile));
  return lock.lock(directory, {
    lockfilePath: inside(directory, 'build.lock'),
    retries: { retries: 180, factor: 1, minTimeout: 500 },
  });
}

export async function buildModules({ only, incremental = false } = {}) {
  if (only && !modules.some(item => item.id === only)) throw new Error(`未知模块：${only}`);
  const selected = modules.filter(item => !only || item.id === only);
  const directory = buildCacheDirectory();
  fs.mkdirSync(directory, { recursive: true });
  const release = await acquireBuildLock(directory);
  try {
    let built = 0;
    for (const item of selected) {
      if (item.entry === 'index.html') {
        if (!fs.existsSync(inside(item.directory, item.entry))) throw new Error(`静态模块缺少入口：${item.id}`);
        continue;
      }
      const input = buildInputHash(item);
      if (incremental && isBuildCurrent(item, input)) continue;
      invalidateBuild(item);
      await buildModule(item);
      const output = buildOutputHash(item);
      if (!output) throw new Error(`构建缺少必要产物：${item.id}`);
      if (input === buildInputHash(item)) saveBuild(item, input, output);
      else console.warn(`${item.name} 的构建输入在编译期间发生变化，下次启动会重新构建。`);
      built++;
    }
    if (incremental && built === 0) {
      console.log('构建产物已是最新，跳过构建。');
      return;
    }
    fs.mkdirSync(inside('artifacts'), { recursive: true });
    fs.writeFileSync(inside('artifacts/build.json'), JSON.stringify({
      builtAt: new Date().toISOString(), modules: modules.map(({ id, directory, entry }) => ({ id, directory, entry })),
    }, null, 2));
    console.log(`\n${built} 个模块已构建。npm start 即可启动统一桌面程序。`);
  } finally {
    await release?.();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const only = args.find(arg => arg.startsWith('--only='))?.slice(7);
  await buildModules({ only, incremental: args.includes('--incremental') });
}
