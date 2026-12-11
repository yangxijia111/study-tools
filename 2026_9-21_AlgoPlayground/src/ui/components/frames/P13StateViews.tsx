/**
 * P13 帧的「变量与状态」视图：哈希表状态摘要、堆状态摘要。
 */
import type { HashFrame, HeapFrame } from '../../../core/step/frame';

export function HashStateView({ frame }: { frame: HashFrame }) {
  const keys = frame.rows.reduce((acc, r) => acc + r.chain.length, 0);
  const longest = frame.rows.reduce((m, r) => Math.max(m, r.chain.length), 0);
  const load = frame.buckets === 0 ? '0' : (keys / frame.buckets).toFixed(2);
  return (
    <ul className="state-list">
      <li>
        <span className="state-key">桶数 m</span>
        <code className="state-val">{frame.buckets}</code>
      </li>
      <li>
        <span className="state-key">已存键数</span>
        <code className="state-val">{keys}</code>
      </li>
      <li>
        <span className="state-key">装填因子</span>
        <code className="state-val">
          {load}（最长链 {longest}）
        </code>
      </li>
      {frame.activeBucket !== null ? (
        <li>
          <span className="state-key">当前桶</span>
          <code className="state-val">{frame.activeBucket}</code>
        </li>
      ) : null}
    </ul>
  );
}

export function HeapStateView({ frame }: { frame: HeapFrame }) {
  const size = frame.size;
  const height = size === 0 ? 0 : Math.floor(Math.log2(size)) + 1;
  const top = size > 0 ? frame.values[0] : null;
  return (
    <ul className="state-list">
      <li>
        <span className="state-key">堆大小</span>
        <code className="state-val">{size}</code>
      </li>
      <li>
        <span className="state-key">树高</span>
        <code className="state-val">{height}</code>
      </li>
      {top !== null ? (
        <li>
          <span className="state-key">堆顶（最大值）</span>
          <code className="state-val">{top}</code>
        </li>
      ) : null}
      {frame.comparing ? (
        <li>
          <span className="state-key">正在比较</span>
          <code className="state-val">
            a[{frame.comparing[0]}] 与 a[{frame.comparing[1]}]
          </code>
        </li>
      ) : null}
    </ul>
  );
}
