import type { LearningLesson } from '@/content/calculus-curriculum';
import { DEFAULT_DERIVATIVE } from '@/domain/derivative';
import { DEFAULT_INTEGRAL } from '@/domain/integral';
import { DEFAULT_LIMIT } from '@/domain/limit';
import { DEFAULT_TAYLOR } from '@/domain/taylor';
import { DEFAULT_NEWTON } from '@/domain/newton';
import { DEFAULT_VIEWPORT } from '@/domain/scene';
import { parseExpression } from '@/math/parser';
import { reconcileParameters } from '@/math/parameters';
import { MAX_EXPRESSIONS, type LabStore } from '@/stores/lab-store';

type LaunchResult = { ok: true; expressionId: string } | { ok: false; message: string };

/** Validate before changing the workspace; retain drafts and shared parameter values. */
export function startLearningLesson(store: LabStore, lesson: LearningLesson): LaunchResult {
  const current = store.getState();
  const existing = current.expressions.find(e => e.rawLatex === lesson.latex && e.status === 'valid');
  const blank = current.expressions.find(e => !e.rawLatex.trim());
  if (!existing && !blank && current.expressions.length >= MAX_EXPRESSIONS) {
    return { ok: false, message: '表达式已达 20 条上限，请删除一条后再开始新演示。已有公式仍保留。' };
  }
  const parsed = parseExpression(lesson.latex);
  if (!parsed.ok) return { ok: false, message: parsed.error.message };
  const parameters = reconcileParameters([...current.expressions, parsed.value], current.parameters);
  if (!parameters.ok) return { ok: false, message: parameters.error.message };

  let expressionId = existing?.id ?? blank?.id;
  if (!expressionId) {
    current.add();
    expressionId = store.getState().activeId ?? undefined;
  }
  if (!expressionId) return { ok: false, message: '无法添加演示，请重试。' };
  if (store.getState().expressions.find(e => e.id === expressionId)?.visible === false) current.toggle(expressionId);
  current.activate(expressionId);
  if (!existing) {
    current.draft(expressionId, lesson.latex);
    current.commit(expressionId, lesson.latex);
  }
  current.derivativeTo({ enabled: false });
  current.integralTo({ enabled: false });
  current.limitTo({ enabled: false });
  current.taylorTo({ enabled: false });
  current.newtonTo({ enabled: false });
  current.geometryEnabled(false);
  switch (lesson.mode) {
    case 'derivative': current.derivativeTo({ ...DEFAULT_DERIVATIVE, ...lesson.settings?.derivative, enabled: true }); break;
    case 'integral': current.integralTo({ ...DEFAULT_INTEGRAL, ...lesson.settings?.integral, enabled: true }); break;
    case 'limit': current.limitTo({ ...DEFAULT_LIMIT, ...lesson.settings?.limit, enabled: true }); break;
    case 'taylor': current.taylorTo({ ...DEFAULT_TAYLOR, ...lesson.settings?.taylor, enabled: true }); break;
    case 'newton': current.newtonTo({ ...DEFAULT_NEWTON, ...lesson.settings?.newton, enabled: true }); break;
  }
  current.viewportTo({ ...(lesson.viewport ?? DEFAULT_VIEWPORT) });
  return { ok: true, expressionId };
}
