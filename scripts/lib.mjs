import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import { spawn } from 'node:child_process';

export const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const modules = JSON.parse(fs.readFileSync(path.join(root, 'modules.json'), 'utf8'));
export const benchDir = path.join(root, modules.find((m) => m.id === 'codebench').directory);

export function inside(...parts) {
  const target = path.resolve(root, ...parts);
  const relative = path.relative(root, target);
  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw new Error(`路径超出工作空间：${target}`);
  }
  let current = root;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) {
      throw new Error(`工作路径不能通过链接跳转：${current}`);
    }
  }
  return target;
}

export function localEnv(extra = {}) {
  const cache = inside('.cache');
  const temp = inside('.cache', 'tmp');
  fs.mkdirSync(temp, { recursive: true });
  const env = {
    ...process.env,
    TEMP: temp, TMP: temp, TMPDIR: temp,
    npm_config_cache: path.join(cache, 'npm'),
    npm_config_devdir: path.join(cache, 'node-gyp'),
    ELECTRON_CACHE: path.join(cache, 'electron'),
    ELECTRON_BUILDER_CACHE: path.join(cache, 'electron-builder'),
    PLAYWRIGHT_BROWSERS_PATH: path.join(cache, 'playwright'),
    PYTHONDONTWRITEBYTECODE: '1',
    ...extra,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

export function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: root, env: localEnv(), stdio: 'inherit', windowsHide: true,
      ...options,
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${path.basename(command)} ${args.join(' ')} 失败 (${code ?? signal})`));
    });
  });
}

export function nodeTool(directory, packageName, entry, args = [], options = {}) {
  const filename = path.join(inside(directory), 'node_modules', packageName, entry);
  if (!fs.existsSync(filename)) throw new Error(`缺少 ${packageName}，请先运行 npm run setup。`);
  // pnpm uses links inside node_modules. Resolve them, then enforce the same
  // workspace boundary on the real executable rather than allowing external links.
  const executable = inside(path.relative(root, fs.realpathSync(filename)));
  return run(process.execPath, [executable, ...args], { cwd: inside(directory), ...options });
}

export function buildsReady() {
  return modules.every((m) => fs.existsSync(inside(m.directory, m.entry))) &&
    fs.existsSync(inside(modules.find((m) => m.id === 'codebench').directory, 'out-suite/main/study-backend.js'));
}
