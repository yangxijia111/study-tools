import fs from 'node:fs';
import path from 'node:path';
import { inside } from './lib.mjs';
const files = [
  'README.md',
  'desktop/ui/index.html', 'desktop/ui/app.js',
  '2026_9-21_AlgoPlayground/src/main.tsx', '2026_9-21_AlgoPlayground/src/ui/pages/Home.tsx',
  '2026_9-21_C-Visualizer/src/main.tsx', '2026_9-21_C-Visualizer/src/App.tsx',
  '2026_9-21_CuinCodeBench/src/renderer/src/main.tsx', '2026_9-21_CuinCodeBench/src/renderer/src/views/ProblemsView.tsx',
  '2026_9-21_CuinCStructLab/src/main.tsx', '2026_9-21_CuinCStructLab/src/pages/Placeholder.tsx',
];
for (const file of files) {
  const target = inside('artifacts/glass-ui/baseline', file);
  if (fs.existsSync(target)) continue;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(inside(file), target);
}
console.log(`Preserved ${files.length} source files inside this workspace.`);
