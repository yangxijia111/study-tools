import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { registerAll } from './core/registry';
import { allEntries } from './core/algorithms';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import './styles/global.css';
import './styles/workbench.css';
import '../../desktop/ui/design/atmosphere.css';
import { installAtmosphere } from '../../desktop/ui/design/atmosphere.js';

installAtmosphere('algorithms');

registerAll(allEntries);

// 根级边界：顶栏/侧栏等路由边界之外的区域渲染异常时也不白屏（路由内另有可复位的局部边界）
ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
