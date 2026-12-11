import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const output = inside('artifacts/pet-vpet-qa');
fs.mkdirSync(output, { recursive: true });
const app = await _electron.launch({ executablePath: benchRequire('electron'),
  args: [root, '--study-data=artifacts/pet-vpet-qa/record-profile'], cwd: root, env: localEnv(), timeout: 30000 });
try {
  await app.context().route(/^https?:\/\//, (route) => route.abort());
  await waitForBoot(app);
  const page = app.context().pages().find((p) => p.url().endsWith('/assistant.html'));
  await page.waitForFunction(() => pet.loaded);
  await page.evaluate(() => window.studyAssistant.show(false));
  const result = await page.evaluate(async () => {
    const recording = document.createElement('canvas');
    recording.width = 552; recording.height = 654;
    const context = recording.getContext('2d');
    let alive = true, caption = '', first, frames = 0;
    const paint = (now) => {
      if (!alive) return;
      first ??= now; frames++;
      context.fillStyle = '#edf1f8'; context.fillRect(0, 0, 552, 654);
      context.fillStyle = '#20334d'; context.font = '24px "Microsoft YaHei UI"';
      context.textAlign = 'center'; context.fillText(caption, 276, 38);
      context.drawImage(document.querySelector('#pet-canvas'), 0, 54, 552, 600);
      requestAnimationFrame(paint);
    };
    requestAnimationFrame(paint);
    const stream = recording.captureStream(60);
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp9', videoBitsPerSecond: 5000000 });
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    const ended = new Promise((resolve) => { recorder.onstop = resolve; });
    recorder.start();
    const segments = [
      ['wave', '招招手', 3100], ['pet', '摸摸头', 3500], ['stretch', '伸个懒腰', 4000],
      ['think', '认真想一想', 1800], ['talk', '一起聊聊天', 1800], ['sleep', '安静打个盹', 2200],
      ['lift', '轻轻提起', 1800], ['land', '落地后回到待机', 1600],
    ];
    for (const [action, label, duration] of segments) {
      caption = label;
      if (action === 'lift') { pet.reset('idle'); pet.drag(12); }
      else if (action === 'land') pet.release();
      else pet.reset(action);
      await new Promise((resolve) => setTimeout(resolve, duration));
    }
    recorder.stop(); await ended; alive = false;
    stream.getTracks().forEach((track) => track.stop());
    return { bytes: Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())), frames, segments,
      method: 'Live production pet canvas captured with MediaRecorder at 60fps. Background and captions added only to the review video.' };
  });
  fs.writeFileSync(inside(output, 'pet-actions.webm'), Buffer.from(result.bytes));
  delete result.bytes;
  fs.writeFileSync(inside(output, 'recording.json'), JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally { await app.close(); }
