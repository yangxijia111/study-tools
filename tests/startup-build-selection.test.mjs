import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { benchDir, inside } from '../scripts/lib.mjs';

const execFileAsync = promisify(execFile);
const requireFromBench = createRequire(path.join(benchDir, 'package.json'));
const buildOutputs = {
  algorithms: ['index.html'],
  math: ['lab.html', 'space.html'],
  codebench: ['renderer/index.html', 'main/study-backend.js', 'main/backup-worker.js', 'preload/index.js'],
};

function fixture(t) {
  fs.mkdirSync(inside('.cache'), { recursive: true });
  const directory = fs.mkdtempSync(inside('.cache', 'startup-build-selection-'));
  const resolve = (...parts) => inside(directory, ...parts);
  t.after(() => fs.rmSync(resolve(), { recursive: true, force: true }));

  function write(file, content = 'fixture') {
    const filename = resolve(file);
    fs.mkdirSync(path.dirname(filename), { recursive: true });
    fs.writeFileSync(filename, content);
  }

  for (const script of ['start.mjs', 'lib.mjs', 'build.mjs', 'build-planner.mjs', 'build-state.mjs']) {
    const original = inside('scripts', script);
    if (script !== 'build-state.mjs' || fs.existsSync(original)) {
      write(`scripts/${script}`, fs.readFileSync(original));
    }
  }
  write('package.json', JSON.stringify({ main: 'launch.cjs' }));
  write('launch.cjs', "console.log('fixture:electron ' + JSON.stringify(process.argv.slice(2)));\n");
  write('desktop/ui/design/suite-theme.js', 'export const themeRevision = 1;');

  const modules = Object.entries(buildOutputs).map(([id, [entry]]) => ({ id, entry: `out-suite/${entry}` }));
  modules.push({ id: 'planner', entry: 'out-suite/index.html' }, { id: 'notes', entry: 'index.html' });
  write('modules.json', JSON.stringify(modules.map(({ id, entry }) => ({
    id, directory: id, entry, name: id, original: `fixture-${id}`,
  }))));

  for (const { id } of modules) {
    write(`${id}/package.json`, '{}');
    write(`${id}/src/entry.js`, 'export const version = 1;');
    write(`${id}/index.html`, '<html><head></head><body><script src="app.js"></script></body></html>');
  }
  write('algorithms/src/optional.js', 'export const optional = 1;');
  for (const file of ['app.js', 'style.css', 'scripts/backup-paths.mjs', 'src/ui/workbench.css', 'src/ui/workbench.js', 'src/ui/workbench-transport.js']) {
    write(`planner/${file}`);
  }
  write('codebench/node_modules/electron/index.js', 'module.exports = process.execPath;\n');
  const lockfileEntry = inside(requireFromBench.resolve('proper-lockfile'));
  write('codebench/node_modules/proper-lockfile/index.js', `module.exports = require(${JSON.stringify(lockfileEntry)});\n`);
  const builders = {
    algorithms: 'vite/bin/vite.js',
    math: 'next/dist/bin/next',
    codebench: 'electron-vite/bin/electron-vite.js',
  };
  for (const [id, builder] of Object.entries(builders)) {
    write(`${id}/node_modules/${builder}`, `
const fs = require('node:fs');
const path = require('node:path');
setTimeout(() => {
  for (const relative of ${JSON.stringify(buildOutputs[id])}) {
    const output = path.join('out-suite', relative);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.writeFileSync(output, 'fixture');
  }
}, Number(process.env.STUDY_TEST_COMPILER_DELAY_MS ?? 0));
`);
  }

  const temp = resolve('.cache', 'tmp');
  fs.mkdirSync(temp, { recursive: true });
  const options = {
    cwd: resolve(), env: { ...process.env, TEMP: temp, TMP: temp, TMPDIR: temp, STUDY_TEST_COMPILER_DELAY_MS: '0' },
    encoding: 'utf8', windowsHide: true, timeout: 15000,
  };
  return {
    write,
    remove(file) { fs.unlinkSync(resolve(file)); },
    launch(...args) {
      const started = spawnSync(process.execPath, ['scripts/start.mjs', ...args], options);
      assert.equal(started.status, 0, started.error?.message ?? started.stderr);
      return launchResult(started.stdout);
    },
    async launchConcurrently() {
      const delayedOptions = { ...options, env: { ...options.env, STUDY_TEST_COMPILER_DELAY_MS: '250' } };
      const runs = await Promise.allSettled(['first-profile', 'second-profile'].map(profile =>
        execFileAsync(process.execPath, ['scripts/start.mjs', `--study-data=${profile}`], delayedOptions)));
      return runs.map(run => {
        if (run.status === 'rejected') throw run.reason;
        return launchResult(run.value.stdout);
      });
    },
  };
}

