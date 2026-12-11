# 05 — Domain Model

## 1. ID

```ts
type ExpressionId = string;
type MathObjectId = string;
type ParameterName = string;
```

可进一步使用 branded type，但全项目必须统一。

## 2. Expression

```ts
interface MathExpression {
  id: ExpressionId;
  kind: 'explicit-function';
  rawLatex: string;
  normalizedLatex: string | null;
  mathJson: unknown | null;
  independentVariables: string[];
  freeParameters: string[];
  status: 'empty' | 'valid' | 'invalid';
  error: ExpressionError | null;
  visible: boolean;
}
```

不要把 Compute Engine `Expression` 实例存入 Zustand；它不是稳定持久化模型。

## 3. MathObject union

```ts
type MathObject =
  | Function2DObject
  | Point2DObject
  | Line2DObject
  | Circle2DObject
  | Vector2DObject
  | IntegralRegionObject
  | DerivativeObject
  | Surface3DObject;
```

### Function2DObject

```ts
interface Function2DObject {
  id: MathObjectId;
  type: 'function2d';
  expressionId: ExpressionId;
  variable: 'x';
  visible: boolean;
  styleToken: number;
}
```

## 4. Parameter

```ts
interface ParameterState {
  name: string;
  value: number;
  min: number;
  max: number;
  step: number;
  source: 'auto' | 'user';
}
```

## 5. Viewport2D

```ts
interface Viewport2D {
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}
```

必须保证：
- `xMin < xMax`；
- `yMin < yMax`；
- bounded range；
- 非有限数拒绝进入 store。

## 6. Scene

```ts
interface MathScene {
  objects: MathObject[];
  parameters: Record<string, ParameterState>;
  viewport2D: Viewport2D;
  activeObjectId: MathObjectId | null;
  mode: LabMode;
  revision: number;
}
```

## 7. LabMode

```ts
type LabMode =
  | 'graph'
  | 'derivative'
  | 'integral'
  | 'limit'
  | 'taylor'
  | 'geometry'
  | 'surface3d';
```

## 8. 教学状态

```ts
interface DerivativeLessonState {
  expressionId: ExpressionId | null;
  x0: number;
  deltaX: number;
  showDerivativeCurve: boolean;
  showSecant: boolean;
  showTangent: boolean;
}
```

```ts
interface IntegralLessonState {
  expressionId: ExpressionId | null;
  a: number;
  b: number;
  partitions: number;
  method: 'left' | 'right' | 'midpoint';
  showExactArea: boolean;
  showRiemann: boolean;
}
```

## 9. Error model

```ts
type ExpressionErrorCode =
  | 'PARSE_ERROR'
  | 'UNSUPPORTED_FORM'
  | 'UNSUPPORTED_SYMBOL'
  | 'TOO_COMPLEX'
  | 'NON_NUMERIC_RESULT'
  | 'DOMAIN_ERROR'
  | 'COMPILE_ERROR';

interface ExpressionError {
  code: ExpressionErrorCode;
  message: string;
  detail?: string;
  recoverable: boolean;
}
```
