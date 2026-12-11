"use client";

import { useEffect, useRef, useState } from 'react';
import { useLab, useLabStore } from '@/stores/LabProvider';
import { MAX_EXPRESSIONS } from '@/stores/lab-store';

const MODES = [
  { id: 'graph', label: '函数绘图', icon: 'ƒ' },
  { id: 'derivative', label: '导数', icon: '∂' },
  { id: 'integral', label: '积分', icon: '∫' },
  { id: 'limit', label: '极限', icon: 'lim' },
  { id: 'taylor', label: 'Taylor', icon: 'Σ' },
  { id: 'newton', label: 'Newton', icon: '↗' },
  { id: 'geometry', label: '平面几何', icon: '△' },
] as const;
type Mode = typeof MODES[number]['id'];
interface Exploration { title: string; description: string; formula: string; latex: string; mode: Mode; icon: string; keywords: string }
const EXPLORATIONS: Exploration[] = [
  { title: '看见函数的形状', description: '从抛物线开始，建立图像直觉', formula: 'y = x²', latex: 'x^2', mode: 'graph', icon: 'ƒ', keywords: '函数 二次 抛物线 graph' },
  { title: '让波形随你变化', description: '拖动参数，感受振幅的变化', formula: 'y = a sin(x)', latex: String.raw`a\sin(x)`, mode: 'graph', icon: '∿', keywords: '参数 正弦 波动 sin' },
  { title: '理解瞬间的变化', description: '从割线逼近，发现切线的意义', formula: 'f(x) = x²', latex: 'x^2', mode: 'derivative', icon: '∂', keywords: '导数 切线 斜率 derivative' },
  { title: '把微小累积起来', description: '用黎曼和，探索曲线下的面积', formula: '∫ x² dx', latex: 'x^2', mode: 'integral', icon: '∫', keywords: '积分 面积 黎曼 integral' },
  { title: '无限接近的答案', description: '观察函数在原点附近的变化', formula: 'y = sin(x) / x', latex: String.raw`\frac{\sin(x)}{x}`, mode: 'limit', icon: '∞', keywords: '极限 缺口 limit' },
  { title: '用多项式描绘世界', description: '逐步增加阶数，比较近似误差', formula: 'f(x) = sin(x)', latex: String.raw`\sin(x)`, mode: 'taylor', icon: 'Σ', keywords: '泰勒 多项式 逼近 taylor' },
  { title: '一步步找到零点', description: '沿切线迭代，追踪求根过程', formula: 'f(x) = x² − 2', latex: 'x^2-2', mode: 'newton', icon: '↗', keywords: '牛顿 求根 零点 newton' },
  { title: '追踪参数的轨迹', description: '用参数 t，同时控制两个坐标', formula: 'x = cos(t), y = sin(t)', latex: String.raw`x=\cos(t),y=\sin(t)`, mode: 'graph', icon: '◌', keywords: '参数曲线 圆 轨迹 parametric' },
];

