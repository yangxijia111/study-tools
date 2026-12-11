import { useId, type ReactNode } from 'react';
import { EXAMPLES } from '../examples';

export default function ExecutionSetup({ exampleId, exampleDescription, disabled, onSelect, children }: {
  exampleId: string;
  exampleDescription?: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
  children: ReactNode;
}) {
  const descriptionId = useId();

  return (
    <section className="cv-setup" aria-label="准备与执行">
      <div className="cv-setup-controls">
        <label className="cv-example">
          <span>示例库</span>
          <select
            aria-label="选择示例"
            aria-describedby={exampleDescription ? descriptionId : undefined}
            value={exampleId}
            disabled={disabled}
            onChange={(event) => onSelect(event.target.value)}
          >
            {EXAMPLES.map((example) => <option key={example.id} value={example.id}>{example.title}</option>)}
          </select>
        </label>
        <div className="controls cv-run-actions" role="group" aria-label="运行与调试">{children}</div>
      </div>
      <p className="cv-setup-hint">点「运行」看输出，或点「调试」后用「下一步」观察代码和变量。</p>
      {exampleDescription && <p id={descriptionId} className="cv-example-hint">{exampleDescription}</p>}
    </section>
  );
}
