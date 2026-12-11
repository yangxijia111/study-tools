import { useState } from 'react';

/** A draft is local while editing; submitting pauses playback and seeks once. */
export function TraceSeek({ currentStep, total, disabled, onSeek }: {
  currentStep: number; total: number; disabled: boolean; onSeek: (step: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const available = !disabled && total > 0;
  return (
    <form className="cv-seek" aria-label="跳转执行步骤" onSubmit={(event) => {
      event.preventDefault();
      const value = draft ?? String(Math.max(1, currentStep + 1));
      const step = Number(value);
      if (!available || value.trim() === '' || !Number.isInteger(step) || step < 1 || step > total) return;
      onSeek(step - 1);
      setDraft(null);
    }}>
      <label>跳至<input type="number" min={1} max={Math.max(1, total)} step={1} required
        aria-label="跳转到执行步骤" disabled={!available}
        value={available ? draft ?? Math.max(1, currentStep + 1) : ''}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); setDraft(null); } }} /></label>
      <button type="submit" disabled={!available} title="输入步数后按 Enter，Esc 取消输入">跳转</button>
    </form>
  );
}
