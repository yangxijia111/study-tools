"use client";
import { useState } from 'react';
import { LabProvider, useLab, useLabStore } from "@/stores/LabProvider";
import { MathFieldRegistry } from "@/components/math-input/registry";
import { ExpressionPanel } from "@/components/math-input/ExpressionPanel";
import { ParameterPanel } from "@/components/parameters/ParameterPanel";
import { MathKeyboard } from "@/components/math-keyboard/MathKeyboard";
import { Graph2D } from "@/components/graph/Graph2D";
import {DerivativePanel} from '@/components/parameters/DerivativePanel';
import {IntegralPanel} from '@/components/parameters/IntegralPanel';
import {LimitPanel} from '@/components/parameters/LimitPanel';
import {TaylorPanel} from '@/components/parameters/TaylorPanel';
import {NewtonPanel} from '@/components/parameters/NewtonPanel';
import {GeometryPanel} from '@/components/parameters/GeometryPanel';
import {ExplorePanel} from '@/components/lab/ExplorePanel';
import { LearningCatalog } from '@/components/learning/LearningCatalog';
import { LessonGuide } from '@/components/learning/LessonGuide';
import { startLearningLesson } from '@/components/learning/start-lesson';
import { LEARNING_LESSONS, type LearningLesson } from '@/content/calculus-curriculum';
import { MAX_EXPRESSIONS } from '@/stores/lab-store';
import { getLessonProgress } from '@/components/learning/learning-state';
import { useLearningState } from '@/components/learning/use-learning-state';

function ExperimentPanels(): React.JSX.Element | null {
  const derivative = useLab(s => s.derivative.enabled);
  const integral = useLab(s => s.integral.enabled);
  const limit = useLab(s => s.limit.enabled);
  const taylor = useLab(s => s.taylor.enabled);
  const newton = useLab(s => s.newton.enabled);
  const geometry = useLab(s => s.geometry.enabled);
  const panel = [
    { id: 'derivative', enabled: derivative, node: <DerivativePanel/> },
    { id: 'integral', enabled: integral, node: <IntegralPanel/> },
    { id: 'limit', enabled: limit, node: <LimitPanel/> },
    { id: 'taylor', enabled: taylor, node: <TaylorPanel/> },
    { id: 'newton', enabled: newton, node: <NewtonPanel/> },
    { id: 'geometry', enabled: geometry, node: <GeometryPanel/> },
  ].find(item => item.enabled);
  if (!panel) return null;
  return <>
    <div className="tools-heading"><span>实验参数</span></div>
    <div className="experiment-controls"><div key={panel.id} id={`panel-${panel.id}`} className="experiment-control" tabIndex={-1}>{panel.node}</div></div>
  </>;
}

