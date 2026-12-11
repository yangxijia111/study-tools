"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { AppHeader } from '@/components/lab/AppHeader';
import { NumericRangeControl } from '@/components/parameters/NumericRangeControl';
import { DEFAULT_SPACE, DEFAULT_SPACE_CAMERA, isValidSpaceExperimentId, parseSpaceViewState, validSpace, type SpaceModel, type SpaceShape, type SpaceViewState } from '@/domain/space';
import type { SpaceAdapter } from '@/renderers/three/space-adapter';
import { SpaceExperimentPanel } from '@/components/space/SpaceExperimentPanel';
import { readSpaceExperiments, readSpaceViewState, saveSpaceViewState } from '@/stores/space-experiments';

interface SurfaceGuide {
  title: string;
  parameter: string;
  goal: string;
  action: string;
  observation: string;
}

const SURFACE_GUIDES: Record<SpaceShape, SurfaceGuide> = {
  sphere: {
    title: '球面',
    parameter: '球面半径',
    goal: '理解球面上每一点到球心的距离都等于半径 a。',
    action: '调节半径 a，再点「沿 z 轴观察」，比较球面的大小。',
    observation: '球心始终在原点；半径变大时球面整体变大，沿任一坐标轴观察都有圆形轮廓。',
  },
  plane: {
    title: '水平平面',
    parameter: '平面高度',
    goal: '把方程 z = a 理解为所有点的高度相同。',
    action: '点「沿 x 轴观察」，再调节高度 a，观察平面怎样移动。',
    observation: '平面始终平行于 xy 平面；a 只改变高度。这里展示的是平面的一块有限区域。',
  },
  paraboloid: {
    title: '旋转抛物面',
    parameter: '曲面尺度',
    goal: '认识二元函数 z = (x² + y²) / a 的图像及原点处的最小值。',
    action: '分别点「沿 x 轴观察」和「沿 y 轴观察」，再增大参数 a。',
    observation: '两个侧面都像开口向上的抛物线；离原点越远高度越大。a 增大时，同一 (x, y) 处的高度降低，曲面更平缓。',
  },
  saddle: {
    title: '马鞍面',
    parameter: '曲面尺度',
    goal: '理解同一点沿不同方向可以上升或下降，原点处并不是极值点。',
    action: '先点「沿 y 轴观察」，再点「沿 x 轴观察」，比较两个方向的弯曲。',
    observation: 'y = 0 时 z = x² / a，向上弯；x = 0 时 z = −y² / a，向下弯。原点附近同时有正值和负值。',
  },
};

function initialSpace(shape: string | null): SpaceModel {
  const knownShape = shape === 'sphere' || shape === 'plane' || shape === 'paraboloid' || shape === 'saddle';
  return { ...DEFAULT_SPACE, point: [...DEFAULT_SPACE.point], shape: knownShape ? shape : DEFAULT_SPACE.shape };
}

