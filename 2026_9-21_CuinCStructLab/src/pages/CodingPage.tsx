/**
 * 代码练习页（FR-COD）：CodeMirror 编辑器 + 本地判题 + 用例展示 + 无编译器降级。
 * 浏览器模式：可读题/写码/看用例与参考答案；判题需要本地编译器（桌面版或 Node 环境）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import CodeMirror from '@uiw/react-codemirror';
import { cpp } from '@codemirror/lang-cpp';
import { CODING_PROBLEMS } from '../coding/problems';
import type { CodingProblem } from '../coding/problems';
import { detectCompilersWithFallback } from '../runner/runner';
import type { RunnerAvailability } from '../runner/runner';
import { compileAndRun } from '../runner/runner';
import { judgeSubmission } from '../judge/judge';
import type { JudgeOutput } from '../judge/judge';
import { JUDGE_STATUS_LABELS } from '../judge/judge';
import { useAppStore } from '../ui/AppStore';
import { saveSubmission } from '../storage/repos';

export function CodingPage(): React.ReactElement {
  const [params] = useSearchParams();
  const chapterParam = params.get('chapter');
  const { compilerPath } = useAppStore();
  const [problemId, setProblemId] = useState<string | null>(() => {
    if (chapterParam !== null) {
      const first = CODING_PROBLEMS.find((p) => p.chapter === Number(chapterParam));
      if (first !== undefined) return first.id;
    }
    return null;
  });
  const [availability, setAvailability] = useState<RunnerAvailability | null>(null);
  const { withDbRef } = useCodingPersistence();

  // 使用设置页保存的自定义编译器路径（含失效自动回退 PATH 探测）
  useEffect(() => {
    let cancelled = false;
    void detectCompilersWithFallback(compilerPath).then((a) => {
      if (!cancelled) setAvailability(a);
    });
    return () => {
      cancelled = true;
    };
  }, [compilerPath]);

  const problem = problemId === null ? null : (CODING_PROBLEMS.find((p) => p.id === problemId) ?? null);
  const firstProblem = CODING_PROBLEMS[0];

  return (
    <div className="coding-page">
      <aside className="coding-list">
        <h1>代码练习</h1>
        <ol>
          {CODING_PROBLEMS.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                className={problemId === p.id ? 'coding-item active' : 'coding-item'}
                aria-pressed={problemId === p.id}
                onClick={() => setProblemId(p.id)}
              >
                <span className="coding-ch">Ch{p.chapter}</span>
                <span>{p.title}</span>
                <span className="coding-diff">{'★'.repeat(p.difficulty)}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <section className="coding-main" aria-label="编程工作区">
        {availability !== null && !availability.available && (
          <details className="runner-warn coding-compiler-warning">
            <summary>本地判题不可用 · 可先读题和写代码</summary>
            <p>{availability.reason}</p>
            <p className="runner-hint">{availability.installHint}</p>
            <Link to="/settings">打开编译器设置 →</Link>
          </details>
        )}
        {problem === null ? (
          <div className="panel coding-empty">
            <h2>用代码检验理解</h2>
            <p>先阅读题目与函数签名，在编辑器补全 TODO，再运行测试用例。</p>
            <p className="empty-hint">共 {CODING_PROBLEMS.length} 题，也可从题目列表直接选择当前章节。</p>
            {firstProblem && <button type="button" className="btn primary" onClick={() => setProblemId(firstProblem.id)}>打开第 1 道编程题</button>}
          </div>
        ) : (
          <ProblemWorkbench key={problem.id} problem={problem} availability={availability} onPersist={withDbRef} />
        )}
      </section>
    </div>
  );
}

/** 提交记录持久化（失败进 storageError 横幅，绝不静默吞掉） */
function useCodingPersistence(): { withDbRef: (fn: (db: import('../storage/db').AppDatabase) => void) => void } {
  const { withDb } = useAppStore();
  return { withDbRef: withDb };
}

