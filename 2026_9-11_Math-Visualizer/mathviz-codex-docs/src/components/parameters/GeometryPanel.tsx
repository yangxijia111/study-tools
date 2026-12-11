"use client";
import {GeometryMeasure} from './GeometryMeasure';
import {useState} from 'react';
import {useLab} from '@/stores/LabProvider';
import {GEOMETRY_LIMITS,pointDistance,type Point2DObject,type LineKind} from '@/domain/geometry';
const LABELS:Record<LineKind,string>={line:'直线',segment:'线段',ray:'射线',vector:'向量'};
function PointEditor({point:p}:{point:Point2DObject}):React.JSX.Element {
 const move=useLab(s=>s.geometryMove),remove=useLab(s=>s.geometryRemove),toggle=useLab(s=>s.geometryToggle),[error,setError]=useState('');
 return <div className="geometry-point"><strong>{p.name}</strong><label><input type="checkbox" checked={p.visible} onChange={()=>toggle(p.id)}/>显示 {p.name}</label>
 <form noValidate onChange={()=>setError('')} onSubmit={e=>{e.preventDefault();const data=new FormData(e.currentTarget),x=String(data.get('x')??''),y=String(data.get('y')??'');setError(!x.trim()||!y.trim()?'请填写两个坐标。':move(p.id,Number(x),Number(y))??'');}}>
  {(['x','y'] as const).map(axis=><label key={axis}>{axis}<input aria-label={`${p.name} ${axis} 坐标`} name={axis} type="number" step="any" defaultValue={p[axis]} aria-invalid={!!error} aria-describedby={'geo-error-'+p.id}/></label>)}
  <button type="submit">更新 {p.name} 坐标</button>
 </form><p id={'geo-error-'+p.id} role="status" className="formula-error">{error}</p>
 <button onClick={()=>remove(p.id)}>删除 {p.name} 及关联线</button></div>;
}
function LineBuilder({points}:{points:Point2DObject[]}):React.JSX.Element {
 const circle=useLab(s=>s.geometryAddCircle),add=useLab(s=>s.geometryAddLine),[error,setError]=useState('');
 return <form className="geometry-builder" onChange={()=>setError('')} onSubmit={e=>{e.preventDefault();const d=new FormData(e.currentTarget);setError((d.get('kind')==='circle'?circle(String(d.get('start')),String(d.get('end'))):add(String(d.get('start')),String(d.get('end')),String(d.get('kind')) as LineKind))??'');}}>
  <label>起点<select aria-label="几何起点" name="start" defaultValue={points[0]?.id}>{points.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <label>终点<select aria-label="几何终点" name="end" defaultValue={points[1]?.id}>{points.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
  <label>类型<select aria-label="几何线类型" name="kind" defaultValue="line">{Object.entries(LABELS).map(([value,label])=><option key={value} value={value}>{label}</option>)}<option value="circle">圆（起点为圆心）</option></select></label>
  <button disabled={points.length<2} type="submit">创建线对象</button><p role="status" className="formula-error">{error}</p>
 </form>;
}
export function GeometryPanel():React.JSX.Element {
 const g=useLab(s=>s.geometry),add=useLab(s=>s.geometryAddPoint),remove=useLab(s=>s.geometryRemove),toggle=useLab(s=>s.geometryToggle),viewport=useLab(s=>s.viewportTo);
 const fit=():void=>{const points=g.points.filter(p=>p.visible);if(!points.length)return;const xs=points.map(p=>p.x),ys=points.map(p=>p.y);for(const c of g.circles){const a=points.find(p=>p.id===c.centerId),b=points.find(p=>p.id===c.throughId);if(c.visible&&a&&b){const r=pointDistance(a,b);xs.push(a.x-r,a.x+r);ys.push(a.y-r,a.y+r);}}const left=Math.min(...xs),right=Math.max(...xs),bottom=Math.min(...ys),top=Math.max(...ys),dx=Math.max(1,right-left)*0.25,dy=Math.max(1,top-bottom)*0.25;viewport({xMin:left-dx,xMax:right+dx,yMin:bottom-dy,yMax:top+dy});};
 return <section className="derivative-panel geometry-panel" aria-label="平面几何"><h2>平面几何</h2>
 {g.enabled&&<><p className="helper">拖动图中的点，或用坐标输入框精确编辑。隐藏点会同时隐藏关联线；删除点会删除关联线。几何对象自动保存到本机。</p>
  <button onClick={fit} disabled={!g.points.some(p=>p.visible)}>显示全部几何点</button>
  <div className="geometry-point-list">{g.points.map(p=><PointEditor key={`${p.id}:${p.x}:${p.y}`} point={p}/>)}</div>
  <button onClick={add} disabled={g.points.length>=GEOMETRY_LIMITS.points}>添加几何点（{g.points.length}/{GEOMETRY_LIMITS.points}）</button>
  <LineBuilder key={g.points.map(p=>p.id).join(',')} points={g.points}/>
  <p className="helper">射线从起点穿过终点延伸；直线向两侧延伸。向量显示有向线段及终点减起点的分量；圆以起点为圆心、经过终点。以下长度均为两点间距离，并非整条直线或射线的长度。</p>
  {g.lines.map(l=>{const a=g.points.find(p=>p.id===l.startId)!,b=g.points.find(p=>p.id===l.endId)!,label=`${LABELS[l.kind]} ${a.name}→${b.name}`;return <div className="geometry-line" key={l.id}><label><input type="checkbox" aria-label={'显示 '+label} checked={l.visible} onChange={()=>toggle(l.id)}/>{label}</label>{l.kind==='vector'&&<output aria-label={label+' 分量'}>({(b.x-a.x).toPrecision(7)}, {(b.y-a.y).toPrecision(7)})</output>}<output aria-label={label+' 两点距离'}>{pointDistance(a,b).toPrecision(7)}</output><button onClick={()=>remove(l.id)} aria-label={'删除 '+label}>删除</button></div>;})}
  {g.circles.map(c=>{const a=g.points.find(p=>p.id===c.centerId)!,b=g.points.find(p=>p.id===c.throughId)!,label=`圆 ${a.name}→${b.name}`;return <div className="geometry-line" key={c.id}><label><input type="checkbox" aria-label={'显示 '+label} checked={c.visible} onChange={()=>toggle(c.id)}/>{label}</label><output aria-label={label+' 半径'}>半径 {pointDistance(a,b).toPrecision(7)}</output><button onClick={()=>remove(c.id)} aria-label={'删除 '+label}>删除</button></div>;})}
  <GeometryMeasure/>
  <p className="helper">坐标限制 ±10000，最多 20 个点、40 个线/向量对象、20 个圆。端点重合时暂时隐藏线对象，移动后自动恢复。</p>
 </>}
 </section>;
}
