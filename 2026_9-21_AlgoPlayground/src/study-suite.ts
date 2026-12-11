import { getLearningStore } from './core/storage/store';

// 仅统一工作台构建注入；宿主关闭窗口前等待学习数据落盘。
Object.defineProperty(window, '__studyToolsFlush', {
  value: () => getLearningStore().flush(),
});
