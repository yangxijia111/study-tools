"use client";

import { useId, useState } from 'react';

export interface NumericRangeControlProps {
  label: string;
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  step: number | 'any';
  onChange: (value: number) => void;
  disabled?: boolean;
  integer?: boolean;
  formatValue?: (value: number) => string;
  sliderScale?: {
    min: number;
    max: number;
    step: number;
    toSlider: (value: number) => number;
    fromSlider: (value: number) => number;
  };
}

interface NumberDraft {
  text: string;
  value: number;
  min: number;
  max: number;
  step: number | 'any';
  disabled: boolean;
  integer: boolean;
  expectedValue: number | null;
}

function parseDraft(text: string): number | null {
  if (!text.trim()) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function decimalPlaces(value: number): number {
  const [mantissa, exponent = '0'] = value.toString().toLowerCase().split('e');
  return Math.max(0, (mantissa.split('.')[1]?.length ?? 0) - Number(exponent));
}

export function NumericRangeControl({
  label,
  ariaLabel,
  value,
  min,
  max,
  step,
  onChange,
  disabled = false,
  integer = false,
  formatValue = String,
  sliderScale,
}: NumericRangeControlProps): React.JSX.Element {
  const id = useId();
  const makeDraft = (text: string, expectedValue: number | null = null): NumberDraft => ({
    text, value, min, max, step, disabled, integer, expectedValue,
  });
  const [draft, setDraft] = useState<NumberDraft>(() => makeDraft(String(value)));
  const sameSettings = draft.min === min && draft.max === max && draft.step === step && draft.disabled === disabled && draft.integer === integer;

  // 自己刚提交的值保留小数输入草稿；外部修改和范围变化立即采用新值。
  if (!Object.is(draft.value, value) || !sameSettings) {
    setDraft(makeDraft(sameSettings && Object.is(draft.expectedValue, value) ? draft.text : String(value)));
  }

  const clamp = (next: number): number => Math.min(max, Math.max(min, next));
  const integerStep = integer;
  const sliderMin = sliderScale?.min ?? min;
  const sliderMax = sliderScale?.max ?? max;
  const sliderStep = sliderScale?.step ?? step;
  const sliderValue = sliderScale ? sliderScale.toSlider(value) : value;
  const stepPosition = sliderStep === 'any' ? 0 : (sliderValue - sliderMin) / sliderStep;
  // 非刻度手输值也要准确显示，避免浏览器把 range 的 value 自动吸附。
  const nativeSliderStep = sliderStep === 'any' || Math.abs(stepPosition - Math.round(stepPosition)) > 1e-8 ? 'any' : sliderStep;
  const inputStepPosition = step === 'any' ? 0 : ((parseDraft(draft.text) ?? value) - min) / step;
  const nativeInputStep = !integer && (step === 'any' || Math.abs(inputStepPosition - Math.round(inputStepPosition)) > 1e-8) ? 'any' : step;
  const commit = (): void => {
    if (disabled) return;
    const parsed = parseDraft(draft.text);
    if (parsed === null) {
      setDraft(makeDraft(String(value)));
      return;
    }
    const next = clamp(integerStep ? Math.round(parsed) : parsed);
    if (!Number.isFinite(next)) {
      setDraft(makeDraft(String(value)));
      return;
    }
    setDraft(makeDraft(String(next), next));
    if (!Object.is(next, value)) onChange(next);
  };

  return (
    <div className="numeric-range-control" role="group" aria-labelledby={`${id}-label`}>
      <div className="numeric-range-heading">
        <label htmlFor={`${id}-number`}>
          <span id={`${id}-label`}>{label}</span>
          {'：'}<output id={`${id}-value`} htmlFor={`${id}-number ${id}-slider`} aria-label={`${ariaLabel} 当前值`}>{formatValue(value)}</output>
        </label>
        <input
          id={`${id}-number`}
          className="numeric-range-value"
          type="number"
          aria-label={`${ariaLabel}数值`}
          min={min}
          max={max}
          step={nativeInputStep}
          value={draft.text}
          disabled={disabled}
          onChange={event => {
            const text = event.currentTarget.value;
            const parsed = parseDraft(text);
            const next = parsed !== null && parsed >= min && parsed <= max && (!integerStep || Number.isInteger(parsed)) ? parsed : null;
            setDraft(makeDraft(text, next));
            if (next !== null && !Object.is(next, value)) onChange(next);
          }}
          onBlur={commit}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              commit();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setDraft(makeDraft(String(value)));
            }
          }}
        />
      </div>
      <input
        id={`${id}-slider`}
        className="numeric-range-slider"
        type="range"
        aria-label={ariaLabel}
        aria-describedby={`${id}-value`}
        min={sliderMin}
        max={sliderMax}
        step={nativeSliderStep}
        value={sliderValue}
        disabled={disabled}
        onChange={event => {
          const parsed = parseDraft(event.currentTarget.value);
          if (parsed === null) return;
          // 仅滑块按原刻度消除运算尾数，手动输入的小数不吸附到步长。
          const precision = Math.min(100, Math.max(sliderStep === 'any' ? 0 : decimalPlaces(sliderStep), decimalPlaces(sliderMin)));
          const snapped = sliderStep === 'any' ? parsed : sliderMin + Math.round((parsed - sliderMin) / sliderStep) * sliderStep;
          const nextSliderValue = Math.min(sliderMax, Math.max(sliderMin, sliderStep === 'any' ? snapped : Number(snapped.toFixed(precision))));
          const converted = sliderScale ? sliderScale.fromSlider(nextSliderValue) : nextSliderValue;
          if (!Number.isFinite(converted)) return;
          const next = clamp(integerStep ? Math.round(converted) : converted);
          if (!Number.isFinite(next)) return;
          setDraft(makeDraft(String(next), next));
          if (!Object.is(next, value)) onChange(next);
        }}
      />
    </div>
  );
}
