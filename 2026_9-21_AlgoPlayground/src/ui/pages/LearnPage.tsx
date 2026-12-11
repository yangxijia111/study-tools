/**
 * 学习路线页（/learn）：按章节展示课程、浏览进度和推荐下一步。
 */
import { Fragment, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  LEARNING_SECTIONS,
  isLessonDone,
  lessonLink,
  lessonTitle,
  overallProgress,
  sectionProgress,
} from '../../core/learning/path';
import { SORTING_GUIDE_LINK } from '../../core/learning/sortingPath';
import { useLearningProfile } from '../hooks/useLearningProfile';

const STAGE_HEADINGS: Partial<Record<string, string>> = {
  basics: '基础与线性结构',
  searching: '查找、树与排序',
  disjoint: '集合与图',
  recursion: '递归与算法设计',
};

/** 把 profile 的 progress 压缩成 id → viewCount 表 */
export function viewCountsOf(profile: { progress: Record<string, { viewCount: number }> }): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(profile.progress)) out[k] = v.viewCount;
  return out;
}

export function LearnPage() {
  const profile = useLearningProfile();
  const viewCounts = useMemo(() => viewCountsOf(profile), [profile]);
  const overall = useMemo(() => overallProgress(viewCounts), [viewCounts]);

  const chapters = LEARNING_SECTIONS.map((section) => ({ section, progress: sectionProgress(section, viewCounts) }));
  const upcoming = chapters.find(({ progress }) => progress.nextLesson);
  const recommended = upcoming?.progress.nextLesson;

  return (
    <div className="learn-page">
      <header className="learn-head">
        <h1>学习路线</h1>
        <p>
          为初学者编排的 {LEARNING_SECTIONS.length} 章路线。不强制顺序，可自由跳转；
          {overall.total > 0 ? `当前已完成 ${overall.done}/${overall.total} 节。` : ''}
        </p>
      </header>

      <div className="learn-start card">
        <div className="learn-start-recommendation">
          <div>
            <span>{recommended ? '建议先学' : '路线进度'}</span>
            <strong id="learn-start-title">{recommended ? lessonTitle(recommended).title : '已浏览全部课程'}</strong>
          </div>
          {recommended ? (
            <Link className="btn btn-primary" to={lessonLink(recommended)} aria-describedby="learn-start-title">
              {overall.done > 0 ? '继续学习' : '开始学习'}
            </Link>
          ) : <Link className="btn" to="/challenges">做算法挑战</Link>}
        </div>
        <label className="learn-jump">
          跳到章节
          <select
            value=""
            onChange={(event) => {
              const heading = document.getElementById(`learn-chapter-${event.target.value}`);
              heading?.focus({ preventScroll: true });
              heading?.scrollIntoView?.({ block: 'start' });
            }}
          >
            <option value="" disabled>选择章节</option>
            {LEARNING_SECTIONS.map((section) => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select>
        </label>
      </div>

      {chapters.map(({ section, progress: p }) => {
        const pct = p.total === 0 ? 0 : Math.round((p.done / p.total) * 100);
        const stageTitle = STAGE_HEADINGS[section.id];
        return (
          <Fragment key={section.id}>
            {stageTitle && <h2 className="learn-stage-heading">{stageTitle}</h2>}
            <section className="card learn-section" aria-label={section.name}>
              <div className="learn-section-head">
                <div>
                  <h3 id={`learn-chapter-${section.id}`} tabIndex={-1}>{section.name}</h3>
                  <p className="learn-blurb">{section.blurb}</p>
                  {section.id === 'sorting' && <Link to={SORTING_GUIDE_LINK}>查看排序专题顺序与对比练习</Link>}
                </div>
                <div className="learn-section-progress" aria-label={`章节完成度 ${pct}%`}>
                  <div
                    className="learn-progress-track"
                    role="progressbar"
                    aria-valuenow={pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="learn-progress-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="learn-progress-text">
                    {p.done}/{p.total}
                  </span>
                </div>
              </div>
              <ul className="learn-lessons">
                {section.lessons.map((lesson) => {
                  const done = isLessonDone(lesson, viewCounts);
                  const { title, en } = lessonTitle(lesson);
                  const isNext = recommended?.id === lesson.id;
                  return (
                    <li key={lesson.id}>
                      <Link to={lessonLink(lesson)} className={`learn-lesson${done ? ' is-done' : ''}`}>
                        <span className={`lesson-dot${done ? ' is-done' : ''}`} aria-hidden="true" />
                        <span className="lesson-title">{title}</span>
                        <span className="lesson-en">{en}</span>
                        {isNext ? <span className="lesson-next">推荐下一步</span> : null}
                        {done ? <span className="lesson-done-mark">已完成</span> : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          </Fragment>
        );
      })}
    </div>
  );
}

export default LearnPage;
