"use client";
import { useState } from 'react';
import type { ParameterState } from '@/domain/parameter';
import { useLab } from '@/stores/LabProvider';
import { NumericRangeControl } from './NumericRangeControl';
import { zhCN as t } from '@/i18n/zh-CN';
const numberFormat=new Intl.NumberFormat('zh-CN',{maximumSignificantDigits:17});
const format=(value:number):string=>numberFormat.format(value);
function ParameterControl({parameter:p}:{parameter:ParameterState}):React.JSX.Element {
  const update=useLab(s=>s.parameter),range=useLab(s=>s.parameterRange);
  const [error,setError]=useState(''),[saved,setSaved]=useState(false);
  const errorId='range-error-'+p.name;
  return <div className="parameter-control">
    <NumericRangeControl label={p.name} ariaLabel={'参数 '+p.name} min={p.min} max={p.max} step={p.step} value={p.value} onChange={value=>update(p.name,value)} formatValue={format}/>
    <div><small>{format(p.min)}</small><small>{format(p.max)}</small></div>
    <details className="parameter-settings"><summary>{p.name} · {t.rangeSettings}</summary><form noValidate aria-label={'参数 '+p.name+' 范围设置'} onChange={()=>{setSaved(false);setError('');}} onSubmit={e=>{
      e.preventDefault();const data=new FormData(e.currentTarget);const raw=['min','max','step'].map(key=>String(data.get(key)??''));
      if(raw.some(v=>!v.trim())){setError(t.emptyNumber);setSaved(false);return;}
      const issue=range(p.name,Number(raw[0]),Number(raw[1]),Number(raw[2]));setError(issue??'');setSaved(issue===null);
    }}>
      {([['min',t.minimum,p.min],['max',t.maximum,p.max],['step',t.step,p.step]] as const).map(([name,label,value])=><label key={name}>{label}<input type="number" name={name} step="any" defaultValue={value} required aria-invalid={!!error} aria-describedby={errorId}/></label>)}
      <p className="helper">调整范围后，当前值会移入范围并对齐步长。</p><button type="submit">{t.apply}</button>
      <p id={errorId} role="status" className={error?'formula-error':'formula-status'}>{error||(saved?t.rangeSaved:'')}</p>
    </form></details>
  </div>;
}
export function ParameterPanel():React.JSX.Element {
  const parameters=useLab(s=>s.parameters);
  return <section className="parameter-panel" aria-label={t.parameters}><h2>{t.parameters}</h2>{Object.values(parameters).length===0?<p className="helper">{t.parameterHint}</p>:Object.values(parameters).map(p=><ParameterControl key={p.name} parameter={p}/>)}</section>;
}
