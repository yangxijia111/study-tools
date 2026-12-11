import React from 'react'
import ReactDOM from 'react-dom/client'
import { App } from './App'
import { ErrorBoundary } from './components/ErrorBoundary'
import './styles/global.css'
import './styles/workbench.css'
import '../../../../desktop/ui/design/atmosphere.css'
import './styles/refinement.css'
import { installAtmosphere } from '../../../../desktop/ui/design/atmosphere.js'

installAtmosphere('codebench')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
)
