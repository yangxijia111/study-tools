import type { ExpressionError, ExpressionErrorCode } from "@/domain/expression";
export type Result<T> = { ok: true; value: T } | { ok: false; error: ExpressionError };
export function failure(code: ExpressionErrorCode, message: string): { ok: false; error: ExpressionError } {
  return { ok: false, error: { code, message, recoverable: true } };
}

