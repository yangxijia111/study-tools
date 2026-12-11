import MathLabClient from '@/app/lab/MathLabClient';
import { AppHeader } from './AppHeader';
export function LabShell():React.JSX.Element {
  return <div className="lab-shell">
    <a className="skip-link" href="#workspace">跳转到工作区</a>
    <AppHeader mode="lab"/>
    <main id="workspace" tabIndex={-1}>
      <div className="intro">
        <div><p className="eyebrow"><span aria-hidden="true">✦</span> 高等数学 · 交互学习</p>
          <h1>从课本知识，<span>到看得见的理解。</span></h1>
          <p>选一个正在学的知识点，跟着提示动手观察。无需先会输入公式。</p></div>
        <div className="intro-orbit" aria-hidden="true"><span>ƒ(x)</span><i/><i/><b>✦</b></div>
      </div>
      <MathLabClient/>
    </main>
    <footer><span><b>MathViz</b> / 为每一次「原来如此」而创造</span><span>本地计算 · 工作区自动保存到本机</span></footer>
  </div>;
}

