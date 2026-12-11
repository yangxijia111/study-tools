import { defineConfig, mergeConfig } from 'vite';
import standalone from './vite.config';

export default mergeConfig(standalone, defineConfig({
  plugins: [{
    name: 'study-suite-lifecycle',
    transformIndexHtml: { order: 'pre', handler: () => [{ tag: 'script', attrs: { type: 'module', src: '/src/study-suite.ts' }, injectTo: 'body' }] },
  }],
}));
