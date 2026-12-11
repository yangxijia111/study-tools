# 19 — Git / PR Workflow

## 1. Branch

- `main`：可部署；
- feature branch：`feat/expression-parser`；
- fix：`fix/tan-discontinuity`；
- refactor：`refactor/renderer-adapter`。

## 2. Commit

推荐 Conventional Commits：
- `feat(math): add parameter discovery`
- `fix(graph): break curve at non-finite samples`
- `test(lab): cover invalid expression recovery`
- `docs(architecture): clarify renderer boundary`

## 3. PR 尺寸

优先 < 500 行核心逻辑变更；大型初始化例外。不要一个 PR 同时做 3D、登录和重构。

## 4. PR 必须说明

- What；
- Why；
- Scope；
- Tests；
- Screenshots/recording（UI 变更）；
- Known limitations；
- Follow-ups。

## 5. Merge gate

- CI green；
- 无 unresolved blocker；
- spec/ADR 更新完成；
- 对关键数学行为至少一名人工 review（若团队多人）。
