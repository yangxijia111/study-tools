/**
 * 应用布局：左侧导航 + 顶部条（搜索入口、新手模式开关、主题切换）（UI_UX_SPEC §2）。
 */
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from './AppStore';

const NAV_GROUPS = [
  { name: '学习', items: [
    { to: '/', label: '首页', icon: '⌂' },
    { to: '/course', label: '课程', icon: '▤' },
    { to: '/structures', label: '数据结构', icon: '◫' },
    { to: '/algorithms', label: '算法', icon: '∑' },
  ] },
  { name: '实践', items: [
    { to: '/lab', label: '可视化实验室', icon: '⚗' },
    { to: '/bank', label: '题库', icon: '✎' },
    { to: '/coding', label: '代码练习', icon: '⌨' },
  ] },
  { name: '复习', items: [
    { to: '/wrong-book', label: '错题本', icon: '✗' },
    { to: '/stats', label: '学习统计', icon: '◔' },
  ] },
];

export function AppLayout(): React.ReactElement {
  const { theme, setTheme, beginnerMode, setBeginnerMode, storageError, dismissStorageError } = useAppStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const mobilePage = pathname.split('/')[1] ?? '';
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">C</span>
          <div className="brand-text">
            <strong>CuinCStructLab</strong>
            <span>C 数据结构学习平台</span>
          </div>
        </div>
        <nav className="nav" aria-label="主导航">
          {NAV_GROUPS.map((group) => (
            <div className="structure-nav-group" key={group.name}>
              <span className="structure-nav-label">{group.name}</span>
              {group.items.map((item) => (
                <NavLink key={item.to} to={item.to} end={item.to === '/'} className={({ isActive }) => (isActive ? 'nav-item active' : 'nav-item')}>
                  <span className="nav-icon" aria-hidden="true">{item.icon}</span>
                  {item.label}
                </NavLink>
              ))}
            </div>
          ))}
          <NavLink to="/settings" className={({ isActive }) => `nav-item structure-nav-settings${isActive ? ' active' : ''}`}>
            <span className="nav-icon" aria-hidden="true">⚙</span> 设置
          </NavLink>
        </nav>
        <label className="structure-mobile-nav">
          <span>模块导航</span>
          <select value={`/${mobilePage}`} onChange={(event) => { void navigate(event.target.value); }}>
            {NAV_GROUPS.map((group) => <optgroup label={group.name} key={group.name}>
              {group.items.map((item) => <option key={item.to} value={item.to}>{item.label}</option>)}
            </optgroup>)}
            <option value="/settings">设置</option>
            <option value="/search">搜索</option>
          </select>
        </label>
        <footer className="sidebar-foot">v1.2.0 · 本地学习，无需联网</footer>
      </aside>
      <div className="main-area">
        <header className="topbar">
          <NavLink to="/search" className="topbar-search" aria-label="全局搜索">
            🔍 搜索知识点 / 题目…
          </NavLink>
          <div className="topbar-actions">
            <div className="topbar-mode-control">
              <button
                type="button"
                className={beginnerMode ? 'topbar-toggle on' : 'topbar-toggle'}
                onClick={() => setBeginnerMode(!beginnerMode)}
                aria-label={`新手模式 ${beginnerMode ? '开' : '关'}`}
                aria-pressed={beginnerMode}
                aria-describedby="topbar-beginner-help"
              >
                新手模式 {beginnerMode ? '开' : '关'}
              </button>
              <span className="topbar-help" id="topbar-beginner-help">开启后，数据结构与算法会提供更多步骤解释；选择保存在本机。</span>
            </div>
            <button
              type="button"
              className="topbar-toggle"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              data-standalone-appearance
              title="切换明暗主题"
            >
              {theme === 'dark' ? '☀ 亮色' : '☾ 暗色'}
            </button>
          </div>
        </header>
        {storageError !== null && (
          <div className="storage-error-banner" role="alert">
            ⚠ {storageError}
            <button type="button" className="banner-close" aria-label="关闭" onClick={dismissStorageError}>×</button>
          </div>
        )}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
