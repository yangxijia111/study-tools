// Convert an already aligned source clip to transparent VP9 WebM.
// This does not generate motion, repair green edges, or align the character.
import fs from 'node:fs';
import path from 'node:path';
import { inside, run } from './lib.mjs';
const args = process.argv.slice(2);
const value = key => { const index = args.indexOf(key); return index < 0 ? undefined : args[index + 1]; };
if (!value('--input') || !value('--out')) throw new Error('用法：node scripts/encode-pet-video.mjs --input 源视频 --out 工作区内输出.webm [--green] [--compat]');
const input = path.resolve(value('--input'));
const output = inside(value('--out'));
if (!fs.existsSync(input)) throw new Error('源视频不存在。');
if (fs.existsSync(output)) throw new Error('输出文件已存在，请换一个名称，避免覆盖。');
if (path.extname(output).toLowerCase() !== '.webm') throw new Error('输出需要使用 .webm 扩展名。');
const green = args.includes('--green');
if (path.extname(input).toLowerCase() === '.mp4' && !green) throw new Error('普通 MP4 没有透明通道。纯绿幕 MP4 请加 --green；精细抠像请输入带 alpha 的 MOV。');
const [width, height] = args.includes('--compat') ? [640, 360] : [1280, 720];
const filters = [];
if (green) filters.push('chromakey=0x00FF00:0.10:0.04');
filters.push('format=rgba', `scale=${width}:${height}:force_original_aspect_ratio=decrease:flags=lanczos`,
  `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black@0`, 'fps=24', 'format=yuva420p');
const localFfmpeg = path.join(process.env.USERPROFILE || '', '.codely-cli/bin/ffmpeg.exe');
const ffmpeg = value('--ffmpeg') || (fs.existsSync(localFfmpeg) ? localFfmpeg : 'ffmpeg');
fs.mkdirSync(path.dirname(output), { recursive: true });
await run(ffmpeg, ['-hide_banner', '-loglevel', 'warning', '-n',
  ...(path.extname(input).toLowerCase() === '.webm' ? ['-c:v', 'libvpx-vp9'] : []),
  '-i', input, '-map', '0:v:0', '-vf', filters.join(','), '-an',
  '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', '18',
  '-auto-alt-ref', '0', '-row-mt', '1', output]);
console.log(JSON.stringify({ output, size: [width, height], fps: 24, codec: 'VP9 alpha',
  note: '需要在棋盘格、深色和浅色背景人工检查透明边缘；脚本不会自动归一站位。' }, null, 2));
