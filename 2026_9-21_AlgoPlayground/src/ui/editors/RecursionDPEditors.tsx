/**
 * P5 输入编辑器：递归 n（按类型限幅）、N 皇后 n（4–8）、DP（斐波那契 n / 背包物品与容量）。
 */
import { useState } from 'react';
import type { DPInput, NQueensInput, RecursionInput } from '../../core/registry';

export function RecursionInputEditor({ value, onCommit }: { value: RecursionInput; onCommit: (v: RecursionInput) => void }) {
  const [n, setN] = useState(value.n);
  const limit = value.kind === 'hanoi' ? { min: 1, max: 8 } : { min: 1, max: 12 };
  const name = value.kind === 'factorial' ? '阶乘 n' : value.kind === 'fibonacci' ? '斐波那契 n' : '盘数 n';

  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field field--grow">
          <span className="field-label">
            {name}：{n}（{limit.min}–{limit.max}）
          </span>
          <input
            type="range"
            min={limit.min}
            max={limit.max}
            value={n}
            aria-label={name}
            onChange={(e) => setN(Number(e.target.value))}
          />
        </label>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onCommit({ type: 'recursion', kind: value.kind, n })}
        >
          运行
        </button>
      </div>
    </div>
  );
}

export function NQueensInputEditor({ value, onCommit }: { value: NQueensInput; onCommit: (v: NQueensInput) => void }) {
  const [n, setN] = useState(value.n);
  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field">
          <span className="field-label">棋盘规模 n</span>
          <select value={n} aria-label="棋盘规模" onChange={(e) => setN(Number(e.target.value))}>
            {[4, 5, 6, 7, 8].map((v) => (
              <option key={v} value={v}>
                {v} × {v}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className="btn btn-primary" onClick={() => onCommit({ type: 'nqueens', n })}>
          运行
        </button>
        <span className="field-label">解数参考：4→2，5→10，6→4，7→40，8→92</span>
      </div>
    </div>
  );
}

export function DPInputEditor({ value, onCommit }: { value: DPInput; onCommit: (v: DPInput) => void }) {
  if (value.kind === 'fibonacci') {
    return <FibDPInput value={value} onCommit={onCommit} />;
  }
  if (value.kind === 'lcs' || value.kind === 'edit-distance') {
    return <TwoSeqInput value={value} onCommit={onCommit} />;
  }
  return <KnapsackInput value={value} onCommit={onCommit} />;
}

/** 双序列 DP（LCS / 编辑距离）：两个小写字母串（2–10 位） */
function TwoSeqInput({ value, onCommit }: { value: Extract<DPInput, { kind: 'lcs' | 'edit-distance' }>; onCommit: (v: DPInput) => void }) {
  const [a, setA] = useState(value.a);
  const [b, setB] = useState(value.b);
  const [error, setError] = useState<string | null>(null);
  const seqName = value.kind === 'lcs' ? 'LCS' : '编辑距离';

  const run = () => {
    if (!/^[a-z]{2,10}$/.test(a)) {
      setError('串 a 只能由 2–10 个小写字母组成');
      return;
    }
    if (!/^[a-z]{2,10}$/.test(b)) {
      setError('串 b 只能由 2–10 个小写字母组成');
      return;
    }
    setError(null);
    onCommit({ type: 'dp', kind: value.kind, a, b });
  };

  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field">
          <span className="field-label">串 a（2–10 个小写字母）</span>
          <input type="text" value={a} style={{ width: 140 }} aria-label="串 a" onChange={(e) => setA(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">串 b（2–10 个小写字母）</span>
          <input type="text" value={b} style={{ width: 140 }} aria-label="串 b" onChange={(e) => setB(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" onClick={run}>
          运行 {seqName}
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function FibDPInput({ value, onCommit }: { value: Extract<DPInput, { kind: 'fibonacci' }>; onCommit: (v: DPInput) => void }) {
  const [n, setN] = useState(value.n);
  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field field--grow">
          <span className="field-label">n：{n}（3–12）</span>
          <input type="range" min={3} max={12} value={n} aria-label="斐波那契 n" onChange={(e) => setN(Number(e.target.value))} />
        </label>
        <button type="button" className="btn btn-primary" onClick={() => onCommit({ type: 'dp', kind: 'fibonacci', n })}>
          运行
        </button>
      </div>
    </div>
  );
}

/** 编辑期物品草稿：数字字段保留原始文本，提交时再解析（否则清空/输错会立即回显 0/NaN，输入卡死） */
type KnapsackItemDraft = { name: string; weight: string; value: string };

function KnapsackInput({ value, onCommit }: { value: Extract<DPInput, { kind: 'knapsack' }>; onCommit: (v: DPInput) => void }) {
  const [items, setItems] = useState<KnapsackItemDraft[]>(
    value.items.map((it) => ({ name: it.name, weight: String(it.weight), value: String(it.value) })),
  );
  const [capacity, setCapacity] = useState(value.capacity);
  const [error, setError] = useState<string | null>(null);

  const update = (i: number, patch: Partial<KnapsackItemDraft>) => {
    setItems(items.map((it, k) => (k === i ? { ...it, ...patch } : it)));
  };

  const run = () => {
    const parsed = items.map((it) => ({ name: it.name, weight: Number(it.weight), value: Number(it.value) }));
    for (const it of parsed) {
      if (!Number.isInteger(it.weight) || it.weight < 1 || it.weight > 99) {
        setError(`${it.name || '物品'} 的重量必须是 1–99 的整数`);
        return;
      }
      if (!Number.isInteger(it.value) || it.value < 1 || it.value > 99) {
        setError(`${it.name || '物品'} 的价值必须是 1–99 的整数`);
        return;
      }
      if (it.name.trim() === '' || it.name.length > 6) {
        setError('物品名称需非空且不超过 6 个字符');
        return;
      }
    }
    setError(null);
    onCommit({
      type: 'dp',
      kind: 'knapsack',
      capacity,
      items: parsed.map((it) => ({ name: it.name.trim(), weight: it.weight, value: it.value })),
    });
  };

  return (
    <div className="input-editor">
      <div className="editor-row editor-row--inline">
        <span className="field-label">物品（重量 / 价值）：</span>
      </div>
      {items.map((it, i) => (
        <div key={i} className="editor-row editor-row--inline knapsack-item">
          <input
            type="text"
            value={it.name}
            style={{ width: 90 }}
            aria-label={`物品 ${i + 1} 名称`}
            onChange={(e) => update(i, { name: e.target.value })}
          />
          <input
            type="text"
            value={it.weight}
            style={{ width: 64 }}
            aria-label={`物品 ${i + 1} 重量`}
            onChange={(e) => update(i, { weight: e.target.value })}
          />
          <input
            type="text"
            value={it.value}
            style={{ width: 64 }}
            aria-label={`物品 ${i + 1} 价值`}
            onChange={(e) => update(i, { value: e.target.value })}
          />
          {items.length > 1 ? (
            <button type="button" className="btn btn-ghost" aria-label={`删除物品 ${i + 1}`} onClick={() => setItems(items.filter((_, k) => k !== i))}>
              ✕
            </button>
          ) : null}
        </div>
      ))}
      <div className="editor-row">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={items.length >= 8}
          onClick={() => setItems([...items, { name: `物品${String.fromCharCode(65 + items.length)}`, weight: '2', value: '3' }])}
        >
          ＋ 添加物品（≤8）
        </button>
        <label className="field field--grow">
          <span className="field-label">背包容量：{capacity}（1–20）</span>
          <input type="range" min={1} max={20} value={capacity} aria-label="背包容量" onChange={(e) => setCapacity(Number(e.target.value))} />
        </label>
        <button type="button" className="btn btn-primary" onClick={run}>
          运行
        </button>
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
