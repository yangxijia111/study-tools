"use client";

import type { LearningLesson } from '@/content/calculus-curriculum';
import { ANSWER_MAX_LENGTH, hasSubmittedAnswer, RATING_LABELS, type LearningRating, type LessonProgress } from './learning-state';

interface LessonGuideProps {
  lesson: LearningLesson;
  progress: LessonProgress;
  onDraft: (value: string) => void;
  onSubmit: () => void;
  onRate: (rating: LearningRating) => void;
  onLocate: () => void;
  onRestart: () => void;
}

export function LessonGuide({ lesson, progress, onDraft, onSubmit, onRate, onLocate, onRestart }: LessonGuideProps): React.JSX.Element {
  const submitted = hasSubmittedAnswer(progress);
  const answerId = `lesson-answer-${lesson.id}`;
  const helpId = `${answerId}-help`;
  return <section className="lesson-guide" aria-labelledby="lesson-guide-title" tabIndex={-1} id="lesson-guide" data-testid="lesson-guide" data-lesson-id={lesson.id}>
    <div className="lesson-guide-heading"><div><p>正在观察 · {lesson.formula}</p><h2 id="lesson-guide-title">{lesson.title}</h2></div><button onClick={onRestart}>重置本课实验</button></div>
    <div className="lesson-guide-grid"><div><span>01 · 理解什么</span><p>{lesson.goal}</p></div><div><span>02 · 动手试试</span><p>{lesson.action}</p><button className="locate-controls" onClick={onLocate}>找到本课控制区 <span aria-hidden="true">↙</span></button></div><div><span>03 · 观察变化</span><p>{lesson.observation}</p></div></div>
    {lesson.limitation && <p className="chapter-limitation"><strong>适用范围与实验边界：</strong>{lesson.limitation}</p>}
    <section className="lesson-question" aria-labelledby="lesson-question-title">
      <h3 id="lesson-question-title">检验一下理解：{lesson.question}</h3>
      <form onSubmit={event => { event.preventDefault(); if (progress.draft.trim() && !submitted) onSubmit(); }}>
        <label htmlFor={answerId}>本课回答</label>
        <textarea id={answerId} data-testid="lesson-answer" rows={3} maxLength={ANSWER_MAX_LENGTH}
          value={progress.draft} aria-describedby={helpId}
          style={{ display: 'block', width: '100%', marginBlock: 8, padding: 10, border: '1px solid var(--line)', borderRadius: 8, background: 'var(--surface)', color: 'var(--ink)', font: 'inherit', resize: 'vertical' }}
          onChange={event => onDraft(event.target.value)} />
        <span id={helpId}>先用自己的话回答，再提交对照参考；修改回答后须重新提交。最多 {ANSWER_MAX_LENGTH} 字符。</span>
        <div style={{ marginBlock: 10 }}><button type="submit" data-testid="submit-answer" disabled={!progress.draft.trim() || submitted}>提交回答</button>
          <span style={{ marginInlineStart: 10 }}>{submitted ? '已提交，请对照参考后自评。' : '待提交，参考答案尚未显示。'}</span></div>
      </form>
      {submitted && <div data-testid="lesson-reference" aria-labelledby="lesson-reference-title">
        <h3 id="lesson-reference-title">参考答案</h3><p>{lesson.answer}</p>
        <fieldset style={{ border: 0, padding: 0, margin: '10px 0' }}><legend>对照后的自评</legend>
          {(Object.keys(RATING_LABELS) as LearningRating[]).map(rating => <button type="button" key={rating} data-testid={`rating-${rating}`} aria-pressed={progress.rating === rating} onClick={() => onRate(rating)} style={{ marginInlineEnd: 8, marginBlock: 4 }}>{RATING_LABELS[rating]}</button>)}
        </fieldset>
        <p>自评不代表自动判题；请结合定义、推理与参考答案判断，还不确定时可选“需再练”或“不确定”。</p>
      </div>}
    </section>
    <p className="lesson-guide-note">图像与读数帮助建立直觉；严谨结论还需要课本中的定义与证明。</p>
  </section>;
}
