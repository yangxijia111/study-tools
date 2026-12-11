/**
 * 题库页：章节/题型/难度筛选 + 答题（8 题型）+ 判分与解析（FR-EXE-01..05）。
 * 答题记录经 AppStore 记录（P9 起落库到 SQLite）。
 */
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CHAPTERS } from '../content';
import { ALL_EXERCISES, exercisesByChapter } from '../exercises/bank';
import { EXERCISE_TYPE_LABELS, judge } from '../exercises/types';
import type { Exercise, UserAnswer } from '../exercises/types';
import { useAppStore } from '../ui/AppStore';

export function BankPage(): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const chapterParam = params.get('chapter');
  // 每次从 URL 派生章节，保证后退/前进同步筛选；无效参数仍回退“全部章节”。
  const chapter = parseChapterParam(chapterParam);
  const knowledgeParam = params.get('knowledge');
  const knowledgePoint = knowledgeParam !== null && ALL_EXERCISES.some((exercise) =>
    exercise.knowledgePoint === knowledgeParam && (chapter === 'all' || exercise.chapter === chapter),
  ) ? knowledgeParam : null;
  const [type, setType] = useState<string>('all');
  const [picked, setPicked] = useState<{ source: string | null; id: string }>();
  const requested = params.get('exercise');
  const currentId = picked?.source === requested ? picked.id : requested;

  const list = useMemo(() => {
    let l = chapter === 'all' ? ALL_EXERCISES : exercisesByChapter(chapter);
    if (knowledgePoint !== null) l = l.filter((e) => e.knowledgePoint === knowledgePoint);
    if (type !== 'all') l = l.filter((e) => e.type === type);
    return l;
  }, [chapter, knowledgePoint, type]);

  const current = list.find((exercise) => exercise.id === currentId);
  const chapterTitle = CHAPTERS.find((item) => item.id === chapter)?.title;
  const firstQuestion = list[0];
  const chooseQuestion = (id: string) => setPicked({ source: requested, id });

  return (
    <div className="bank-page">
      <aside className="bank-side">
        <h1>题库</h1>
        <div className="bank-filters">
          <label className="practice-filter"><span>章节</span>
          <select
            value={String(chapter)}
            onChange={(e) => {
              const value = e.target.value;
              setParams((current) => {
                const next = new URLSearchParams(current);
                next.delete('knowledge');
                next.delete('exercise');
                if (value === 'all') next.delete('chapter');
                else next.set('chapter', value);
                return next;
              });
            }}
            aria-label="按章节筛选"
          >
            <option value="all">全部章节</option>
            {CHAPTERS.map((c) => (
              <option key={c.id} value={c.id}>
                第 {c.id} 章 {c.title}
              </option>
            ))}
          </select>
          </label>
          <label className="practice-filter"><span>题型</span>
          <select value={type} onChange={(e) => setType(e.target.value)} aria-label="按题型筛选">
            <option value="all">全部题型</option>
            {Object.entries(EXERCISE_TYPE_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          </label>
          {knowledgePoint !== null && <p className="practice-context">考点 · {knowledgePoint}</p>}
          <span className="bank-count">
            共 {list.length} 题 · 全库 {ALL_EXERCISES.length} 题
          </span>
        </div>
        <ol className="bank-list">
          {list.map((e) => (
            <li key={e.id}>
              <button
                type="button"
                className={currentId === e.id ? 'bank-item active' : 'bank-item'}
                aria-pressed={currentId === e.id}
                onClick={() => chooseQuestion(e.id)}
              >
                <span className="bank-item-ch">Ch{e.chapter}</span>
                <span className="bank-item-type">{EXERCISE_TYPE_LABELS[e.type]}</span>
                <span className="bank-item-q">{e.knowledgePoint} · {'★'.repeat(e.difficulty)}</span>
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <section className="bank-main" aria-label="答题区">
        {current === undefined ? (
          <div className="panel bank-empty">
            <h2>{chapterTitle ?? '开始做题'}</h2>
            <p>{firstQuestion ? '可按顺序开始，也可以从列表挑选题目。提交后查看判分和解析。' : '当前筛选没有题目，换一个章节或题型再试。'}</p>
            <div className="practice-actions">
              {firstQuestion && <button type="button" className="btn primary" onClick={() => chooseQuestion(firstQuestion.id)}>开始第 1 题</button>}
              {chapter !== 'all' && <Link to={`/course/${chapter}`} className="btn">复习本章</Link>}
            </div>
          </div>
        ) : (
          <ExerciseView key={current.id} exercise={current} onDone={() => undefined} />
        )}
      </section>
    </div>
  );
}

function ExerciseView({ exercise }: { exercise: Exercise; onDone?: () => void }): React.ReactElement {
  const { recordAttempt } = useAppStore();
  const [user, setUser] = useState<UserAnswer>(null);
  const [result, setResult] = useState<{ correct: boolean; standardText: string } | null>(null);
  const [blanks, setBlanks] = useState<string[]>([]);

  const submit = (): void => {
    const finalUser: UserAnswer =
      exercise.answer.type === 'blanks' ? blanks : user;
    const r = judge(exercise, finalUser);
    setResult(r);
    recordAttempt(exercise, r.correct);
  };

  const redo = (): void => {
    setUser(null);
    setResult(null);
    setBlanks([]);
  };

  const codeBlocks = splitCode(exercise.question);

  return (
    <section className="panel exercise-view">
      <header className="ex-head">
        <span className="ex-meta">
          第 {exercise.chapter} 章 · {exercise.knowledgePoint} · {EXERCISE_TYPE_LABELS[exercise.type]} · {'★'.repeat(exercise.difficulty)}
        </span>
        <h3>{codeBlocks.intro}</h3>
      </header>

      {codeBlocks.code !== null && (
        <pre className="section-code-block">
          <code>{codeBlocks.code}</code>
        </pre>
      )}

      {exercise.options !== undefined && exercise.answer.type !== 'judge' && (
        <div className="ex-options" role={exercise.type === 'multiple' ? 'group' : 'radiogroup'}>
          {exercise.options.map((opt) => {
            const selected = exercise.type === 'multiple' ? Array.isArray(user) && user.includes(opt.id) : user === opt.id;
            return (
              <label key={opt.id} className={selected ? 'ex-option selected' : 'ex-option'}>
                <input
                  type={exercise.type === 'multiple' ? 'checkbox' : 'radio'}
                  name={exercise.id}
                  checked={selected}
                  disabled={result !== null}
                  onChange={() => {
                    if (exercise.type === 'multiple') {
                      const cur = Array.isArray(user) ? user : [];
                      setUser(cur.includes(opt.id) ? cur.filter((x) => x !== opt.id) : [...cur, opt.id]);
                    } else {
                      setUser(opt.id);
                    }
                  }}
                />
                <strong>{opt.id}.</strong>
                {opt.text}
              </label>
            );
          })}
        </div>
      )}

      {exercise.answer.type === 'judge' && (
        <div className="ex-options" role="radiogroup">
          <label className={user === true ? 'ex-option selected' : 'ex-option'}>
            <input type="radio" name={exercise.id} checked={user === true} disabled={result !== null} onChange={() => setUser(true)} />
            正确（√）
          </label>
          <label className={user === false ? 'ex-option selected' : 'ex-option'}>
            <input type="radio" name={exercise.id} checked={user === false} disabled={result !== null} onChange={() => setUser(false)} />
            错误（×）
          </label>
        </div>
      )}

      {exercise.answer.type === 'text' && (
        <input
          className="ex-input"
          value={typeof user === 'string' ? user : ''}
          disabled={result !== null}
          onChange={(e) => setUser(e.target.value)}
          placeholder="输入答案（忽略首尾空白）"
        />
      )}

      {exercise.answer.type === 'blanks' && (
        <div className="ex-blanks">
          {exercise.answer.value.map((_, i) => (
            <label key={i} className="ex-blank">
              <span>第 {i + 1} 空</span>
              <input
                value={blanks[i] ?? ''}
                disabled={result !== null}
                onChange={(e) => {
                  const next = [...blanks];
                  next[i] = e.target.value;
                  setBlanks(next);
                }}
              />
            </label>
          ))}
        </div>
      )}

      <footer className="ex-actions">
        {result === null ? (
          <button type="button" className="btn primary" onClick={submit} disabled={user === null && blanks.every((b) => b === undefined)}>
            提交
          </button>
        ) : (
          <>
            <span className={result.correct ? 'ex-result ok' : 'ex-result bad'}>
              {result.correct ? '✓ 回答正确' : '✗ 回答错误'}
            </span>
            <button type="button" className="btn" onClick={redo}>
              重做本题
            </button>
          </>
        )}
      </footer>

      {result !== null && (
        <div className={result.correct ? 'ex-explain ok' : 'ex-explain bad'}>
          <p>
            <strong>标准答案：</strong>
            {result.standardText}
          </p>
          <p>
            <strong>解析：</strong>
            {exercise.explanation}
          </p>
          <p className="ex-tags">标签：{exercise.tags.join('、')}</p>
        </div>
      )}
    </section>
  );
}

/** 拆分题干：``` 包裹的代码块 */
function splitCode(question: string): { intro: string; code: string | null } {
  const m = question.match(/```(?:c)?\n?([\s\S]*?)```/);
  if (m === null) return { intro: question, code: null };
  return { intro: question.slice(0, question.indexOf('```')).trim(), code: m[1] ?? '' };
}

/** ?chapter= 参数 → 章节号；空串/非整数/负数回退“全部” */
function parseChapterParam(p: string | null): number | 'all' {
  if (p === null || p.trim() === '') return 'all';
  const n = Number(p);
  return Number.isInteger(n) && n >= 0 ? n : 'all';
}
