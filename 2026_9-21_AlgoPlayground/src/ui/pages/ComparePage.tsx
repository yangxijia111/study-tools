/**
 * 排序比较模式：同一组数据上最多 3 种排序算法同步播放，
 * 单一时间轴驱动（engine 的 total = 各算法步数最大值，短者在末尾保持终态）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { allAlgorithms } from '../../core/registry';
import type { AlgorithmEntry, SortInput } from '../../core/registry';
import { frameMotionDuration } from '../../core/player/engine';
import { SORTING_GUIDE_LINK } from '../../core/learning/sortingPath';
import { collectSteps } from '../../core/step/step';
import type { VizStep } from '../../core/step/step';
import { PlayerBar } from '../components/PlayerBar';
import { ArrayBars } from '../components/frames/ArrayBars';
import { SortInputEditor } from '../editors/SortInputEditor';
import { usePlayback } from '../hooks/usePlayback';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';

interface Run {
  entry: AlgorithmEntry;
  steps: VizStep[];
}

export default function ComparePage() {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const sortEntries = useMemo(() => allAlgorithms().filter((e) => e.compareGroup === 'sorting'), []);
  const [array, setArray] = useState<number[]>([10, 3, 7, 1, 8, 2, 9, 4, 6, 5]);
  const [selected, setSelected] = useState<string[]>(['bubble-sort', 'selection-sort', 'quick-sort']);

  const runs: Run[] = useMemo(
    () =>
      selected
        .map((id) => sortEntries.find((e) => e.meta.id === id))
        .filter((e): e is AlgorithmEntry => Boolean(e))
        .map((entry) => ({ entry, steps: collectSteps(entry.run({ type: 'sort', array })) })),
    [array, selected, sortEntries],
  );

  const maxSteps = runs.reduce((m, r) => Math.max(m, r.steps.length), 0);
  // identityKey 传 runs 引用：切换算法组合后即使 maxSteps 碰巧相同也重建引擎，避免残留旧播放位置
  const { engine, snapshot } = usePlayback(maxSteps, runs);
  useKeyboardShortcuts(engine);
  useEffect(() => {
    const title = titleRef.current;
    const main = title?.closest('main');
    if (main) main.scrollTop = 0;
    title?.focus({ preventScroll: true });
  }, []);

  const commitArray = useCallback((input: SortInput) => {
    setArray(input.array);
  }, []);

  const toggleSelect = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 3) return prev; // 最多 3 个
      return [...prev, id];
    });
  };

  const motionMs = frameMotionDuration(snapshot);

  return (
    <div className="algo-page">
      <div className="algo-center">
        <section className="card editor-card" aria-label="比较模式设置">
          <div className="card-head">
            <h1 className="card-title" ref={titleRef} tabIndex={-1}>排序比较模式</h1>
            <Link className="card-sub" to={SORTING_GUIDE_LINK}>返回排序路线</Link>
          </div>
          <SortInputEditor value={{ type: 'sort', array }} onCommit={commitArray} />
          <div className="editor-row" role="group" aria-label="选择比较的算法（最多 3 个）">
            <span className="field-label">算法（最多 3 个）：</span>
            {sortEntries.map((e) => (
              <button
                key={e.meta.id}
                type="button"
                className={`btn btn-speed${selected.includes(e.meta.id) ? ' is-active' : ''}`}
                aria-pressed={selected.includes(e.meta.id)}
                onClick={() => toggleSelect(e.meta.id)}
              >
                {e.meta.name}
              </button>
            ))}
          </div>
        </section>

        <section className={`card viz-card compare-viz${array.length <= 15 ? ' compare-viz--few-values' : ''}`} aria-label="同步可视化">
          {runs.length === 0 ? (
            <div className="viz-empty">请至少选择一个算法</div>
          ) : (
            runs.map((r, idx) => {
              const last = r.steps.length - 1;
              const position = Math.min(snapshot.index, last);
              const step = r.steps[position];
              const initial = r.steps[0]?.frame;
              const previous = r.steps[position - 1]?.frame;
              if (!step) return null;
              return (
                <div key={r.entry.meta.id} className="compare-run">
                  <div className="compare-run-head">
                    <span className="compare-run-name">
                      {String.fromCharCode(65 + idx)} · {r.entry.meta.name}
                    </span>
                    <span className="compare-run-progress">
                      {position === last ? '已完成 · ' : ''}{position + 1} / {r.steps.length} 步
                    </span>
                  </div>
                  {step.frame.kind === 'array' ? <ArrayBars frame={step.frame}
                    initial={initial?.kind === 'array' ? initial : undefined}
                    previous={previous?.kind === 'array' ? previous : undefined}
                    motionMs={snapshot.index <= last ? motionMs : 0} /> : null}
                  <div className="compare-run-desc">{step.description}</div>
                </div>
              );
            })
          )}
        </section>

        {maxSteps > 0 ? <PlayerBar snapshot={snapshot} engine={engine} /> : null}
      </div>

      <aside className="algo-right" aria-label="统计对比">
        <section className="panel-card">
          <h3 className="panel-subtitle">统计对比</h3>
          <table className="compare-table" aria-label="算法统计对比">
            <thead>
              <tr>
                <th>算法</th>
                <th>Steps</th>
                <th>比较</th>
                <th>交换</th>
                <th>时间复杂度</th>
              </tr>
            </thead>
            <tbody>
              {runs.map((r) => {
                const last = r.steps[r.steps.length - 1].counters;
                return (
                  <tr key={r.entry.meta.id}>
                    <td>{r.entry.meta.name}</td>
                    <td>{r.steps.length}</td>
                    <td>{last.comparisons ?? '—'}</td>
                    <td>{last.swaps ?? '—'}</td>
                    <td>
                      <code>{r.entry.meta.timeComplexity}</code>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="editor-hint">
            三视图共用同一条时间轴；步数较少的算法在结束时保持最终有序状态。数组共 {array.length} 个元素。
          </p>
        </section>

        <section className="panel-card">
          <h3 className="panel-subtitle">稳定性对照</h3>
          <ul className="state-list">
            {runs.map((r) => (
              <li key={r.entry.meta.id}>
                <span className="state-key">{r.entry.meta.name}</span>
                <code className="state-val">{r.entry.meta.stability ?? '—'}</code>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </div>
  );
}
