import { getDb } from './storage/db';

// 仅统一工作台构建注入；包括防抖写入、文件桥写入在内全部完成后才允许退出。
Object.defineProperty(window, '__studyToolsFlush', {
  value: async () => { await (await getDb()).flush(); },
});
