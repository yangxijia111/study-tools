import type { ExpressionId, MathObjectId } from "./ids";
import type {Point2DObject,Line2DObject,Circle2DObject} from './geometry';
export interface Function2DObject {
  id: MathObjectId; type: "function2d"; expressionId: ExpressionId; variable: "x"; visible: boolean; styleToken: number;
}
export interface ParametricCurveObject {
  id: MathObjectId; type: "parametric2d"; expressionId: ExpressionId;
  /** 采样参数 t 的闭区间，tMax 必须大于 tMin。 */
  tMin: number; tMax: number; visible: boolean; styleToken: number;
}
// Extend this discriminated union when each geometry/calculus/3D phase is implemented.
export type MathObject = Function2DObject|ParametricCurveObject|Point2DObject|Line2DObject|Circle2DObject;
