"use client";
import {useLab} from '@/stores/LabProvider';
import {measureGeometry} from '@/math/geometry-measure';
export function GeometryMeasure():React.JSX.Element {
 const g=useLab(s=>s.geometry),selection=useLab(s=>s.geometrySelection),select=useLab(s=>s.geometrySelect);
 const result=measureGeometry(g,...selection),format=(n:number|null):string=>n===null?'不可定义':n.toPrecision(7);
 return <section aria-label="交点与测量"><h3>交点与测量</h3>{[0,1].map(i=><label key={i}>对象 {i+1}<select aria-label={`测量对象 ${i+1}`} value={selection[i]} onChange={e=>select(i,e.target.value)}><option value="">请选择</option>{g.lines.map(l=><option key={l.id} value={l.id}>{({line:'直线',segment:'线段',ray:'射线',vector:'向量'})[l.kind]} {g.points.find(p=>p.id===l.startId)?.name}→{g.points.find(p=>p.id===l.endId)?.name}</option>)}{g.circles.map(c=><option key={c.id} value={c.id}>圆 {g.points.find(p=>p.id===c.centerId)?.name}→{g.points.find(p=>p.id===c.throughId)?.name}</option>)}</select></label>)}<p role="status">{result.status}</p>{result.points.map((p,i)=><output key={i} aria-label="交点坐标">{result.points.length===1?'I':`I${i+1}`} = ({format(p.x)}, {format(p.y)})</output>)}{result.angle!==null&&<><p>斜率：<output aria-label="对象 1 斜率">{format(result.slopeA)}</output> / <output aria-label="对象 2 斜率">{format(result.slopeB)}</output></p><p>方向夹角：<output aria-label="方向夹角">{format(result.angle)}°</output></p></>}<p className="helper">夹角按各对象起点到终点的方向计算，范围 0°～180°。交点为数值近似，线段与向量不延长。支持线与圆、圆与圆交点；相切或近似相切显示一个点。共线重叠尚不生成交点。测量选择仅在本次页面保留。</p></section>;
}
