# 22 — Detailed Backlog / Task Breakdown

任务按依赖排序。Codex 应尽量按顺序完成。

## EPIC A — Repository Foundation

### A-001 Bootstrap Next project
- App Router
- TypeScript strict
- Tailwind
- pnpm
- `/lab`

Acceptance: build/lint/typecheck green。

### A-002 Test infrastructure
- Vitest
- Testing Library
- Playwright
- sample test

### A-003 CI
- install with lockfile
- lint
- typecheck
- unit test
- build

## EPIC B — Domain Core

### B-001 Define IDs and expression types
### B-002 Define parameter model
### B-003 Define scene / viewport model
### B-004 Add typed errors
### B-005 Add limits/constants

## EPIC C — Math Engine

### C-001 Compute Engine wrapper
创建单一 engine access boundary。

### C-002 Parse LaTeX
输入 → normalized Latex + MathJSON。

### C-003 Symbol discovery
区分 x、常量、函数、自由参数。

### C-004 Parameter reconciliation
多表达式联合参数。

### C-005 Numeric compile/evaluate
参数 bindings + x → finite real/null。

### C-006 Complexity validation
length/depth/nodes/parameter count。

### C-007 Domain fixtures
reciprocal/sqrt/log/tan。

## EPIC D — Math Input

### D-001 Integrate MathLive client component
### D-002 ExpressionRow
### D-003 Expression list add/remove
### D-004 Active mathfield registry
### D-005 Debounced parse pipeline
### D-006 Inline error UI

## EPIC E — Math Keyboard

### E-001 Keyboard model
### E-002 Basic tab
### E-003 Algebra tab
### E-004 Functions tab
### E-005 Calculus tab
### E-006 Greek/constants tab
### E-007 Mobile layout / accessibility

## EPIC F — Zustand Store

### F-001 lab-store skeleton
### F-002 expression actions
### F-003 parameter actions
### F-004 scene selectors
### F-005 persistence adapter
### F-006 snapshot migration v1

## EPIC G — JSXGraph

### G-001 Board adapter lifecycle
### G-002 Axes/grid defaults
### G-003 Function renderer
### G-004 Multiple functions
### G-005 visibility/remove sync
### G-006 viewport sync/reset
### G-007 coordinate readout
### G-008 discontinuity regression tests

## EPIC H — Parameters

### H-001 auto create Slider
### H-002 preserve parameter value across reparse
### H-003 slider → renderer real-time update
### H-004 custom min/max/step
### H-005 frame-throttled rendering

## EPIC I — MVP UX

### I-001 responsive layout
### I-002 empty examples
### I-003 graph toolbar
### I-004 expression selected state
### I-005 keyboard collapse
### I-006 dark mode compatibility (optional MVP)

## EPIC J — MVP E2E / Hardening

### J-001 main plot flow
### J-002 multi-expression
### J-003 parameter flow
### J-004 invalid input recovery
### J-005 mobile flow
### J-006 performance smoke benchmark
### J-007 accessibility smoke test

---

# Phase 2 Backlog

## EPIC K — Derivative
K-001 derivative lesson state  
K-002 point A/B  
K-003 secant  
K-004 tangent  
K-005 derivative curve  
K-006 slope readouts  
K-007 tests

## EPIC L — Integral
L-001 interval state  
L-002 shaded region  
L-003 Riemann rectangles  
L-004 left/right/midpoint  
L-005 sum readout  
L-006 exact/numeric result separation  
L-007 tests

## EPIC M — Limit
M-001 target c/h model  
M-002 bilateral points  
M-003 open point  
M-004 readout  
M-005 discontinuity cases  
M-006 tests

## EPIC N — Taylor
N-001 order/center state  
N-002 symbolic polynomial service  
N-003 overlay curve  
N-004 error handling  
N-005 performance cap  
N-006 tests

---

# Phase 3 Backlog

O-001 Point object  
O-002 draggable point  
O-003 line/segment/ray  
O-004 circle  
O-005 vector  
O-006 intersection  
O-007 measurements  
O-008 serialization

---

# Phase 4 Backlog

P-001 lazy load Three.js  
P-002 3D adapter lifecycle  
P-003 OrbitControls  
P-004 z=f(x,y) parser mode  
P-005 surface grid sampler  
P-006 non-finite holes  
P-007 parameter updates  
P-008 tangent plane  
P-009 gradient  
P-010 3D E2E smoke
