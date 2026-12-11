/**
 * 算法页（注册表驱动的通用页面）：
 * 中栏 = 输入编辑器 + 可视化 + 播放器；右栏 = 教学面板。
 * 校验失败时保留上一次成功步骤并显示错误（STATE_SPEC §6）。
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { getAlgorithm } from '../../core/registry';
import type { AlgorithmEntry, AlgorithmInput } from '../../core/registry';
import { frameMotionDuration } from '../../core/player/engine';
import { collectSteps } from '../../core/step/step';
import type { VizStep } from '../../core/step/step';
import { getLearningStore } from '../../core/storage/store';
import { isArrayFrame, isStructureFrame, isTreeFrame, isGraphFrame, isRecursionFrame, isNQueensFrame, isDPFrame, isHashFrame, isHeapFrame } from '../../core/step/frame';
import { PlayerBar } from '../components/PlayerBar';
import { TeachingPanel } from '../components/TeachingPanel';
import { FrameView } from '../components/frames/FrameView';
import { ArrayStateView } from '../components/frames/ArrayStateView';
import { StructureStateView } from '../components/frames/StructureStateView';
import { TreeStateView } from '../components/frames/TreeStateView';
import { GraphStateView } from '../components/frames/GraphStateView';
import { RecursionStateView, NQueensStateView, DPStateView } from '../components/frames/P5StateViews';
import { HashStateView, HeapStateView } from '../components/frames/P13StateViews';
import { SortInputEditor } from '../editors/SortInputEditor';
import { SearchInputEditor } from '../editors/SearchInputEditor';
import { LinearInputEditor } from '../editors/LinearInputEditor';
import { LinkedListInputEditor } from '../editors/LinkedListInputEditor';
import { BSTInputEditor } from '../editors/BSTInputEditor';
import { TraversalInputEditor } from '../editors/TraversalInputEditor';
import { GraphInputEditor } from '../editors/GraphInputEditor';
import { RecursionInputEditor, NQueensInputEditor, DPInputEditor } from '../editors/RecursionDPEditors';
import { HashInputEditor, HeapInputEditor, UnionFindInputEditor } from '../editors/P13Editors';
import { usePlayback } from '../hooks/usePlayback';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import { useLearningProfile } from '../hooks/useLearningProfile';
import { explainStepBeginner, getBeginnerNote } from '../../core/learning/beginner';
import {
  SORTING_COMPARE_LINK,
  SORTING_COURSES,
  SORTING_GUIDE_LINK,
  sortingCourseLink,
} from '../../core/learning/sortingPath';
import { generatePredictQuestion } from '../../core/predict/engine';
import { buildShareQuery, parseShareQuery } from '../../core/share/url';
import type { PredictQuestion } from '../../core/predict/engine';
import { PredictCard } from '../components/PredictCard';
import { QuizCard } from '../components/QuizCard';
import { NoteEditor } from '../components/NoteEditor';
import { questionsByAlgorithm } from '../../core/quiz';
import '../../styles/sorting-lesson.css';

export default function AlgorithmPage() {
  const { algoId } = useParams();
  const entry = algoId ? getAlgorithm(algoId) : undefined;
  if (!entry) {
    return (
      <div className="page-missing">
        <h2>未找到该算法</h2>
        <p>请从左侧选择一个算法。</p>
      </div>
    );
  }
  return <AlgorithmPageInner key={entry.meta.id} entry={entry} />;
}

function InputEditor({
  input,
  entry,
  onCommit,
}: {
  input: AlgorithmInput;
  entry: AlgorithmEntry;
  onCommit: (i: AlgorithmInput) => void;
}) {
  switch (input.type) {
    case 'sort':
      return <SortInputEditor value={input} onCommit={onCommit} />;
    case 'search':
      return <SearchInputEditor value={input} onCommit={onCommit} />;
    case 'linear':
      return <LinearInputEditor value={input} onCommit={onCommit} />;
    case 'linkedlist':
      return <LinkedListInputEditor value={input} onCommit={onCommit} />;
    case 'bst':
      // 按条目区分（而非 operation）：遍历页"重建"提交 build 后仍应显示遍历编辑器
      return entry.meta.id === 'tree-traversal' ? (
        <TraversalInputEditor value={input} onCommit={onCommit} />
      ) : (
        <BSTInputEditor value={input} onCommit={onCommit} />
      );
    case 'graph':
      return <GraphInputEditor value={input} onCommit={onCommit} />;
    case 'hash':
      return <HashInputEditor value={input} onCommit={onCommit} />;
    case 'heap':
      return <HeapInputEditor value={input} onCommit={onCommit} />;
    case 'unionfind':
      return <UnionFindInputEditor value={input} onCommit={onCommit} />;
    case 'recursion':
      return <RecursionInputEditor value={input} onCommit={onCommit} />;
    case 'nqueens':
      return <NQueensInputEditor value={input} onCommit={onCommit} />;
    case 'dp':
      return <DPInputEditor value={input} onCommit={onCommit} />;
    default:
      return <p className="editor-placeholder">该类别的输入编辑器将在后续阶段提供</p>;
  }
}

function AlgorithmPageInner({ entry }: { entry: AlgorithmEntry }) {
  const [input, setInput] = useState<AlgorithmInput>(entry.defaultInput);
  const [steps, setSteps] = useState<VizStep[]>(() => collectSteps(entry.run(entry.defaultInput)));
  const [error, setError] = useState<string | null>(null);
  // 输入身份：本地 commit 不变；share 恢复时 +1，强制编辑器重挂以同步 shadow state（STATE_CONSISTENCY_SPEC §2.3）
  const [inputEpoch, setInputEpoch] = useState(0);
  const store = getLearningStore();
  const sortingCourseIndex = SORTING_COURSES.findIndex((course) => course.id === entry.meta.id);
  const sortingCourse = SORTING_COURSES[sortingCourseIndex];
  const nextSortingCourse = sortingCourse && SORTING_COURSES[sortingCourseIndex + 1];
  const nextSortingEntry = nextSortingCourse ? getAlgorithm(nextSortingCourse.id) : undefined;
  const lessonHeadingRef = useRef<HTMLHeadingElement>(null);
  const sortingGuideRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (sortingCourseIndex < 0) return;
    const heading = lessonHeadingRef.current;
    const target = heading && !heading.closest('[hidden]') ? heading : sortingGuideRef.current;
    const main = target?.closest('main');
    if (main) main.scrollTop = 0;
    target?.focus({ preventScroll: true });
  }, [sortingCourseIndex]);

  // 学习记录：进入页面计数（ref 防抖：StrictMode 重挂不重复计数）
  const viewedRef = useRef<string | null>(null);
  useEffect(() => {
    if (viewedRef.current === entry.meta.id) return;
    viewedRef.current = entry.meta.id;
    store.recordAlgorithmView(entry.meta.id);
  }, [entry.meta.id, store]);

  const commit = useCallback(
    (next: AlgorithmInput) => {
      const err = entry.validate(next);
      if (err) {
        setError(err);
        return;
      }
      setError(null);
      setInput(next);
      setSteps(collectSteps(entry.run(next)));
    },
    [entry],
  );

  const { engine, snapshot } = usePlayback(steps.length, steps);
  useKeyboardShortcuts(engine);

  // 学习记录：自动播放自然推进到末步才视为「看完动画」——
  // 手动 seek/next 到末步、分享链接直达末步都不应白得「看完」学分
  useEffect(() => {
    if (snapshot.finished && snapshot.endedNaturally && snapshot.total > 1) store.markAnimationWatched(entry.meta.id);
  }, [snapshot.finished, snapshot.endedNaturally, snapshot.total, entry.meta.id, store]);

  // Beginner Mode：当前步详解 + 算法要点（semantic-first 生成）。
  // beginnerOverride 来自分享链接（仅本次浏览）；用户手动切换全局开关后让位于用户选择
  const profile = useLearningProfile();
  const [beginnerOverride, setBeginnerOverride] = useState(false);
  const beginnerOn = beginnerOverride || profile.settings.beginnerMode;
  const beginner = useMemo(() => {
    if (!beginnerOn) return { detail: null, note: null };
    const step = steps[snapshot.index];
    const prev = snapshot.index > 0 ? steps[snapshot.index - 1] : null;
    return { detail: step ? explainStepBeginner(step, prev ?? null) : null, note: getBeginnerNote(entry.meta.id) };
  }, [beginnerOn, steps, snapshot.index, entry.meta.id]);

  // Predict Next Step：播放推进到出题点自动暂停出题；也可手动「考考我」
  const [predictMode, setPredictMode] = useState(false);
  const [focusedExperiment, setFocusedExperiment] = useState(false);
  const [inputExpanded, setInputExpanded] = useState(false);
  const [teachingExpanded, setTeachingExpanded] = useState(false);
  const inputPanelId = useId();
  const teachingPanelId = useId();
  const [predictSession, setPredictSession] = useState({ total: 0, correct: 0 });
  const [predict, setPredict] = useState<{ question: PredictQuestion; stepIndex: number } | null>(null);
  // 本运行已出过题的步下标：答完恢复播放时 index 尚未推进，若不去重会在同一步重复弹出同一道题（死循环）
  const askedStepsRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    if (!predictMode || predict !== null || !snapshot.playing) return;
    if (askedStepsRef.current.has(snapshot.index)) return;
    if (snapshot.index > 0 && snapshot.index % 4 === 3) {
      const q = generatePredictQuestion(steps, snapshot.index);
      if (q) {
        engine.pause();
        askedStepsRef.current.add(snapshot.index);
        setPredict({ question: q, stepIndex: snapshot.index });
      }
    }
  }, [predictMode, predict, snapshot.playing, snapshot.index, steps, engine]);

  const askNow = useCallback(() => {
    const q = generatePredictQuestion(steps, snapshot.index);
    if (q) {
      engine.pause();
      askedStepsRef.current.add(snapshot.index);
      setPredict({ question: q, stepIndex: snapshot.index });
    }
  }, [steps, snapshot.index, engine]);

  const answerPredict = useCallback(
    (selected: number) => {
      if (predict === null) return;
      const correct = selected === predict.question.answerIndex;
      store.recordPredictAttempt(entry.meta.id, {
        stepIndex: predict.stepIndex,
        stepType: predict.question.stepType,
        correct,
      });
      setPredictSession((s) => ({ total: s.total + 1, correct: s.correct + (correct ? 1 : 0) }));
    },
    [predict, store, entry.meta.id],
  );

  const proceedPredict = useCallback(() => {
    setPredict(null);
    // 「继续动画」要真的恢复播放（此前只关闭卡片，用户手动恢复播放会在同一步重复出题）
    engine.play();
  }, [engine]);

  // Quiz：本算法题组与历史记录
  const quizQuestions = useMemo(() => questionsByAlgorithm(entry.meta.id), [entry.meta.id]);
  const quizHistory = useMemo(() => {
    const out: Record<string, { attemptCount: number; lastCorrect: boolean }> = {};
    const rec = profile.progress[entry.meta.id]?.quiz;
    if (rec) {
      for (const [qid, r] of Object.entries(rec)) out[qid] = { attemptCount: r.attemptCount, lastCorrect: r.lastCorrect };
    }
    return out;
  }, [profile.progress, entry.meta.id]);
  const answerQuiz = useCallback(
    (questionId: string, correct: boolean) => {
      store.recordQuizAnswer(entry.meta.id, questionId, correct);
    },
    [store, entry.meta.id],
  );

  const bookmarked = profile.bookmarks.some((b) => b.targetId === entry.meta.id);
  const [shareCopied, setShareCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  // 「已复制 ✓ / 复制失败」反馈的定时器句柄：连点时先清旧定时器，卸载时清除，避免反馈提前熄灭与卸载后 setState
  const shareCopiedTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (shareCopiedTimerRef.current !== null) window.clearTimeout(shareCopiedTimerRef.current);
    },
    [],
  );
  /** 复制结果反馈（2 秒后自动复原）；只在剪贴板真正写入成功时显示「已复制」 */
  const showShareResult = useCallback((ok: boolean) => {
    setShareCopied(ok ? 'ok' : 'fail');
    if (shareCopiedTimerRef.current !== null) window.clearTimeout(shareCopiedTimerRef.current);
    shareCopiedTimerRef.current = window.setTimeout(() => setShareCopied('idle'), 2000);
  }, []);

  // Share：挂载时解析 URL query 中的分享数据（无效则回退默认并提示一次）
  const [searchParams] = useSearchParams();
  const [shareNotice, setShareNotice] = useState<string | null>(null);
  // 分享携带的步下标：新 steps 就绪后 seek（engine 依赖 steps.length 重建，须延后）。
  // 用 state 而非 ref：StrictMode 双挂载会重建 engine，ref 版本会被提前消费导致 seek 丢失
  const [pendingSeek, setPendingSeek] = useState<number | null>(null);
  const shareAppliedRef = useRef(false);
  useEffect(() => {
    if (shareAppliedRef.current) return;
    shareAppliedRef.current = true;
    const search = searchParams.toString();
    if (!search) return;
    const defaultVariant =
      entry.defaultInput.type === 'search' ? entry.defaultInput.variant : undefined;
    const result = parseShareQuery(input.type, search, {
      algorithmId: entry.meta.id,
      defaultSearchVariant: defaultVariant,
    });
    if (!result) {
      setShareNotice('分享链接中的数据无效，已使用默认输入。');
      return;
    }
    const err = entry.validate(result.input);
    if (err) {
      setShareNotice('分享链接中的数据无效，已使用默认输入。');
      return;
    }
    const newSteps = collectSteps(entry.run(result.input));
    setInput(result.input);
    setSteps(newSteps);
    setInputEpoch((e) => e + 1); // 编辑器重挂，消除 shadow state 分叉
    if (result.beginnerMode) {
      setBeginnerOverride(true);
      setShareNotice('新手详解已由分享链接开启（仅本次浏览生效）。');
    }
    if (result.step !== null) {
      // clamp 到合法范围（s=25 但只有 18 步 → 17），不崩溃
      const clamped = Math.max(0, Math.min(result.step, Math.max(0, newSteps.length - 1)));
      setPendingSeek(clamped);
      if (result.step !== clamped) {
        setShareNotice(`分享中的步数超出范围，已跳到第 ${clamped + 1} 步。`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 分享步恢复：新 steps + 新 engine 就绪后执行 seek（幂等，StrictMode 双跑安全）
  useEffect(() => {
    if (pendingSeek === null) return;
    engine.seek(Math.max(0, Math.min(pendingSeek, Math.max(0, steps.length - 1))));
    setPendingSeek(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingSeek, steps, engine]);

  // 用户手动切换全局 Beginner 开关后，分享链接的 override 让位于用户选择
  const lastGlobalBeginnerRef = useRef(profile.settings.beginnerMode);
  useEffect(() => {
    if (lastGlobalBeginnerRef.current !== profile.settings.beginnerMode) {
      lastGlobalBeginnerRef.current = profile.settings.beginnerMode;
      setBeginnerOverride(false);
    }
  }, [profile.settings.beginnerMode]);

  const step = steps[snapshot.index];
  const motionMs = frameMotionDuration(snapshot);
  const stateSlot = step && isArrayFrame(step.frame) ? (
    <ArrayStateView frame={step.frame} />
  ) : step && isStructureFrame(step.frame) ? (
    <StructureStateView frame={step.frame} />
  ) : step && isTreeFrame(step.frame) ? (
    <TreeStateView frame={step.frame} />
  ) : step && isGraphFrame(step.frame) ? (
    <GraphStateView frame={step.frame} />
  ) : step && isRecursionFrame(step.frame) ? (
    <RecursionStateView frame={step.frame} />
  ) : step && isNQueensFrame(step.frame) ? (
    <NQueensStateView frame={step.frame} />
  ) : step && isDPFrame(step.frame) ? (
    <DPStateView frame={step.frame} />
  ) : step && isHashFrame(step.frame) ? (
    <HashStateView frame={step.frame} />
  ) : step && isHeapFrame(step.frame) ? (
    <HeapStateView frame={step.frame} />
  ) : undefined;

  const canPredictCurrent = useMemo(
    () => generatePredictQuestion(steps, snapshot.index) !== null,
    [steps, snapshot.index],
  );
  const inputPanel = (
    <section id={inputPanelId} className="card editor-card" aria-label="输入" hidden={focusedExperiment && !inputExpanded}>
      <div className="card-head">
        <h1 className="card-title" ref={sortingCourse ? lessonHeadingRef : undefined} tabIndex={sortingCourse ? -1 : undefined}>
          {entry.meta.name}
        </h1>
        <span className="card-sub">{entry.meta.enName}</span>
        <button
          type="button"
          className={`btn btn-icon bookmark-btn${bookmarked ? ' is-on' : ''}`}
          aria-pressed={bookmarked}
          aria-label={bookmarked ? '取消收藏' : '收藏本算法'}
          title={bookmarked ? '取消收藏' : '收藏'}
          onClick={() => store.toggleBookmark(entry.meta.id)}
        >
          {bookmarked ? '★' : '☆'}
        </button>
        <button
          type="button"
          className="btn btn-icon share-btn"
          aria-label={shareCopied === 'ok' ? '链接已复制' : shareCopied === 'fail' ? '复制失败，链接未写入剪贴板' : '复制分享链接'}
          title="复制分享链接（含当前输入数据）"
          onClick={() => {
            const query = buildShareQuery(input, {
              algorithmId: entry.meta.id,
              step: snapshot.index,
              beginner: profile.settings.beginnerMode,
            });
            const url = `${window.location.origin}${window.location.pathname}#/${entry.meta.category}/${entry.meta.id}?${query}`;
            // 剪贴板不可用或写入失败时如实反馈。
            if (typeof navigator.clipboard?.writeText === 'function') {
              navigator.clipboard.writeText(url).then(
                () => showShareResult(true),
                () => showShareResult(false),
              );
            } else {
              showShareResult(false);
            }
          }}
        >
          {shareCopied === 'ok' ? '已复制 ✓' : shareCopied === 'fail' ? '复制失败' : '🔗'}
        </button>
      </div>
      <InputEditor key={`${entry.meta.id}:${inputEpoch}`} input={input} entry={entry} onCommit={commit} />
      {error ? (
        <p className="form-error form-error--page" role="alert">
          {error}
        </p>
      ) : null}
      {shareNotice ? (
        <p className="share-notice" role="status">
          {shareNotice}
          <button type="button" className="btn btn-icon" aria-label="关闭提示" onClick={() => setShareNotice(null)}>
            ✕
          </button>
        </p>
      ) : null}
    </section>
  );

  const teachingContent = (
    <>
      <TeachingPanel meta={entry.meta} step={step} stateSlot={stateSlot} beginner={beginner} />
      {quizQuestions.length > 0 ? (
        <QuizCard questions={quizQuestions} history={quizHistory} onAnswer={answerQuiz} />
      ) : null}
      <NoteEditor algorithmId={entry.meta.id} />
    </>
  );
  const predictCard = predictMode && predict !== null ? (
    <PredictCard
      active={predict}
      session={predictSession}
      onAnswer={answerPredict}
      onProceed={proceedPredict}
      onClose={() => {
        setPredictMode(false);
        setPredict(null);
      }}
    />
  ) : null;

  return (
    <div className={`algo-page${focusedExperiment ? ' algo-page--focus' : ''}${sortingCourse ? ' sorting-lesson' : ''}`} data-input-expanded={inputExpanded}>
      <div className="algo-center">
        <div className={focusedExperiment ? 'focus-toolbar' : 'layout-toolbar'}>
          <div>
            {sortingCourse ? (
              <nav className="sorting-lesson-route" aria-label="当前排序课">
                <Link ref={sortingGuideRef} to={SORTING_GUIDE_LINK}><span aria-hidden="true">←</span>排序路线</Link>
                <span>第 {sortingCourseIndex + 1} / {SORTING_COURSES.length} 课</span>
              </nav>
            ) : null}
            {focusedExperiment ? <strong>{entry.meta.name} · 专注实验</strong> : sortingCourse ? null : <span>用默认示例点「下一步」，对照动画和步骤说明。</span>}
            {focusedExperiment && !sortingCourse ? <span>图形、播放条、当前步骤与预测题同屏，资料按需展开。</span> : null}
          </div>
          <div className="focus-toolbar-actions">
            <button
              type="button"
              className="btn focus-input-toggle"
              hidden={!focusedExperiment}
              aria-expanded={inputExpanded}
              aria-controls={inputPanelId}
              onClick={() => setInputExpanded((expanded) => !expanded)}
            >
              {inputExpanded ? '收起输入与分享' : '输入与分享'}
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={focusedExperiment}
              onClick={() => setFocusedExperiment((focused) => !focused)}
            >
              {focusedExperiment ? '返回原布局' : '开启专注实验'}
            </button>
          </div>
        </div>
        {inputPanel}

        <section className="card viz-card" aria-label="算法可视化" style={{ '--viz-step-motion': `${motionMs}ms` } as CSSProperties}>
          {sortingCourse ? (
            <p className="sorting-lesson-prompt">
              <strong>观察任务</strong>
              <span>直接点「下一步」，观察算法如何{sortingCourse.focus}。</span>
            </p>
          ) : null}
          {step ? <FrameView frame={step.frame} initial={steps[0]?.frame} previous={steps[snapshot.index - 1]?.frame} motionMs={motionMs} />
            : <div className="viz-empty">暂无可视化内容</div>}
        </section>

        <PlayerBar snapshot={snapshot} engine={engine} />

        <section className="experiment-insights" aria-label="当前步骤与预测题">
          <section className="card focus-step-card step-card" aria-label="当前步骤" aria-live={snapshot.playing ? 'off' : 'polite'} hidden={!focusedExperiment}>
            <h2>当前步骤</h2>
            <p className="step-description">{step ? step.description : '暂无步骤'}</p>
            {beginnerOn && (beginner.detail || beginner.note) ? (
              <details className="focus-beginner-details">
                <summary>查看新手逐步详解</summary>
                {beginner.detail ? <p className="beginner-detail">{beginner.detail}</p> : null}
                {beginner.note ? <p className="beginner-note"><span className="beginner-note-tag">要点</span>{beginner.note}</p> : null}
              </details>
            ) : null}
          </section>
          <div className="experiment-prediction">
            <div className="predict-bar" aria-label="预测模式控制" hidden={focusedExperiment && predict !== null}>
              <h2 className="focus-predict-heading" hidden={!focusedExperiment}>预测下一步</h2>
              <p className="focus-predict-description" hidden={!focusedExperiment}>
                {!predictMode ? '开启后，播放每推进几步会暂停出题；也可手动预测当前步骤的下一步。' : canPredictCurrent ? '针对当前步骤预测算法的下一步。' : '当前步骤不适合出题，请用播放条逐步查看后再试。'}
              </p>
              <button
                type="button"
                className={`btn predict-toggle${predictMode ? ' is-on' : ''}`}
                aria-pressed={predictMode}
                onClick={() => {
                  setPredictMode((value) => !value);
                  setPredict(null);
                }}
              >
                {focusedExperiment ? (predictMode ? '关闭预测模式' : '开启预测模式') : '预测模式'}
              </button>
              <button type="button" className="btn" onClick={askNow} disabled={!predictMode || predict !== null || (focusedExperiment && !canPredictCurrent)}>
                {focusedExperiment ? '预测下一步' : '考考我'}
              </button>
              <span className="predict-hint" hidden={focusedExperiment || !predictMode}>开启后，播放每推进几步会暂停出题：猜一猜算法的下一步。</span>
            </div>
            {predictCard}
          </div>
        </section>
        <div
          className={`focus-teaching-toggle${sortingCourse ? ' sorting-lesson-actions' : ''}`}
          hidden={!focusedExperiment && !sortingCourse}
        >
          <button
            type="button"
            className="btn"
            hidden={!focusedExperiment}
            aria-expanded={teachingExpanded}
            aria-controls={teachingPanelId}
            onClick={() => setTeachingExpanded((expanded) => !expanded)}
          >
            {teachingExpanded ? '收起教学资料、随堂测验与笔记' : '教学资料、随堂测验与笔记'}
          </button>
          {sortingCourse ? (
            <nav className="sorting-lesson-next" aria-label="后续学习">
              <Link
                className="btn"
                to={nextSortingCourse ? sortingCourseLink(nextSortingCourse.id) : SORTING_COMPARE_LINK}
              >
                {nextSortingEntry ? `下一课 · ${nextSortingEntry.meta.name}` : '开始排序对比'}
                <span aria-hidden="true"> →</span>
              </Link>
            </nav>
          ) : null}
        </div>
      </div>

      <aside id={teachingPanelId} className="algo-right" aria-label="教学说明" hidden={focusedExperiment && !teachingExpanded}>
        {teachingContent}
      </aside>
    </div>
  );
}
