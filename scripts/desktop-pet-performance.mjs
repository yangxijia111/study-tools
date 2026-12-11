import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { inside, localEnv } from './lib.mjs';
const require = createRequire(import.meta.url);
const { createDesktopPet } = require('../desktop/pet-desktop.cjs');
process.env.QT_QPA_PLATFORM = 'offscreen';
const pet = createDesktopPet({ appRoot: inside('release/StudyTools-win-x64/resources/app'),
  dataDir: inside('release/StudyTools-win-x64/.desktop-pet-performance/run-' + Date.now()), packaged: true });
try {
  const state = await pet.start();
  const code = 'import psutil,json,sys,time; p=psutil.Process(int(sys.argv[1])); early=p.cpu_percent(interval=3); time.sleep(8); settled=p.cpu_percent(interval=3); print(json.dumps({"pid":p.pid,"durationSeconds":14,"samples":2,"earlyCpuPercent":early,"afterWarmupCpuPercent":settled,"warmupSeconds":8,"rssMiB":round(p.memory_info().rss/1024/1024,2),"qtPlatform":"offscreen","pets":1}))';
  const metrics = JSON.parse(execFileSync(inside('.cache/pet-runtime/venv/Scripts/python.exe'),
    ['-c', code, String(state.runtime.pid)], { env: localEnv(), encoding: 'utf8', windowsHide: true }));
  fs.writeFileSync(inside('artifacts/desktop-pet-qa/performance.json'), JSON.stringify(metrics, null, 2));
  console.log(JSON.stringify(metrics));
} finally { await pet.stop(); }
