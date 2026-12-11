import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import type { LanguageId, ProblemDetail, JudgeResult, LspCompletionItem, LspHoverResult } from '@shared/types'
import type { RunOnceResult } from '@shared/ipc'
import { DEFAULT_SETTINGS, JUDGE_STATUS_META } from '@shared/types'
import { DIFFICULTY_META } from '@shared/ipc'
import { unwrap, ApiError } from '../api/client'
import { MarkdownView } from '../components/MarkdownView'
import { CodeEditor } from '../components/CodeEditor'
import { JudgeResultPanel } from '../components/JudgeResultPanel'
import { RunResultPanel } from '../components/RunResultPanel'
import { HistoryPanel } from '../components/HistoryPanel'
import { useWorkspace } from '../hooks/useWorkspace'

/**
 * 练习页：左题面 / 右编辑器 + 结果（FR-E1–E6、FR-C1、FR-J3）。
 * v1.4：代码编辑态迁入每题工作区（useWorkspace，docs/V1_4_DESIGN.md §1），
 * 附带文件 Tab、实时诊断（LSP/编译器回退）、补全与 hover。
 */

const LANGUAGES: { id: LanguageId; label: string }[] = [
  { id: 'c', label: 'C' },
  { id: 'cpp', label: 'C++' },
  { id: 'python', label: 'Python' }
]

const LSP_BADGE: Record<string, { label: string; cls: string }> = {
  pyright: { label: 'pyright', cls: 'lsp-badge ok' },
  clangd: { label: 'clangd', cls: 'lsp-badge ok' },
  fallback: { label: '语法回退', cls: 'lsp-badge mid' },
  none: { label: '无诊断', cls: 'lsp-badge off' }
}

export function PracticeView(): React.JSX.Element {
  const { id } = useParams()
  return <PracticeContent key={id} id={id} />
}

