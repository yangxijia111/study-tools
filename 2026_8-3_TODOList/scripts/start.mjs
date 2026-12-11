import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { once } from 'node:events';
import { execFile } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const URL = 'http://127.0.0.1:8766';
export const APP_URL = pathToFileURL(path.join(ROOT, 'index.html')).href;

export async function inspectService(endpoint, root = ROOT) {
  try {
    const response = await fetch(`${endpoint}/api/health`, { headers: { Connection: 'close' }, signal: AbortSignal.timeout(2000) });
    if (!response.ok) return 'occupied';
    const info = await response.json();
    const normalize = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
    return info.app === 'FlowTask' && info.mode === 'production' && info.backupSafetyVersion === 1 && typeof info.root === 'string'
      && normalize(info.root) === normalize(root) && info.backupDirectory === path.join(info.root, 'backup')
      ? 'ready' : 'occupied';
  } catch (error) {
    return error.cause?.code === 'ECONNREFUSED' ? 'stopped' : 'occupied';
  }
}

export async function startFlowTask({ openBrowser = true } = {}) {
  const state = await inspectService(URL);
  if (state === 'occupied') {
    throw new Error('8766 端口被其他服务或旧版服务占用。请关闭对应的旧服务窗口，再重新运行 start.bat；不会自动结束其他进程。');
  }
  if (state === 'ready') {
    console.log('FlowTask 已在运行，复用现有服务。');
  } else {
    const { server } = await import('../serve.mjs');
    if (!server.listening) await once(server, 'listening');
  }
  console.log(`页面地址：${APP_URL}`);
  console.log(`备份服务：${URL}`);
  console.log(`自动与手动备份目录：${path.join(ROOT, 'backup')}`);
  if (openBrowser) {
    execFile('explorer.exe', [path.join(ROOT, 'index.html')], { windowsHide: true }, error => {
      if (error) console.log(`未能自动打开浏览器，请手动访问 ${APP_URL}`);
    });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startFlowTask({ openBrowser: !process.argv.includes('--no-browser') }).catch(error => {
    console.error(`启动失败：${error.message}`);
    process.exitCode = 1;
  });
}
