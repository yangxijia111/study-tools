import { useEffect, useMemo, useRef, useState } from 'react';
import CodeEditor from './CodeEditor';
import ExecutionSetup from './ExecutionSetup';
import { readDraft, saveDraft } from './draft';
import { useExecutionTheme } from './theme';
import { EXAMPLES, type Example } from '../examples';
import { describeSnapshotContext } from './snapshot-context';
import { PLAYBACK_SPEEDS, nextStep, playButtonAction, prevStep } from './playback';
import { useTracePlayback } from './useTracePlayback';
import type { NativeRun, NativeStep, NativeValue } from './native-runtime';
import './native-runtime.css';

function Value({ value }: { value: NativeValue }) {
  const body = <><strong>{value.name}</strong><code>{value.type}</code><span>{value.value}</span>{value.address && <small>{value.address}</small>}</>;
  return value.children?.length ? <details className="native-value"><summary>{body}</summary><div>{value.children.map((child) => <Value key={child.name} value={child} />)}</div></details> : <div className="native-value">{body}</div>;
}

export function NativeCallStackPanel({ step, resultStatus, lastFrame, running = false, position }: { step?: NativeStep; resultStatus?: string; lastFrame: boolean; running?: boolean; position?: string }) {
  const context = describeSnapshotContext({
    hasSnapshot: step !== undefined,
    running,
    programEndedAtSelectedFrame: lastFrame && resultStatus === 'completed',
    position,
  });
  return (
    <section className="panel" aria-label="调用栈">
      <div className="panel-title">调用栈 <span>{context.title}</span></div>
      <div className="native-values">
        <p className="native-stack-context">{context.description}</p>
        {step?.frames.map((frame, frameIndex) => (
          <details className="native-frame" key={frameIndex}>
            <summary><strong>{frame.function}</strong> · 第 {frame.line} 行</summary>
            {frame.variables.map((value) => <Value key={value.name} value={value} />)}
          </details>
        ))}
        {step && step.frames.length === 0 && <p className="placeholder">此快照没有活动调用帧</p>}
      </div>
    </section>
  );
}

const labels: Record<string, string> = { completed: '执行完成', checked: '编译检查通过', 'compile-error': '编译失败', 'runtime-error': '运行错误', cancelled: '已停止', timeout: '执行超时，进程已结束', 'step-limit': '已达到 1500 步回放上限，进程已结束', 'output-limit': '程序输出超过限制', 'trace-limit': '执行轨迹超过限制', unavailable: '工具链不可用', failed: '执行准备失败', 'debugger-error': '调试器执行失败', 'invalid-trace': '未能生成完整执行轨迹' };
const HELLO_SOURCE = '#include <stdio.h>\nint main(void) {\n    printf("Hello, World!\\n");\n    return 0;\n}\n';

function nativeExampleCode(example: Example) {
  return example.code.includes('#include') ? example.code : '#include <stdio.h>\n' + example.code;
}

