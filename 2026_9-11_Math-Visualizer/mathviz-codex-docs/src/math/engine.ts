import { ComputeEngine } from "@cortex-js/compute-engine";
import { failure, type Result } from "@/lib/result";
import { checkLatexBudget, checkMathJsonBudget } from "./validation";

let engine: ComputeEngine | undefined;
// This is the only module that imports Compute Engine. No instance escapes.
export function parseWithEngine(latex: string): Result<{ mathJson: unknown; normalizedLatex: string }> {
  const budget = checkLatexBudget(latex);
  if (!budget.ok) return budget;
  try {
    engine ??= new ComputeEngine();
    // Preserve holes such as x/x at zero: canonical simplification can erase them.
    const expression = engine.parse(latex, { form: "raw" });
    const mathJson: unknown = expression.json;
    const treeBudget = checkMathJsonBudget(mathJson);
    if (!treeBudget.ok) return treeBudget;
    if (!expression.isValid) return failure("PARSE_ERROR", "公式不完整，请检查括号、函数参数和运算符。");
    return { ok: true, value: { mathJson, normalizedLatex: expression.latex } };
  } catch {
    return failure("PARSE_ERROR", "无法解析公式，请简化输入并检查数学符号。");
  }
}

