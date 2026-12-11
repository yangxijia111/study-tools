import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { root, inside, modules, benchDir, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const { expect } = require('@playwright/test');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const packaged = process.argv.includes('--packaged');
const storage = packaged ? inside('release/StudyTools-win-x64') : root;
const profile = (packaged ? '.pet-idle-validation/' : 'artifacts/pet-idle-profiles/') + Date.now();
const report = inside('artifacts', packaged ? 'pet-idle-packaged' : 'pet-idle-source');
fs.mkdirSync(report, { recursive: true });
let application, page;
const results = [], errors = [];
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const check = async (name, callback) => {
  try { const detail = await callback(); results.push({ name, ok: true, detail }); console.log('PASS ' + name, JSON.stringify(detail)); }
  catch (error) { results.push({ name, ok: false, error: error.message }); throw error; }
};
const state = () => page.evaluate(() => ({ ready: pet.video?.ready, failed: pet.videoError || pet.video?.failed || null,
  time: pet.video?.video.currentTime, duration: pet.video?.video.duration, paused: pet.video?.video.paused,
  width: pet.video?.video.videoWidth, height: pet.video?.video.videoHeight, loop: pet.video?.video.loop,
  muted: pet.video?.video.muted, presented: pet.video?.presentedFrames,
  decoded: pet.video?.video.getVideoPlaybackQuality().totalVideoFrames, documentHidden: document.hidden,
  dropped: pet.video?.video.getVideoPlaybackQuality().droppedVideoFrames,
  src: pet.video?.video.currentSrc, reduced: pet.reduced.matches }));
const dragState = () => page.evaluate(() => ({ ready: pet.dragVideo?.ready,
  failed: pet.dragVideoError || pet.dragVideo?.failed || null,
  time: pet.dragVideo?.video.currentTime, duration: pet.dragVideo?.video.duration, paused: pet.dragVideo?.video.paused,
  loop: pet.dragVideo?.video.loop, muted: pet.dragVideo?.video.muted,
  decoded: pet.dragVideo?.video.getVideoPlaybackQuality().totalVideoFrames,
  src: pet.dragVideo?.video.currentSrc }));
const gameState = () => page.evaluate(() => ({ ready: pet.gameVideo?.ready,
  failed: pet.gameVideoError || pet.gameVideo?.failed || null,
  time: pet.gameVideo?.video.currentTime, duration: pet.gameVideo?.video.duration, paused: pet.gameVideo?.video.paused,
  loop: pet.gameVideo?.video.loop, muted: pet.gameVideo?.video.muted,
  decoded: pet.gameVideo?.video.getVideoPlaybackQuality().totalVideoFrames,
  src: pet.gameVideo?.video.currentSrc }));
const dozeState = () => page.evaluate(() => ({ ready: pet.dozeVideo?.ready,
  failed: pet.dozeVideoError || pet.dozeVideo?.failed || null,
  time: pet.dozeVideo?.video.currentTime, duration: pet.dozeVideo?.video.duration, paused: pet.dozeVideo?.video.paused,
  muted: pet.dozeVideo?.video.muted,
  decoded: pet.dozeVideo?.video.getVideoPlaybackQuality().totalVideoFrames,
  src: pet.dozeVideo?.video.currentSrc }));
const icecreamState = () => page.evaluate(() => ({ ready: pet.icecreamVideo?.ready,
  failed: pet.icecreamVideoError || pet.icecreamVideo?.failed || null,
  time: pet.icecreamVideo?.video.currentTime, duration: pet.icecreamVideo?.video.duration, paused: pet.icecreamVideo?.video.paused,
  muted: pet.icecreamVideo?.video.muted,
  decoded: pet.icecreamVideo?.video.getVideoPlaybackQuality().totalVideoFrames,
  src: pet.icecreamVideo?.video.currentSrc }));
const onceState = key => page.evaluate(key => { const v = pet[key + 'Video'];
  return { ready: v?.ready, failed: pet[key + 'VideoError'] || v?.failed || null,
    time: v?.video.currentTime, paused: v?.video.paused, muted: v?.video.muted,
    decoded: v?.video.getVideoPlaybackQuality().totalVideoFrames,
    src: v?.video.currentSrc }; }, key);
const frame = async name => {
  const png = await page.evaluate(() => {
    const canvas = document.querySelector('#pet-canvas');
    pet.render(canvas, pet.poseAt(performance.now()));
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const buffer = Buffer.from(png, 'base64');
  fs.writeFileSync(path.join(report, name + '.png'), buffer);
  return createHash('sha256').update(buffer).digest('hex');
};
try {
  application = await _electron.launch({ executablePath: packaged ? path.join(storage, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), '--study-data=' + profile], cwd: root, env: localEnv(), timeout: 30000 });
  await waitForBoot(application);
  page = application.context().pages().find(item => item.url().endsWith('/assistant.html'));
  page.on('pageerror', error => errors.push(error.message));
  await application.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setIgnoreMouseEvents(true));
  await page.waitForFunction(() => pet.loaded, { timeout: 25000 });

  await check('真实 Electron 解码透明待机视频，保持原分辨率与静音循环', async () => {
    await expect.poll(async () => (await state()).paused).toBe(false);
    const value = await state();
    assert.equal(value.ready, true); assert.equal(value.failed, null);
    assert.deepEqual([value.width, value.height], [1280, 720]);
    assert(value.muted && value.loop);
    assert(Math.abs(value.duration - 233 / 24) < .1);
    return value;
  });
  await check('实际画面与解码帧持续前进，画布背景透明', async () => {
    const before = await state(), first = await frame('playing-first');
    await pause(1100);
    const after = await state(), second = await frame('playing-second');
    assert(after.decoded > before.decoded + 10); assert.notEqual(first, second);
    const alpha = await page.evaluate(() => {
      const canvas = document.querySelector('#pet-canvas');
      const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let min = 255, max = 0;
      for (let i = 3; i < data.length; i += 4) { min = Math.min(min, data[i]); max = Math.max(max, data[i]); }
      return { min, max, corner: data[3] };
    });
    assert.deepEqual(alpha, { min: 0, max: 255, corner: 0 });
    return { decodedIn1100ms: after.decoded - before.decoded, presentedIn1100ms: after.presented - before.presented,
      droppedIn1100ms: after.dropped - before.dropped, alpha };
  });
  await check('视频真实跨越循环接缝继续播放', async () => {
    await page.evaluate(async () => {
      const video = pet.video.video;
      video.pause();
      await new Promise(resolve => { video.addEventListener('seeked', resolve, { once: true }); video.currentTime = video.duration - .35; });
      await video.play();
    });
    await expect.poll(async () => (await state()).time, { timeout: 4000 }).toBeLessThan(1);
    assert.equal((await state()).paused, false);
    await frame('after-loop');
    return { seamlessLoop: true, time: (await state()).time };
  });
  await check('减少动态效果时使用固定视频首帧，并暂停解码', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect.poll(async () => (await state()).paused).toBe(true);
    await pause(150);
    const first = await frame('reduced-first'); await pause(500); const second = await frame('reduced-second');
    assert.equal(first, second);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect.poll(async () => (await state()).paused).toBe(false);
    return { identicalFrames: true, playbackResumed: true };
  });
  await check('隐藏工作台桌宠暂停视频，重新显示后恢复', async () => {
    await page.evaluate(() => window.studyAssistant.saveSettings({ petVisible: false }));
    await expect.poll(async () => (await state()).paused).toBe(true);
    const at = await state(); await pause(400); const after = await state();
    assert(Math.abs(after.time - at.time) < .05);
    await page.evaluate(() => window.studyAssistant.saveSettings({ petVisible: true }));
    await expect.poll(async () => (await state()).paused).toBe(false);
    return { hiddenPaused: true, timeStable: true, restored: true };
  });
  await check('未提供的动作继续使用同一待机源，不切回旧形象', async () => {
    const source = (await state()).src;
    await page.evaluate(() => pet.interact('pet'));
    await pause(250);
    const value = await state(); assert.equal(value.src, source); assert.equal(value.failed, null); assert.equal(value.paused, false);
    assert.deepEqual(errors, []);
    await frame('final-pet');
    return { sameVideoSource: true, errors };
  });
  await check('拖拽期间切换到拖拽悬空视频，松手恢复待机', async () => {
    const idleSrc = (await state()).src;
    await page.evaluate(() => pet.drag(120));
    await expect.poll(async () => (await dragState()).paused, { timeout: 5000 }).toBe(false);
    const held = await dragState();
    assert.equal(held.ready, true); assert.equal(held.failed, null);
    assert(held.src.endsWith('drag-suspend-v1.webm'), held.src);
    assert(held.loop && held.muted);
    assert(Math.abs(held.duration - 74 / 24) < .05);
    assert.equal((await state()).paused, true);
    const before = await dragState();
    await pause(1100);
    const after = await dragState();
    assert(after.decoded > before.decoded + 10, `拖拽视频解码未推进: ${before.decoded} -> ${after.decoded}`);
    await page.evaluate(async () => {
      const video = pet.dragVideo.video;
      video.pause();
      await new Promise(resolve => { video.addEventListener('seeked', resolve, { once: true }); video.currentTime = video.duration - .35; });
      await video.play();
    });
    await expect.poll(async () => (await dragState()).time, { timeout: 4000 }).toBeLessThan(1);
    assert.equal((await dragState()).paused, false);
    await frame('dragging');
    await page.evaluate(() => pet.release());
    await expect.poll(async () => (await state()).paused, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await dragState()).paused, { timeout: 5000 }).toBe(true);
    assert.equal((await state()).src, idleSrc);
    assert.deepEqual(errors, []);
    return { draggingSrc: held.src, decodedIn1100ms: after.decoded - before.decoded, restoredTo: idleSrc };
  });
  await check('玩游戏机动作切换到游戏视频，状态结束时自动回待机', async () => {
    const idleSrc = (await state()).src;
    // 等上一检查的落地动作（900ms）结束，land 期间会拒绝新的交互。
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('idle');
    const started = await page.evaluate(() => { const ok = pet.interact('game');
      return { ok, action: pet.timeline.action, ready: pet.gameVideo?.ready ?? null,
        failed: pet.gameVideoError || pet.gameVideo?.failed || null,
        resume: pet.timeline.resumeAction, dragging: pet.dragging,
        src: pet.gameVideo?.video.currentSrc ?? null, time: pet.gameVideo?.video.currentTime ?? null }; });
    assert.equal(started.ok, true, `interact('game') 被拒绝: ${JSON.stringify(started)}`);
    assert.equal(started.action, 'game');
    await expect.poll(async () => page.evaluate(() => ({ paused: pet.gameVideo?.video.paused ?? null,
      ready: pet.gameVideo?.ready ?? null, failed: pet.gameVideoError || pet.gameVideo?.failed || null,
      action: pet.timeline.action, entered: pet.gameEntered ?? null,
      selected: pet.activeVideo() === pet.gameVideo ? 'game' : pet.activeVideo() === pet.dragVideo ? 'drag' : 'idle',
      active: pet.gameVideo?.active ?? null, t: pet.gameVideo?.video.currentTime ?? null,
      decoded: pet.gameVideo?.video.getVideoPlaybackQuality().totalVideoFrames ?? null })),
      { timeout: 5000 }).toMatchObject({ paused: false });
    const held = await gameState();
    assert.equal(held.ready, true); assert.equal(held.failed, null);
    assert(held.src.endsWith('game-play-v1.webm'), held.src);
    assert(held.muted);
    assert(Math.abs(held.duration - 241 / 24) < .05);
    assert.equal((await state()).paused, true);
    const before = await gameState();
    await pause(1100);
    const after = await gameState();
    assert(after.decoded > before.decoded + 10, `游戏视频解码未推进: ${before.decoded} -> ${after.decoded}`);
    await frame('gaming');
    // 等状态时长（约 10.04s）结束回 idle；待机视频 src 全程不变，不能作为返回依据。
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 14000 }).toBe('idle');
    await expect.poll(async () => (await state()).paused, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await gameState()).paused, { timeout: 5000 }).toBe(true);
    assert.equal((await state()).src, idleSrc);
    assert.deepEqual(errors, []);
    return { gamingSrc: held.src, decodedIn1100ms: after.decoded - before.decoded, returnedTo: idleSrc };
  });
  await check('闲置超过1分钟自动执行一遍打瞌睡，同一轮闲置不重复', async () => {
    const idleSrc = (await state()).src;
    // 直接交互路径：切换到打瞌睡视频并播放。
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('idle');
    const started = await page.evaluate(() => { const ok = pet.interact('doze');
      return { ok, action: pet.timeline.action, ready: pet.dozeVideo?.ready ?? null,
        failed: pet.dozeVideoError || pet.dozeVideo?.failed || null }; });
    assert.equal(started.ok, true, `interact('doze') 被拒绝: ${JSON.stringify(started)}`);
    await expect.poll(async () => (await dozeState()).paused, { timeout: 5000 }).toBe(false);
    const before = await dozeState();
    await pause(1100);
    const after = await dozeState();
    assert(after.decoded > before.decoded + 10, `打瞌睡视频解码未推进: ${before.decoded} -> ${after.decoded}`);
    await frame('dozing');
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 14000 }).toBe('idle');
    await expect.poll(async () => (await state()).paused, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await dozeState()).paused, { timeout: 5000 }).toBe(true);
    // 自动触发路径：把闲置钟拨回 61 秒前，调度应自动执行一遍打瞌睡。
    // 同时推远待机变化调度，隔离验证打盹分支本身。
    await page.evaluate(() => { pet.lastInteraction = performance.now() - 61000;
      pet.nextIdleAt = performance.now() + 120000; });
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('doze');
    await expect.poll(async () => (await dozeState()).paused, { timeout: 5000 }).toBe(false);
    assert.equal((await state()).paused, true);
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 14000 }).toBe('idle');
    await pause(1500);
    assert.equal(await page.evaluate(() => pet.timeline.action), 'idle', '同一轮闲置内打瞌睡不应重复触发');
    assert.equal(await page.evaluate(() => pet.dozeMark), await page.evaluate(() => pet.lastInteraction));
    // 恢复闲置钟，避免影响后续检查。
    await page.evaluate(() => { pet.lastInteraction = performance.now(); pet.nextIdleAt = performance.now() + 24000; });
    assert.equal((await state()).src, idleSrc);
    assert.deepEqual(errors, []);
    return { dozingDecodedIn1100ms: after.decoded - before.decoded, autoTriggered: true, oncePerIdleEpisode: true };
  });
  await check('吃冰淇淋动作切换播放，重复选择从头重播', async () => {
    const idleSrc = (await state()).src;
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('idle');
    const started = await page.evaluate(() => { const ok = pet.interact('icecream');
      return { ok, action: pet.timeline.action, ready: pet.icecreamVideo?.ready ?? null,
        failed: pet.icecreamVideoError || pet.icecreamVideo?.failed || null }; });
    assert.equal(started.ok, true, `interact('icecream') 被拒绝: ${JSON.stringify(started)}`);
    await expect.poll(async () => (await icecreamState()).paused, { timeout: 5000 }).toBe(false);
    assert.equal((await state()).paused, true);
    await pause(2000);
    const at = (await icecreamState()).time;
    assert(at > .5, `冰淇淋视频应已推进, currentTime=${at}`);
    // 重复选择同一动作：从头重播而不是静默忽略。
    await page.evaluate(() => pet.interact('icecream'));
    await pause(300);
    const restarted = (await icecreamState()).time;
    assert(restarted < at - 1, `重复选择应从头重播: ${at} -> ${restarted}`);
    await frame('icecream');
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 14000 }).toBe('idle');
    await expect.poll(async () => (await state()).paused, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await icecreamState()).paused, { timeout: 5000 }).toBe(true);
    assert.equal((await state()).src, idleSrc);
    assert.deepEqual(errors, []);
    return { restartedFrom: at, currentTimeAfterReselect: restarted, returnedTo: idleSrc };
  });
  await check('害羞与伸懒腰动作播放，跨单次动作切换从头重播', async () => {
    const idleSrc = (await state()).src;
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('idle');
    const started = await page.evaluate(() => { const ok = pet.interact('shy');
      return { ok, action: pet.timeline.action, ready: pet.shyVideo?.ready ?? null,
        failed: pet.shyVideoError || pet.shyVideo?.failed || null }; });
    assert.equal(started.ok, true, `interact('shy') 被拒绝: ${JSON.stringify(started)}`);
    await expect.poll(async () => (await onceState('shy')).paused, { timeout: 5000 }).toBe(false);
    assert.equal((await state()).paused, true);
    await pause(2000);
    const shyAt = (await onceState('shy')).time;
    assert(shyAt > .5, `害羞视频应已推进, currentTime=${shyAt}`);
    // 不等害羞播完直接切伸懒腰：跨单次动作切换应从头重播。
    await page.evaluate(() => pet.interact('stretch'));
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 5000 }).toBe('stretch');
    await pause(300);
    const stretch = await onceState('stretch');
    assert(stretch.paused === false && stretch.time < 1, `伸懒腰应从头播放, currentTime=${stretch.time}`);
    assert.equal((await onceState('shy')).paused, true);
    await frame('stretching');
    await expect.poll(async () => page.evaluate(() => pet.timeline.action), { timeout: 14000 }).toBe('idle');
    await expect.poll(async () => (await state()).paused, { timeout: 5000 }).toBe(false);
    await expect.poll(async () => (await onceState('stretch')).paused, { timeout: 5000 }).toBe(true);
    assert.equal((await state()).src, idleSrc);
    assert.deepEqual(errors, []);
    return { shyAt, stretchRestartedFromZero: true, returnedTo: idleSrc };
  });
} finally {
  if (application) await application.close();
  fs.writeFileSync(path.join(report, 'results.json'), JSON.stringify({ packaged, results, errors }, null, 2));
}