function ProblemWorkbench({
  problem,
  availability,
  onPersist,
}: {
  problem: CodingProblem;
  availability: RunnerAvailability | null;
  onPersist: (fn: (db: import('../storage/db').AppDatabase) => void) => void;
}): React.ReactElement {
  const { theme } = useAppStore();
  const draftKey = `cstructlab.coding.draft.v1.${problem.id}`;
  const [code, setCode] = useState(() => {
    try { return localStorage.getItem(draftKey) ?? problem.template; }
    catch { return problem.template; }
  });
  const [draftSaved, setDraftSaved] = useState(true);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);
  const activeRef = useRef(true);
  const runLock = useRef(false);
  useEffect(() => { activeRef.current = true; return () => { activeRef.current = false; }; }, []);
  const changeCode = (value: string): void => {
    setCode(value);
    try { localStorage.setItem(draftKey, value); setDraftSaved(true); }
    catch { setDraftSaved(false); }
  };
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<JudgeOutput | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showReference, setShowReference] = useState(false);

  const extensions = useMemo(() => [cpp()], []);

  const run = async (): Promise<void> => {
    if (runLock.current) return;
    if (availability === null || !availability.available || availability.compiler === null) {
      setError('本地判题不可用：需要桌面版应用或安装 C 编译器（见左侧安装指引）。');
      return;
    }
    runLock.current = true;
    setRunning(true);
    setSubmittedCode(code);
    setError(null);
    setResult(null);
    try {
      const outcome = await compileAndRun(availability.compiler, code, problem.harness, problem.testCases, problem.timeLimitMs ?? 5000);
      const judged = judgeSubmission({
        compileExitCode: outcome.compileExitCode,
        compileStderr: `${outcome.compileStdout}\n${outcome.compileStderr}`,
        cases: outcome.cases,
        timeLimitMs: problem.timeLimitMs ?? 5000,
      });
      onPersist((db) => saveSubmission(db, problem.id, judged.status, code, JSON.stringify({ passed: judged.passedCount, total: judged.totalCases })));
      if (activeRef.current) setResult(judged);
    } catch (err) {
      if (activeRef.current) setError(err instanceof Error ? err.message : String(err));
    } finally {
      runLock.current = false;
      if (activeRef.current) setRunning(false);
    }
  };

  return (
    <div className="problem-workbench">
        <section className="panel pw-statement">
          <header>
            <h2>{problem.title}</h2>
            <span className="pw-meta">
              第 {problem.chapter} 章 · {'★'.repeat(problem.difficulty)} · {problem.testCases.length} 组用例
            </span>
          </header>
          <pre className="pw-statement-text">{problem.statement}</pre>
          <div className="pw-signature">
            <span>函数签名</span>
            <code>{problem.signature}</code>
          </div>
        </section>
      <div className="pw-right">
        <div className="pw-editor panel">
          <div className="pw-editor-head">
            <span><strong>main.c</strong><small>在 TODO 处补全实现</small></span>
            <button type="button" className="btn primary" onClick={() => void run()} disabled={running || availability === null || !availability.available}>
              {running ? '判题中…' : availability === null ? '检测编译器…' : !availability.available ? '需要 C 编译器' : '▶ 运行判题'}
            </button>
            <button type="button" className="btn" disabled={running} onClick={() => { if (code === problem.template || window.confirm('重置模板将替换本题草稿，是否继续？')) changeCode(problem.template); }}>
              重置模板
            </button>
          </div>
          <div className="coding-save-status" role="status">{draftSaved ? '代码草稿保存在本机，切题或重新打开可继续。' : '草稿保存失败，请复制代码后再离开页面。'}</div>
          <CodeMirror value={code} extensions={extensions} onChange={changeCode} height="420px" theme={theme} basicSetup={{ tabSize: 4 }} />
        </div>

        {error !== null && <div className="pw-error" role="alert">⚠ {error}</div>}

        {result !== null && (
          <section className="panel pw-result">
            {submittedCode !== code && <p className="result-stale" role="status">代码已修改，以下为上一次提交的结果，请重新判题。</p>}
            <header className={result.status === 'accepted' ? 'pw-status ok' : 'pw-status bad'}>
              {JUDGE_STATUS_LABELS[result.status]}
              <span>
                用例 {result.passedCount}/{result.totalCases}
              </span>
            </header>
            {result.status === 'compile_error' && <pre className="pw-compile-msg">{result.compileMessage}</pre>}
            {result.status === 'wrong_answer' && result.failedCase !== null && (
              <div className="pw-wa">
                <p>首个未通过用例：</p>
                <div className="pw-case-body">
                  <div>
                    <strong>输入</strong>
                    <pre>{result.failedCase.stdin}</pre>
                  </div>
                  <div>
                    <strong>Expected</strong>
                    <pre>{result.failedCase.expected === '' ? '（空）' : result.failedCase.expected}</pre>
                  </div>
                  <div>
                    <strong>Actual</strong>
                    <pre>{result.failedCase.actual === '' ? '（空）' : result.failedCase.actual}</pre>
                  </div>
                </div>
                {result.diff !== null && (
                  <p className="pw-diff">
                    第 {result.diff.lineNo} 行：期望「{result.diff.expected}」实际「{result.diff.actual}」
                  </p>
                )}
              </div>
            )}
            {result.status === 'time_limit_exceeded' && <p>超过时间限制（默认 5 秒/用例）。检查是否有死循环。</p>}
            {result.status === 'runtime_error' && (
              <p>
                运行时错误（{result.compileMessage}）。常见原因：野指针解引用、数组越界、除零、递归过深栈溢出。
              </p>
            )}
          </section>
        )}
      </div>
      <section className="panel pw-cases">
        <h3>测试用例与参考</h3>
        <div className="pw-case-list">
          {problem.testCases.map((c, i) => (
            <details key={i} className="pw-case">
              <summary>
                用例 {i + 1}
                {c.explanation !== undefined ? `（${c.explanation}）` : ''}
              </summary>
              <div className="pw-case-body">
                <div><strong>输入</strong><pre>{c.stdin}</pre></div>
                <div><strong>期望输出</strong><pre>{c.expected === '' ? '（空）' : c.expected}</pre></div>
              </div>
            </details>
          ))}
        </div>
        <button type="button" className="btn" aria-expanded={showReference} onClick={() => setShowReference(!showReference)}>
          {showReference ? '隐藏参考答案' : '查看参考答案'}
        </button>
        {showReference && <pre className="pw-reference">{problem.referenceSolution}</pre>}
      </section>
    </div>
  );
}
