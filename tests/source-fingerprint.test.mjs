import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { sourceCodeHash } from '../scripts/verification-core.mjs';

function git(root, args) {
  return execFileSync('git', args, {
    cwd: root, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Source fingerprint test',
      GIT_AUTHOR_EMAIL: 'source-fingerprint@example.invalid',
      GIT_COMMITTER_NAME: 'Source fingerprint test',
      GIT_COMMITTER_EMAIL: 'source-fingerprint@example.invalid',
    },
  });
}

function fixture(t) {
  const cache = fileURLToPath(new URL('../.cache/qa-verification/', import.meta.url));
  fs.mkdirSync(cache, { recursive: true });
  const root = fs.mkdtempSync(path.join(cache, 'source-fingerprint-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const directory of [
    'scripts', 'desktop', '2026_10-24_FlashEnglish', 'tests',
  ]) fs.mkdirSync(path.join(root, directory), { recursive: true });
  fs.writeFileSync(path.join(root, '.gitignore'), [
    '2026_10-24_FlashEnglish/ignored-feature.js',
    '2026_10-24_FlashEnglish/out-suite/',
  ].join('\n'));
  try {
    git(root, ['init', '--quiet']);
  } catch (error) {
    if (error.code !== 'EPERM') throw error;
    t.skip('当前沙箱禁止启动 Git 子进程；请在可执行 Git 的环境运行该生产者回归');
    return null;
  }
  git(root, ['add', '.gitignore']);
  git(root, ['-c', 'user.name=Source fingerprint test', '-c', 'user.email=source-fingerprint@example.invalid', 'commit', '--quiet', '-m', 'fixture']);
  return root;
}

const fingerprint = (root) => sourceCodeHash(root, []);

test('真实源码指纹检测未跟踪及 ignored 模块源码的正文变化', (t) => {
  const root = fixture(t);
  if (!root) return;
  const moduleRoot = path.join(root, '2026_10-24_FlashEnglish');
  const untracked = path.join(moduleRoot, 'new-feature.js');
  const ignored = path.join(moduleRoot, 'ignored-feature.js');

  fs.writeFileSync(untracked, 'export const answer = 41;\n');
  const beforeUntrackedEdit = fingerprint(root);
  fs.writeFileSync(untracked, 'export const answer = 42;\n');
  assert.notEqual(fingerprint(root), beforeUntrackedEdit, '未跟踪源文件正文改变必须改变指纹');

  fs.writeFileSync(ignored, 'export const answer = 41;\n');
  const beforeIgnoredEdit = fingerprint(root);
  fs.writeFileSync(ignored, 'export const answer = 42;\n');
  assert.notEqual(fingerprint(root), beforeIgnoredEdit, '被忽略的源码正文改变也必须改变指纹');
});

test('小游戏大厅及嵌套游戏的未跟踪源码变化会使旧验收指纹失效', (t) => {
  const root = fixture(t);
  if (!root) return;
  for (const relative of ['index.html', 'english.html', 'js/game.js', 'c/js/game.js', 'data-structures/practice.html']) {
    const target = path.join(root, 'mini-games', relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, '小游戏源码版本一\n');
    const before = fingerprint(root);
    fs.writeFileSync(target, '小游戏源码版本二\n');
    assert.notEqual(fingerprint(root), before, `mini-games/${relative} 的源码变化必须改变指纹`);
  }
});

test('源码指纹忽略测试垃圾、生成物和工作区外改动', (t) => {
  const root = fixture(t);
  if (!root) return;
  const moduleRoot = path.join(root, '2026_10-24_FlashEnglish');
  const trackedSource = path.join(moduleRoot, 'tracked-feature.js');
  fs.writeFileSync(trackedSource, 'export const answer = 41;\n');
  git(root, ['add', '2026_10-24_FlashEnglish/tracked-feature.js']);
  git(root, ['-c', 'user.name=Source fingerprint test', '-c', 'user.email=source-fingerprint@example.invalid', 'commit', '--quiet', '-m', 'tracked source']);

  const baseline = fingerprint(root);
  fs.writeFileSync(path.join(root, 'tests', 'generated-by-test.tmp'), 'temporary result\n');
  fs.writeFileSync(path.join(root, '2026_10-24_FlashEnglish', 'run.timestamp-1732000000000.js'), 'export const generated = true;\n');
  fs.mkdirSync(path.join(root, '2026_10-24_FlashEnglish', '.ccb-ws-test-generated'), { recursive: true });
  fs.writeFileSync(path.join(root, '2026_10-24_FlashEnglish', '.ccb-ws-test-generated', 'fixture.js'), 'export const generated = true;\n');
  const generated = path.join(moduleRoot, 'out-suite', 'generated.js');
  fs.mkdirSync(path.dirname(generated), { recursive: true });
  fs.writeFileSync(generated, 'export const buildOutput = true;\n');
  const unrelated = path.join(root, 'notes-from-another-workspace.txt');
  fs.writeFileSync(unrelated, 'unrelated workspace note\n');
  assert.equal(fingerprint(root), baseline, '测试临时文件、测试生成目录、Vite 时间戳、构建产物和其他工作区文件不得影响源码指纹');

  fs.writeFileSync(trackedSource, 'export const answer = 42;\n');
  assert.notEqual(fingerprint(root), baseline, '已跟踪源码变化必须继续使指纹变化');
});
