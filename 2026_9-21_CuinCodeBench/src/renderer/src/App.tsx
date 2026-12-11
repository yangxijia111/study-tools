import { Suspense, lazy, useEffect, useState, useSyncExternalStore } from 'react'
import { HashRouter, Navigate, NavLink, Route, Routes } from 'react-router-dom'
import { ErrorBoundary } from './components/ErrorBoundary'
import { ThemeContext, readTheme } from './lib/theme'
import { readSuiteTheme, subscribeSuiteTheme } from '../../../../desktop/ui/design/suite-theme.js'

/**
 * 应用壳：左侧导航 + 右侧内容区。路由用 HashRouter（file:// 协议兼容）。
 * v1.1 性能：视图按路由懒加载（CodeMirror 仅随练习页加载，显著缩小首屏 bundle）。
 */

const ProblemsView = lazy(() =>
  import('./views/ProblemsView').then((m) => ({ default: m.ProblemsView }))
)
const ProblemEditView = lazy(() =>
  import('./views/ProblemEditView').then((m) => ({ default: m.ProblemEditView }))
)
const PracticeView = lazy(() =>
  import('./views/PracticeView').then((m) => ({ default: m.PracticeView }))
)
const MistakesView = lazy(() =>
  import('./views/MistakesView').then((m) => ({ default: m.MistakesView }))
)
const LearningPathView = lazy(() =>
  import('./views/LearningPathView').then((m) => ({ default: m.LearningPathView }))
)
const ReviewView = lazy(() => import('./views/ReviewView').then((m) => ({ default: m.ReviewView })))
const PracticeSessionView = lazy(() =>
  import('./views/PracticeSessionView').then((m) => ({ default: m.PracticeSessionView }))
)
const DashboardView = lazy(() =>
  import('./views/DashboardView').then((m) => ({ default: m.DashboardView }))
)
const SettingsView = lazy(() =>
  import('./views/SettingsView').then((m) => ({ default: m.SettingsView }))
)

function ViewFallback(): React.JSX.Element {
  return (
    <div className="page">
      <div className="empty-hint">加载中…</div>
    </div>
  )
}

export function App(): React.JSX.Element {
  const [localTheme, setTheme] = useState(readTheme)
  const suiteTheme = useSyncExternalStore(subscribeSuiteTheme, readSuiteTheme)
  const theme = suiteTheme ?? localTheme
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    if (suiteTheme) return
    try { localStorage.setItem('ccbench.theme', theme) } catch { /* Theme remains usable for this session. */ }
  }, [theme, suiteTheme])
  return (
    <ThemeContext.Provider value={theme}>
    <HashRouter>
      <div className="app-layout">
        <aside className="sidebar">
          <div className="sidebar-brand">
            <span className="brand-mark">{'</>'}</span>
            <span className="brand-name">CuinCodeBench</span>
          </div>
          <nav className="sidebar-nav" aria-label="主导航">
            <div className="bench-nav-group" role="group" aria-label="学习与练习">
              <span className="bench-nav-label" aria-hidden="true">学习与练习</span>
              <NavLink to="/problems" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                题库
              </NavLink>
              <NavLink to="/learning" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                学习
              </NavLink>
            </div>
            <div className="bench-nav-group" role="group" aria-label="巩固与回顾">
              <span className="bench-nav-label" aria-hidden="true">巩固与回顾</span>
              <NavLink to="/review" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                复习
              </NavLink>
              <NavLink to="/mistakes" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                错题本
              </NavLink>
              <NavLink to="/dashboard" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                统计
              </NavLink>
            </div>
            <div className="bench-nav-group" role="group" aria-label="工具">
              <span className="bench-nav-label" aria-hidden="true">工具</span>
              <NavLink to="/settings" className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                设置
              </NavLink>
            </div>
          </nav>
          <div className="sidebar-footer">
            <button className="theme-switch" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}>{theme === 'dark' ? '☀ 浅色主题' : '☾ 深色主题'}</button>
          </div>
        </aside>
        <main className="content" id="main-content">
          <ErrorBoundary>
            <Suspense fallback={<ViewFallback />}>
              <Routes>
                <Route path="/" element={<Navigate to="/problems" replace />} />
                <Route path="/problems" element={<ProblemsView />} />
                <Route path="/problems/new" element={<ProblemEditView />} />
                <Route path="/problems/:id/edit" element={<ProblemEditView />} />
                <Route path="/practice/:id" element={<PracticeView />} />
                <Route path="/session/:id" element={<PracticeSessionView />} />
                <Route path="/learning" element={<LearningPathView />} />
                <Route path="/review" element={<ReviewView />} />
                <Route path="/mistakes" element={<MistakesView />} />
                <Route path="/dashboard" element={<DashboardView />} />
                <Route path="/settings" element={<SettingsView />} />
                <Route path="*" element={<div className="page">页面不存在</div>} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </HashRouter>
    </ThemeContext.Provider>
  )
}
