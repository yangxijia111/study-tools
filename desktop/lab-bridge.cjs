'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

/** 复用数据结构项目的 Runner，只提供统一宿主中的持久化和 IPC 适配。 */
function registerLabBridge({ ipcMain, dialog, runner, dataDir, isTrusted, getWindow, prepareCompiler = async () => {}, defaultCompiler }) {
  const dbFile = path.join(dataDir, 'cuincstructlab.db');
  let writes = Promise.resolve();
  function handle(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isTrusted(event)) throw new Error('数据结构模块拒绝了不可信请求');
      return fn(...args);
    });
  }
  handle('db:load', async () => {
    await writes;
    try { return new Uint8Array(await fs.readFile(dbFile)); }
    catch (err) { if (err.code === 'ENOENT') return null; throw err; }
  });
  handle('db:save', async (data) => {
    if (!(data instanceof Uint8Array) || data.byteLength > 64 * 1024 * 1024) {
      throw new Error('学习数据库必须是 64MB 以内的二进制数据');
    }
    const operation = writes.then(async () => {
      await fs.mkdir(dataDir, { recursive: true });
      const temporary = `${dbFile}.pending`;
      await fs.writeFile(temporary, Buffer.from(data));
      await fs.rename(temporary, dbFile);
    });
    writes = operation.catch(() => undefined);
    return operation;
  });
  handle('db:reset', async () => {
    const operation = writes.then(() => fs.rm(dbFile, { force: true }));
    writes = operation.catch(() => undefined);
    return operation;
  });
  handle('runner:detect', async (customPath) => {
    if (customPath != null && (typeof customPath !== 'string' || customPath.length > runner.LIMITS.MAX_PATH_CHARS)) {
      throw new Error('编译器路径非法');
    }
    await prepareCompiler();
    if (customPath?.trim()) {
      const selected = customPath.trim();
      let missing = false;
      try { missing = !(await fs.stat(selected)).isFile(); }
      catch (error) {
        if (error.code === 'ENOENT' || error.code === 'ENOTDIR') missing = true;
      }
      // 搬迁后旧路径失效时使用随包编译器，原有设置保留不写回。
      if (missing && defaultCompiler) {
        const bundled = await runner.detectCompiler(defaultCompiler);
        if (bundled.available) return bundled;
      }
      return runner.detectCompiler(customPath);
    }
    return runner.detectCompiler(defaultCompiler);
  });
  handle('runner:compileAndRun', (payload) => {
    const checked = runner.validateRunnerPayload(payload);
    if (!checked.ok) throw new Error(checked.errors.join('；'));
    const v = checked.value;
    return runner.compileAndRun(v.compiler, v.userCode, v.harness, v.cases, v.timeLimitMs);
  });
  handle('app:chooseCompilerPath', async () => {
    const result = await dialog.showOpenDialog(getWindow(), {
      properties: ['openFile'],
      filters: process.platform === 'win32' ? [{ name: '编译器', extensions: ['exe'] }] : [],
    });
    return result.canceled ? null : result.filePaths[0] ?? null;
  });
  return { drain: () => writes, shutdown: () => runner.killAllActive() };
}
module.exports = { registerLabBridge };
