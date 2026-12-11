// 主应用：布局 + 播放器状态机（Run/Pause/Next/Previous/Restart/跳转）
// v1.2：compile + 解释执行在 Web Worker（RuntimeClient）；主线程只持有
// Checkpoint+Delta 形式的 trace（TraceStore），任意步骤快照按需重建。
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import CodeEditor from './ui/CodeEditor';
import ExecutionSetup from './ui/ExecutionSetup';
import { VariablesPanel, MemoryPanel, CallStackPanel, ControlFlowPanel, OutputPanel } from './ui/Panels';
import { EXAMPLES } from './examples';
import type { CompileError } from './core/errors';
import type { Snapshot } from './core/values';
import { TraceStore } from './core/trace/trace-store';
import { RuntimeClient } from './worker/client';
import { PLAYBACK_SPEEDS, nextStep, prevStep, playButtonAction, timelineValue } from './ui/playback';
import { useTracePlayback } from './ui/useTracePlayback';
import { nextDirtyState, shouldDisablePlayback, shouldDisableRun, visibleCurrentLine, isStaleResult, landingStep, type RunMode } from './ui/run-state';
import { useExecutionTheme } from './ui/theme';
import { readDraft, saveDraft } from './ui/draft';
import { TraceSeek } from './ui/TraceSeek';
import type { NativeSyntaxResult } from './ui/native-syntax';
import './ui/refinement.css';
import NativeApp from './ui/NativeApp';

const EMPTY_SNAPSHOT: Snapshot = { scopes: [], cells: {}, callStack: [], nextAddress: 1, output: '' };

export default function App() {
  return window.cNative ? <NativeApp /> : <LegacyApp />;
}