function SpaceLabContent(): React.JSX.Element {
  const searchParams = useSearchParams();
  const snapshotQuery = searchParams?.toString() ?? '';
  const requestedShape = searchParams?.get('shape') ?? null;
  const [model, setModel] = useState<SpaceModel>(() => initialSpace(requestedShape));
  const [status, setStatus] = useState('正在加载三维视图…');
  const [autoSaveStatus, setAutoSaveStatus] = useState('');
  const host = useRef<HTMLDivElement>(null);
  const adapter = useRef<SpaceAdapter | null>(null);
  const latest = useRef(model);
  const latestCamera = useRef(DEFAULT_SPACE_CAMERA);
  const storageReady = useRef(false);
  const dirty = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const saveCurrentState = useCallback((): void => {
    if (!storageReady.current || !dirty.current) return;
    try {
      const saved = saveSpaceViewState(window.localStorage, {
        version: 1,
        model: latest.current,
        camera: latestCamera.current,
      });
      if (saved.ok) dirty.current = false;
      setAutoSaveStatus(saved.ok ? '三维设置已自动保存。' : saved.message);
    } catch {
      setAutoSaveStatus('无法保存三维工作区到本机，已保留上次记录。');
    }
  }, []);

  const scheduleAutoSave = useCallback((): void => {
    if (!storageReady.current) return;
    dirty.current = true;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveTimer.current = null;
      saveCurrentState();
    }, 250);
  }, [saveCurrentState]);

  const restoreState = (state: SpaceViewState): void => {
    const parsed = parseSpaceViewState(state);
    if (!parsed) {
      setAutoSaveStatus('实验快照无效，未恢复。');
      return;
    }
    latest.current = parsed.model;
    latestCamera.current = parsed.camera;
    setModel(parsed.model);
    adapter.current?.render(parsed.model);
    adapter.current?.setCamera(parsed.camera);
    scheduleAutoSave();
    setAutoSaveStatus('已恢复三维实验；设置将自动保存。');
  };

  useEffect(() => {
    let disposed = false;
    const initialize = async (): Promise<void> => {
      storageReady.current = false;
      dirty.current = false;
      let selectedState: SpaceViewState | null = null;
      let initialMessage = '';
      try {
        const query = new URLSearchParams(snapshotQuery);
        const snapshotIds = query.getAll('snapshot');
        if (snapshotIds.length > 0) {
          const id = snapshotIds[0];
          if (snapshotIds.length !== 1 || !isValidSpaceExperimentId(id)) {
            initialMessage = '实验链接无效，已使用默认三维设置。';
          } else {
            const saved = readSpaceExperiments(window.localStorage);
            if (!saved.ok) initialMessage = saved.message;
            else {
              selectedState = saved.value.find(experiment => experiment.id === id)?.state ?? null;
              if (!selectedState) initialMessage = '未找到该实验快照，已使用默认三维设置。';
            }
          }
        } else if (requestedShape === null) {
          const saved = readSpaceViewState(window.localStorage);
          if (saved.ok) selectedState = saved.value;
          else initialMessage = saved.message;
        }
      } catch {
        initialMessage = '无法读取三维本地记录，当前仍可使用。';
      }

      if (selectedState) {
        const validated = parseSpaceViewState(selectedState);
        if (validated) {
          latest.current = validated.model;
          latestCamera.current = validated.camera;
          setModel(validated.model);
        } else initialMessage = '三维本地记录无效，已使用默认三维设置。';
      } else {
        const defaultModel = initialSpace(requestedShape);
        latest.current = defaultModel;
        latestCamera.current = DEFAULT_SPACE_CAMERA;
        setModel(defaultModel);
      }
      storageReady.current = true;
      if (initialMessage) setAutoSaveStatus(initialMessage);
      window.addEventListener('pagehide', saveCurrentState);

      try {
        const { SpaceAdapter } = await import('@/renderers/three/space-adapter');
        if (disposed || !host.current) return;
        adapter.current = new SpaceAdapter(host.current, camera => {
          latestCamera.current = camera;
          scheduleAutoSave();
        });
        adapter.current.render(latest.current);
        adapter.current.setCamera(latestCamera.current);
        setStatus('三维视图已就绪');
      } catch {
        if (disposed) return;
        adapter.current?.destroy();
        adapter.current = null;
        setStatus('当前设备无法启动 WebGL 三维视图，请使用支持 WebGL 的浏览器。二维功能仍可使用。');
      }
    };
    void initialize();
    return () => {
      disposed = true;
      window.removeEventListener('pagehide', saveCurrentState);
      if (saveTimer.current) clearTimeout(saveTimer.current);
      saveTimer.current = null;
      saveCurrentState();
      storageReady.current = false;
      adapter.current?.destroy();
      adapter.current = null;
    };
  }, [snapshotQuery, requestedShape, scheduleAutoSave, saveCurrentState]);

  const update = (next: SpaceModel): void => {
    if (!validSpace(next)) return;
    latest.current = next;
    setModel(next);
    adapter.current?.render(next);
    scheduleAutoSave();
  };
  const guide = SURFACE_GUIDES[model.shape];
  const equations: Record<SpaceShape, string> = {
    sphere: `x² + y² + z² = ${(model.size ** 2).toFixed(2)}`,
    plane: `z = ${model.size}`,
    paraboloid: `z = (x² + y²) / ${model.size}`,
    saddle: `z = (x² − y²) / ${model.size}`,
  };

  return <div className="lab-shell">
    <a className="skip-link" href="#space-workspace">跳转到工作区</a>
    <AppHeader mode="space" />
    <main className="space-lab" id="space-workspace" tabIndex={-1}>
      <a className="space-back" href="/lab">← 返回二维数学实验室</a>
      <div className="space-intro">
        <div>
          <p className="eyebrow">BEYOND THE PLANE · 探索第三个维度</p>
          <h1>三维空间实验室</h1>
          <p>观察空间坐标、向量与曲面。红色 x 轴、绿色 y 轴、蓝色 z 轴；网格位于 xy 平面，z 轴向上。</p>
        </div>
        <div className="space-emblem" aria-hidden="true">◇</div>
      </div>
      <section className="space-learning-guide" aria-labelledby="space-start-title">
        <h2 id="space-start-title">第一次使用？按这三步观察</h2>
        <ol className="space-learning-steps">
          <li><strong>选知识点</strong><span>选择球面、平面或二元函数曲面，先读下面的观察任务。</span></li>
          <li><strong>动一个参数</strong><span>拖动滑块或直接输入 a 的数值，结合方程看看图像哪里发生变化。</span></li>
          <li><strong>换个方向</strong><span>拖动图像旋转，或点击「沿坐标轴观察」；看不清时重置视角。</span></li>
        </ol>
      </section>
      <div className="space-layout">
        <section aria-label="空间几何控制">
          <h2>几何对象</h2>
          <label>曲面<select aria-label="三维曲面" value={model.shape} onChange={event => {
            const shape = event.target.value;
            if (shape === 'sphere' || shape === 'plane' || shape === 'paraboloid' || shape === 'saddle') update({ ...model, shape });
          }}>
            <option value="sphere">球面</option><option value="plane">水平平面</option>
            <option value="paraboloid">旋转抛物面</option><option value="saddle">马鞍面</option>
          </select></label>
          <NumericRangeControl label={`${guide.parameter} a`} ariaLabel="曲面参数" min={0.2} max={5} step={0.1} value={model.size} onChange={size => update({ ...model, size })} />
          <output aria-label="曲面方程">{equations[model.shape]}</output>
          <label><input type="checkbox" checked={model.wireframe} onChange={event => update({ ...model, wireframe: event.target.checked })} />显示线框</label>
          <h2>空间点 P 与向量 OP</h2>
          <p className="space-vector-hint"><strong>试着理解空间坐标：</strong>只拖动 z，观察点 P 上下移动；再把 x、y 调到 0，向量 OP 就落在 z 轴上。向量长度是原点到 P 的距离。P 是独立的空间点，不会自动落在曲面上。</p>
          {(['x', 'y', 'z'] as const).map((axis, index) => <NumericRangeControl key={axis} label={`坐标 ${axis}`} ariaLabel={`空间点 ${axis}`} min={-10} max={10} step={0.1} value={model.point[index]} onChange={coordinate => {
            const point: [number, number, number] = [...model.point];
            point[index] = coordinate;
            update({ ...model, point });
          }} />)}
          <output aria-label="空间点坐标">P = ({model.point.join(', ')})</output>
          <p>向量长度：<output aria-label="空间向量长度">{Math.hypot(...model.point).toFixed(4)}</output></p>
          <p>平面、抛物面和马鞍面只显示 x、y ∈ [−4,4] 的部分；球面以原点为球心。设置将在本机自动保存。</p>
        </section>
        <section aria-label="三维视图">
          <div className="space-observation-card" aria-labelledby="surface-guide-title">
            <h2 id="surface-guide-title">{guide.title}：观察任务</h2>
            <dl className="space-observation-grid">
              <div><dt>学习目标</dt><dd>{guide.goal}</dd></div>
              <div><dt>动手试试</dt><dd>{guide.action}</dd></div>
              <div><dt>你会看到</dt><dd>{guide.observation}</dd></div>
            </dl>
          </div>
          <div className="space-toolbar">
            <button onClick={() => adapter.current?.reset()}>重置三维视角</button>
            {(['x', 'y', 'z'] as const).map(axis => <button key={axis} onClick={() => adapter.current?.view(axis)}>沿 {axis} 轴观察</button>)}
          </div>
          <div className="space-canvas" ref={host} />
          <p role="status">{status}</p>
          <p>拖动旋转 · 滚轮缩放 · 右键拖动平移；触屏单指旋转、双指缩放和平移。</p>
        </section>
      </div>
      <p role="status" aria-live="polite">{autoSaveStatus}</p>
      <SpaceExperimentPanel model={model} getCamera={() => adapter.current?.getCamera() ?? latestCamera.current} onRestore={restoreState} />
    </main>
    <footer><span><b>MathViz</b> / 从平面到空间，让思考多一个维度</span><span>三维设置仅在本机保存</span></footer>
  </div>;
}

export function SpaceLab(): React.JSX.Element {
  return <Suspense fallback={<p role="status">正在准备三维学习工作区…</p>}><SpaceLabContent /></Suspense>;
}
