import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import type { ProblemDetail, ReviewContextEntry } from '@shared/types'
import { unwrap } from '../api/client'
import { MarkdownView } from '../components/MarkdownView'
import { formatReviewSchedule, reviewReason, sortReviewContexts } from '@shared/review-context'

export function ProblemReviewContext({ problemId, noteVersion = 0 }: { problemId: string; noteVersion?: number }): React.JSX.Element {
  const navigate = useNavigate()
  const [problem, setProblem] = useState<ProblemDetail | null>(null)
  const [contexts, setContexts] = useState<ReviewContextEntry[]>([])
  const [failedCount, setFailedCount] = useState(0)
  const [loaded, setLoaded] = useState(false)
  const [now, setNow] = useState(0)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    void Promise.all([
      unwrap(window.api.getProblem(problemId)),
      unwrap(window.api.getReviewContextForProblem(problemId)),
      unwrap(window.api.getMistakeNote(problemId))
    ]).then(([nextProblem, context, nextNote]) => {
      if (!alive) return
      setProblem(nextProblem)
      setContexts(sortReviewContexts(context.entries))
      setFailedCount(context.failedSubmissionCount)
      setNow(Date.now())
      setNote(nextNote?.note.trim() ? nextNote.note : null)
      setLoaded(true)
      setError(null)
    }).catch((e: unknown) => {
      if (alive) setError(e instanceof Error ? e.message : String(e))
    })
    return () => { alive = false }
  }, [problemId, noteVersion])

  if (error !== null) return <div className="review-context-error" role="alert">复习说明加载失败：{error}</div>
  if (!loaded) return <div className="review-context-loading" role="status">正在读取原题与复习记录…</div>
  if (problem === null) return <div className="review-context-error">原题不存在或已被删除。</div>

  return (
    <section className="review-context" aria-label={`${problem.title}复习说明`}>
      <div className="review-context-heading"><strong>{problem.title}</strong><button className="primary" onClick={() => void navigate(`/practice/${problemId}`)}>直接回练原题 →</button></div>
      <div className="review-context-reasons">
        <strong>为何复习</strong>
        {failedCount > 0 && <span>已记录判题未通过 {failedCount} 次。</span>}
        {contexts.length === 0 ? <span>未找到现存的题目或关联知识点复习计划。</span> : contexts.map(({ label, item }) => (
          <div key={item.id} className="review-context-schedule">
            <span>{item.targetType === 'problem' ? '来源：错题复习计划' : `来源：关联知识点「${label}」复习计划`}</span>
            <span>{reviewReason(item, now).join('；')}。</span>
            <span>{formatReviewSchedule(item, now)}</span>
          </div>
        ))}
      </div>
      <div className="review-context-note">
        <strong>已有复习备注</strong>
        <p>{note ?? '暂无已保存的错题备注。'}</p>
      </div>
      <details className="review-context-problem">
        <summary>原题内容与来源</summary>
        <div className="review-context-source">
          <span>{problem.isBuiltin ? '来源：内置题库' : '来源：自建或导入题目'}</span>
          {problem.tags.length > 0 && <span>标签：{problem.tags.join('、')}</span>}
        </div>
        <MarkdownView text={problem.description} />
        <h4>输入格式</h4><MarkdownView text={problem.inputDesc} />
        <h4>输出格式</h4><MarkdownView text={problem.outputDesc} />
        <h4>示例</h4>
        {problem.samples.length === 0 ? <p>原题没有示例。</p> : problem.samples.map((sample, index) => (
          <div key={index} className="review-context-sample">
            <span>输入</span><pre>{sample.input}</pre>
            <span>输出</span><pre>{sample.output}</pre>
            {sample.note !== undefined && <p>说明：{sample.note}</p>}
          </div>
        ))}
      </details>
    </section>
  )
}
