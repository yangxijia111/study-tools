/**
 * 可视化组合容器：左 C 代码 / 中数据结构画布 / 右变量·内存·调用栈 / 底部播放器（UI_UX_SPEC §3.1）。
 * 画布内容由 renderState 插槽提供（各数据结构渲染器）；三者与代码行严格同步（FR-VIZ-12）。
 */
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { MotionContext } from './engine/motion';
import type { Step } from '../core/types';
import { usePlayback } from './engine/usePlayback';
import { CodePanel, type CodeLineExplain } from './panels/CodePanel';
import { CallStackPanel, MemoryPanel, VariablesPanel } from './panels/StatePanels';
import { PlaybackBar } from './panels/PlaybackBar';
import { pseudocodeLine, type Pseudocode } from './pseudocode';
import '../ui/lecture.css';

export interface VisualizationShellProps<S> {
  steps: Step<S>[];
  codeTitle: string;
  codeLines: CodeLineExplain[];
  /** 渲染当前状态（afterState/beforeState + 高亮 + 当前步骤） */
  renderState: (state: S | null, highlight: string[], step: Step<S> | null) => ReactNode;
  beginnerMode?: boolean;
  /** 画布上方附加信息（如遍历输出序列） */
  canvasHeader?: ReactNode;
  /** 完成后的附加提示 */
  outcomeNote?: ReactNode;
  pseudocode?: Pseudocode;
  canvasFirst?: boolean;
}

export function VisualizationShell<S>({
  steps,
  codeTitle,
  codeLines,
  renderState,
  beginnerMode = false,
  canvasHeader,
  outcomeNote,
  pseudocode,
  canvasFirst = false,
}: VisualizationShellProps<S>): React.ReactElement {
  const ctrl = usePlayback<S>(steps);
  const { setSteps } = ctrl;
  // 即使步骤数相同，切换操作也必须取消上一条轨迹。
  const [sequence, setSequence] = useState(steps);
  const [motionRevision, setMotionRevision] = useState(0);
  if (sequence !== steps) {
    setSequence(steps);
    setMotionRevision((revision) => revision + 1);
    setSteps(steps);
  }
  const step = ctrl.currentStep;
  const hasCallStack = steps.some((s) => s.callStack !== undefined && s.callStack.length > 0);
  const finished = ctrl.total > 0 && ctrl.index === ctrl.total - 1;
  const failed = step?.type === 'error';
  const [codeMode, setCodeMode] = useState<'pseudo' | 'c'>('pseudo');
  const showPseudo = pseudocode !== undefined && codeMode === 'pseudo';
  const [expanded, setExpanded] = useState(false);
  const stage = useRef<HTMLDialogElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);

  const toggleStage = (next: boolean): void => {
    const dialog = stage.current;
    if (!dialog) return;
    if (next) {
      // 把同一画布移入顶层，播放器保持挂载。
      dialog.removeAttribute('open');
      dialog.showModal();
    } else {
      dialog.close();
      dialog.setAttribute('open', '');
    }
    setExpanded(next);
    expandButton.current?.focus({ preventScroll: true });
  };

  const playback = <PlaybackBar ctrl={ctrl} />;
  const contents = (
    <>
      {canvasFirst && playback}
      <div className="viz-main">
        <div className="trace-code">
          {pseudocode && <div className="trace-code-tabs" role="group" aria-label="代码视图">
            <button type="button" aria-pressed={showPseudo} onClick={() => setCodeMode('pseudo')}>伪代码步骤</button>
            <button type="button" aria-pressed={!showPseudo} onClick={() => setCodeMode('c')}>对应 C 代码</button>
          </div>}
          <CodePanel title={showPseudo ? pseudocode.title : codeTitle} lines={showPseudo ? pseudocode.lines : codeLines}
            kind={showPseudo ? '伪代码' : 'C 代码'}
            activeLine={showPseudo ? pseudocodeLine(pseudocode, step?.codeLine ?? 0) : step?.codeLine ?? 0} beginnerMode={beginnerMode} />
          {pseudocode && step && <div className="trace-source-line">同步至 C 代码第 {step.codeLine} 行</div>}
        </div>
        <div className="viz-canvas-wrap panel">
          {canvasFirst ? (
            <header className="viz-canvas-header viz-stage-header">
              <strong>链表动画</strong>
              {canvasHeader}
              <button ref={expandButton} type="button" className="btn" aria-expanded={expanded} onClick={() => toggleStage(!expanded)}>
                {expanded ? '退出放大' : '放大画布'}
              </button>
            </header>
          ) : canvasHeader != null && <div className="viz-canvas-header">{canvasHeader}</div>}
          <div className="viz-canvas" data-step-motion={ctrl.stepMotionMs > 0 ? '' : undefined}
            style={{ '--step-motion-duration': `${ctrl.stepMotionMs}ms` } as CSSProperties}>
            <MotionContext.Provider value={{ durationMs: ctrl.stepMotionMs, revision: motionRevision }}>
              {renderState(ctrl.currentState, step?.highlight ?? [], step)}
            </MotionContext.Provider>
          </div>
          {beginnerMode && step?.beginnerNote !== undefined && (
            <div className="viz-beginner-note">
              <span className="bn-tag">新手模式</span>
              {step.beginnerNote}
            </div>
          )}
          {finished && !failed && outcomeNote !== undefined && <div className="viz-outcome ok">{outcomeNote}</div>}
          {failed && (
            <div className="viz-outcome fail">
              <strong>操作失败：</strong>
              {step.description}
            </div>
          )}
        </div>
        <div className="viz-side">
          <VariablesPanel variables={step?.variables ?? []} />
          <MemoryPanel memory={step?.memory ?? { cells: [], simulated: true }} />
          {hasCallStack && <CallStackPanel frames={step?.callStack ?? []} />}
        </div>
      </div>
      {!canvasFirst && playback}
    </>
  );
  return canvasFirst ? (
    <dialog
      ref={stage}
      className="viz-shell viz-shell-canvas-first"
      aria-label="链表实验动画"
      open
      onCancel={(event) => { event.preventDefault(); toggleStage(false); }}
    >
      {contents}
    </dialog>
  ) : <div className="viz-shell">{contents}</div>;
}