function LegacyApp() {
  const [draft] = useState(readDraft);
  const [source, setSource] = useState(draft?.source ?? EXAMPLES[4].code);
  const [exampleId, setExampleId] = useState<string>(draft?.exampleId ?? EXAMPLES[4].id);
  const [draftSaved, setDraftSaved] = useState(true);
  const [compileErrors, setCompileErrors] = useState<CompileError[] | null>(null);
  const [nativeResult, setNativeResult] = useState<NativeSyntaxResult | null>(null);
  const [showCheckSuccess, setShowCheckSuccess] = useState(false);
  const [checkingSyntax, setCheckingSyntax] = useState(false);
  const [currentStep, setCurrentStep] = useState(-1); // -1 = 未开始（显示初始快照）
  const [playing, setPlaying] = useState(false);
  const [sourceDirty, setSourceDirty] = useState(false); // 源码相对上一次成功运行已被修改（旧结果 = 上一次运行）
  const [speed, setSpeed] = useState(2);
  const [busy, setBusy] = useState(true); // Worker/解析器预热中
  const [running, setRunning] = useState(false); // 正在执行（Worker 侧）
  const [progress, setProgress] = useState(0); // 已流式接收的步数（运行中显示）
  const [traceFinished, setTraceFinished] = useState(false); // 展示用 trace 已终态（可播放）
  const [parserError, setParserError] = useState<string | null>(null); // Worker/解析器异常提示（致命，禁用运行）
  const [runError, setRunError] = useState<string | null>(null); // 单次运行的意外失败（非致命，可重试）
  const [runMode, setRunMode] = useState<RunMode | null>(null); // 本次运行的方式（运行中用于按钮文案；null = 空闲）
  const { theme, toggle: toggleTheme } = useExecutionTheme();

  // 双 TraceStore：building 接收流式批次；终态后与 display 交换。
  // 编译失败/取消时 building 被丢弃，display 保留上一次完整运行（与 v1.1 旧结果语义一致）
  const displayStoreRef = useRef<TraceStore>(new TraceStore());
  const buildingStoreRef = useRef<TraceStore>(new TraceStore());
  // 运行竞态守卫：只有最新一次 client.run 的回调允许落地（旧 run 的终态一律忽略）
  const runIdRef = useRef(-1);
  const attemptRef = useRef(0);
  const clientRef = useRef<RuntimeClient | null>(null);
  const getClient = useCallback((): RuntimeClient => {
    if (!clientRef.current) clientRef.current = new RuntimeClient();
    return clientRef.current;
  }, []);

  // 预热 Worker（wasm 解析器在 Worker 内初始化）
  useEffect(() => {
    let active = true;
    const client = getClient();
    client
      .ensureReady()
      .then(() => { if (active) setBusy(false); })
      .catch((e: unknown) => {
        if (!active) return;
        console.error('worker 初始化失败', e);
        setParserError('解析器（tree-sitter wasm）加载失败：请检查网络连接后刷新页面重试。');
        setBusy(false);
      });
    return () => { active = false; client.dispose(); };
  }, [getClient]);

  useEffect(() => { setDraftSaved(saveDraft({ source, exampleId })); }, [source, exampleId]);


  const display = displayStoreRef.current;
  // 播放数据面：total 仅在终态后开放（流式中的部分 trace 不可播放）
  const total = traceFinished ? display.length : 0;
  const snapshot: Snapshot = traceFinished
    ? (currentStep < 0 ? display.getInitialSnapshot() ?? EMPTY_SNAPSHOT : display.getSnapshot(currentStep) ?? EMPTY_SNAPSHOT)
    : EMPTY_SNAPSHOT;
  const cur = traceFinished ? display.getStepView(currentStep) : null;
  const busyOrRunning = busy || running;
  const playbackLocked = shouldDisablePlayback({ busy: busyOrRunning, parserError, sourceDirty, total });

  const errorLines = useMemo(() => {
    const m = new Map<number, string>();
    for (const e of nativeResult?.diagnostics ?? []) if (e.severity === 'error') m.set(e.line, e.message);
    for (const e of compileErrors ?? []) m.set(e.line, e.message);
    return m;
  }, [compileErrors, nativeResult]);

  useTracePlayback({ index: currentStep, total, speed, playing, locked: playbackLocked, setIndex: setCurrentStep, setPlaying });

  // 停止当前运行：terminate 硬取消 + 使旧 run 回调失效（building 中间态直接丢弃）
  const stopRun = useCallback(() => {
    attemptRef.current += 1;
    runIdRef.current = -1;
    clientRef.current?.cancelActive();
    setRunning(false);
    setCheckingSyntax(false);
    setRunMode(null);
    setProgress(0);
    buildingStoreRef.current = new TraceStore();
  }, []);

  // 发起一次编译 + 运行：mode = 'run' 直达最终结果，'debug' 停在第 0 步供单步
  const startRun = useCallback(async (mode: RunMode | 'check') => {
    if (shouldDisableRun(busyOrRunning, parserError)) return;
    const attempt = ++attemptRef.current;
    buildingStoreRef.current = new TraceStore();
    setPlaying(false);
    setCompileErrors(null);
    setNativeResult(null);
    setShowCheckSuccess(mode === 'check');
    setRunError(null);
    setRunning(true);
    setCheckingSyntax(true);
    setRunMode(mode === 'check' ? null : mode);
    setProgress(0);
    let check: NativeSyntaxResult;
    try {
      check = window.cSyntax
        ? await window.cSyntax.check(source)
        : { status: 'unavailable', diagnostics: [], message: '当前环境无法使用本机 C 编译器；未进行编译器语法检查。' };
    } catch {
      check = { status: 'failed', diagnostics: [], message: '本机编译器检查失败，请重试。' };
    }
    if (attempt !== attemptRef.current) return;
    setCheckingSyntax(false);
    setNativeResult(check);
    if (mode === 'check' || check.status === 'errors' || check.status === 'failed') {
      setRunning(false);
      setRunMode(null);
      return;
    }
    const rid = getClient().run(source, undefined, {
      onStarted: (initialSnapshot) => {
        if (runIdRef.current !== rid) return; // 已被更新的 run 取代
        buildingStoreRef.current.appendInitial(initialSnapshot, source);
      },
      onBatch: (startIndex, entries) => {
        if (runIdRef.current !== rid) return;
        buildingStoreRef.current.appendBatch(startIndex, entries);
        setProgress(buildingStoreRef.current.length);
      },
      onFinished: (status, output) => {
        if (runIdRef.current !== rid) return;
        const building = buildingStoreRef.current;
        building.finalize(status, output);
        // 终态交换：building 成为新的展示 trace（含 cancelled 的部分结果也可播放）
        displayStoreRef.current = building;
        buildingStoreRef.current = new TraceStore();
        setCurrentStep(landingStep(mode, building.length));
        setTraceFinished(true);
        setSourceDirty((d) => nextDirtyState(d, { type: 'run-success' }));
        setRunning(false);
        setRunMode(null);
      },
      onCompileError: (errors) => {
        if (runIdRef.current !== rid) return;
        // 编译失败：旧 trace 保留但继续标记为旧结果（sourceDirty 不变 → 播放控制保持禁用）
        setCompileErrors(errors);
        setRunning(false);
        setRunMode(null);
      },
      onRunError: (message) => {
        if (runIdRef.current !== rid) return;
        setRunError(message); // 非致命：显示错误但运行按钮保持可用（可重试）
        setRunning(false);
        setRunMode(null);
      },
      onFatalError: (message) => {
        setParserError(message);
        setRunning(false);
        setRunMode(null);
      },
    });
    runIdRef.current = rid;
  }, [source, parserError, busyOrRunning, getClient]);

  // 编辑器输入：源码一旦变化，旧 trace 即为「上一次运行」的结果，停止播放；
  // 若 Worker 正在执行，自动硬取消当前运行（其结果不再适用，任务书 §24）
  const handleSourceChange = useCallback((v: string) => {
    attemptRef.current += 1;
    setSource(v);
    setCompileErrors(null);
    setNativeResult(null);
    setSourceDirty((d) => nextDirtyState(d, { type: 'edit' }));
    setPlaying(false);
    if (running || clientRef.current?.activeRunId != null) stopRun();
  }, [running, stopRun]);

  const loadExample = useCallback((id: string) => {
    const ex = EXAMPLES.find((e) => e.id === id);
    if (!ex) return;
    const current = EXAMPLES.find((e) => e.id === exampleId);
    if (source !== current?.code && !window.confirm('加载示例会替换当前代码，是否继续？')) return;
    setExampleId(id);
    setSource(ex.code);
    setCompileErrors(null);
    setNativeResult(null);
    setRunError(null);
    setCurrentStep(-1);
    setPlaying(false);
    // 上下文整体重置：终止在跑的 run 并丢弃展示 trace（与 v1.1 load-example 语义一致）
    stopRun();
    displayStoreRef.current = new TraceStore();
    setTraceFinished(false);
    setSourceDirty((d) => nextDirtyState(d, { type: 'load-example' }));
  }, [stopRun, source, exampleId]);

  useEffect(() => {
    const onRunKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      event.preventDefault();
      startRun(event.shiftKey ? 'debug' : 'run');
    };
    window.addEventListener('keydown', onRunKey);
    return () => window.removeEventListener('keydown', onRunKey);
  }, [startRun]);

  const canNext = currentStep < total - 1;
  const canPrev = currentStep > 0;
  const lastStep = cur;
  const staleResult = isStaleResult(sourceDirty, traceFinished);
  const example = EXAMPLES.find((item) => item.id === exampleId);

  return (
    <div className="app cv-workspace">
      {/* 顶栏 */}
      <header className="topbar">
        <div className="brand">C Visualizer<span className="brand-subtitle">C 执行可视化</span></div>
        <span className={`cv-run-state${running ? ' is-busy' : ''}`} role="status">{busy ? '正在准备解析器' : parserError ? '解析器不可用' : checkingSyntax ? '正在检查 C 语法' : running ? '正在生成执行轨迹' : staleResult ? '代码已修改 · 结果待更新' : traceFinished ? cur?.status === 'program-end' ? '程序已结束 · 显示结束前最后快照' : '执行轨迹已就绪 · 历史回放' : '准备就绪'}</span>
        <button className="theme-toggle" onClick={toggleTheme} title="切换白天 / 黑夜模式" aria-label="切换白天 / 黑夜模式">
          {theme === 'dark' ? '☀️ 白天' : '🌙 黑夜'}
        </button>
      </header>

      {/* 错误横幅 */}
      {parserError && (
        <div className="error-banner" role="alert">
          {parserError}
        </div>
      )}
      {compileErrors && compileErrors.length > 0 && (
        <div className="error-banner">
          <strong>可视化引擎限制或执行准备错误</strong>
          {compileErrors.map((e, i) => (
            <div key={i}>
              第{e.line}行第{e.column}列：{e.message}
              {e.hint && <span className="hint"> 建议：{e.hint}</span>}
            </div>
          ))}
        </div>
      )}
      {nativeResult && (nativeResult.status !== 'ok' || nativeResult.diagnostics.length > 0 || showCheckSuccess) && (
        <div className={nativeResult.status === 'errors' || nativeResult.status === 'failed' ? 'error-banner' : 'stale-result-banner'} role="status">
          <div>
            <strong>本机编译器检查{nativeResult.compiler ? `（${nativeResult.compiler}）` : ''}：</strong>
            {nativeResult.status === 'ok' && nativeResult.diagnostics.length === 0 ? '通过' : nativeResult.message}
            {nativeResult.diagnostics.map((diagnostic, index) => (
              <div key={index}>第{diagnostic.line}行第{diagnostic.column}列 [{diagnostic.severity}]：{diagnostic.message}</div>
            ))}
            {nativeResult.status === 'errors' && nativeResult.diagnostics.length === 0 ? nativeResult.output : null}
          </div>
        </div>
      )}
      {runError && (
        <div className="error-banner" role="alert">
          {runError}
        </div>
      )}

      {/* 旧结果提示横幅：源码已修改，右侧可视化仍为上一次运行的数据 */}
      {staleResult && (
        <div className="stale-result-banner" role="status">
          <span>⚠ 源码已修改，当前可视化结果来自上一次运行，请重新运行。</span>
          <button className="rerun-btn" onClick={() => startRun('run')} disabled={shouldDisableRun(busyOrRunning, parserError)} title="用当前源码重新编译并运行（直达最终结果）">
            重新运行
          </button>
        </div>
      )}

      {/* 主区域 */}
      <main className="main-grid">
        <div className="left-col">
          <ExecutionSetup exampleId={exampleId} exampleDescription={example?.code === source ? example.description : undefined} onSelect={loadExample}>
            <button className="primary" onClick={() => startRun('run')} disabled={shouldDisableRun(busyOrRunning, parserError)} title="编译并运行，直接展示最终结果 · Ctrl+Enter">
              {running && runMode === 'run' ? '运行中…' : '▶ 运行'}
            </button>
            <button onClick={() => startRun('debug')} disabled={shouldDisableRun(busyOrRunning, parserError)} title="编译并调试：从第 1 步开始，用「下一步」逐条执行 · Ctrl+Shift+Enter">
              {running && runMode === 'debug' ? '调试中…' : '🐞 调试'}
            </button>
            <button onClick={() => startRun('check')} disabled={shouldDisableRun(busyOrRunning, parserError)} title="使用本机 C 编译器检查当前源码">语法检查</button>
            {running && <button onClick={stopRun} title="停止当前执行">■ 停止</button>}
          </ExecutionSetup>
          <div className="editor-wrap">
            <div className="editor-heading">
              <strong>main.c</strong>
              <span className={draftSaved ? 'draft-status' : 'draft-status failed'} role="status">{draftSaved ? '草稿已保存到本机' : '草稿保存失败，请保留当前页面并复制代码'}</span>
              <span className="editor-shortcut">Ctrl+Enter 运行 · Ctrl+Shift+Enter 调试</span>
              <button onClick={() => loadExample(exampleId)} disabled={running} title="恢复当前示例的初始代码">恢复示例</button>
            </div>
            <CodeEditor
              value={source}
              onChange={handleSourceChange}
              currentLine={visibleCurrentLine(sourceDirty, cur)}
              errorLines={errorLines}
              theme={theme}
            />
          </div>
          <OutputPanel snap={snapshot} />
          <ControlFlowPanel records={display.getRecords()} currentStep={traceFinished ? currentStep : -1} />
        </div>

        <section className="bottombar cv-replay" aria-label="执行回放">
          <div className="cv-playback-toolbar">
            <div className="cv-playback-label"><span className="cv-status-dot" data-playing={playing || undefined} /><strong>执行回放</strong></div>
            <div className="controls cv-playback-actions" role="group" aria-label="执行回放控制">
              <button onClick={() => { setPlaying(false); setCurrentStep(0); }} disabled={playbackLocked || currentStep <= 0} title="重新开始">↻ 重新开始</button>
              <button aria-label="上一步" aria-keyshortcuts="ArrowLeft" onClick={() => { setPlaying(false); setCurrentStep((s) => prevStep(s)); }} disabled={playbackLocked || !canPrev} title="上一步 · ←">◀ 上一步</button>
              <button className="cv-play-toggle" aria-label={playing ? '暂停' : '播放'} aria-keyshortcuts="Space" onClick={() => {
                const action = playButtonAction(currentStep, total, playing);
                setCurrentStep(action.step);
                setPlaying(action.play);
              }} disabled={playbackLocked || (total === 1 && currentStep >= 0)} title="播放 / 暂停 · 空格">{playing ? '⏸ 暂停' : '▶ 播放'}</button>
              <button aria-label="下一步" aria-keyshortcuts="ArrowRight" onClick={() => { setPlaying(false); setCurrentStep((s) => nextStep(s, total)); }} disabled={playbackLocked || !canNext} title="下一步 · →">下一步 ▶</button>
            </div>
            <label className="cv-speed"><span>速度</span><select value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title="播放速度" aria-label="播放速度（步/秒）">
              {PLAYBACK_SPEEDS.map((s) => <option key={s} value={s}>{s} 步/秒</option>)}
            </select></label>
            <div className="step-indicator">{running ? `正在执行… 已生成 ${progress} 步` : currentStep >= 0 ? `第 ${currentStep + 1} / ${total} 步` : `共 ${total} 步`}</div>
            <TraceSeek key={playbackLocked ? 'locked' : 'ready'} currentStep={currentStep} total={total} disabled={playbackLocked} onSeek={(step) => { setPlaying(false); setCurrentStep(step); }} />
          </div>
          {cur && <div className={`step-desc${lastStep?.status === 'runtime-error' ? ' error' : ''}${lastStep?.status === 'step-limit' || lastStep?.status === 'time-limit' ? ' warn' : ''}`}>
            {cur.description}
            {cur.evalTrace && cur.evalTrace.length > 0 && (
              <div className="eval-trace">
                {cur.evalTrace.map((t, i) => (
                  t.kind === 'eval'
                    ? <span key={i} className="trace-item">{t.text} → {formatTraceValue(t.value)}</span>
                    : <span key={i} className="trace-item skipped">{t.text}（未执行：{t.reason}）</span>
                ))}
              </div>
            )}
          </div>}
          <div className="cv-timeline-row"><span aria-hidden="true">起点</span><input
            type="range"
            min={0}
            max={Math.max(0, total - 1)}
            value={timelineValue(currentStep)}
            onChange={(e) => { setPlaying(false); setCurrentStep(Number(e.target.value)); }}
            disabled={playbackLocked}
            className="timeline"
            aria-label="执行时间轴"
            aria-valuetext={currentStep >= 0 ? `第 ${currentStep + 1} 步，共 ${total} 步` : '运行或调试后可回放'}
            title="拖动跳转到任意步骤"
          /><span aria-hidden="true">{total > 0 ? `${total} 步` : '终点'}</span></div>
        </section>

        <aside className="right-col" aria-label="当前执行状态">
          <VariablesPanel snap={snapshot} changedAddresses={cur?.changed.addresses ?? []} />
          <MemoryPanel snap={snapshot} changedAddresses={cur?.changed.addresses ?? []} />
          <CallStackPanel snap={snapshot} step={cur} running={running} hasSnapshot={traceFinished} position={cur ? `第 ${currentStep + 1} 步` : '初始状态'} />
        </aside>
      </main>
    </div>
  );
}

function formatTraceValue(v: { type: string; value: number }): string {
  if (v.type === 'char') return `'${String.fromCharCode(v.value)}'`;
  if (v.type === 'pointer') return v.value === 0 ? 'NULL' : `#${v.value}`;
  return String(v.value);
}