function PracticeContent({ id }: { id: string | undefined }): React.JSX.Element {
  const navigate = useNavigate()
  const navigationState: unknown = useLocation().state
  const returnSearch = navigationState !== null && typeof navigationState === 'object' &&
    'problemReturnSearch' in navigationState && typeof navigationState.problemReturnSearch === 'string'
    ? navigationState.problemReturnSearch : ''
  const backToProblems = (): void => { void navigate({ pathname: '/problems', search: returnSearch }) }

  const [problem, setProblem] = useState<ProblemDetail | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // v1.2：题库顺序导航（上一题/下一题）与知识点徽章
  const [problemIds, setProblemIds] = useState<string[]>([])
  const [kpNames, setKpNames] = useState<string[]>([])

  const [language, setLanguage] = useState<LanguageId>('python')
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [judging, setJudging] = useState(false)
  const [running, setRunning] = useState(false)
  const [judgeResult, setJudgeResult] = useState<JudgeResult | null>(null)
  const [runResult, setRunResult] = useState<RunOnceResult | null>(null)
  const [customStdin, setCustomStdin] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [showResultTab, setShowResultTab] = useState<'judge' | 'run' | 'history'>('judge')
  const resultBody = useRef<HTMLDivElement>(null)
  const resultHeading = useRef<HTMLHeadingElement>(null)
  const actionLock = useRef(false)
  const mountedRef = useRef(true)
  const [submitted, setSubmitted] = useState<{ signature: string; stdin: string | null } | null>(null)
  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false } }, [])

  const ws = useWorkspace(problem !== null && problem.id === id ? problem.id : '', language)

  // 加载题目 + 设置
  useEffect(() => {
    let alive = true
    if (id === undefined) return
    void (async () => {
      try {
        const [p, s] = await Promise.all([unwrap(window.api.getProblem(id)), unwrap(window.api.getSettings())])
        if (!alive) return
        if (p === null) {
          setLoadError('题目不存在或已被删除')
          return
        }
        setProblem(p)
        setSettings(s)
        // v1.2：知识点徽章（静默加载，失败不阻塞）
        void window.api.getProblemKnowledgePoints(p.id).then((res) => {
          if (alive && res.ok) setKpNames(res.data.map((k) => k.name))
        })
      } catch (e) {
        if (alive) setLoadError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      alive = false
    }
  }, [id])

  // v1.2：题库顺序导航（首切题时拉一次 id 列表）
  useEffect(() => {
    let alive = true
    void unwrap(window.api.listProblems({ keyword: '', difficulty: 'all', tag: 'all' }))
      .then((list) => {
        if (alive) setProblemIds(list.map((x) => x.id))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  const currentIndex = id === undefined ? -1 : problemIds.indexOf(id)

  function goToProblem(delta: number): void {
    const next = problemIds[currentIndex + delta]
    if (next !== undefined) void navigate(`/practice/${next}`, { state: { problemReturnSearch: returnSearch } })
  }

  const entryFile = ws.files.find((f) => f.isEntry) ?? null
  const activeFile = ws.files.find((f) => f.path === ws.activePath) ?? entryFile
  // 判题/运行始终以入口文件为准（多文件模型：入口 = main.c|cpp|py）；附加文件随提交
  const entryCode = entryFile?.content ?? ''
  const extraFiles = ws.files
    .filter((f) => !f.isEntry)
    .map((f) => ({ path: f.path, content: f.content }))
  const signature = JSON.stringify({ language, code: entryCode, files: extraFiles })
  const resultStale = submitted !== null && (submitted.signature !== signature || (submitted.stdin !== null && submitted.stdin !== customStdin))
  const actionBusy = ws.busy || running || judging
  const executionPending = judging ? '正在编译并检查测试用例…' : running ? '正在运行代码…' : ''
  const executionAnnouncement = executionPending || (judgeResult !== null
    ? `判题完成，${JUDGE_STATUS_META[judgeResult.status].label}，通过 ${judgeResult.passedCount} / ${judgeResult.totalCount}`
    : runResult !== null ? '运行结果已更新' : '')

  function selectResultTab(tab: typeof showResultTab): void {
    if (resultBody.current !== null) resultBody.current.scrollTop = 0
    setShowResultTab(tab)
  }

  const completionProvider = useCallback(
    (pos: { line: number; col: number; content: string }): Promise<LspCompletionItem[]> => {
      if (problem === null || activeFile === null) return Promise.resolve([])
      return unwrap(
        window.api.lspComplete(problem.id, language, activeFile.path, pos.line, pos.col, pos.content)
      ).catch(() => [])
    },
    [problem, language, activeFile]
  )

  const hoverProvider = useCallback(
    (pos: { line: number; col: number; content: string }): Promise<LspHoverResult | null> => {
      if (problem === null || activeFile === null) return Promise.resolve(null)
      return unwrap(
        window.api.lspHover(problem.id, language, activeFile.path, pos.line, pos.col, pos.content)
      ).catch(() => null)
    },
    [problem, language, activeFile]
  )

  async function handleJudge(): Promise<void> {
    if (problem === null || problem.id !== id || ws.busy || entryFile === null || actionLock.current) return
    actionLock.current = true
    setSubmitted({ signature, stdin: null })
    setJudging(true)
    setActionError(null)
    setRunResult(null)
    setJudgeResult(null)
    selectResultTab('judge')
    try {
      const result = await unwrap(window.api.judgeSubmit(problem.id, language, entryCode, extraFiles))
      if (mountedRef.current) setJudgeResult(result)
    } catch (e) {
      if (mountedRef.current) setActionError(e instanceof ApiError ? e.message : String(e))
    } finally {
      actionLock.current = false
      if (mountedRef.current) setJudging(false)
    }
  }

  async function handleRun(): Promise<void> {
    if (problem === null || problem.id !== id || ws.busy || entryFile === null || actionLock.current) return
    actionLock.current = true
    setSubmitted({ signature, stdin: customStdin })
    setRunning(true)
    setActionError(null)
    setJudgeResult(null)
    setRunResult(null)
    selectResultTab('run')
    try {
      const result = await unwrap(
        window.api.runOnce({
          language,
          code: entryCode,
          stdin: customStdin,
          timeoutMs: settings.judgeTimeoutDefaultMs,
          files: extraFiles
        })
      )
      if (mountedRef.current) setRunResult(result)
    } catch (e) {
      if (mountedRef.current) setActionError(e instanceof ApiError ? e.message : String(e))
    } finally {
      actionLock.current = false
      if (mountedRef.current) setRunning(false)
    }
  }

  async function handleReset(): Promise<void> {
    if (problem === null || problem.id !== id || ws.busy) return
    if (!window.confirm('确定重置为初始代码？当前修改与自建文件将丢失（判题历史不受影响）。')) return
    await ws.resetWorkspace()
  }

  function handleAddFile(): void {
    if (ws.busy) return
    const path = window.prompt('新文件路径（相对工作区，如 util.h / sub/helper.py）', 'util.h')
    if (path === null || path.trim() === '') return
    void ws.addFile(path.trim())
  }

  function handleRemoveFile(path: string): void {
    if (!window.confirm(`删除文件 ${path}？`)) return
    void ws.removeFile(path)
  }

  const lspBadge = LSP_BADGE[ws.lspStatus?.[language]?.server ?? 'none'] ?? LSP_BADGE['none']
  const activeDiagnostics = activeFile !== null ? (ws.diagnostics[activeFile.path] ?? []) : []

  if (loadError !== null) {
    return (
      <div className="page">
        <div className="alert error">{loadError}</div>
        <button onClick={backToProblems}>返回题库</button>
      </div>
    )
  }
  if (problem === null || problem.id !== id) return <div className="page">加载中…</div>

  return (
    <div className="practice-layout" onKeyDown={(event) => {
      if (event.nativeEvent.isComposing || event.altKey || !(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return
      event.preventDefault()
      if (event.shiftKey) void handleJudge()
      else void handleRun()
    }}>
      <header className="practice-heading">
        <div className="practice-heading-start">
          <button className="back-btn" onClick={backToProblems}>
            ← 题库
          </button>
          <h1 className="problem-panel-title">{problem.title}</h1>
          <span className={`difficulty-label diff-${problem.difficulty}`}>
            {DIFFICULTY_META[problem.difficulty].label}
          </span>
          <button className="practice-editor-jump" onClick={() => document.getElementById('editor-panel-heading')?.focus()}>
            跳到编辑器
          </button>
        </div>
        <div className="problem-nav" role="group" aria-label="相邻题目">
          <button disabled={currentIndex <= 0} onClick={() => goToProblem(-1)}>
            ← 上一题
          </button>
          <span className="problem-nav-pos">{currentIndex >= 0 ? `${currentIndex + 1} / ${problemIds.length}` : ''}</span>
          <button
            disabled={currentIndex < 0 || currentIndex >= problemIds.length - 1}
            onClick={() => goToProblem(1)}
          >
            下一题 →
          </button>
        </div>
      </header>

      <section className="problem-panel" aria-labelledby="problem-panel-heading">
        <h2 id="problem-panel-heading" className="practice-pane-heading">题目说明</h2>
        {kpNames.length > 0 && (
          <div className="problem-knowledge" role="group" aria-label="本题知识点">
            <span className="problem-knowledge-label">知识点</span>
            {kpNames.map((n) => (
              <button key={n} className="kp-badge" onClick={() => void navigate('/learning')} title="查看学习路线">
                {n}
              </button>
            ))}
          </div>
        )}
        <div className="problem-panel-body">
          <MarkdownView text={problem.description} />
          <h3>输入格式</h3>
          <MarkdownView text={problem.inputDesc} />
          <h3>输出格式</h3>
          <MarkdownView text={problem.outputDesc} />
          {problem.samples.length > 0 && <h3>示例</h3>}
          {problem.samples.map((s, i) => (
            <div key={i} className="sample-block">
              <div className="sample-io">
                <span className="sample-label">输入</span>
                <pre>{s.input}</pre>
              </div>
              <div className="sample-io">
                <span className="sample-label">输出</span>
                <pre>{s.output}</pre>
              </div>
              {s.note !== undefined && <div className="sample-note">说明：{s.note}</div>}
            </div>
          ))}
        </div>
      </section>

      <section className="editor-panel" aria-labelledby="editor-panel-heading">
        <div className="editor-toolbar">
          <h2 id="editor-panel-heading" className="practice-pane-heading" tabIndex={-1}>代码编辑器</h2>
          <div className="lang-switch" role="group" aria-label="编程语言">
            {LANGUAGES.map((l) => (
              <button
                key={l.id}
                className={language === l.id ? 'lang-btn active' : 'lang-btn'}
                disabled={actionBusy}
                aria-pressed={language === l.id}
                onClick={() => { setLanguage(l.id); setJudgeResult(null); setRunResult(null); setActionError(null); setSubmitted(null) }}
              >
                {l.label}
              </button>
            ))}
            <span className={lspBadge.cls} title="当前智能编辑供给（设置页可配置 clangd）">
              {lspBadge.label}
            </span>
          </div>
          <div className="editor-file-actions" role="group" aria-label="文件操作">
            {ws.files.length <= 1 && (
              <button disabled={actionBusy} onClick={handleAddFile}>新建文件</button>
            )}
            <button disabled={actionBusy} onClick={() => void handleReset()}>重置代码</button>
          </div>
        </div>

        {/* v1.4：文件 Tab（单文件题目退化为无 Tab，保持 v1.3 观感） */}
        {ws.files.length > 1 && (
          <div className="file-tabs" role="tablist" aria-label="工作区文件">
            {ws.files.map((f) => {
              const count = (ws.diagnostics[f.path] ?? []).filter((d) => d.severity === 'error').length
              return (
                <div
                  key={f.path}
                  role="tab"
                  aria-selected={f.path === ws.activePath}
                  className={f.path === ws.activePath ? 'file-tab active' : 'file-tab'}
                >
                  <button className="file-tab-btn" onClick={() => ws.setActivePath(f.path)} title={f.path}>
                    {f.path}
                    {count > 0 && <span className="file-tab-error" title={`${count} 个错误`}>{count}</span>}
                  </button>
                  {!f.isEntry && (
                    <button
                      className="file-tab-close"
                      aria-label={`删除 ${f.path}`}
                      title={`删除 ${f.path}`}
                      onClick={() => handleRemoveFile(f.path)}
                    >
                      ×
                    </button>
                  )}
                </div>
              )
            })}
            <button className="file-tab-add" disabled={ws.busy} onClick={handleAddFile} title="新建附加文件（如头文件/辅助源文件）">
              +
            </button>
          </div>
        )}

        <div className="editor-area">
          {ws.error !== null && <div className="alert error" role="alert">{ws.error}</div>}
          {!ws.busy && activeFile !== null ? (
            <CodeEditor
              key={activeFile.path}
              value={activeFile.content}
              language={language}
              fontSize={settings.fontSize}
              tabSize={settings.tabSize}
              wordWrap={settings.wordWrap}
              onChange={(value) => ws.updateFile(activeFile.path, value)}
              diagnostics={activeDiagnostics}
              completionProvider={completionProvider}
              hoverProvider={hoverProvider}
            />
          ) : (
            <div className="empty-hint small">正在打开工作区…</div>
          )}
        </div>

        <div className="practice-execution">
          <div className="stdin-row">
            <div className="practice-input-head">
              <label htmlFor="practice-stdin" className="stdin-label">试运行输入</label>
              {problem.samples[0] !== undefined && (
                <button type="button" className="practice-sample-button" onClick={() => setCustomStdin(problem.samples[0].input)}>
                  使用示例输入
                </button>
              )}
            </div>
            <textarea
              id="practice-stdin"
              rows={2}
              value={customStdin}
              aria-label="自定义 stdin 输入" placeholder="可选，填写程序要读取的输入"
              onChange={(e) => setCustomStdin(e.target.value)}
            />
          </div>
          <div className="editor-actions" role="group" aria-label="代码执行">
            <button className="run-action" title="用上方输入试运行（Ctrl+Enter）" aria-keyshortcuts="Control+Enter Meta+Enter" disabled={actionBusy || entryFile === null} onClick={() => void handleRun()}>
              {running ? '运行中…' : '运行'}
              <kbd aria-hidden="true">Ctrl ↵</kbd>
            </button>
            <button className="primary judge" title="提交全部用例（Ctrl+Shift+Enter）" aria-keyshortcuts="Control+Shift+Enter Meta+Shift+Enter" disabled={actionBusy || entryFile === null} onClick={() => void handleJudge()}>
              {judging ? '判题中…' : '判题'}
              <kbd aria-hidden="true">Ctrl ⇧ ↵</kbd>
            </button>
            <button type="button" className="practice-result-jump" onClick={() => resultHeading.current?.focus()}>跳到结果</button>
          </div>
        </div>

        <section className="result-area" aria-labelledby="practice-result-heading">
          <div className="practice-result-head">
            <h2 id="practice-result-heading" className="practice-pane-heading" ref={resultHeading} tabIndex={-1}>执行结果</h2>
            <div className="result-tabs" role="group" aria-label="结果类型">
              <button
                className={showResultTab === 'judge' ? 'tab-btn active' : 'tab-btn'}
                aria-pressed={showResultTab === 'judge'}
                onClick={() => selectResultTab('judge')}
              >
                判题结果
              </button>
              <button
                className={showResultTab === 'run' ? 'tab-btn active' : 'tab-btn'}
                aria-pressed={showResultTab === 'run'}
                onClick={() => selectResultTab('run')}
              >
                运行输出
              </button>
              <button
                className={showResultTab === 'history' ? 'tab-btn active' : 'tab-btn'}
                aria-pressed={showResultTab === 'history'}
                onClick={() => selectResultTab('history')}
              >
                提交历史
              </button>
            </div>
          </div>
          <div className="practice-result-announcement" role="status" aria-atomic="true">{executionAnnouncement}</div>
          <div className="practice-result-body" ref={resultBody} aria-busy={running || judging}>
            {executionPending && <div className="execution-status" aria-hidden="true">{executionPending}</div>}
            {resultStale && (judgeResult !== null || runResult !== null) && <div className="result-stale" role="status">代码或输入已修改，以下是上一次的结果。</div>}
            {actionError !== null && <div className="alert error" role="alert">{actionError}</div>}
            {showResultTab === 'judge' ? (
              judgeResult !== null ? (
                <JudgeResultPanel result={judgeResult} />
              ) : !judging && actionError === null ? (
                <div className="empty-hint small">先用示例试运行，准备好后点击「判题」检查全部用例。</div>
              ) : null
            ) : showResultTab === 'run' ? (
              runResult !== null ? (
                <RunResultPanel result={runResult} />
              ) : !running && actionError === null ? (
                <div className="empty-hint small">点击「运行」查看程序输出。试运行不会计入提交记录。</div>
              ) : null
            ) : (
              <HistoryPanel problemId={problem.id} />
            )}
          </div>
        </section>
      </section>
    </div>
  )
}