export function ExplorePanel({ showLibrary = true }: { showLibrary?: boolean }): React.JSX.Element {
  const store = useLabStore();
  const dialog = useRef<HTMLDialogElement>(null);
  const focusFrame = useRef<number | null>(null);
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState('');
  const mode = useLab(s => MODES.find(m => m.id !== 'graph' && s[m.id].enabled)?.id ?? 'graph');
  const count = useLab(s => s.expressions.length);
  const hasEmpty = useLab(s => s.expressions.some(e => !e.rawLatex.trim()));
  const full = count >= MAX_EXPRESSIONS && !hasEmpty;

  const open = (): void => { setQuery(''); dialog.current?.showModal(); };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setQuery('');
        if (!dialog.current?.open) dialog.current?.showModal();
      }
    };
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('keydown', shortcut);
      if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    };
  }, []);

  const activate = (next: Mode, focus = true): void => {
    const s = store.getState();
    switch (next) {
      case 'graph':
        s.derivativeTo({ enabled: false }); s.integralTo({ enabled: false });
        s.limitTo({ enabled: false }); s.taylorTo({ enabled: false });
        s.newtonTo({ enabled: false }); s.geometryEnabled(false); break;
      case 'geometry': s.geometryEnabled(true); break;
      case 'derivative': s.derivativeTo({ enabled: true }); break;
      case 'integral': s.integralTo({ enabled: true }); break;
      case 'limit': s.limitTo({ enabled: true }); break;
      case 'taylor': s.taylorTo({ enabled: true }); break;
      case 'newton': s.newtonTo({ enabled: true }); break;
    }
    if (focusFrame.current !== null) cancelAnimationFrame(focusFrame.current);
    focusFrame.current = focus ? requestAnimationFrame(() => {
      focusFrame.current = null;
      const panel = document.getElementById(`panel-${next}`);
      panel?.focus({ preventScroll: true });
      panel?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    }) : null;
  };

  const explore = (item: Exploration): void => {
    const current = store.getState();
    let target = current.expressions.find(e => !e.rawLatex.trim())?.id;
    if (!target) {
      if (current.expressions.length >= MAX_EXPRESSIONS) return;
      current.add(); target = store.getState().activeId ?? undefined;
    }
    if (!target) return;
    if (store.getState().expressions.find(e => e.id === target)?.visible === false) current.toggle(target);
    current.activate(target); current.draft(target, item.latex); current.commit(target, item.latex);
    activate(item.mode, false);
    setMessage(`已添加「${item.title}」，可在左侧继续编辑公式与参数。`);
    dialog.current?.close();
  };
  const matches = EXPLORATIONS.filter(item => `${item.title} ${item.description} ${item.formula} ${item.keywords}`.toLowerCase().includes(query.trim().toLowerCase()));

  return <>
    {showLibrary && <><div className="explore-launcher">
      <div className="explore-mark" aria-hidden="true">✦</div>
      <button className="explore-trigger" onClick={open} aria-haspopup="dialog">
        <span><strong>今天，想探索什么？</strong><span>搜索函数、实验，或寻找一个灵感…</span></span>
        <span className="command-key" aria-hidden="true">Ctrl / ⌘ K</span>
        <span className="explore-arrow" aria-hidden="true">↗</span>
      </button>
      <span className="local-label">本地示例库</span>
    </div>
    <div className="exploration-cards" aria-label="快速开始">
      {EXPLORATIONS.slice(0, 4).map((item, index) => <button key={item.title} className={`exploration-card tone-${index}`} onClick={() => explore(item)} disabled={full}>
        <span className="exploration-icon" aria-hidden="true">{item.icon}</span>
        <span><strong>{item.title}</strong><small>{item.description}</small></span><span className="card-arrow" aria-hidden="true">↗</span>
      </button>)}
    </div>
    <p className="explore-feedback" role="status">{full ? '表达式已达 20 条上限，删除一条后即可添加新示例。' : message}</p></>}
    <div className="workspace-navigation">
      <nav className="experiment-nav" aria-label="实验模式">
        {MODES.map(item => <button key={item.id} aria-pressed={mode === item.id} onClick={() => activate(item.id)}><span aria-hidden="true">{item.icon}</span>{item.label}</button>)}
      </nav>
      <a className="space-entry" href="/space">打开三维空间实验室 <span aria-hidden="true">↗</span></a>
    </div>
    <dialog ref={dialog} className="explore-dialog" aria-labelledby="explore-title" aria-describedby="explore-description" onKeyDownCapture={event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dialog.current?.close(); }
    }} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="dialog-heading"><span className="explore-mark" aria-hidden="true">✦</span><div><h2 id="explore-title">探索，从好奇开始</h2><p id="explore-description">搜索精选本地示例，选择后添加到工作区。</p></div><button aria-label="关闭探索面板" onClick={() => dialog.current?.close()}>×</button></div>
      <label className="explore-search"><span aria-hidden="true">⌕</span><input autoFocus type="search" aria-label="搜索探索示例" placeholder="试试「导数」「波形」「Taylor」" value={query} onChange={event => setQuery(event.target.value)}/></label>
      <div className="explore-results">
        <p className="result-caption" role="status">{matches.length ? `${matches.length} 个探索灵感` : '没有找到匹配示例，试试「函数」「积分」或「参数」。'}</p>
        {matches.map(item => <button key={item.title} className="explore-result" disabled={full} onClick={() => explore(item)}><span className="exploration-icon" aria-hidden="true">{item.icon}</span><span><strong>{item.title}</strong><small>{item.description}</small></span><code>{item.formula}</code><span aria-hidden="true">↗</span></button>)}
      </div>
      <div className="dialog-foot"><span>{full ? '表达式已满，请先删除一条。' : '添加新示例，保留已有公式 · 无需联网'}</span><span>Esc 关闭</span></div>
    </dialog>
  </>;
}
