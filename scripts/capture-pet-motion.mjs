import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { root, modules, benchDir, inside, localEnv } from './lib.mjs';
import { waitForBoot } from './wait-for-boot.mjs';

// Capture the production renderer at repeatable timestamps without a model request,
// desktop capture, user profile access, or renderer source modifications.
const argument = (name, fallback) => {
  const inline = process.argv.find((value) => value.startsWith(`--${name}=`));
  if (inline) return inline.slice(name.length + 3);
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
};
const label = argument('label', 'before');
const packaged = process.argv.includes('--packaged');
const check = process.argv.includes('--check');
const preview = process.argv.includes('--preview');
if (!/^[a-z0-9][a-z0-9_-]*$/i.test(label)) throw new Error('Label must contain only letters, digits, _ or -.');
const stepMs = Number(argument('step', '80'));
const durationMs = Number(argument('duration', '3000'));
if (!(stepMs >= 16 && stepMs <= 500 && durationMs >= 1000 && durationMs <= 10000)) throw new Error('Use --step 16..500 and --duration 1000..10000.');
const output = inside('artifacts', 'pet-motion-qa', label);
const storageRoot = packaged ? inside('release', 'StudyTools-win-x64') : root;
const profileRelative = packaged ? '.pet-motion-validation' : 'artifacts/pet-motion-qa/profile';
// Validate even the packaged runtime profile before passing it to Electron.
inside(path.relative(root, path.join(storageRoot, profileRelative)));
const cache = inside('artifacts', 'pet-motion-qa', 'cache');
fs.mkdirSync(output, { recursive: true });
fs.mkdirSync(path.join(cache, 'tmp'), { recursive: true });
const require = createRequire(path.join(root, modules[0].directory, 'package.json'));
const { _electron } = require('playwright');
const benchRequire = createRequire(path.join(benchDir, 'package.json'));
const errors = [];
let application;
const started = Date.now();
try {
  application = await _electron.launch({ executablePath: packaged ? path.join(storageRoot, 'StudyTools.exe') : benchRequire('electron'),
    args: [...(packaged ? [] : [root]), `--study-data=${profileRelative}`], cwd: root,
    env: localEnv({ TEMP: path.join(cache, 'tmp'), TMP: path.join(cache, 'tmp'), TMPDIR: path.join(cache, 'tmp'),
      npm_config_cache: path.join(cache, 'npm'), ELECTRON_CACHE: path.join(cache, 'electron'),
      ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'), PLAYWRIGHT_BROWSERS_PATH: path.join(cache, 'playwright') }),
    timeout: 30000,
  });
  // Block all Internet requests in this isolated validation browser. Loading the
  // local study:// application and bundled sprites remains available.
  await application.context().route(/^https?:\/\//, (route) => route.abort('blockedbyclient'));
  await waitForBoot(application);
  let assistant;
  for (let attempt = 0; attempt < 100; attempt++) {
    assistant = application.context().pages().find((page) => page.url().endsWith('/assistant.html'));
    if (assistant) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  if (!assistant) throw new Error('Production assistant page did not load.');
  assistant.on('pageerror', (error) => errors.push(error.message));
  await assistant.waitForFunction(() => typeof pet !== 'undefined' && pet.loaded === true, { timeout: 20000 });
  await assistant.evaluate(() => {
    window.__motionOriginalRaf = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
    document.querySelector('#pet-stage').hidden = false;
    document.querySelector('#chat').hidden = true;
  });
  // Drain the frame already queued before RAF was paused.
  await new Promise((resolve) => setTimeout(resolve, 80));
  const environment = await assistant.evaluate(() => ({
    userAgent: navigator.userAgent, page: location.href, dimensions: [document.querySelector('#pet-canvas').width, document.querySelector('#pet-canvas').height],
    actions: pet.manifest.actions, frames: pet.frames.length, opticalFlow: Boolean(pet.flow?.ready),
    rigReady: Boolean(pet.rig?.ready), renderer: pet.manifest.renderer || 'legacy-frame-flow',
    animation: window.AgnesAnimation ? { blinkIntervals: window.AgnesAnimation.BLINK_INTERVALS,
      blinkPeriodMs: window.AgnesAnimation.BLINK_PERIOD } : null,
    reducedMotion: pet.reduced?.matches, hidden: document.hidden,
  }));
  const sequences = [];
  for (const action of (process.argv.includes('--puppet') ? ['idle', 'wave', 'think', 'talk', 'pet', 'stretch', 'sleep', 'lift', 'release'] : ['idle', 'wave', 'think', 'talk', 'release'])) {
    const capture = await assistant.evaluate(async ({ action, durationMs, stepMs }) => {
      let clock = 100000;
      Object.defineProperty(performance, 'now', { configurable: true, value: () => clock });
      const canvas = document.querySelector('#pet-canvas');
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (typeof pet.reset === 'function') pet.reset(action === 'release' ? 'idle' : action, clock);
      else {
        pet.action = '__capture_reset';
        pet.last = clock - 16;
        pet.sway = 0;
        pet.dragging = false;
        pet.targetSway = 0;
        pet.set(action === 'release' ? 'idle' : action);
      }
      if (action === 'release') pet.drag(24);
      const active = pet.manifest.actions[action === 'release' ? 'wave' : action];
      const loopMs = (active.durationMs || active.duration || active.frames?.length * active.ms || 0);
      const times = new Set([0, durationMs]);
      for (let t = stepMs; t <= durationMs; t += stepMs) times.add(t);
      // Bracket loop seams, one-shot completion and drag release for comparisons.
      for (const pivot of [loopMs, action === 'release' ? 480 : -100, action === 'release' ? 480 + loopMs : -100]) {
        for (const offset of [-16, -1, 0, 1, 16]) if (pivot + offset >= 0 && pivot + offset <= durationMs) times.add(pivot + offset);
      }
      const blinkSamples = [];
      const animation = window.AgnesAnimation;
      if (animation?.BLINK_INTERVALS && animation.BLINK_PERIOD > 0) {
        for (let cycle = 0; cycle <= durationMs; cycle += animation.BLINK_PERIOD) {
          let endpoint = cycle;
          for (const interval of animation.BLINK_INTERVALS) {
            endpoint += interval;
            for (const [phase, offset] of [['close-start', -180], ['closed-start', -135], ['open-start', -90], ['open-end', 0]]) {
              const timeMs = endpoint + offset;
              if (timeMs >= 0 && timeMs <= durationMs) { times.add(timeMs); blinkSamples.push({ timeMs, phase }); }
            }
          }
        }
      }
      let previous;
      let released = false;
      const frames = [];
      for (const timeMs of [...times].sort((a, b) => a - b)) {
        clock = 100000 + timeMs;
        if (action === 'release' && !released && timeMs >= 480) { pet.release(); released = true; }
        // A real RAF draw can skip <15ms. Reset only this throttle so the same
        // production pose can be inspected on either side of a seam.
        pet.last = clock - Math.max(16, previous ? timeMs - previous.timeMs : 16);
        if ('nextFrameAt' in pet) pet.nextFrameAt = clock;
        pet.draw(clock);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        let minX = canvas.width, minY = canvas.height, maxX = -1, maxY = -1;
        let area = 0, sumX = 0, sumY = 0, changed = 0, totalDiff = 0, alphaXor = 0;
        let shoeMass = 0, shoeX = 0, shoeY = 0, shoePixels = 0;
        for (let p = 0; p < data.length; p += 4) {
          const visible = data[p + 3] >= 32;
          const x = p / 4 % canvas.width, y = Math.floor(p / 4 / canvas.width);
          if (visible) { area++; sumX += x; sumY += y; minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
          const luminance = .2126 * data[p] + .7152 * data[p + 1] + .0722 * data[p + 2];
          if (visible && x >= canvas.width * .33 && x <= canvas.width * .69 && y > canvas.height * .85 && luminance < 100) {
            const mass = data[p + 3] / 255 * (255 - luminance);
            shoeMass += mass; shoeX += x * mass; shoeY += y * mass; shoePixels++;
          }
          if (previous) {
            if (visible !== (previous.data[p + 3] >= 32)) alphaXor++;
            let diff = 0;
            for (let c = 0; c < 4; c++) diff += Math.abs(data[p + c] - previous.data[p + c]);
            totalDiff += diff;
            if (diff > 60) changed++;
          }
        }
        frames.push({ timeMs, action: pet.action, elapsedMs: clock - pet.started,
          pose: typeof pet.poseAt === 'function' ? pet.poseAt(clock) : null, rigReady: Boolean(pet.rig?.ready),
          bbox: area ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null,
          area, centroid: area ? { x: sumX / area, y: sumY / area } : null,
          shoes: { pixels: shoePixels, mass: shoeMass, centroid: shoeMass ? { x: shoeX / shoeMass, y: shoeY / shoeMass } : null },
          deltaMs: previous ? timeMs - previous.timeMs : null,
          meanRgbaDifference: previous ? totalDiff / data.length : null,
          changedPixelRatio: previous ? changed / (canvas.width * canvas.height) : null,
          silhouetteChangeRatio: previous ? alphaXor / (canvas.width * canvas.height) : null,
          image: canvas.toDataURL('image/png').split(',')[1] });
        previous = { data, timeMs };
      }
      delete performance.now;
      const sheet = document.createElement('canvas');
      sheet.width = 4 * 184;
      sheet.height = 3 * 222;
      const sheetCtx = sheet.getContext('2d');
      sheetCtx.fillStyle = '#edf1f8';
      sheetCtx.fillRect(0, 0, sheet.width, sheet.height);
      for (let index = 0; index < 12; index++) {
        const target = durationMs * index / 11;
        const selected = frames.reduce((a, b) => Math.abs(a.timeMs - target) < Math.abs(b.timeMs - target) ? a : b);
        const image = new Image();
        image.src = `data:image/png;base64,${selected.image}`;
        await image.decode();
        const x = index % 4 * 184, y = Math.floor(index / 4) * 222;
        sheetCtx.drawImage(image, x, y + 20, 184, 200);
        sheetCtx.fillStyle = '#182038';
        sheetCtx.font = '13px sans-serif';
        sheetCtx.fillText(`${action} ${selected.timeMs}ms [${selected.action}]`, x + 6, y + 16);
      }
      return { action, loopMs, durationMs, blinkSamples, frames, contact: sheet.toDataURL('image/png').split(',')[1] };
    }, { action, durationMs, stepMs });
    const actionDir = path.join(output, action);
    fs.mkdirSync(actionDir, { recursive: true });
    fs.writeFileSync(path.join(output, `${action}-contact.png`), Buffer.from(capture.contact, 'base64'));
    delete capture.contact;
    for (const frame of capture.frames) {
      frame.file = path.posix.join(action, `${String(frame.timeMs).padStart(5, '0')}.png`);
      fs.writeFileSync(path.join(output, frame.file), Buffer.from(frame.image, 'base64'));
      delete frame.image;
    }
    const comparable = capture.frames.filter((frame) => frame.deltaMs >= stepMs * .7 && frame.deltaMs <= stepMs * 1.3);
    const sorted = comparable.map((frame) => frame.meanRgbaDifference).sort((a, b) => a - b);
    capture.metrics = { medianFrameDifference: sorted[Math.floor(sorted.length / 2)] ?? 0,
      maxFrameDifference: sorted.at(-1) ?? 0,
      areaRange: [Math.min(...capture.frames.map((frame) => frame.area)), Math.max(...capture.frames.map((frame) => frame.area))],
      shoeHorizontalDriftPx: Math.max(...capture.frames.map((frame) => frame.shoes.centroid?.x ?? 0)) - Math.min(...capture.frames.map((frame) => frame.shoes.centroid?.x ?? 0)),
      shortIntervalDiscontinuities: capture.frames.filter((frame) => frame.deltaMs > 0 && frame.deltaMs <= 17)
        .map(({ timeMs, deltaMs, meanRgbaDifference, changedPixelRatio, silhouetteChangeRatio }) =>
          ({ timeMs, deltaMs, meanRgbaDifference, changedPixelRatio, silhouetteChangeRatio })),
      largestChanges: [...capture.frames].filter((frame) => frame.deltaMs > 0)
        .sort((a, b) => b.meanRgbaDifference - a.meanRgbaDifference).slice(0, 6)
        .map(({ timeMs, deltaMs, meanRgbaDifference, silhouetteChangeRatio }) => ({ timeMs, deltaMs, meanRgbaDifference, silhouetteChangeRatio })) };
    sequences.push(capture);
    console.log(`${label}/${action}: ${capture.frames.length} frames, median difference ${capture.metrics.medianFrameDifference.toFixed(2)}, peak ${capture.metrics.maxFrameDifference.toFixed(2)}`);
  }
  const report = { label, packaged, capturedAt: new Date().toISOString(), durationSeconds: (Date.now() - started) / 1000,
    method: 'Production Electron assistant renderer, fixed performance clock, paused RAF, offline and isolated profile. Pixel statistics measure visual discontinuities, not animation frame rate.',
    stepMs, durationMs, environment, errors, sequences };
  fs.writeFileSync(path.join(output, 'capture.json'), JSON.stringify(report, null, 2) + '\n');
  const measurements = sequences.flatMap((sequence) => sequence.frames.filter((frame) => frame.deltaMs > 0 && frame.deltaMs <= 1)
    .map((frame) => ({ action: sequence.action, timeMs: frame.timeMs, deltaMs: frame.deltaMs, changedPixelRatio: frame.changedPixelRatio })));
  const checks = [
    { name: 'No visible pose jump within 1ms', threshold: { changedPixelRatio: .015, maximumDeltaMs: 1 },
      maximumChangedPixelRatio: Math.max(0, ...measurements.map((value) => value.changedPixelRatio)),
      measurements, violations: measurements.filter((value) => value.changedPixelRatio > .015),
      ok: measurements.length > 0 && measurements.every((value) => value.changedPixelRatio <= .015) },
    ...['idle', 'talk'].map((action) => {
      const sequence = sequences.find((value) => value.action === action);
      const present = sequence.frames.every((frame) => frame.shoes.pixels >= 20 && frame.shoes.centroid);
      return { name: `${action}: grounded shoe center stays stable`, action,
        region: { xMin: .33, xMax: .69, yMin: .85, luminanceMaximum: 100 },
        threshold: { horizontalDriftPx: 1.5 }, horizontalDriftPx: sequence.metrics.shoeHorizontalDriftPx,
        minimumShoePixels: Math.min(...sequence.frames.map((frame) => frame.shoes.pixels)),
        ok: present && sequence.metrics.shoeHorizontalDriftPx <= 1.5 };
    }),
  ];
  const checkReport = { label, packaged, enforced: check, ok: checks.every((value) => value.ok), checks };
  fs.writeFileSync(path.join(output, 'checks.json'), JSON.stringify(checkReport, null, 2) + '\n');
  console.log(`Saved ${sequences.reduce((sum, sequence) => sum + sequence.frames.length, 0)} frames to ${path.relative(root, output)} (${report.durationSeconds.toFixed(1)}s)`);
  for (const value of checks) console.log(`${value.ok ? 'PASS' : 'FAIL'} ${value.name}: ${value.horizontalDriftPx !== undefined ? `${value.horizontalDriftPx.toFixed(3)}px` : `${(value.maximumChangedPixelRatio * 100).toFixed(3)}% pixels`}`);
  if (preview) await new Promise((resolve, reject) => {
    const child = spawn('python', [inside('scripts', 'compose-pet-motion-preview.py'), '--label', label],
      { cwd: root, env: localEnv(), stdio: 'inherit', windowsHide: true });
    child.once('error', reject);
    child.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Motion GIF preview failed (${code}).`)));
  });
  if (errors.length) throw new Error(`Renderer errors: ${errors.join('; ')}`);
  if (check && !checkReport.ok) throw new Error(`Motion regression checks failed. See ${path.relative(root, path.join(output, 'checks.json'))}`);
} finally {
  if (application) await application.close();
}
