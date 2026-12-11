import type { ParameterState } from "@/domain/parameter";
import { LIMITS } from "@/lib/limits";
import { failure, type Result } from "@/lib/result";
import { isParameterName } from "./symbols";

export function isValidParameter(p: ParameterState): boolean {
  return isParameterName(p.name) && [p.value, p.min, p.max, p.step].every(Number.isFinite)
    && p.min < p.max && Number.isFinite(p.max - p.min) && p.value >= p.min && p.value <= p.max
    && p.step > 0 && p.step <= p.max - p.min && (p.source === "auto" || p.source === "user");
}

export function configureParameter(old:ParameterState,min:number,max:number,step:number):Result<ParameterState> {
  if(![min,max,step].every(Number.isFinite)||min>=max||!Number.isFinite(max-min)) return failure("DOMAIN_ERROR","最小值必须小于最大值，且范围必须为有限数值。");
  if(step<=0||step>max-min||(max-min)/step>1e6||min+step===min||max-step===max) return failure("DOMAIN_ERROR","步长必须大于 0、不超过范围，且最多划分为一百万步。");
  const clamped=Math.max(min,Math.min(max,old.value));
  const count=(max-min)/step;
  const ticks=Math.min(Math.floor(count+Number.EPSILON*Math.max(1,count)*4),Math.round((clamped-min)/step));
  const aligned=min+ticks*step;
  const rounded=Number(aligned.toPrecision(15));
  // Clean decimal noise only if doing so cannot erase a meaningful part of a tick.
  const value=Math.max(min,Math.min(max,Math.abs(rounded-aligned)<=step*1e-9?rounded:aligned));
  return {ok:true,value:{...old,min,max,step,value,source:"user"}};
}
export function reconcileParameters(
  expressions: ReadonlyArray<{ freeParameters: readonly string[] }>,
  previous: Readonly<Record<string, ParameterState>>,
): Result<Record<string, ParameterState>> {
  const names = [...new Set(expressions.flatMap(e => e.freeParameters))].sort();
  if (names.length > LIMITS.parameters) return failure("TOO_COMPLEX", "工作区最多支持 12 个自由参数。");
  const entries: [string, ParameterState][] = [];
  for (const name of names) {
    if (!isParameterName(name)) return failure("UNSUPPORTED_SYMBOL", "参数名称无效。");
    const old = Object.hasOwn(previous, name) ? previous[name] : undefined;
    const state: ParameterState = old && old.name === name && isValidParameter(old)
      ? { ...old } : { name, value: 1, min: -5, max: 5, step: 0.1, source: "auto" };
    entries.push([name, state]);
  }
  return { ok: true, value: Object.fromEntries(entries) };
}

