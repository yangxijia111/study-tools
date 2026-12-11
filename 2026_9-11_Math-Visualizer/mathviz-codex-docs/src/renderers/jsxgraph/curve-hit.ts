import type { Viewport2D } from "@/domain/scene";
import type { SamplePoint } from "@/math/sampling";

export interface CurveHit {
  id: string;
  x: number;
  y: number;
  screenX: number;
  screenY: number;
  pointerX: number;
  pointerY: number;
}
export interface HitCurve {
  id: string;
  segments: readonly (readonly SamplePoint[])[];
  evaluate?: (x: number) => number | null;
}

// Separate rendered segments stay separate across domain boundaries and poles.
export function hitCurve(
  curves: Iterable<HitCurve>, view: Viewport2D, width: number, height: number,
  pointerX: number, pointerY: number, tolerance = 7,
): CurveHit | null {
  if (width <= 0 || height <= 0 || !Number.isFinite(pointerX + pointerY)) return null;
  const sx = width / (view.xMax - view.xMin), sy = height / (view.yMax - view.yMin);
  let closest: CurveHit | null = null, distance = tolerance * tolerance;
  for (const curve of curves) {
    for (const segment of curve.segments) {
      for (let i = 1; i < segment.length; i++) {
        const a = segment[i - 1], b = segment[i];
        const ax = (a.x - view.xMin) * sx, ay = (view.yMax - a.y) * sy;
        const dx = (b.x - a.x) * sx, dy = (a.y - b.y) * sy;
        const length = dx * dx + dy * dy;
        if (!Number.isFinite(length)) continue;
        const t = length ? Math.max(0, Math.min(1, ((pointerX - ax) * dx + (pointerY - ay) * dy) / length)) : 0;
        if ((ax+t*dx-pointerX)**2+(ay+t*dy-pointerY)**2 > (tolerance+2)**2) continue;
        const x = a.x + (b.x - a.x) * t;
        let y:number|null;
        try { y = curve.evaluate ? curve.evaluate(x) : a.y + (b.y - a.y) * t; }
        catch { continue; }
        if (y === null || !Number.isFinite(y) || x < view.xMin || x > view.xMax || y < view.yMin || y > view.yMax) continue;
        const screenX = (x - view.xMin) * sx, screenY = (view.yMax - y) * sy;
        const next = (screenX - pointerX) ** 2 + (screenY - pointerY) ** 2;
        if (next > distance) continue;
        distance = next;
        closest = { id: curve.id, x, y, screenX, screenY, pointerX, pointerY };
      }
    }
  }
  return closest;
}
