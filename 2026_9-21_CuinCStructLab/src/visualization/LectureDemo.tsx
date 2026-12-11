import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { VizOpSpec } from '../content/types';
import { buildLectureDemo, lectureDemoUrl } from './lecture-demo';
import { VisualizationShell } from './VisualizationShell';
import { StateRenderer } from './renderers/StateRenderer';

/** 一次只挂载一个播放器，避免课程中多个演示抢占键盘快捷键。 */
export function LectureDemo({ chapter, specs }: { chapter: number; specs: VizOpSpec[] }): React.ReactElement {
  const [selected, setSelected] = useState(0);
  const [run, setRun] = useState(() => buildLectureDemo(specs[0]!));
  const [initialText, setInitialText] = useState(run.initText);
  const [params, setParams] = useState(run.params);
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState(0);
  const [focused, setFocused] = useState(false);
  const container = useRef<HTMLElement>(null);
  const focusButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!focused) return;
    const previous = document.activeElement as HTMLElement | null;
    focusButton.current?.focus();
    const keyboard = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') { event.preventDefault(); setFocused(false); }
      if (event.key !== 'Tab') return;
      const controls = Array.from(container.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), select, textarea') ?? []).filter((item) => item.getClientRects().length > 0);
      const first = controls[0]; const last = controls.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    window.addEventListener('keydown', keyboard);
    return () => { window.removeEventListener('keydown', keyboard); if (previous?.isConnected) previous.focus(); };
  }, [focused]);
  const spec = specs[selected]!;
  const pick = (index: number): void => {
    try {
      const next = buildLectureDemo(specs[index]!);
      setSelected(index); setRun(next); setInitialText(next.initText); setParams(next.params); setError(null); setRunId((n) => n + 1);
    } catch (cause) { setError(String(cause)); }
  };
  const generate = (): void => {
    try {
      const values = initialText.trim() === '' ? [] : initialText.trim().split(/[\s,，]+/).map(Number);
      const next = buildLectureDemo({ ...spec, preset: { ...spec.preset, values, ...params } });
      setRun(next); setError(null); setRunId((n) => n + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
  };
  const edited = initialText !== run.initText || Object.keys(params).some((key) => params[key] !== run.params[key]);
  return <section ref={container} className={`lecture-demo${focused ? ' lecture-demo-focused' : ''}`} aria-label="课堂逐行演示" role={focused ? 'dialog' : 'region'} aria-modal={focused ? true : undefined}>
    <div className="lecture-demo-heading"><div><span className="lecture-eyebrow">跟着伪代码看变化</span><h3>一行代码，一次变化</h3></div><div className="lecture-demo-actions"><button ref={focusButton} type="button" className="btn" aria-expanded={focused} onClick={() => setFocused((before) => !before)}>{focused ? '退出专注演示' : '专注演示'}</button>{focused && <small>Esc 返回课程</small>}<Link to={lectureDemoUrl(chapter, { ...spec, preset: { ...spec.preset, values: run.initText.trim().split(/[\s,]+/).filter(Boolean).map(Number), ...run.params } })}>在完整实验室打开 ↗</Link></div></div>
    <div className="lecture-demo-tabs" role="tablist" aria-label="课堂操作">
      {specs.map((item, i) => <button type="button" key={`${item.op}:${i}`} role="tab" aria-selected={selected === i} onClick={() => pick(i)}>{item.label}</button>)}
    </div>
    <form className="lecture-demo-inputs" onSubmit={(event) => { event.preventDefault(); generate(); }}>
      <label className="lecture-values">初始元素<input aria-label="课堂演示初始元素" value={initialText} onChange={(event) => setInitialText(event.target.value)} placeholder="留空可演示空表" /></label>
      {run.op.params.map((param) => <label key={param.key}>{param.key === 'pos' ? '下标 pos（0 起）' : param.label}<input aria-label={`课堂演示 ${param.key}`} type={param.kind === 'number' ? 'number' : 'text'} step="1" value={params[param.key] ?? ''} onChange={(event) => setParams((before) => ({ ...before, [param.key]: event.target.value }))} /></label>)}
      <button className="btn primary" type="submit">生成演示</button>
      {edited && <span className="lecture-draft-hint">参数已修改，生成后更新演示</span>}
    </form>
    {error && <p className="lecture-error" role="alert">{error}</p>}
    <div className="lecture-trace" key={runId}>
      <VisualizationShell steps={run.result.steps} codeTitle={run.code.title} codeLines={run.code.lines} pseudocode={run.pseudocode}
        beginnerMode={true}
        renderState={(state, highlight, step) => <StateRenderer state={state} highlight={highlight} step={step} initialState={run.initial} finalState={run.result.state} />} />
    </div>
  </section>;
}
