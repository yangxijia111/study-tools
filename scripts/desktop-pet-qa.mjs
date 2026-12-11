import fs from 'node:fs';
import path from 'node:path';
import { inside, root, run, localEnv } from './lib.mjs';
const profile = inside('artifacts/desktop-pet-qa', 'run-' + Date.now());
fs.mkdirSync(profile, { recursive: true });
await run(inside('.cache/pet-runtime/venv/Scripts/python.exe'), [inside('scripts/desktop-pet-qa.py')], {
  env: localEnv({ STUDY_PET_ROOT: root, STUDY_PET_DATA: profile, QT_QPA_PLATFORM: 'offscreen', PYTHONIOENCODING: 'utf-8',
    PYTHONPATH: [inside('desktop/companion'), inside('vendor/dsh-pet-indesktop')].join(path.delimiter) }),
});
fs.writeFileSync(inside('artifacts/desktop-pet-qa/latest.json'), JSON.stringify({ profile }, null, 2));
