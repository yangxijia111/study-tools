import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter } from 'react-router-dom';
import { App } from './App';
import './app.css';
import './ui/workbench.css';
import './visualization/renderers/linear.css';
import '../../desktop/ui/design/atmosphere.css';
import { installAtmosphere } from '../../desktop/ui/design/atmosphere.js';

installAtmosphere('structures');

const rootEl = document.getElementById('root');
if (rootEl === null) {
  throw new Error('找不到 #root 挂载点');
}

createRoot(rootEl).render(
  <StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </StrictMode>,
);
