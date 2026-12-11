import type { Viewport2D } from "@/domain/scene";

export interface InverseTrigGraphInfo {
  description: string;
  viewport: Readonly<Viewport2D>;
  endpoints: readonly { x: number; y: number; label: string }[];
  asymptotes: readonly { y: number; label: string }[];
}
export interface FunctionGraphGuide {
  expressionId: string;
  styleToken: number;
  info: InverseTrigGraphInfo;
}

const INFO: Record<string, InverseTrigGraphInfo> = {
  Arcsin: {
    description: "arcsin 的定义域是 [−1, 1]，值域是 [−π/2, π/2]。实心点是实际端点，曲线会到达它们；x=±1 不是渐近线。",
    viewport: { xMin: -1.5, xMax: 1.5, yMin: -2, yMax: 2 },
    endpoints: [{ x: -1, y: -Math.PI / 2, label: "(−1, −π/2)" }, { x: 1, y: Math.PI / 2, label: "(1, π/2)" }],
    asymptotes: [],
  },
  Arccos: {
    description: "arccos 的定义域是 [−1, 1]，值域是 [0, π]。实心点是实际端点，曲线会到达它们；x=±1 不是渐近线。",
    viewport: { xMin: -1.5, xMax: 1.5, yMin: -0.5, yMax: Math.PI + 0.5 },
    endpoints: [{ x: -1, y: Math.PI, label: "(−1, π)" }, { x: 1, y: 0, label: "(1, 0)" }],
    asymptotes: [],
  },
  Arctan: {
    description: "虚线 y=±π/2 是 arctan 的水平渐近线。有限 x 对应的函数值在 (−π/2, π/2) 内；极远处可能因显示精度看起来贴线。",
    viewport: { xMin: -8, xMax: 8, yMin: -2, yMax: 2 },
    endpoints: [],
    asymptotes: [{ y: -Math.PI / 2, label: "y=−π/2" }, { y: Math.PI / 2, label: "y=π/2" }],
  },
};

/** Exact annotations for the three basic inverse trig graphs, never inferred from pixels. */
export function getInverseTrigGraphInfo(mathJson: unknown): InverseTrigGraphInfo | null {
  if (!Array.isArray(mathJson) || mathJson.length !== 2 || mathJson[1] !== "x"
    || typeof mathJson[0] !== "string" || !Object.hasOwn(INFO, mathJson[0])) return null;
  return INFO[mathJson[0]];
}
