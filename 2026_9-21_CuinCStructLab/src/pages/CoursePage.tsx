/**
 * 课程页：/course 章节列表；/course/:id 章节详情（左目录 / 中正文 / 右代码面板）（UI_UX_SPEC §3.1）。
 * 动画小节的 vizOps 在 P5-P7 接入可视化组件后可点击运行；此处先展示操作卡片。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { C_PROGRAMS, CHAPTERS, KNOWLEDGE_INDEX, SECTION_KIND_TITLES } from '../content';
import type { Section } from '../content';
import { KNOWLEDGE_POINTS } from '../storage/knowledge-registry';
import { CodePanel } from '../visualization/panels/CodePanel';
import { useAppStore } from '../ui/AppStore';
import { LECTURE_NOTES, LINEAR_LECTURE_DEMOS } from '../content/lecture-notes';
import { LectureDemo } from '../visualization/LectureDemo';
import { courseDemoHref } from '../visualization/lecture-demo';
import '../ui/lecture.css';

const COURSE_GROUPS = [
  { title: '预备知识', from: 0, to: 1 },
  { title: '线性结构', from: 2, to: 7 },
  { title: '树与图', from: 8, to: 11 },
  { title: '查找与排序', from: 12, to: 13 },
];

export function CourseListPage(): React.ReactElement {
  const { progress } = useAppStore();
  const [view, setView] = useState<'course' | 'knowledge' | 'date'>('course');
  const knowledgePointsByChapter = useMemo(() => {
    const grouped = new Map<number, typeof KNOWLEDGE_POINTS>();
    for (const chapter of CHAPTERS) grouped.set(chapter.id, []);
    for (const point of KNOWLEDGE_POINTS) {
      for (const chapterId of point.chapters) grouped.get(chapterId)?.push(point);
    }
    return grouped;
  }, []);
  const chapterTitles = useMemo(() => new Map(KNOWLEDGE_INDEX.map((entry) => [entry.chapter, entry.title])), []);
  const lecturePageCount = LECTURE_NOTES.reduce((total, note) => total + note.pages, 0);
  const views = [
    { id: 'course' as const, label: '按课程' },
    { id: 'knowledge' as const, label: '按考点' },
    { id: 'date' as const, label: '按课堂日期' },
  ];

  return (
    <div className="page course-list-page">
      <h1>课程</h1>
      <p className="page-lead">初次学习从预备知识开始。复习时可以直接按考点或课堂日期查找。</p>
      <div className="course-view-nav" role="group" aria-label="课程列表浏览方式">
        {views.map((item) => (
          <button
            key={item.id}
            type="button"
            className={view === item.id ? 'course-view-button active' : 'course-view-button'}
            aria-pressed={view === item.id}
            onClick={() => setView(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <p className="course-view-status" aria-live="polite">
        当前视图：{views.find((item) => item.id === view)?.label}
      </p>

      {view === 'course' && (
        <section className="course-list-view" aria-label="按课程浏览">
          <h2 className="course-list-heading">按课程浏览</h2>
          {COURSE_GROUPS.map((group) => (
            <section className="course-chapter-group" key={group.title}>
              <h3>{group.title}</h3>
              <ol className="chapter-grid" start={group.from + 1}>
                {CHAPTERS.filter((chapter) => chapter.id >= group.from && chapter.id <= group.to).map((chapter) => {
                  const chapterProgress = progress[chapter.id];
                  return (
                    <li key={chapter.id}>
                      <Link to={`/course/${chapter.id}`} className="chapter-card">
                        <span className="chapter-no">第 {chapter.id} 章</span>
                        <strong>{chapter.title}</strong>
                        <span className="chapter-sub">{chapter.subtitle}</span>
                        <span className={chapterProgress?.status === 'done' ? 'chapter-status done' : chapterProgress?.status === 'learning' ? 'chapter-status learning' : 'chapter-status'}>
                          {chapterProgress?.status === 'done' ? '✓ 已完成' : chapterProgress?.status === 'learning' ? '学习中' : '未学习'}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>
          ))}
        </section>
      )}

      {view === 'knowledge' && (
        <section className="course-knowledge-view" aria-label="按已有练习考点浏览">
          <h2 className="course-list-heading">按考点浏览</h2>
          <p className="empty-hint">点击考点，直接练习题库中对应的题目。</p>
          <div className="course-knowledge-grid">
            {CHAPTERS.map((chapter) => {
              const points = knowledgePointsByChapter.get(chapter.id) ?? [];
              return (
                <section className="course-topic-chapter panel" key={chapter.id} aria-label={`第 ${chapter.id} 章：${chapterTitles.get(chapter.id) ?? chapter.title}`}>
                  <h3>第 {chapter.id} 章 · {chapterTitles.get(chapter.id) ?? chapter.title}</h3>
                  {points.length > 0 ? (
                    <ul className="course-topic-list">
                      {points.map((point) => (
                        <li key={point.id}>
                          <Link to={`/bank?chapter=${chapter.id}&knowledge=${encodeURIComponent(point.id)}`}>{point.name}</Link>
                          <Link className="course-topic-chapter-link" to={`/course/${chapter.id}`}>课程 →</Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="empty-hint">此章节的现有练习数据没有独立考点条目；可查看本章课程内容。</p>
                  )}
                </section>
              );
            })}
          </div>
        </section>
      )}

      {view === 'date' && (
        <section className="lecture-roadmap course-date-view panel" aria-label="按课堂日期浏览">
          <header>
            <div><span className="lecture-eyebrow">课堂笔记 · 10.08 — 10.23</span><h2>按课堂日期浏览</h2></div>
            <span className="lecture-count">{LECTURE_NOTES.length} 份 · {lecturePageCount} 页</span>
          </header>
          <p>日期和关联章节取自现有课堂笔记；打开章节时保留对应的小节查询参数。</p>
          <ol className="lecture-timeline">
            {LECTURE_NOTES.map((note) => (
              <li key={note.date}>
                <span className="lecture-date">{note.date}</span><strong>{note.topic}</strong><p>{note.focus}</p>
                <div>{note.chapters.map((id) => (
                  <Link key={id} to={`/course/${id}?section=${note.section}`}>{CHAPTERS.find((chapter) => chapter.id === id)?.title} ↗</Link>
                ))}</div>
                <small>{note.file} · {note.pages} 页</small>
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}

export function ChapterPage(): React.ReactElement {
  const { id } = useParams();
  const chapterId = Number(id ?? '0');
  const chapter = useMemo(() => CHAPTERS.find((c) => c.id === chapterId), [chapterId]);
  const [params] = useSearchParams();
  const [activeSection, setActiveSection] = useState(() => Math.max(0, chapter?.sections.findIndex((s) => s.kind === params.get('section')) ?? 0));
  const sectionContent = useRef<HTMLDivElement>(null);
  const jumpToSection = useRef(false);
  const sectionKey = `${chapterId}:${activeSection}`;
  const [pickedProgram, setPickedProgram] = useState<{ sectionKey: string; id: string } | null>(null);
  const { visitChapter, markChapterDone, progress, isFavorite, toggleFavorite, notes, saveNote } = useAppStore();
  const [noteDraft, setNoteDraft] = useState('');
  const fav = isFavorite('chapter', String(chapterId));
  const noteKey = `chapter:${chapterId}`;

  useEffect(() => {
    if (chapter !== undefined) {
      visitChapter(chapter.id, activeSection);
    }
  }, [chapter, activeSection, visitChapter]);

  useEffect(() => {
    if (!jumpToSection.current) return;
    jumpToSection.current = false;
    sectionContent.current?.focus({ preventScroll: true });
    sectionContent.current?.scrollIntoView?.({ block: 'start' });
  }, [activeSection]);

  function goToSection(index: number): void {
    if (index === activeSection) return;
    jumpToSection.current = true;
    setActiveSection(index);
  }

  if (chapter === undefined) {
    return (
      <div className="page">
        <h1>章节不存在</h1>
        <Link to="/course">返回课程列表</Link>
      </div>
    );
  }

  const section = chapter.sections[activeSection];
  const chapterProgramIds = chapter.programIds ?? (section?.codeId !== undefined ? [section.codeId] : []);
  const selectedProgramId =
    pickedProgram !== null && pickedProgram.sectionKey === sectionKey && chapterProgramIds.includes(pickedProgram.id)
      ? pickedProgram.id
      : section?.codeId ?? chapterProgramIds[0];
  const program = selectedProgramId !== undefined ? C_PROGRAMS[selectedProgramId] : undefined;

  return (
    <div className={`chapter-layout${section?.kind === 'animation' && LINEAR_LECTURE_DEMOS[chapterId] ? ' chapter-demonstrating' : ''}`}>
      <aside className="chapter-toc" aria-label="课程目录">
        <Link to="/course" className="toc-back">
          ← 课程列表
        </Link>
        <div className="toc-title">
          第 {chapter.id} 章 · {chapter.title}
        </div>
        <ol>
          {chapter.sections.map((s, i) => (
            <li key={s.kind}>
              <button
                type="button"
                className={i === activeSection ? 'toc-item active' : 'toc-item'}
                aria-current={i === activeSection ? 'step' : undefined}
                aria-controls="chapter-section-content"
                onClick={() => goToSection(i)}
              >
                <span className="toc-no">{i + 1}</span>
                {s.title}
              </button>
            </li>
          ))}
        </ol>
      </aside>

      <article className="chapter-body">
        <header className="chapter-head">
          <h1>{chapter.title}</h1>
          <p>{chapter.subtitle}</p>
          {LECTURE_NOTES.some((note) => note.chapters.some((id) => id === chapterId)) && <div className="chapter-note-sources"><span>课堂依据</span>{LECTURE_NOTES.filter((note) => note.chapters.some((id) => id === chapterId)).map((note) => <span key={note.date} title={`${note.file}：${note.focus}`}>{note.date}</span>)}</div>}
          <button
            type="button"
            className={fav ? 'btn fav on' : 'btn fav'}
            onClick={() => toggleFavorite('chapter', String(chapterId))}
          >
            {fav ? '★ 已收藏' : '☆ 收藏本章'}
          </button>
        </header>
        {section !== undefined && (
          <div id="chapter-section-content" ref={sectionContent} tabIndex={-1}>
            <p className="chapter-active-step">第 {activeSection + 1} / {chapter.sections.length} 节</p>
            <SectionView section={section} chapterId={chapter.id} />
          </div>
        )}
        <footer className="chapter-foot-nav">
          <button type="button" className="btn" disabled={activeSection === 0} onClick={() => goToSection(activeSection - 1)}>
            ← 上一节
          </button>
          {activeSection === chapter.sections.length - 1 ? (
            <button type="button" className="btn primary" onClick={() => markChapterDone(chapter.id)}>
              {progress[chapter.id]?.status === 'done' ? '✓ 已完成本章' : '完成本章'}
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => goToSection(activeSection + 1)}>
              下一节 →
            </button>
          )}
        </footer>
        <section className="panel chapter-note">
          <h3>学习笔记</h3>
          <textarea
            value={noteDraft}
            aria-label="学习笔记"
            placeholder={notes[noteKey] !== undefined ? '' : '记录你的理解或疑问，完成后点击保存…'}
            onChange={(e) => setNoteDraft(e.target.value)}
          />
          <div className="note-actions">
            <button
              type="button"
              className="btn"
              onClick={() => {
                saveNote('chapter', String(chapterId), noteDraft);
              }}
            >
              保存笔记
            </button>
            {notes[noteKey] !== undefined && (
              <button type="button" className="btn" onClick={() => setNoteDraft(notes[noteKey] ?? '')}>
                载入已有笔记
              </button>
            )}
            {noteDraft !== '' && (
              <span className="empty-hint">{noteDraft.length} 字</span>
            )}
          </div>
          {notes[noteKey] !== undefined && notes[noteKey] !== '' && (
            <pre className="note-saved">{notes[noteKey]}</pre>
          )}
        </section>
      </article>

      <aside className="chapter-code">
        {chapterProgramIds.length > 1 && (
          <div className="code-tabs" role="tablist" aria-label="本章 C 代码">
            {chapterProgramIds.map((id) => {
              const p = C_PROGRAMS[id];
              if (p === undefined) return null;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={id === selectedProgramId}
                  className={id === selectedProgramId ? 'code-tab active' : 'code-tab'}
                  onClick={() => setPickedProgram({ sectionKey, id })}
                >
                  {p.title}
                </button>
              );
            })}
          </div>
        )}
        {program !== undefined ? (
          <CodePanel title={program.title} lines={program.lines.map((l, i) => ({ text: l, note: program.notes?.[i + 1] }))} />
        ) : (
          <div className="panel chapter-code-empty">
            <p>本小节没有关联的 C 代码。</p>
            <p className="empty-hint">切换到「C 语言结构定义」或「逐行 C 代码」小节查看代码。</p>
          </div>
        )}
      </aside>
    </div>
  );
}

function SectionView({ section, chapterId }: { section: Section; chapterId: number }): React.ReactElement {
  const kindTitle = SECTION_KIND_TITLES[section.kind];
  const inlineDemos = section.kind === 'animation' ? LINEAR_LECTURE_DEMOS[chapterId] : undefined;
  return (
    <section className="section-view">
      <div className="section-kind">{kindTitle}</div>
      <h2>{section.title}</h2>
      {(section.body ?? []).map((para, i) => (
        <BodyBlock key={i} text={para} />
      ))}
      {section.bullets !== undefined && section.bullets.length > 0 && (
        <ul className="section-bullets">
          {section.bullets.map((b, i) => (
            <li key={i}>{b}</li>
          ))}
        </ul>
      )}
      {section.table !== undefined && (
        <table className="section-table">
          <thead>
            <tr>
              {section.table.headers.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {section.table.rows.map((row, i) => (
              <tr key={i}>
                {row.map((cell, j) => (
                  <td key={j}>{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {inlineDemos && <LectureDemo chapter={chapterId} specs={inlineDemos} />}
      {!inlineDemos && (section.vizOps ?? []).length > 0 && (
        <div className="viz-op-list">
          {(section.vizOps ?? []).map((op, i) => {
            const href = courseDemoHref(chapterId, op);
            if (href && (op.op === 'sort-run' || op.op === 'sort-compare')) {
              return <Link key={i} to={href} className="viz-op-card sort-demo-link">
                {op.label}<span aria-hidden="true">→</span>
              </Link>;
            }
            return (
              <div key={i} className="viz-op-card">
                <span className="viz-op-tag">动画</span>
                {op.label}
                {href ? <Link to={href} className="viz-op-run">在实验室打开 →</Link>
                  : <span className="empty-hint">请对照右侧 C 代码学习</span>}
              </div>
            );
          })}
        </div>
      )}
      {section.kind === 'quiz' && (
        <div className="viz-op-card">
          <span className="viz-op-tag">练习</span>
          <Link to={`/bank?chapter=${chapterId}`}>去题库做本章小测验 →</Link>
        </div>
      )}
      {section.kind === 'exercise' && (
        <div className="viz-op-card">
          <span className="viz-op-tag">编程</span>
          <Link to={`/coding?chapter=${chapterId}`}>去代码练习做本章编程题 →</Link>
        </div>
      )}
    </section>
  );
}

/** 渲染正文段落：``` 包裹的渲染为代码块；**加粗** 转换 */
function BodyBlock({ text }: { text: string }): React.ReactElement {
  const trimmed = text.replace(/^\n+|\n+$/g, '');
  if (trimmed.startsWith('```')) {
    const code = trimmed.replace(/^```[a-z]*\n?/, '').replace(/```$/, '');
    return (
      <pre className="section-code-block">
        <code>{code}</code>
      </pre>
    );
  }
  const parts = trimmed.split(/\*\*([^*]+)\*\*/g);
  return (
    <p className="section-para">
      {parts.map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : <span key={i}>{part}</span>))}
    </p>
  );
}
