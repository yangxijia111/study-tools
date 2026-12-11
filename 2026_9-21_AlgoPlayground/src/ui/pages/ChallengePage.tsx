/**
 * 挑战列表页（/challenges）与挑战玩法页（/challenges/:id）。
 * 玩法页交互按 def.ui 分派：排序点两格、二分点中点、结构按钮、树/图点节点。
 * 完成挑战写入 store（掌握度信号之一）。
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CHALLENGE_DEFS, getChallengeDef } from '../../core/challenge/defs';
import { CATEGORIES, getAlgorithm } from '../../core/registry';
import { createMachine, restartMachine, submitAction } from '../../core/challenge/machine';
import type { ChallengeAction, ChallengeMachine } from '../../core/challenge/types';
import { getLearningStore } from '../../core/storage/store';
import { useLearningProfile } from '../hooks/useLearningProfile';
import { TreeView } from '../components/frames/TreeView';
import { GraphView } from '../components/frames/GraphView';
import { StructureView } from '../components/frames/StructureView';
import { HashView } from '../components/frames/HashView';
import { HeapView } from '../components/frames/HeapView';
import { machineFrame } from './challengeView';

export function ChallengesPage() {
  const profile = useLearningProfile();
  const [category, setCategory] = useState('');
  const [unfinishedOnly, setUnfinishedOnly] = useState(false);
  const categorized = CHALLENGE_DEFS.map((def) => ({ def, category: getAlgorithm(def.algorithmId)?.meta.category }));
  const available = new Set(categorized.map((item) => item.category));
  const visible = categorized.filter((item) => (
    (!category || item.category === category)
    && (!unfinishedOnly || !profile.progress[item.def.algorithmId]?.challenge[item.def.id]?.completed)
  ));
  return (
    <div className="challenges-page">
      <header className="learn-head">
        <h1>挑战</h1>
        <p>选一个刚学过的算法，亲手完成它的下一步。每次操作都会给出反馈。</p>
      </header>
      <div className="algorithm-page-filters">
        <label>
          按算法分类
          <select value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">全部分类</option>
            {CATEGORIES.filter(({ id }) => available.has(id)).map(({ id, name }) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
        </label>
        <button type="button" className="btn" aria-pressed={unfinishedOnly} onClick={() => setUnfinishedOnly(!unfinishedOnly)}>
          只看未完成
        </button>
        <p role="status">{visible.length > 0 ? `${visible.length} 项挑战` : '当前分类没有符合条件的挑战。'}</p>
      </div>
      <div className="challenges-grid">
        {visible.map(({ def }) => {
          const rec = profile.progress[def.algorithmId]?.challenge[def.id];
          return (
            <section key={def.id} className="card challenge-card" aria-label={def.title}>
              <h2>
                {def.title}
                {rec?.completed ? <span className="challenge-done-mark">✓ 已完成</span> : null}
              </h2>
              <p>{def.goal}</p>
              <div className="challenge-card-foot">
                <Link className="btn" to={`/challenges/${def.id}`}>
                  {rec?.completed ? '再玩一次' : '开始挑战'}
                </Link>
                {rec ? (
                  <span className="challenge-meta">
                    尝试 {rec.attempts} 次 · 最少错误 {rec.bestMistakes}
                  </span>
                ) : null}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function ChallengePlayPage() {
  const { challengeId } = useParams();
  const def = challengeId ? getChallengeDef(challengeId) : undefined;
  if (!def) {
    return (
      <div className="page-missing">
        <h2>未找到该挑战</h2>
        <p>
          请从 <Link to="/challenges">挑战列表</Link> 选择一个挑战。
        </p>
      </div>
    );
  }
  return <ChallengePlayInner key={def.id} defId={def.id} />;
}

function ChallengePlayInner({ defId }: { defId: string }) {
  const def = getChallengeDef(defId)!;
  const store = getLearningStore();
  const [machine, setMachine] = useState<ChallengeMachine>(() => createMachine(def));
  const [feedback, setFeedback] = useState<string | null>(null);
  const [feedbackOk, setFeedbackOk] = useState(false);
  // 排序挑战：当前选中的两个下标
  const [picked, setPicked] = useState<number[]>([]);

  /** 放弃一轮（重开/离开）：做过动作且未完成则记一次失败尝试，否则「尝试 N 次」永远等于「完成 N 次」 */
  const recordAbandoned = (m: ChallengeMachine) => {
    if (m.status !== 'completed' && (m.cursor > 0 || m.mistakes > 0)) {
      store.recordChallengeResult(def.algorithmId, def.id, false, m.mistakes);
    }
  };

  // 卸载（切换路由）时同样补记放弃的一轮；ref 保最新状态。必须在条件 return 之前调用
  const machineRef = useRef(machine);
  machineRef.current = machine;
  const abandonedRef = useRef(recordAbandoned);
  abandonedRef.current = recordAbandoned;
  useEffect(
    () => () => {
      abandonedRef.current(machineRef.current);
    },
    [],
  );

  const frame = useMemo(() => machineFrame(machine), [machine]);
  if (!frame) return null;

  const act = (action: ChallengeAction) => {
    const { machine: next, accepted, feedback: fb, justCompleted } = submitAction(machine, action);
    setMachine(next);
    setFeedback(fb);
    setFeedbackOk(accepted);
    setPicked([]);
    if (justCompleted) {
      store.recordChallengeResult(def.algorithmId, def.id, true, next.mistakes);
    }
  };

  const restart = () => {
    recordAbandoned(machine);
    setMachine(restartMachine(machine));
    setFeedback(null);
    setPicked([]);
  };

  // ---- 交互区按 ui 分派 ----
  let controls: React.ReactNode = null;

  if (def.ui === 'sort') {
    const values = frame.kind === 'array' ? frame.values : [];
    const toggle = (i: number) =>
      setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= 2 ? [p[1]!, i] : [...p, i]));
    controls = (
      <div className="challenge-controls" aria-label="挑战操作">
        <div className="challenge-array" role="listbox" aria-label="数组元素">
          {values.map((v, i) => (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={picked.includes(i)}
              className={`challenge-cell${picked.includes(i) ? ' is-picked' : ''}`}
              onClick={() => toggle(i)}
            >
              <span className="challenge-cell-idx">{i}</span>
              {v}
            </button>
          ))}
        </div>
        <div className="challenge-buttons">
          <button
            type="button"
            className="btn"
            disabled={picked.length !== 2}
            onClick={() => picked.length === 2 && act({ kind: 'compare', indices: [picked[0]!, picked[1]!] })}
          >
            比较
          </button>
          <button
            type="button"
            className="btn"
            disabled={picked.length !== 2}
            onClick={() => picked.length === 2 && act({ kind: 'swap', indices: [picked[0]!, picked[1]!] })}
          >
            交换
          </button>
        </div>
      </div>
    );
  } else if (def.ui === 'pick-array') {
    const values = frame.kind === 'array' ? frame.values : [];
    controls = (
      <div className="challenge-controls" aria-label="挑战操作">
        <div className="challenge-array" role="listbox" aria-label="数组元素">
          {values.map((v, i) => (
            <button
              key={i}
              type="button"
              role="option"
              className="challenge-cell"
              aria-label={`选择值 ${v}（下标 ${i}）`}
              onClick={() => act({ kind: 'pick', value: String(v) })}
            >
              <span className="challenge-cell-idx">{i}</span>
              {v}
            </button>
          ))}
        </div>
      </div>
    );
  } else if (def.ui === 'heap') {
    // 堆挑战：数组条带选下标对 + 比较/交换按钮（帧为 HeapFrame）
    const values = frame.kind === 'heap' ? frame.values : [];
    const toggle = (i: number) =>
      setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : p.length >= 2 ? [p[1]!, i] : [...p, i]));
    controls = (
      <div className="challenge-controls" aria-label="挑战操作">
        <div className="challenge-array" role="listbox" aria-label="堆数组元素">
          {values.map((v, i) => (
            <button
              key={i}
              type="button"
              role="option"
              aria-selected={picked.includes(i)}
              className={`challenge-cell${picked.includes(i) ? ' is-picked' : ''}`}
              onClick={() => toggle(i)}
            >
              <span className="challenge-cell-idx">{i}</span>
              {v}
            </button>
          ))}
        </div>
        <div className="challenge-buttons">
          <button
            type="button"
            className="btn"
            disabled={picked.length !== 2}
            onClick={() => picked.length === 2 && act({ kind: 'compare', indices: [picked[0]!, picked[1]!] })}
          >
            比较
          </button>
          <button
            type="button"
            className="btn"
            disabled={picked.length !== 2}
            onClick={() => picked.length === 2 && act({ kind: 'swap', indices: [picked[0]!, picked[1]!] })}
          >
            交换
          </button>
        </div>
      </div>
    );
  } else if (def.ui === 'hash') {
    controls = (
      <div className="challenge-buttons" aria-label="挑战操作">
        {(def.opButtons ?? []).map((a, i) => (
          <button key={i} type="button" className="btn" onClick={() => act(a)}>
            {a.kind === 'op' ? (a.value ? `${a.op} ${a.value}` : a.op) : ''}
          </button>
        ))}
      </div>
    );
  } else if (def.ui === 'structure') {
    controls = (
      <div className="challenge-buttons" aria-label="挑战操作">
        {(def.opButtons ?? []).map((a, i) => (
          <button key={i} type="button" className="btn" onClick={() => act(a)}>
            {a.kind === 'op' ? (a.value ? `${a.op} ${a.value}` : a.op) : ''}
          </button>
        ))}
      </div>
    );
  } else if (def.ui === 'tree' && frame.kind === 'tree') {
    controls = <p className="challenge-hint">点击树上的节点：选择算法下一步将走到的节点。</p>;
  } else if (def.ui === 'graph' && frame.kind === 'graph') {
    controls = <p className="challenge-hint">点击图中的节点：按 BFS 顺序访问。</p>;
  }

  const total = machine.interactive.length;
  const completed = machine.status === 'completed';

  return (
    <div className="challenge-play">
      <header className="challenge-head">
        <p className="concept-crumb">
          <Link to="/challenges">挑战</Link>
          <span aria-hidden="true"> / </span>
          <span>{def.title}</span>
        </p>
        <h1>{def.title}</h1>
        <p className="challenge-goal">{def.goal}</p>
        <div className="challenge-status">
          <span>
            进度 {machine.cursor}/{total}
          </span>
          <span>错误 {machine.mistakes}</span>
          <button type="button" className="btn" onClick={restart}>
            重新开始
          </button>
        </div>
      </header>

      <section className="card" aria-label="挑战可视化">
        {frame.kind === 'tree' ? (
          <TreeView frame={frame} onSelectNode={(id) => {
            const node = frame.nodes.find((n) => n.id === id);
            if (node) act({ kind: 'pick', value: String(node.value) });
          }} />
        ) : frame.kind === 'graph' ? (
          <GraphView frame={frame} onSelectNode={(id) => act({ kind: 'pick', value: id })} />
        ) : frame.kind === 'structure' ? (
          <StructureView frame={frame} />
        ) : frame.kind === 'hash' ? (
          <HashView frame={frame} />
        ) : frame.kind === 'heap' ? (
          <HeapView frame={frame} />
        ) : (
          <div className="viz-empty">{completed ? '挑战完成！' : '该挑战使用下方交互数组。'}</div>
        )}
      </section>

      {controls}

      <div className="challenge-feedback" role="status" aria-live="polite">
        {completed ? (
          <p className="challenge-verdict is-correct">
            🎉 完成！共 {machine.mistakes} 次错误。
            <button type="button" className="btn" onClick={restart}>
              再来一次
            </button>
          </p>
        ) : feedback ? (
          <p className={feedbackOk ? 'challenge-verdict is-correct' : 'challenge-verdict is-wrong'}>{feedback}</p>
        ) : (
          <p className="challenge-hint">执行你认为正确的下一步操作。</p>
        )}
      </div>
    </div>
  );
}

export default ChallengesPage;
