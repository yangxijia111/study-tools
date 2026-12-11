/**
 * 可视化实验室（Playground）：选择数据结构 → 输入数据 → 执行操作 → 动画（FR-LAB）。
 * P5：线性结构；P6/P7 通过 ALL_LABS 追加树/图/排序。
 */
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Step, VisualState } from '../core/types';
import { VisualizationShell } from '../visualization/VisualizationShell';
import { LINEAR_LABS, opCode, resolveOpParams } from '../visualization/labs';
import { ADVANCED_LABS } from '../visualization/labs-advanced';
import { SortingLab } from '../visualization/sorting-lab';
import type { LabDef, LabOpDef } from '../visualization/labs';
import { StateRenderer } from '../visualization/renderers/StateRenderer';
import { useAppStore } from '../ui/AppStore';
import '../ui/refinement.css';
import { buildLectureDemo, demoOperation, parseDemoPreset } from '../visualization/lecture-demo';
import { operationPseudocode } from '../visualization/pseudocode';

/** 全部实验室（P6/P7 追加后在此合并） */
function allLabs(): LabDef<VisualState>[] {
  return [...LINEAR_LABS, ...ADVANCED_LABS] as unknown as LabDef<VisualState>[];
}

export function LabPage(): React.ReactElement {
  const [params] = useSearchParams();
  const { beginnerMode } = useAppStore();
  const labs = useMemo(() => allLabs(), []);
  const chapter = params.get('chapter');
  const [requested] = useState(() => {
    const id = params.get('op');
    if (!id) return { demo: undefined, error: null };
    try { return { demo: buildLectureDemo({ op: id, label: '', preset: parseDemoPreset(params.get('preset')) }), error: null }; }
    catch (cause) { return { demo: undefined, error: cause instanceof Error ? cause.message : String(cause) }; }
  });
  const [labId, setLabId] = useState<string>(() => requested.demo?.lab.id ?? chapterToLabId(chapter));
  const lab = labs.find((l) => l.id === labId) ?? labs[0]!;
  const [initText, setInitText] = useState(requested.demo?.initText ?? lab.initPlaceholder);
  const [state, setState] = useState<VisualState | null>(() => requested.demo?.result.state ?? lab.parseInit(lab.initPlaceholder));
  const [steps, setSteps] = useState<Step[]>(requested.demo?.result.steps ?? []);
  const [code, setCode] = useState<{ title: string; lines: Array<{ text: string; note?: string }> }>(requested.demo?.code ?? { title: '', lines: [] });
  const [message, setMessage] = useState<string | null>(requested.error);
  const [opParams, setOpParams] = useState<Record<string, Record<string, string>>>(requested.demo ? { [requested.demo.op.id]: requested.demo.params } : {});
  const [lastOperation, setLastOperation] = useState<string | null>(requested.demo?.op.id ?? null);

  const switchLab = (id: string): void => {
    setLastOperation(null);
    if (id === 'sorting') { setLabId(id); setSteps([]); setMessage(null); return; }
    const next = labs.find((l) => l.id === id);
    if (next === undefined) return;
    setLabId(id);
    setInitText(next.initPlaceholder);
    setState(next.parseInit(next.initPlaceholder));
    setSteps([]);
    setCode({ title: '', lines: [] });
    setMessage(null);
    setOpParams({});
  };

  const doInit = (): void => {
    try {
      setState(lab.parseInit(initText));
      setSteps([]);
      setLastOperation(null);
      setMessage(`已初始化：${initText.trim() === '' ? '（空）' : initText}`);
    } catch (err) {
      setMessage(`初始化失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const runOp = (op: LabOpDef<VisualState>): void => {
    try {
      const p = resolveOpParams(op.params, opParams[op.id] ?? {});
      const result = op.run(state, p);
      setLastOperation(op.id);
      setSteps(result.steps);
      setState(result.state);
      setCode(opCode(op as LabOpDef<unknown>));
      setMessage(result.ok ? null : '操作失败（见动画最后一步）');
    } catch (err) {
      setMessage(`执行出错：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const isSorting = labId === 'sorting';
  return (
    <div className="lab-page lab-refined">
      <aside className="lab-sidebar">
        <h2>可视化实验室</h2>
        <div className="lab-init lab-kind-picker">
          <label htmlFor="lab-kind">选择实验</label>
          <select id="lab-kind" value={labId} onChange={(event) => switchLab(event.target.value)}>
            {labs.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            <option value="sorting">排序与查找</option>
          </select>
        </div>
        <div className="lab-list" role="tablist" aria-label="数据结构选择">
          {labs.map((l) => (
            <button
              key={l.id}
              type="button"
              role="tab"
              aria-selected={l.id === labId}
              className={l.id === labId ? 'lab-item active' : 'lab-item'}
              onClick={() => switchLab(l.id)}
            >
              {l.name}
            </button>
          ))}
          <button type="button" role="tab" aria-selected={isSorting} className={isSorting ? 'lab-item active' : 'lab-item'} onClick={() => switchLab('sorting')}>排序与查找</button>
        </div>
      </aside>

      <div className="lab-main">
        <header className="lab-experiment-header">
          <h1>{isSorting ? '排序与查找' : lab.name}</h1>
          <p>{isSorting ? '选择一种排序或二分查找。想比较运行过程时，可用同一组数据并排播放最多三种算法。' : lab.desc}</p>
        </header>
        {isSorting ? <SortingLab
          initialSort={params.get('sort')}
          initialSearch={params.get('mode') === 'search'}
          initialCompare={params.get('mode') === 'compare'}
          initialData={params.get('data')}
        /> : <>
        <div className="panel lab-setup">
          <label htmlFor="lab-init-input">准备初始数据</label>
          <div className="lab-setup-fields">
            <input
              id="lab-init-input"
              value={initText}
              onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) doInit(); }}
              onChange={(event) => setInitText(event.target.value)}
              placeholder={lab.initPlaceholder}
            />
            <button type="button" className="btn" onClick={doInit}>初始化</button>
          </div>
        </div>
        <section className="lab-ops" aria-label="可用操作">
          <div className="lab-ops-heading">
            <h2>执行操作</h2>
            <p>可先用默认参数，点击操作名称就能运行。</p>
          </div>
          <div className="lab-operation-grid">
            {lab.ops.map((op) => {
              const signature = op.name.match(/^(.*?)\s+([a-z]\w*(?:\([^)]*\))?)(.*)$/);
              return (
                <div key={op.id} className={`lab-op${lastOperation === op.id ? ' lab-op-recent' : ''}`}>
                  <button type="button" className="btn lab-op-trigger" aria-label={op.name} title={op.desc} onClick={() => runOp(op)}>
                    <span className="lab-op-name">{signature ? `${signature[1]}${signature[3]}` : op.name}</span>
                    {signature && <code className="lab-op-signature">{signature[2]}</code>}
                    <span className="lab-op-arrow" aria-hidden="true">↗</span>
                  </button>
                  {op.params.length > 0 && <div className="lab-op-params">
                    {op.params.map((pd) => (
                      <label key={pd.key} className={`lab-param${pd.kind === 'number' ? '' : ' lab-param-text'}`}>
                        <span>{pd.label}</span>
                        <input
                          type={pd.kind === 'number' ? 'number' : 'text'}
                          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) runOp(op); }}
                          value={opParams[op.id]?.[pd.key] ?? pd.default ?? ''}
                          placeholder={pd.placeholder}
                          onChange={(e) =>
                            setOpParams((prev) => ({ ...prev, [op.id]: { ...prev[op.id], [pd.key]: e.target.value } }))
                          }
                        />
                      </label>
                    ))}
                  </div>}
                  {lastOperation === op.id && <span className="lab-op-recent-tag">最近执行</span>}
                </div>
              );
            })}
          </div>
        </section>

        {message !== null && <div className="lab-message" role="status">{message}</div>}

        {steps.length > 0 ? (
          <VisualizationShell
            steps={steps}
            codeTitle={code.title || lab.name}
            codeLines={code.lines}
            beginnerMode={beginnerMode}
            canvasFirst={labId === 'list' || labId === 'doubly'}
            pseudocode={lastOperation ? operationPseudocode(demoOperation(lastOperation)?.op.id ?? lastOperation) : undefined}
            renderState={(s, highlight, step) => <StateRenderer state={s} highlight={highlight} step={step} initialState={steps[0]?.beforeState} finalState={steps[steps.length - 1]?.afterState} />}
          />
        ) : (
          <div className="panel lab-canvas-preview">
            <StateRenderer state={state} highlight={[]} />
            <p className="empty-hint">选择上方操作开始动画。播放器支持 播放/暂停/单步/变速/跳转。</p>
          </div>
        )}
        </>}
      </div>
    </div>
  );
}

/** 课程章节号 → 默认实验室 */
function chapterToLabId(chapter: string | null): string {
  switch (chapter) {
    case '0':
      return 'memory';
    case '2':
      return 'seqlist';
    case '3':
      return 'list';
    case '4':
      return 'doubly';
    case '5':
      return 'stack';
    case '6':
      return 'queue';
    case '7':
      // 第 7 章（字符串与数组）：串模式匹配实验室
      return 'kmp';
    case '8':
      return 'tree';
    case '9':
      return 'avl';
    case '10':
      return 'heap';
    case '11':
      return 'graph';
    case '12':
      return 'hash-chaining';
    case '13':
      return 'sorting';
    default:
      return 'list';
  }
}

