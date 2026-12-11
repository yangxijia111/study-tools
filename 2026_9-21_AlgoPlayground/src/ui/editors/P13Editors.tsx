/**
 * P13 输入编辑器：哈希表（桶数/初始键/操作）、堆（数组/操作）、并查集（元素数/操作序列）。
 */
import { useState } from 'react';
import type { HashInput, HeapInput, UnionFindInput, UnionFindOp } from '../../core/registry';
import { hashOf } from '../../core/algorithms/hash/hashTable';
import { unionFindOpsText } from '../../core/algorithms/disjoint/index';

// ---------------------------------------------------------------------------
// 哈希表
// ---------------------------------------------------------------------------

export function HashInputEditor({ value, onCommit }: { value: HashInput; onCommit: (v: HashInput) => void }) {
  const [buckets, setBuckets] = useState(value.buckets);
  const [initialText, setInitialText] = useState(value.initial.join(', '));
  const [opKind, setOpKind] = useState<'insert' | 'search' | 'delete'>(value.operation.op);
  const [key, setKey] = useState(value.operation.key);
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    const initial = initialText.split(/[,，\s]+/).filter((p) => p !== '');
    if (initial.length > 12) {
      setError('初始键最多 12 个');
      return;
    }
    for (const k of [...initial, key]) {
      if (!/^[a-z]{1,6}$/.test(k)) {
        setError(`键 '${k}' 不合法：只能由 1–6 个小写字母组成`);
        return;
      }
    }
    const dup = initial.find((k, i) => initial.indexOf(k) !== i);
    if (dup !== undefined) {
      setError(`初始键重复：'${dup}'（哈希表的键唯一）`);
      return;
    }
    setError(null);
    onCommit({ type: 'hash', buckets, initial, operation: { op: opKind, key } });
  };

  const preview = /^[a-z]{1,6}$/.test(key) ? `h('${key}') → 桶 ${hashOf(key, buckets)}` : null;

  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field">
          <span className="field-label">桶数 m</span>
          <select value={buckets} aria-label="桶数" onChange={(e) => setBuckets(Number(e.target.value))}>
            {[4, 5, 6, 7, 8].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--grow">
          <span className="field-label">初始键（逗号/空格分隔，小写字母）</span>
          <input type="text" value={initialText} aria-label="初始键" onChange={(e) => setInitialText(e.target.value)} />
        </label>
      </div>
      <div className="editor-row">
        <label className="field">
          <span className="field-label">操作</span>
          <select value={opKind} aria-label="操作类型" onChange={(e) => setOpKind(e.target.value as 'insert')}>
            <option value="insert">插入 insert</option>
            <option value="search">查找 search</option>
            <option value="delete">删除 delete</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">键</span>
          <input type="text" value={key} style={{ width: 100 }} aria-label="操作键" onChange={(e) => setKey(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" onClick={run}>
          运行
        </button>
        {preview ? <span className="viz-chip viz-chip--note">{preview}</span> : null}
      </div>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 堆 / 优先队列
// ---------------------------------------------------------------------------

export function HeapInputEditor({ value, onCommit }: { value: HeapInput; onCommit: (v: HeapInput) => void }) {
  const [arrText, setArrText] = useState(value.initial.join(', '));
  const [insertVal, setInsertVal] = useState('8');
  const [error, setError] = useState<string | null>(null);

  const parseArray = (): number[] | null => {
    const parts = arrText.split(/[,，\s]+/).filter((p) => p !== '');
    if (parts.length < 1 || parts.length > 15) {
      setError('数组长度必须在 1–15 之间');
      return null;
    }
    const vals: number[] = [];
    for (const p of parts) {
      const n = Number(p);
      if (!Number.isInteger(n) || n < 1 || n > 99) {
        setError(`元素 '${p}' 不合法：必须是 1–99 的整数`);
        return null;
      }
      vals.push(n);
    }
    return vals;
  };

  const commit = (operation: HeapInput['operation']) => {
    const vals = parseArray();
    if (vals === null) return;
    setError(null);
    onCommit({ type: 'heap', initial: vals, operation });
  };

  const onInsert = () => {
    const n = Number(insertVal);
    if (!Number.isInteger(n) || n < 1 || n > 99) {
      setError('插入值必须是 1–99 的整数');
      return;
    }
    commit({ op: 'insert', value: n });
  };

  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field field--grow">
          <span className="field-label">初始数组（先建大顶堆，1–15 个整数，1–99）</span>
          <input type="text" value={arrText} aria-label="初始数组" onChange={(e) => setArrText(e.target.value)} />
        </label>
      </div>
      <div className="editor-row">
        <label className="field">
          <span className="field-label">插入值</span>
          <input type="text" value={insertVal} style={{ width: 64 }} aria-label="插入值" onChange={(e) => setInsertVal(e.target.value)} />
        </label>
        <button type="button" className="btn btn-primary" onClick={onInsert}>
          插入（上滤）
        </button>
        <button type="button" className="btn" onClick={() => commit({ op: 'extract' })}>
          取出堆顶（下滤）
        </button>
        <button type="button" className="btn" onClick={() => commit({ op: 'peek' })}>
          查看堆顶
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

// ---------------------------------------------------------------------------
// 并查集
// ---------------------------------------------------------------------------

function parseOps(text: string, n: number): { ok: true; ops: UnionFindOp[] } | { ok: false; error: string } {
  const tokens = text.split(/[\s,]+/).filter((t) => t !== '');
  const ops: UnionFindOp[] = [];
  const rangeOk = (x: number): boolean => Number.isInteger(x) && x >= 1 && x <= n;
  for (const t of tokens) {
    const seg = t.split(':');
    if (seg[0] === 'u') {
      const parts = seg[1]?.split(/[,，]/) ?? [];
      const a = Number(parts[0]);
      const b = Number(parts[1]);
      if (!rangeOk(a) || !rangeOk(b)) return { ok: false, error: `union 写法：u:a,b（1–${n} 的元素编号），收到 '${t}'` };
      ops.push({ op: 'union', a, b });
    } else if (seg[0] === 'f') {
      const a = Number(seg[1]);
      if (!rangeOk(a)) return { ok: false, error: `find 写法：f:a（1–${n} 的元素编号），收到 '${t}'` };
      ops.push({ op: 'find', a });
    } else {
      return { ok: false, error: `无法识别的操作 '${t}'（用 u:a,b 表示 union，f:a 表示 find）` };
    }
    if (ops.length > 6) return { ok: false, error: '操作最多 6 个' };
  }
  if (ops.length === 0) return { ok: false, error: '至少需要 1 个操作' };
  return { ok: true, ops };
}

export function UnionFindInputEditor({ value, onCommit }: { value: UnionFindInput; onCommit: (v: UnionFindInput) => void }) {
  const [n, setN] = useState(value.n);
  const [opsText, setOpsText] = useState(unionFindOpsText(value.operations));
  const [error, setError] = useState<string | null>(null);

  const run = () => {
    const r = parseOps(opsText, n);
    if (!r.ok) {
      setError(r.error);
      return;
    }
    setError(null);
    onCommit({ type: 'unionfind', n, operations: r.ops });
  };

  return (
    <div className="input-editor">
      <div className="editor-row">
        <label className="field">
          <span className="field-label">元素个数（1–{n}）</span>
          <select value={n} aria-label="元素个数" onChange={(e) => setN(Number(e.target.value))}>
            {[2, 3, 4, 5, 6, 7, 8].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--grow">
          <span className="field-label">操作序列（u:a,b = 合并；f:a = 查根；空格分隔，≤6 个）</span>
          <input type="text" value={opsText} aria-label="操作序列" onChange={(e) => setOpsText(e.target.value)} />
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
