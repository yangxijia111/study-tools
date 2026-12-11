// 仅将本次桌宠改动更新到既有便携版。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { inside } from './lib.mjs';
const release = inside('release/StudyTools-win-x64');
if (!fs.existsSync(inside(release, 'StudyTools.exe'))) throw new Error('请先构建完整便携版。');
const app = inside(release, 'resources/app');
const files = ['desktop/ui/pet-performance.js', 'desktop/ui/pet-puppet.js', 'desktop/ui/pet-reference.js', 'desktop/ui/pet-video.js', 'desktop/ui/pet-motion.js',
  'desktop/ui/assistant.html', 'desktop/ui/assistant.js', 'desktop/assistant-host.cjs',
  'desktop/pet-self-talk.cjs', 'desktop/assistant-preload.cjs',
  // 助手前端与主进程设置契约保持同步；不改发行包的学习模块清单。
  ...['assistant.cjs', 'assistant-store.cjs', 'assistant-models.cjs', 'assistant-provider.cjs',
    'assistant-registry.cjs', 'assistant-context.cjs', 'pet-presence.cjs'].map(name => 'desktop/' + name),
  ...['assistant.css', 'assistant-models.css', 'assistant-model-ui.js', 'model-capabilities.js'].map(name => 'desktop/ui/' + name),
  'desktop/ui/pet-flow.js', 'desktop/ui/pet-rig.js',
  'desktop/ui/assets/agnes/manifest.json',
  'desktop/ui/assets/agnes/study-bot.svg', 'desktop/ui/assets/agnes/agnes-hd.png'];
const report = [];
for (const file of [...files, 'THIRD_PARTY_NOTICES.md']) {
  const source = inside(file), destination = inside(file === 'THIRD_PARTY_NOTICES.md' ? release : app, file);
  const data = fs.readFileSync(source);
  if (/\.(js|cjs|json|html|md)$/.test(file) && /sk-[A-Za-z0-9_-]{16,}/.test(data.toString())) throw new Error('更新源码包含疑似明文密钥：' + file);
  const backup = inside('artifacts/pet-vpet-qa/portable-baseline', file);
  if (fs.existsSync(destination) && !fs.existsSync(backup)) {
    fs.mkdirSync(path.dirname(backup), { recursive: true }); fs.copyFileSync(destination, backup);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, data);
  const equal = fs.readFileSync(destination).equals(data);
  report.push({ file, equal, sha256: createHash('sha256').update(data).digest('hex') });
  if (!equal) throw new Error('发布文件校验失败：' + file);
}
fs.writeFileSync(inside('artifacts/pet-vpet-qa/runtime-hashes.json'), JSON.stringify(report, null, 2));
console.log('桌宠更新完成，' + report.length + ' 个发布文件逐字节一致。');
