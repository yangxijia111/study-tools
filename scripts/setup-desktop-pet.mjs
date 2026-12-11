import fs from 'node:fs';
import { inside, run } from './lib.mjs';
const revision = JSON.parse(fs.readFileSync(inside('desktop/companion/upstream.json'), 'utf8')).revision;
const source = inside('vendor/dsh-pet-indesktop');
if (!fs.existsSync(source)) {
  await run('git', ['clone', '--depth', '1', '--filter=blob:none', '--no-checkout',
    'https://github.com/MerZlin/dsh-pet-indesktop.git', source]);
  await run('git', ['-C', source, 'sparse-checkout', 'set', '--no-cone', '/*', '!/android/',
    '!/assets/characters/', '!/assets/big_blue_fat_fish/', '!/docs/screenshots/']);
  await run('git', ['-C', source, 'fetch', '--depth', '1', 'origin', revision]);
  await run('git', ['-C', source, 'checkout', '--detach', revision]);
}
const python = inside('.cache/pet-runtime/venv/Scripts/python.exe');
if (!fs.existsSync(python)) await run('python', ['-m', 'venv', inside('.cache/pet-runtime/venv')]);
await run(python, ['-m', 'pip', 'install', '--cache-dir', inside('.cache/pet-runtime/pip-cache'),
  '-r', inside('vendor/dsh-pet-indesktop/requirements.txt'), 'pyinstaller']);
console.log('桌宠源码与运行环境已准备。启动：node scripts/launch-desktop-pet.mjs');
