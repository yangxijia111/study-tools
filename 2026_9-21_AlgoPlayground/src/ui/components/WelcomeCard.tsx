/**
 * First Run Welcome：单屏欢迎卡片，仅首次访问显示（settings.welcomeDone）。
 * 可 Skip、可键盘操作（Esc 关闭）；不做多屏强制 Tutorial。
 */
import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { getLearningStore } from '../../core/storage/store';
import { LEARNING_SECTIONS } from '../../core/learning/path';
import { SORTING_COURSES, sortingCourseLink } from '../../core/learning/sortingPath';
import { useLearningProfile } from '../hooks/useLearningProfile';
import '../../styles/refinement.css';

export function WelcomeCard() {
  const store = getLearningStore();
  const profile = useLearningProfile();
  const open = !profile.settings.welcomeDone;
  const dialogRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (!open) return;
    const previouslyFocused = document.activeElement;
    startRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        store.markWelcomeDone();
      }
      if (e.key !== 'Tab') return;
      const focusable = dialogRef.current?.querySelectorAll<HTMLElement>('a[href], button:not(:disabled), [tabindex="0"]');
      if (!focusable?.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const outside = !dialogRef.current?.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || outside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || outside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      if (previouslyFocused instanceof HTMLElement && previouslyFocused.isConnected) previouslyFocused.focus();
    };
  }, [open, store]);

  if (!open) return null;

  const dismiss = () => store.markWelcomeDone();

  return (
    <div ref={dialogRef} className="welcome-overlay welcome-refined" role="dialog" aria-modal="true" aria-label="欢迎使用 AlgoPlayground">
      <div className="welcome-card card">
        <div className="welcome-topline">
          <button className="btn btn-icon welcome-close" type="button" aria-label="关闭欢迎" title="关闭欢迎 (Esc)" onClick={dismiss}>×</button>
        </div>
        <h1>
          <span aria-hidden="true">▶</span> 欢迎来到 AlgoPlayground
        </h1>
        <p className="welcome-lead">
          第一次学习可以从冒泡排序开始。用默认数据，点「下一步」观察两个相邻元素怎样比较和交换。
        </p>
        <p className="welcome-lead">也可以按完整的 {LEARNING_SECTIONS.length} 章路线，从基础概念开始。</p>
        <div className="welcome-actions">
          <Link ref={startRef} className="btn btn-primary" to={sortingCourseLink(SORTING_COURSES[0].id)} onClick={dismiss}>
            从冒泡排序开始
          </Link>
          <Link className="btn" to="/learn" onClick={dismiss}>
            查看完整学习路线
          </Link>
          <button type="button" className="btn" onClick={dismiss}>
            跳过
          </button>
        </div>
        <p className="welcome-footer"><span>本地保存 · 无需注册</span><span><kbd>Esc</kbd> 随时关闭</span></p>
      </div>
    </div>
  );
}