function launchResult(stdout) {
  const invoked = stdout.match(/^fixture:electron (.+)$/m);
  assert(invoked, stdout);
  return {
    built: [...stdout.matchAll(/^构建 fixture-(?!notes)([\w-]+)$/gm)].map(match => match[1]).sort(),
    args: JSON.parse(invoked[1]),
  };
}

const compiledModules = ['algorithms', 'codebench', 'math', 'planner'];

test('启动仅在首次构建，复用产物并转交 Electron 参数', t => {
  const workbench = fixture(t);
  assert.deepEqual(workbench.launch().built, compiledModules);
  assert.deepEqual(workbench.launch('--study-data=local-profile'), {
    built: [], args: ['--study-data=local-profile'],
  });
});

test('启动只重建修改过源码的模块', t => {
  const workbench = fixture(t);
  workbench.launch();

  workbench.write('algorithms/src/entry.js', 'export const version = 200;');
  assert.deepEqual(workbench.launch().built, ['algorithms']);
  assert.deepEqual(workbench.launch().built, []);
});

test('删除源码和更新共享主题只使受影响的构建过期', t => {
  const workbench = fixture(t);
  workbench.launch();

  workbench.remove('algorithms/src/optional.js');
  assert.deepEqual(workbench.launch().built, ['algorithms']);
  workbench.write('desktop/ui/design/suite-theme.js', 'export const themeRevision = 20;');
  assert.deepEqual(workbench.launch().built, ['algorithms', 'codebench', 'math']);
  assert.deepEqual(workbench.launch().built, []);
});

test('同时启动复用完成的构建并分别进入 Electron', async t => {
  const workbench = fixture(t);
  workbench.launch();
  workbench.write('algorithms/src/entry.js', 'export const version = 300;');

  const launches = await workbench.launchConcurrently();
  assert.deepEqual(launches.flatMap(result => result.built), ['algorithms']);
  assert.deepEqual(launches.flatMap(result => result.args), ['--study-data=first-profile', '--study-data=second-profile']);
  assert.deepEqual(workbench.launch().built, []);
});

test('启动只重建缺失关键产物的模块', t => {
  const workbench = fixture(t);
  workbench.launch();

  workbench.remove('codebench/out-suite/main/study-backend.js');
  assert.deepEqual(workbench.launch().built, ['codebench']);
  workbench.remove('math/out-suite/space.html');
  assert.deepEqual(workbench.launch().built, ['math']);
  workbench.remove('planner/out-suite/desktop-backup.mjs');
  assert.deepEqual(workbench.launch().built, ['planner']);
  assert.deepEqual(workbench.launch().built, []);
});

test('静态源码变更直接启动，显式 --build 强制重建并刷新缓存', t => {
  const workbench = fixture(t);
  workbench.launch();
  workbench.write('notes/index.html', '<html>Static change</html>');
  assert.deepEqual(workbench.launch().built, []);
  assert.deepEqual(workbench.launch('--build', '--study-data=other'), {
    built: compiledModules, args: ['--study-data=other'],
  });
  assert.deepEqual(workbench.launch().built, []);
});
