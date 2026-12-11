import fs from 'node:fs';
import path from 'node:path';
import { inside, run, localEnv } from './lib.mjs';
const source = inside('vendor/dsh-pet-indesktop');
const output = inside('release/StudyTools-win-x64/resources/companion');
const build = inside('.cache/pet-runtime/build');
fs.mkdirSync(build, { recursive: true });
await run(inside('.cache/pet-runtime/venv/Scripts/python.exe'), ['-m', 'PyInstaller',
  '--noconfirm', '--onedir', '--windowed', '--name', 'AgnesDesktop',
  '--distpath', output, '--workpath', path.join(build, 'work'), '--specpath', build,
  '--paths', source, '--paths', inside('desktop/companion'),
  '--collect-all', 'pet', '--collect-all', 'edge_tts', '--collect-all', 'rapidocr',
  '--collect-all', 'winrt', '--collect-all', 'imageio_ffmpeg',
  '--hidden-import', 'win32ctypes.core.ctypes', '--hidden-import', 'lunar_python',
  '--hidden-import', 'numpy', '--hidden-import', 'onnxruntime', '--hidden-import', 'cv2',
  '--hidden-import', 'omegaconf', '--hidden-import', 'psutil', '--hidden-import', 'certifi',
  '--exclude-module', 'PySide6.QtWebEngineCore', '--exclude-module', 'PySide6.QtWebEngineWidgets',
  '--exclude-module', 'tkinter', '--exclude-module', 'pytest',
  '--add-data', source + '/assets:assets', '--add-data', source + '/resources:resources',
  '--add-data', source + '/LICENSE:licenses/dsh-pet-indesktop',
  '--add-data', source + '/THIRD_PARTY_NOTICES.md:licenses/dsh-pet-indesktop',
  inside('desktop/companion/bootstrap.py')], {
  // Build-time dependency discovery must not pick incompatible ICU/Qt DLLs
  // from unrelated tools (for example Poppler) on the desktop host's PATH.
  env: localEnv({ PYTHONPATH: [source, inside('desktop/companion')].join(path.delimiter),
    PATH: [inside('.cache/pet-runtime/venv/Scripts'),
    path.join(process.env.SystemRoot || 'C:/Windows', 'System32'),
    process.env.SystemRoot || 'C:/Windows'].join(path.delimiter) }),
});
const licenses = path.join(output, 'AgnesDesktop/licenses/python-packages');
fs.cpSync(inside('desktop/companion/licenses'), path.join(output, 'AgnesDesktop/licenses/Qt'), { recursive: true });
const site = inside('.cache/pet-runtime/venv/Lib/site-packages');
for (const entry of fs.readdirSync(site)) {
  if (!entry.endsWith('.dist-info')) continue;
  for (const name of ['licenses', 'LICENSE', 'LICENSE.txt', 'LICENSE.rst', 'COPYING', 'NOTICE']) {
    const origin = path.join(site, entry, name);
    if (fs.existsSync(origin)) fs.cpSync(origin, path.join(licenses, entry, name), { recursive: true });
  }
}
console.log('Agnes 独立桌宠已打包到：' + output);
