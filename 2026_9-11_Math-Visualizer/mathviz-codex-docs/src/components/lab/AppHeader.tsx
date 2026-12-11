import { ThemeToggle } from './ThemeToggle';

export function AppHeader({ mode }: { mode: 'lab' | 'space' }): React.JSX.Element {
  return <header className="app-header">
    <a href="/lab" className="brand" aria-label="MathViz 数学实验室">
      <b aria-hidden="true">∿</b><span>MathViz<small>把抽象，变成直觉</small></span>
    </a>
    <nav className="primary-nav" aria-label="主导航">
      <a href="/lab" aria-current={mode === 'lab' ? 'page' : undefined}><span aria-hidden="true">ƒ</span>二维实验室</a>
      <a href="/space" aria-current={mode === 'space' ? 'page' : undefined}><span aria-hidden="true">◇</span>三维空间</a>
    </nav>
    <span className="header-note"><span aria-hidden="true">◈</span> 你的数学探索空间</span>
    <ThemeToggle />
  </header>;
}
