# 13 — Routing & Data Persistence

## 1. 路由

MVP：
- `/`：landing / product intro（可极简）
- `/lab`：数学实验室

后续：
- `/lab/[shareId]`
- `/learn/[topic]`

## 2. 持久化策略

MVP 推荐先做本地 snapshot：
- localStorage 只由 persistence adapter 使用；
- state schema 带 `version`；
- renderer/DOM 对象永不持久化。

```ts
interface LabSnapshotV1 {
  version: 1;
  expressions: ...;
  parameters: ...;
  viewport2D: ...;
  mode: LabMode;
}
```

## 3. URL share（可选 MVP+）

短状态可以压缩编码进 query；复杂状态未来走后端 share document。

不要直接把未过滤 HTML 存入分享数据。

## 4. Migration

所有 persisted schema 必须有 migration：

```ts
migrateSnapshot(input: unknown): LabSnapshot
```

未知版本不直接强转。
