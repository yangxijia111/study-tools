"use client";

import { useState } from 'react';
import { LEARNING_CHAPTERS, LEARNING_LESSONS, type LearningLesson } from '@/content/calculus-curriculum';
import { emptyLearningState, getLessonProgress, hasSubmittedAnswer, lessonProgressLabel, type LearningState } from './learning-state';

export function LearningCatalog({ onStart, full, learningState = emptyLearningState() }: { onStart: (lesson: LearningLesson) => void; full: boolean; learningState?: LearningState }): React.JSX.Element {
  const [chapterId, setChapterId] = useState(LEARNING_CHAPTERS[0].id);
  const [query, setQuery] = useState('');
  const chapter = LEARNING_CHAPTERS.find(c => c.id === chapterId)!;
  const submitted = LEARNING_LESSONS.map(item => getLessonProgress(learningState, item.id)).filter(hasSubmittedAnswer);
  const reviewed = submitted.filter(item => item.rating !== null).length;
  const understood = submitted.filter(item => item.rating === 'understood').length;
  const term = query.trim().toLocaleLowerCase();
  const lessons = LEARNING_LESSONS.filter(lesson => term
    ? `${lesson.title} ${lesson.summary} ${lesson.relatedTopics.join(' ')} ${lesson.formula}`.toLocaleLowerCase().includes(term)
    : chapter.lessonIds.includes(lesson.id));

  return <section className="learning-catalog" aria-labelledby="learning-catalog-title">
    <div className="learning-heading"><div><h2 id="learning-catalog-title">你正在学哪一章？</h2><p>按课本找知识点，点卡片即可开始；公式和实验已为你配好。</p></div>
      <label className="learning-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="搜索高数知识点" placeholder="搜索知识点，如「极限」「切线」" value={query} onChange={event => setQuery(event.target.value)}/></label>
    </div>
    <p className="learning-preserve" data-testid="learning-progress-summary">自测记录：已自评 {reviewed} / {LEARNING_LESSONS.length} 课，其中自评“已理解” {understood} 课；打开演示不计为完成。</p>
    <nav className="chapter-navigation" aria-label="高数章节">
      {LEARNING_CHAPTERS.map(item => <button key={item.id} aria-pressed={chapterId === item.id && !term} onClick={() => { setChapterId(item.id); setQuery(''); }}><span>第{item.number}章</span>{item.title}</button>)}
    </nav>
    {!term && <div className="chapter-context"><p><strong>{chapter.description}</strong></p><p>课本内容：{chapter.topics.join(' · ')}</p></div>}
    {term && <p className="learning-search-status" role="status">{lessons.length ? `找到 ${lessons.length} 个相关演示` : '暂无匹配的可视化演示。试试「极限」「导数」或按章节查看已支持的内容。'}</p>}
    <div className="lesson-cards">
      {lessons.map(lesson => <button key={lesson.id} className="lesson-card" data-lesson-id={lesson.id} onClick={() => onStart(lesson)}>
        <span className="lesson-card-top"><span className="lesson-kind">可交互演示</span><span aria-hidden="true">↗</span></span>
        <strong>{lesson.title}</strong><span className="lesson-summary">{lesson.summary}</span><code>{lesson.formula}</code><span className="lesson-summary" data-testid={`lesson-progress-${lesson.id}`}>自测：{lessonProgressLabel(getLessonProgress(learningState, lesson.id))}</span><span className="lesson-start">开始观察 <span aria-hidden="true">→</span></span>
      </button>)}
      {!term && chapter.space && <a className="lesson-card space-lesson-card" href={`/space?shape=${chapter.space.shape}`}><span className="lesson-card-top"><span className="lesson-kind">三维观察</span><span aria-hidden="true">◇</span></span><strong>{chapter.space.label}</strong><span className="lesson-summary">{chapter.space.goal}</span><span className="lesson-start">进入三维观察 <span aria-hidden="true">→</span></span></a>}
    </div>
    {!term && chapter.limitation && <p className="chapter-limitation"><span>支持范围</span>{chapter.limitation}</p>}
    {full && <p className="learning-capacity" role="status">表达式已达 20 条。已有演示仍可打开，新演示需要先删除一条公式。</p>}
    <p className="learning-preserve">已有公式和草稿会保留，相同公式可复用。同名参数在工作区内共用。</p>
  </section>;
}
