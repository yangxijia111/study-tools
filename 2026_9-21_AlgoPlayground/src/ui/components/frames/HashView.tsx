/**
 * 哈希表渲染器：桶行 × 链节点（表头 → 表尾 → NULL）+ 哈希函数公式。
 * 复用 struct-box 的语义状态类；桶编号徽标 + 链节点横向排列。
 */
import type { HashFrame } from '../../../core/step/frame';

export function HashView({ frame }: { frame: HashFrame }) {
  return (
    <div className="hash-view">
      <div className="structure-caption">{frame.message}</div>
      {frame.formula ? <div className="hash-formula viz-chip viz-chip--note">{frame.formula}</div> : null}
      <div className="hash-rows" role="table" aria-label="哈希表桶与链">
        {frame.rows.map((row) => (
          <div className={`hash-row viz-el--${row.state}`} key={row.index} role="row">
            <span className="hash-bucket-idx" aria-label={`桶 ${row.index}`}>
              {row.index}
            </span>
            <div className="h-boxes h-boxes--hash">
              {row.chain.map((n) => (
                <div className="struct-cell" key={n.id} role="cell">
                  <div className={`struct-box viz-el--${n.state}`}>{n.key}</div>
                </div>
              ))}
              <div className="struct-null" aria-hidden="true">
                NULL
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