export default function NativeApp() {
  const [draft] = useState(readDraft);
  const [source, setSource] = useState(draft?.source ?? HELLO_SOURCE);
  const [exampleId, setExampleId] = useState(draft?.exampleId ?? 'hello');
  const [input, setInput] = useState('');
  const { theme, toggle: toggleTheme } = useExecutionTheme();
  const [saved, setSaved] = useState(true);
  const [running, setRunning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [result, setResult] = useState<NativeRun | null>(null);
  const [check, setCheck] = useState<NativeRun | null>(null);
  const [dirty, setDirty] = useState(false);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(2);
  const sequence = useRef(0);
  const busy = useRef(false);
  const attempt = useRef(0);
  const total = result?.steps.length ?? 0;
  const step = result?.steps[index];
  const finished = result !== null && !running && total > 0 && index === total - 1;
  const locked = running || dirty || total === 0;
  const example = EXAMPLES.find((item) => item.id === exampleId);
  const exampleUnchanged = !!example && (
    source === nativeExampleCode(example) || source === example.code || (exampleId === 'hello' && source === HELLO_SOURCE)
  );
  const diagnostics = check?.diagnostics;
  const errors = useMemo(() => new Map((diagnostics ?? []).filter((d) => d.severity === 'error').map((d) => [d.line, d.message])), [diagnostics]);
  useEffect(() => { setSaved(saveDraft({ source, exampleId })); }, [source, exampleId]);
  useTracePlayback({ index, total, speed, playing, locked, setIndex, setPlaying });
  useEffect(() => () => { void window.cNative?.cancel(sequence.current); }, []);

  async function stop() { setPlaying(false); setStopping(true); await window.cNative?.cancel(sequence.current); }
  async function run(mode: 'run' | 'debug' | 'check') {
    if (busy.current) return;
    busy.current = true; setRunning(true); setStopping(false); setPlaying(false); setCheck(null);
    const id = ++sequence.current, version = attempt.current;
    try {
      const next = await window.cNative!.run({ id, source, input, checkOnly: mode === 'check' });
      if (version !== attempt.current) return;
      setCheck(next);
      if (mode !== 'check' && next.status !== 'compile-error' && next.status !== 'failed' && next.status !== 'unavailable') {
        setResult(next); setIndex(mode === 'debug' ? 0 : Math.max(0, next.steps.length - 1)); setDirty(false);
      }
    } catch (error) {
      if (version === attempt.current) setCheck({ status: 'failed', steps: [], output: '', message: error instanceof Error ? error.message : String(error) });
    } finally { busy.current = false; setRunning(false); setStopping(false); }
  }
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.isComposing) { event.preventDefault(); void run(event.shiftKey ? 'debug' : 'run'); } };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  function edit(value: string) {
    attempt.current++; setSource(value); setDirty(true); setPlaying(false); setCheck(null);
    if (busy.current) void stop();
  }
  function load(id: string) {
    const example = EXAMPLES.find((item) => item.id === id); if (!example) return;
    if (!exampleUnchanged && !confirm('加载示例会替换当前代码，是否继续？')) return;
    edit(nativeExampleCode(example));
    setExampleId(id); setResult(null); setDirty(false); setIndex(0);
  }

  return <div className="app cv-workspace native-workspace">
    <header className="topbar">
      <div className="brand">C Visualizer<span className="brand-subtitle">GCC · GDB 真实执行</span></div>
      <span className={`cv-run-state${running ? ' is-busy' : ''}`} role="status">{running ? '正在编译并采集执行轨迹' : dirty && result ? '结果待更新' : total > 0 ? '回放就绪' : '准备就绪'}</span>
      <button className="theme-toggle" onClick={toggleTheme} aria-label="切换白天 / 黑夜模式">{theme === 'dark' ? '☀️ 白天' : '🌙 黑夜'}</button>
    </header>
    {check && <div className={['completed', 'checked', 'cancelled'].includes(check.status) ? 'native-status' : 'error-banner'} role="status">
      <strong>{labels[check.status] ?? check.status}</strong>{check.exitCode !== undefined && <span> · 程序退出码 {check.exitCode}</span>}
      {diagnostics?.map((d, i) => <div key={i}>第{d.line}行第{d.column}列 [{d.severity}]：{d.message}</div>)}
      {check.message && <pre>{check.message}</pre>}
    </div>}
    {dirty && result && <div className="stale-result-banner" role="status">源码或标准输入已修改，当前回放来自上一次执行。</div>}
    <main className="main-grid">
      <div className="left-col">
        <ExecutionSetup exampleId={exampleId} exampleDescription={exampleUnchanged ? example?.description : undefined} disabled={running} onSelect={load}>
          <button className="primary" onClick={() => void run('run')} disabled={running} title="查看最终结果 · Ctrl+Enter">▶ 运行</button>
          <button onClick={() => void run('debug')} disabled={running} title="从第一步开始回放 · Ctrl+Shift+Enter">🐞 调试</button>
          <button onClick={() => void run('check')} disabled={running}>语法检查</button>
          {running && <button onClick={() => void stop()} disabled={stopping}>{stopping ? '正在停止…' : '■ 停止'}</button>}
        </ExecutionSetup>
        <div className="editor-wrap">
          <div className="editor-heading">
            <strong>main.c</strong>
            <span className={`draft-status${saved ? '' : ' failed'}`} role="status">{saved ? '草稿已保存到本机' : '草稿保存失败，请复制保留代码'}</span>
            <span className="editor-shortcut">Ctrl+Enter 运行 · Ctrl+Shift+Enter 调试</span>
            {example && <button onClick={() => load(exampleId)} disabled={running || exampleUnchanged}>恢复示例</button>}
          </div>
          <CodeEditor value={source} onChange={edit} currentLine={!dirty ? step?.line ?? null : null} errorLines={errors} theme={theme} />
        </div>
        <section className="panel native-input" aria-label="运行输入">
          <label htmlFor="cv-stdin">标准输入 <span>可选，供 scanf 等函数读取</span></label>
          <textarea id="cv-stdin" aria-label="标准输入" rows={2} placeholder="需要输入时，请在运行前填写。" value={input} onChange={(event) => { setInput(event.target.value); attempt.current++; setDirty(true); setCheck(null); if (busy.current) void stop(); }} />
        </section>
        <section className="panel output-panel" aria-label="程序输出">
          <div className="panel-title">程序输出 <span>stdout / stderr</span></div>
          <pre className="native-output">{result ? index === total - 1 ? result.output || '（暂无输出）' : step?.output || '（此时尚无已刷新的输出）' : '（暂无输出）'}</pre>
        </section>
      </div>

      <section className="bottombar cv-replay" aria-label="执行回放">
        <div className="cv-playback-toolbar">
          <div className="cv-playback-label"><span className="cv-status-dot" data-playing={playing || undefined} /><strong>执行回放</strong></div>
          <div className="controls cv-playback-actions" role="group" aria-label="执行回放控制">
            <button disabled={locked} onClick={() => { setPlaying(false); setIndex(0); }}>↻ 重新开始</button>
            <button aria-label="上一步" aria-keyshortcuts="ArrowLeft" disabled={locked || index === 0} onClick={() => { setPlaying(false); setIndex(prevStep); }}>◀ 上一步</button>
            <button className="cv-play-toggle" aria-label={playing ? '暂停' : '播放'} aria-keyshortcuts="Space" disabled={locked || total === 1} onClick={() => {
              const action = playButtonAction(index, total, playing);
              setIndex(action.step);
              setPlaying(action.play);
            }}>{playing ? '⏸ 暂停' : '▶ 播放'}</button>
            <button aria-label="下一步" aria-keyshortcuts="ArrowRight" disabled={locked || index >= total - 1} onClick={() => { setPlaying(false); setIndex(value => nextStep(value, total)); }}>下一步 ▶</button>
          </div>
          <label className="cv-speed"><span>速度</span><select aria-label="播放速度" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
            {PLAYBACK_SPEEDS.map((value) => <option key={value} value={value}>{value} 步/秒</option>)}
          </select></label>
          <span className="native-step" aria-label={total ? `第 ${index + 1} 步，共 ${total} 步` : '暂无执行步骤'}>{total ? `${index + 1} / ${total}` : '0 / 0'}</span>
        </div>
        <div className="cv-timeline-row">
          <span aria-hidden="true">起点</span>
          <input className="timeline" aria-label="执行时间轴" aria-valuetext={total ? `第 ${index + 1} 步，共 ${total} 步` : '运行或调试后可回放'} type="range" min={0} max={Math.max(0, total - 1)} value={index} disabled={locked} onChange={(event) => { setPlaying(false); setIndex(Number(event.target.value)); }} />
          <span aria-hidden="true">{total ? `${total} 步` : '终点'}</span>
        </div>
        {step && !dirty && <div className="cv-step-context">{finished && result?.status === 'completed' ? '执行结束前最后的快照。' : `高亮的第 ${step.line} 行即将执行，右侧显示该步执行前的状态。`}</div>}
      </section>

      <aside className="right-col" aria-label="当前执行状态">
        <section className="panel" aria-label="变量与数组">
          <div className="panel-title">变量与数组 <span>调试器快照</span></div>
          <div className="native-values">
            {step?.frames[0]?.variables.length
              ? step.frames[0].variables.map((value) => <Value key={value.name} value={value} />)
              : <p className="placeholder">{step ? '当前帧没有可显示的变量。' : '调试后点「下一步」，查看变量值与数组元素。'}</p>}
            {step && <small>局部变量可能在初始化前显示内存原值；指针地址不代表其目标仍然有效。</small>}
          </div>
        </section>
        <NativeCallStackPanel step={step} resultStatus={result?.status} lastFrame={finished} running={running} position={`第 ${index + 1} 步`} />
      </aside>
    </main>
  </div>;
}
