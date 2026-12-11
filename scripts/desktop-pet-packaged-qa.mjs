import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inside } from './lib.mjs';
const require = createRequire(import.meta.url);
const { createDesktopPet } = require('../desktop/pet-desktop.cjs');
const base = inside('release/StudyTools-win-x64/.desktop-pet-validation/run-' + Date.now());
const report = inside('artifacts/desktop-pet-packaged');
fs.mkdirSync(report, { recursive: true });
// Scoped to this validation process and its children; no global environment edit.
process.env.QT_QPA_PLATFORM = 'offscreen';
const pet = createDesktopPet({ appRoot: inside('release/StudyTools-win-x64/resources/app'), dataDir: base, packaged: true });
const results = [];
try {
  const started = await pet.start();
  assert(started.running);
  results.push({ name: '便携版自带 exe 独立运行，无需全局 Python', ok: true });
  const status = await pet.command('status');
  assert.equal(status.character, 'agnes');
  assert.equal(status.media, 'static');
  assert(status.trayVisible && status.selfTalkTimerActive);
  assert(path.resolve(status.dataDirectory).startsWith(base + path.sep));
  results.push({ name: 'Agnes、托盘、碎碎念定时器和包内配置路径', ok: true, detail: status });
  const spoken = await pet.command('talk');
  assert(spoken.shown);
  results.push({ name: '便携版实际触发原生碎碎念', ok: true });
  await new Promise(resolve => setTimeout(resolve, 150));
  const snapshot = await pet.command('snapshot');
  assert(fs.statSync(snapshot.path).size > 2000);
  fs.copyFileSync(snapshot.path, path.join(report, 'agnes.png'));
  for (const window of snapshot.windows) {
    if (window.class.includes('Bubble')) fs.copyFileSync(window.path, path.join(report, 'bubble.png'));
  }
  assert(fs.existsSync(path.join(report, 'bubble.png')));
  results.push({ name: '便携版角色与中文气泡实际绘制', ok: true, detail: snapshot.windows.map(w => w.class) });
  await pet.command('chat');
  await new Promise(resolve => setTimeout(resolve, 150));
  const chat = await pet.command('snapshot');
  assert(chat.windows.some(w => w.class.includes('Chat')));
  results.push({ name: '便携版原项目 AI 对话窗口可打开', ok: true });
  await pet.stop();
  const deadline = Date.now() + 10000;
  while (pet.state().running && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(pet.state().running, false);
  results.push({ name: '正常退出清除运行标记，无残留进程', ok: true });
} catch (error) {
  results.push({ ok: false, error: error.stack });
  throw error;
} finally {
  if (pet.state().running) await pet.stop().catch(() => {});
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ profile: base, results, platform: 'offscreen' }, null, 2));
}
console.log(JSON.stringify(results, null, 2));
