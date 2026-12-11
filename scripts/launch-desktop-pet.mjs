import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { inside, root, localEnv } from './lib.mjs';

const data = inside(process.env.STUDY_PET_PROFILE || '.study-tools-data/desktop-pet');
const temp = inside('.cache/pet-runtime/tmp');
fs.mkdirSync(temp, { recursive: true });
const python = inside('.cache/pet-runtime/venv/Scripts/python.exe');
if (!fs.existsSync(python)) throw new Error('请先运行 node scripts/setup-desktop-pet.mjs。');
const child = spawn(python, [inside('desktop/companion/bootstrap.py'), ...process.argv.slice(2)], {
  cwd: root, windowsHide: true, stdio: 'inherit',
  env: localEnv({ STUDY_PET_ROOT: root, STUDY_PET_DATA: data,
    PYTHONPATH: [inside('desktop/companion'), inside('vendor/dsh-pet-indesktop')].join(path.delimiter),
    TEMP: temp, TMP: temp, TMPDIR: temp }),
});
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code || 0; });