function LearningWorkspace(): React.JSX.Element {
  const store = useLabStore();
  const learning = useLearningState();
  const [guided, setGuided] = useState(true);
  const [catalogOpen, setCatalogOpen] = useState<boolean | null>(null);
  const [selection, setSelection] = useState<{ lessonId: string; expressionId: string } | null>(null);
  const [feedback, setFeedback] = useState('');
  const activeId = useLab(s => s.activeId);
  const active = useLab(s => s.expressions.find(e => e.id === s.activeId));
  const mode = useLab(s => s.geometry.enabled ? 'geometry' : s.derivative.enabled ? 'derivative' : s.integral.enabled ? 'integral' : s.limit.enabled ? 'limit' : s.taylor.enabled ? 'taylor' : s.newton.enabled ? 'newton' : 'graph');
  const full = useLab(s => s.expressions.length >= MAX_EXPRESSIONS && !s.expressions.some(e => !e.rawLatex.trim()));
  const lesson = LEARNING_LESSONS.find(item => item.id === learning.state.lastLessonId);
  const restored = !!lesson && selection?.lessonId !== lesson.id;
  const matches = lesson && selection?.lessonId === lesson.id && selection.expressionId === activeId && active?.status === 'valid' && active.visible && active.rawLatex === lesson.latex && mode === lesson.mode;
  const catalogVisible = catalogOpen ?? !lesson;
  const locate = (target: string): void => {
    const panel = document.getElementById(target);
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: 'nearest', behavior: 'instant' });
  };
  const start = (next: LearningLesson): void => {
    if (!learning.ready) { setFeedback('正在读取学习记录，请稍候。'); return; }
    const result = startLearningLesson(store, next);
    if (!result.ok) { setFeedback(result.message); return; }
    setSelection({ lessonId: next.id, expressionId: result.expressionId });
    learning.dispatch({ type: 'select', lessonId: next.id });
    setCatalogOpen(false);
    setFeedback(`已打开「${next.title}」，跟着观察卡开始动手。`);
    requestAnimationFrame(() => {
      const aside = document.querySelector<HTMLElement>('.workspace > aside');
      if (aside) aside.scrollTop = 0;
      locate('lesson-guide');
    });
  };
  return <>
    <div className="learning-mode-bar"><div className="learning-mode-switch" role="group" aria-label="学习方式"><button aria-pressed={guided} onClick={() => setGuided(true)}>按章节学习</button><button aria-pressed={!guided} onClick={() => setGuided(false)}>自由探索</button></div><span>{guided ? '① 选知识点　② 动手调整　③ 对照理解' : '输入自己的公式，也可从示例开始'}</span></div>
    {guided && <>{lesson && <button className="change-lesson" aria-expanded={catalogVisible} aria-controls="course-catalog" onClick={() => setCatalogOpen(!catalogVisible)}>{catalogVisible ? '收起课程目录' : '更换知识点'} <span aria-hidden="true">{catalogVisible ? '−' : '+'}</span></button>}<div id="course-catalog" hidden={!catalogVisible}><LearningCatalog onStart={start} full={full} learningState={learning.state}/></div></>}
    <ExplorePanel showLibrary={!guided}/>
    {feedback && <p className="learning-feedback" role="status">{feedback}</p>}
    <div className="learning-feedback"><p data-testid="learning-save-status" role={learning.saveStatus.kind === 'error' ? 'alert' : 'status'}>{learning.saveStatus.message}</p>
      {learning.saveStatus.kind === 'error' && <button onClick={learning.retrySave}>重试保存学习记录</button>}</div>
    {guided && restored && lesson && <div className="lesson-detached"><p>已恢复学习记录，实验设置保持当前状态。</p><p>观察卡对应「{lesson.title}」，当前图像未重新载入本课预设；可继续作答，或主动载入实验。</p><button onClick={() => start(lesson)}>重新载入本课实验</button></div>}
    {guided && (matches || restored) && lesson && <LessonGuide key={lesson.id} lesson={lesson}
      progress={getLessonProgress(learning.state, lesson.id)}
      onDraft={value => learning.dispatch({ type: 'draft', lessonId: lesson.id, value })}
      onSubmit={() => learning.dispatch({ type: 'submit', lessonId: lesson.id })}
      onRate={rating => learning.dispatch({ type: 'rate', lessonId: lesson.id, rating })}
      onLocate={() => locate(`panel-${lesson.mode}`)} onRestart={() => start(lesson)}/>}
    {guided && lesson && !matches && !restored && <div className="lesson-detached"><p>当前公式或实验已改变。你可以继续自由探索，或重新打开「{lesson.title}」跟着学习。</p><button onClick={() => start(lesson)}>回到本课演示</button></div>}
    {!lesson && guided && <p className="workspace-starter">还不知道从哪开始？试试第一章的极限演示，公式与观察步骤都已准备好。</p>}
    <div className="workspace">
      <aside aria-label="表达式与参数">
        <div id="panel-graph" tabIndex={-1}><ExpressionPanel/><ParameterPanel/></div>
        <ExperimentPanels/>
      </aside>
      <Graph2D/>
    </div>
    <MathKeyboard/>
  </>;
}

export default function MathLabClient():React.JSX.Element {
  return <LabProvider><MathFieldRegistry>
    <LearningWorkspace/>
  </MathFieldRegistry></LabProvider>;
}

