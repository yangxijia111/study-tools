/**
 * 应用根组件：全局布局（顶栏 + 左侧导航 + 主区）与路由。
 */
import { useEffect, useLayoutEffect } from 'react';
import { HashRouter, Route, Routes, useLocation } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Sidebar } from './ui/components/Sidebar';
import { ErrorBoundary } from './ui/components/ErrorBoundary';
import AlgorithmPage from './ui/pages/AlgorithmPage';
import ComparePage from './ui/pages/ComparePage';
import Home from './ui/pages/Home';
import LearnPage from './ui/pages/LearnPage';
import ConceptPage from './ui/pages/ConceptPage';
import GlossaryPage from './ui/pages/GlossaryPage';
import { ChallengesPage, ChallengePlayPage } from './ui/pages/ChallengePage';
import ProgressPage from './ui/pages/ProgressPage';
import ComplexityPage from './ui/pages/ComplexityPage';
import { useTheme } from './ui/hooks/useTheme';
import { useLearningProfile } from './ui/hooks/useLearningProfile';
import { getLearningStore } from './core/storage/store';

/** 路由级错误边界：切换路由（pathname 变化）时自动复位，兜底页不永久占据主区 */
function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  useLayoutEffect(() => {
    const main = document.getElementById('main');
    if (main) main.scrollTop = 0;
  }, [location.pathname]);
  return (
    <ErrorBoundary resetKey={location.pathname}>
      {children}
    </ErrorBoundary>
  );
}

export default function App() {
  const { theme, toggle } = useTheme();
  const profile = useLearningProfile();
  const store = getLearningStore();
  const beginnerMode = profile.settings.beginnerMode;

  // 学习数据：页面隐藏/关闭前立即持久化（平时 300ms 防抖写盘）
  useEffect(() => {
    const store = getLearningStore();
    const flush = () => store.flush();
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', flush);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', flush);
      store.flush();
    };
  }, []);

  return (
    <HashRouter>
      <div className="app-shell">
        <header className="app-header">
          <a className="app-brand" href="#/">
            <span className="app-brand-mark">▶</span> AlgoPlayground
          </a>
          <span className="app-tagline">交互式算法可视化学习平台</span>
          <span className="beginner-mode-summary" aria-live="polite">
            新手模式{beginnerMode ? '已开启：每步提供逐步详解' : '已关闭：显示简明步骤说明'}
          </span>
          <button
            type="button"
            className={`btn btn-icon beginner-toggle${beginnerMode ? ' is-on' : ''}`}
            onClick={() => store.setBeginnerMode(!beginnerMode)}
            aria-pressed={beginnerMode}
            aria-label={beginnerMode ? '切换到标准模式' : '切换到新手模式'}
            title={beginnerMode ? '新手模式已开启：每步显示逐步详解和算法要点，点击关闭' : '新手模式已关闭：点击开启逐步详解和算法要点'}
          >
            🎓 新手模式：{beginnerMode ? '开启' : '关闭'}
          </button>
          <button
            type="button"
            className="btn btn-icon theme-toggle"
            onClick={toggle}
            aria-label={theme === 'dark' ? '切换到浅色主题' : '切换到深色主题'}
            title="切换主题"
          >
            {theme === 'dark' ? '☀️' : '🌙'}
          </button>
        </header>
        <div className="app-body">
          <Sidebar />
          <main className="app-main" id="main">
            <RouteErrorBoundary>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/learn" element={<LearnPage />} />
                <Route path="/learn/concept/:conceptId" element={<ConceptPage />} />
                <Route path="/glossary" element={<GlossaryPage />} />
                <Route path="/challenges" element={<ChallengesPage />} />
                <Route path="/challenges/:challengeId" element={<ChallengePlayPage />} />
                <Route path="/progress" element={<ProgressPage />} />
                <Route path="/complexity" element={<ComplexityPage />} />
                <Route path="/compare" element={<ComparePage />} />
                <Route path="/:category/:algoId" element={<AlgorithmPage />} />
                <Route
                  path="*"
                  element={
                    <div className="page-missing">
                      <h2>页面不存在</h2>
                      <p>请从左侧选择一个算法。</p>
                    </div>
                  }
                />
              </Routes>
            </RouteErrorBoundary>
          </main>
        </div>
      </div>
    </HashRouter>
  );
}
