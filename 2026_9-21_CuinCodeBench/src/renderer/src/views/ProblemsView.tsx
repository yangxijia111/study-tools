import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { DIFFICULTY_META } from '@shared/ipc'
import type { Difficulty, KnowledgePoint, Problem } from '@shared/types'
import { useApiData, unwrap, ApiError } from '../api/client'
import { TEXTBOOK_TAG, orderProblems, type ProblemSort } from './problem-order'

/**
 * 题库列表页：搜索 / 难度筛选 / 标签筛选 / 新建 / 导入导出 / 删除（FR-P3–P5）。
 * v1.2：随机练习入口（按难度/标签/知识点/范围组题）。
 */
export function ProblemsView(): React.JSX.Element {
  const [params, setParams] = useSearchParams()
  const keyword = params.get('q') ?? ''
  const rawDifficulty = params.get('difficulty')
  const difficulty: Difficulty | 'all' = rawDifficulty === 'easy' || rawDifficulty === 'medium' || rawDifficulty === 'hard' ? rawDifficulty : 'all'
  const tag = params.get('tag') ?? 'all'
  const rawSort = params.get('sort')
  const sort: ProblemSort = rawSort === 'difficulty-desc' || rawSort === 'updated' ? rawSort : 'difficulty'
  const [searchKeyword, setSearchKeyword] = useState(keyword)
  useEffect(() => { const timer = setTimeout(() => setSearchKeyword(keyword), 180); return () => clearTimeout(timer) }, [keyword])
  const setFilter = (key: string, value: string): void => {
    setParams((previous) => { const next = new URLSearchParams(previous); if (!value || value === 'all') next.delete(key); else next.set(key, value); return next }, { replace: true })
  }
  const [actionError, setActionError] = useState<string | null>(null)
  const [randomOpen, setRandomOpen] = useState(false)
  const [randomBusy, setRandomBusy] = useState(false)
  const [randDiff, setRandDiff] = useState<Difficulty | 'all'>('all')
  const [randScope, setRandScope] = useState<'all' | 'unsolved' | 'mistakes' | 'weak'>('all')
  const [randSize, setRandSize] = useState(10)
  const kpFilter = params.get('knowledge') ?? 'all'
  const navigate = useNavigate()

  const problems = useApiData<Problem[]>(
    () => window.api.listProblems({ keyword: searchKeyword, difficulty, tag, knowledgePointId: kpFilter }),
    [searchKeyword, difficulty, tag, kpFilter]
  )
  const tags = useApiData<string[]>(() => window.api.listTags(), [])
  const kps = useApiData<KnowledgePoint[]>(() => window.api.listAllKnowledgePoints(), [])
  const activeFilters = [
    ...(keyword ? [{ key: 'q', label: `搜索：${keyword}` }] : []),
    ...(difficulty !== 'all' ? [{ key: 'difficulty', label: `难度：${DIFFICULTY_META[difficulty].label}` }] : []),
    ...(tag !== 'all' ? [{ key: 'tag', label: `标签：${tag}` }] : []),
    ...(kpFilter !== 'all' ? [{ key: 'knowledge', label: `知识点：${kps.data?.find((k) => k.id === kpFilter)?.name ?? kpFilter}` }] : [])
  ]

  async function handleStartRandom(): Promise<void> {
    setRandomBusy(true)
    setActionError(null)
    try {
      const s = await unwrap(
        window.api.createRandomSession({
          difficulty: randDiff,
          scope: randScope,
          size: randSize
        })
      )
      void navigate(`/session/${s.id}`)
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : String(e))
    } finally {
      setRandomBusy(false)
    }
  }

  async function handleDelete(id: string, title: string): Promise<void> {
    if (!window.confirm(`确定删除题目「${title}」？该题的测试用例与提交历史将一并删除。`)) return
    try {
      await unwrap(window.api.deleteProblem(id))
      problems.reload()
      tags.reload()
    } catch (e) {
      setActionError(e instanceof ApiError ? e.message : String(e))
    }
  }

  async function handleExport(): Promise<void> {
    try {
      const json = await unwrap(window.api.exportProblems(null))
      const blob = new Blob([json], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `cuincodebench-problems-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (e) {
      setActionError(e instanceof Error ? e.message : String(e))
    }
  }

  async function handleImportFile(file: File): Promise<void> {
    try {
      const text = await file.text()
      const res = await unwrap(window.api.importProblems(text))
      setActionError(null)
      window.alert(`成功导入 ${res.imported} 道题目`)
      problems.reload()
      tags.reload()
    } catch (e) {
      setActionError(e instanceof Error ? `导入失败：${e.message}` : String(e))
    }
  }

  const availableProblems = problems.data ?? []
  const orderedProblems = orderProblems(availableProblems, sort)
  const starter = activeFilters.length === 0 && !problems.loading && problems.error === null
    ? availableProblems.find((problem) => problem.isBuiltin && problem.title === 'A+B 问题') ??
      availableProblems.find((problem) => problem.difficulty === 'easy' && problem.isBuiltin) ??
      availableProblems.find((problem) => problem.difficulty === 'easy')
    : undefined
  const returnState = { problemReturnSearch: params.toString() }

  return (
    <div className="page problems-page">
      <header className="practice-library-head">
        <h1>编程练习</h1>
        <p>用 C、C++ 或 Python 作答。先用示例试运行，再提交全部测试用例判题。</p>
      </header>
      {starter !== undefined && (
        <section className="practice-starter" aria-labelledby="practice-starter-title">
          <div>
            <span className="practice-starter-label">入门题</span>
            <h2 id="practice-starter-title">{starter.title}</h2>
            <div className="practice-starter-actions">
              <Link className="practice-start" to={`/practice/${starter.id}`} state={returnState}>开始练习 <span aria-hidden="true">→</span></Link>
              <Link className="practice-study" to="/learning">按知识点学习</Link>
            </div>
          </div>
          {starter.samples[0] !== undefined && (
            <dl className="practice-starter-sample" aria-label="首个示例">
              <div><dt>示例输入</dt><dd><pre>{starter.samples[0].input}</pre></dd></div>
              <div><dt>预期输出</dt><dd><pre>{starter.samples[0].output}</pre></dd></div>
            </dl>
          )}
        </section>
      )}
      <section className="practice-starter textbook-entry" aria-labelledby="textbook-entry-title">
        <div>
          <span className="practice-starter-label">自写示例</span>
          <h2 id="textbook-entry-title">公开版 C 练习示例</h2>
          <p>本次新写的两道小型示例，题干、程序和用例不依据教材改写。</p>
        </div>
        <button className="practice-start" type="button" aria-pressed={tag === TEXTBOOK_TAG} onClick={() => setFilter('tag', TEXTBOOK_TAG)}>
          查看自写示例
        </button>
      </section>
      <div className="page-header">
        <h2>题库</h2>
        <div className="header-actions" role="group" aria-label="题库操作">
          <button aria-expanded={randomOpen} aria-controls="random-practice-config" onClick={() => setRandomOpen(!randomOpen)}>随机练习</button>
          <button onClick={() => void handleImportFileFromPicker(handleImportFile)}>导入 JSON</button>
          <button onClick={() => void handleExport()}>导出全部</button>
          <button onClick={() => void navigate('/problems/new')}>
            新建题目
          </button>
        </div>
      </div>

      {randomOpen && (
        <div className="random-config card" id="random-practice-config">
          <span className="form-label">随机练习</span>
          <select aria-label="随机练习难度" value={randDiff} onChange={(e) => setRandDiff(e.target.value as Difficulty | 'all')}>
            <option value="all">全部难度</option>
            <option value="easy">简单</option>
            <option value="medium">中等</option>
            <option value="hard">困难</option>
          </select>
          <select
            aria-label="随机练习范围"
            value={randScope}
            onChange={(e) => setRandScope(e.target.value as 'all' | 'unsolved' | 'mistakes' | 'weak')}
          >
            <option value="all">全部题目</option>
            <option value="unsolved">未做过的题</option>
            <option value="mistakes">错题</option>
            <option value="weak">低掌握度题</option>
          </select>
          <select aria-label="会话题数" value={randSize} onChange={(e) => setRandSize(Number(e.target.value))}>
            {[5, 10, 20].map((n) => (
              <option key={n} value={n}>
                {n} 题
              </option>
            ))}
          </select>
          <button className="primary" disabled={randomBusy} onClick={() => void handleStartRandom()}>
            {randomBusy ? '组题中…' : '开始'}
          </button>
        </div>
      )}

      <div className="filter-bar">
        <input
          type="search"
          aria-label="搜索题目"
          placeholder="搜索标题或描述…"
          value={keyword}
          onChange={(e) => setFilter('q', e.target.value)}
        />
        <select aria-label="题目排序" value={sort} onChange={(e) => setFilter('sort', e.target.value)}>
          <option value="difficulty">由易到难</option>
          <option value="difficulty-desc">由难到易</option>
          <option value="updated">最近更新</option>
        </select>
        <select aria-label="难度筛选" value={difficulty} onChange={(e) => setFilter('difficulty', e.target.value)}>
          <option value="all">全部难度</option>
          <option value="easy">简单</option>
          <option value="medium">中等</option>
          <option value="hard">困难</option>
        </select>
        <select aria-label="标签筛选" value={tag} onChange={(e) => setFilter('tag', e.target.value)}>
          <option value="all">全部标签</option>
          {(tags.data ?? []).map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select aria-label="知识点筛选" value={kpFilter} onChange={(e) => setFilter('knowledge', e.target.value)}>
          <option value="all">全部知识点</option>
          {(kps.data ?? []).map((k) => (
            <option key={k.id} value={k.id}>
              {k.name}
            </option>
          ))}
        </select>
      </div>

      <div className="filter-summary">
        <span className="filter-count" role="status">{problems.loading || searchKeyword !== keyword ? '正在筛选…' : `共 ${availableProblems.length} 道题目`}</span>
        {activeFilters.length > 0 && <button className="filter-reset" onClick={() => setParams({}, { replace: true })}>清除筛选</button>}
      </div>
      {activeFilters.length > 0 && (
        <div className="active-filters" role="group" aria-label="已选筛选条件">
          {activeFilters.map((filter) => (
            <button key={filter.key} className="active-filter-chip" title={filter.label} aria-label={`移除${filter.label}`} onClick={() => setFilter(filter.key, 'all')}>
              <span>{filter.label}</span><span aria-hidden="true">×</span>
            </button>
          ))}
        </div>
      )}

      {actionError !== null && <div className="alert error">{actionError}</div>}
      {problems.error !== null && <div className="alert error">加载失败：{problems.error}</div>}

      {problems.loading ? (
        <div className="empty-hint">加载中…</div>
      ) : availableProblems.length === 0 ? (
        <div className="empty-hint">{activeFilters.length > 0 ? '没有符合条件的题目。试试清除筛选。' : '题库暂无题目，可以新建题目或导入 JSON。'}</div>
      ) : (
        <div className="problem-list">
          {orderedProblems.map((p) => (
            <article key={p.id} className="problem-item">
              <div className="problem-item-main">
                <span className={`difficulty-dot diff-${p.difficulty}`} />
                <Link className="problem-title" to={`/practice/${p.id}`} state={returnState}>{p.title}</Link>
                {p.isBuiltin && <span className="badge">内置</span>}
              </div>
              <div className="problem-item-meta">
                <span className={`difficulty-label diff-${p.difficulty}`}>
                  {DIFFICULTY_META[p.difficulty].label}
                </span>
                <span className="tags">
                  {p.tags.map((t) => (
                    <span key={t} className="tag">
                      {t}
                    </span>
                  ))}
                </span>
                <span className="item-actions">
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      void navigate(`/problems/${p.id}/edit`)
                    }}
                  >
                    编辑
                  </button>
                  <button
                    className="danger"
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleDelete(p.id, p.title)
                    }}
                  >
                    删除
                  </button>
                </span>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  )
}

/** 文件选择（renderer 无 Node fs，经 input[type=file] 拿到 File 对象） */
function handleImportFileFromPicker(onFile: (f: File) => Promise<void>): void {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.json,application/json'
  input.onchange = () => {
    const f = input.files?.[0]
    if (f) void onFile(f)
  }
  input.click()
}
