import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, it, expect, vi } from 'vitest';
import { DEFAULT_SPACE, DEFAULT_SPACE_CAMERA, type SpaceCamera, type SpaceExperiment } from '@/domain/space';
import { SPACE_EXPERIMENTS_STORAGE_KEY, SPACE_STATE_STORAGE_KEY } from '@/stores/space-experiments';
import { SpaceLab } from './SpaceLab';

const adapterMock = vi.hoisted(() => ({
  enabled: false,
  instances: [] as Array<{ camera: SpaceCamera; onCameraChange?: (camera: SpaceCamera) => void }>,
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@/renderers/three/space-adapter', () => ({
  SpaceAdapter: class {
    private camera: SpaceCamera = { position: [12, -15, 11], target: [0, 0, 0] };
    constructor(_host: HTMLElement, private onCameraChange?: (camera: SpaceCamera) => void) {
      if (!adapterMock.enabled) throw new Error('WebGL unavailable');
      adapterMock.instances.push({ camera: this.camera, onCameraChange: this.onCameraChange });
    }
    render(): void {}
    getCamera(): SpaceCamera { return this.camera; }
    setCamera(camera: SpaceCamera): void {
      this.camera = camera;
      const instance = adapterMock.instances.find(item => item.onCameraChange === this.onCameraChange);
      if (instance) instance.camera = camera;
    }
    reset(): void {}
    view(): void {}
    destroy(): void {}
  },
}));

beforeEach(() => {
  adapterMock.enabled = false;
  adapterMock.instances.length = 0;
  window.history.replaceState(null, '', '/space');
  window.localStorage.clear();
});

it('不支持 WebGL 时保留控制、学习提示与返回入口', async () => {
  render(<SpaceLab />);
  expect(await screen.findByText(/当前设备无法启动 WebGL/)).toBeVisible();
  expect(screen.getByRole('link', { name: '← 返回二维数学实验室' })).toHaveAttribute('href', '/lab');
  expect(screen.getByRole('heading', { name: '第一次使用？按这三步观察' })).toBeVisible();
  expect(screen.getByText(/P 是独立的空间点，不会自动落在曲面上/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('三维曲面'), { target: { value: 'plane' } });
  expect(screen.getByLabelText('曲面方程')).toHaveTextContent('z = 2');
  expect(screen.getByRole('heading', { name: '水平平面：观察任务' })).toBeVisible();
});

it.each([
  ['sphere', '球面：观察任务', 'x² + y² + z² = 4.00'],
  ['plane', '水平平面：观察任务', 'z = 2'],
  ['paraboloid', '旋转抛物面：观察任务', 'z = (x² + y²) / 2'],
  ['saddle', '马鞍面：观察任务', 'z = (x² − y²) / 2'],
])('通过课表链接直接打开 %s，显示相应曲面与观察任务', async (shape, title, equation) => {
  window.history.replaceState(null, '', `/space?shape=${shape}`);
  render(<SpaceLab />);
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(screen.getByLabelText('三维曲面')).toHaveValue(shape);
  expect(screen.getByRole('heading', { name: title })).toBeVisible();
  expect(screen.getByLabelText('曲面方程')).toHaveTextContent(equation);
  expect(screen.getByText('学习目标')).toBeVisible();
  expect(screen.getByText('动手试试')).toBeVisible();
  expect(screen.getByText('你会看到')).toBeVisible();
});

it.each(['unknown', 'toString', '__proto__', ''])('忽略未支持的 shape=%s，保持默认球面', async shape => {
  window.history.replaceState(null, '', `/space?shape=${shape}`);
  render(<SpaceLab />);
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(screen.getByLabelText('三维曲面')).toHaveValue('sphere');
  expect(screen.getByRole('heading', { name: '球面：观察任务' })).toBeVisible();
});

it('只读加载已校验的本地命名快照，不把 id 当成路径；非法或缺失 id 回退默认设置', async () => {
  const saved: SpaceExperiment = {
    format: 'mathviz.space-experiment',
    version: 1,
    id: 'readonly-123',
    name: '马鞍实验',
    description: '复习曲率',
    createdAt: '2026-11-20T10:00:00.000Z',
    state: {
      version: 1,
      model: { ...DEFAULT_SPACE, shape: 'saddle', point: [1, -2, 3], size: 3, wireframe: true },
      camera: { position: [18, -18, 10], target: [1, 2, 3] },
    },
  };
  window.localStorage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, JSON.stringify({ version: 1, experiments: [saved] }));
  window.history.replaceState(null, '', '/space?snapshot=readonly-123');
  const { unmount } = render(<SpaceLab />);
  expect(await screen.findByLabelText('三维曲面')).toHaveValue('saddle');
  expect(screen.getByLabelText('空间点坐标')).toHaveTextContent('P = (1, -2, 3)');
  expect(screen.getByLabelText('曲面参数')).toHaveValue('3');
  expect(screen.getByLabelText('空间点 z')).toHaveValue('3');
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(window.localStorage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY)).toContain('readonly-123');
  unmount();

  window.history.replaceState(null, '', '/space?snapshot=../../unexpected');
  render(<SpaceLab />);
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(screen.getByLabelText('三维曲面')).toHaveValue('sphere');
  expect(screen.getByText('实验链接无效，已使用默认三维设置。')).toBeVisible();
});

it('adapter 恢复相机状态，并将后续相机交互自动保存', async () => {
  adapterMock.enabled = true;
  const savedState = {
    version: 1,
    model: { ...DEFAULT_SPACE, shape: 'plane' },
    camera: { position: [18, -18, 10] as [number, number, number], target: [1, 2, 3] as [number, number, number] },
  };
  window.localStorage.setItem(SPACE_STATE_STORAGE_KEY, JSON.stringify(savedState));
  render(<SpaceLab />);
  await screen.findByText('三维视图已就绪');
  expect(adapterMock.instances[0]?.camera).toEqual(savedState.camera);

  const nextCamera: SpaceCamera = { position: [20, -12, 8], target: [0, 1, 2] };
  adapterMock.instances[0]?.onCameraChange?.(nextCamera);
  await waitFor(() => {
    const actual = JSON.parse(window.localStorage.getItem(SPACE_STATE_STORAGE_KEY) ?? '{}') as { camera?: SpaceCamera };
    expect(actual.camera).toEqual(nextCamera);
  });
});

it('显式课程 shape 链接不被自动保存的三维工作区覆盖', async () => {
  window.localStorage.setItem(SPACE_STATE_STORAGE_KEY, JSON.stringify({
    version: 1,
    model: { ...DEFAULT_SPACE, shape: 'saddle' },
    camera: DEFAULT_SPACE_CAMERA,
  }));
  window.history.replaceState(null, '', '/space?shape=plane');
  render(<SpaceLab />);
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(screen.getByLabelText('三维曲面')).toHaveValue('plane');
});

it('精确输入曲面参数和空间坐标同步滑块、计算及自动保存', async () => {
  adapterMock.enabled = true;
  render(<SpaceLab />);
  await screen.findByText('三维视图已就绪');
  fireEvent.change(screen.getByLabelText('三维曲面'), { target: { value: 'plane' } });
  fireEvent.change(screen.getByLabelText('曲面参数数值'), { target: { value: '2.35' } });
  fireEvent.blur(screen.getByLabelText('曲面参数数值'));
  expect(screen.getByLabelText('曲面方程')).toHaveTextContent('z = 2.35');
  expect(screen.getByLabelText('曲面参数')).toHaveValue('2.35');
  expect(screen.getByLabelText('曲面参数数值')).toHaveValue(2.35);

  fireEvent.change(screen.getByLabelText('空间点 x数值'), { target: { value: '-1.25' } });
  fireEvent.blur(screen.getByLabelText('空间点 x数值'));
  expect(screen.getByLabelText('空间点 x')).toHaveValue('-1.25');
  expect(screen.getByLabelText('空间点坐标')).toHaveTextContent('P = (-1.25, 2, 3)');
  expect(screen.getByLabelText('空间向量长度')).toHaveTextContent('3.8161');

  fireEvent.change(screen.getByLabelText('空间点 y'), { target: { value: '-3.4' } });
  expect(screen.getByLabelText('空间点 y数值')).toHaveValue(-3.4);
  fireEvent.change(screen.getByLabelText('空间点 x数值'), { target: { value: '' } });
  fireEvent.blur(screen.getByLabelText('空间点 x数值'));
  expect(screen.getByLabelText('空间点 x数值')).toHaveValue(-1.25);
  fireEvent.change(screen.getByLabelText('曲面参数数值'), { target: { value: '99' } });
  fireEvent.keyDown(screen.getByLabelText('曲面参数数值'), { key: 'Enter' });
  expect(screen.getByLabelText('曲面参数数值')).toHaveValue(5);

  await waitFor(() => {
    const saved = JSON.parse(window.localStorage.getItem(SPACE_STATE_STORAGE_KEY) ?? '{}') as { model?: { size: number; point: number[] } };
    expect(saved.model).toMatchObject({ size: 5, point: [-1.25, -3.4, 3] });
  });
});

it('切换曲面同步学习任务，并保留参数与独立空间点', async () => {
  window.history.replaceState(null, '', '/space?shape=paraboloid');
  render(<SpaceLab />);
  await screen.findByText(/当前设备无法启动 WebGL/);
  expect(screen.getByText(/原点处的最小值/)).toBeVisible();
  fireEvent.change(screen.getByLabelText('曲面参数'), { target: { value: '3' } });
  fireEvent.change(screen.getByLabelText('空间点 z'), { target: { value: '4' } });
  fireEvent.change(screen.getByLabelText('三维曲面'), { target: { value: 'saddle' } });
  expect(screen.getByRole('heading', { name: '马鞍面：观察任务' })).toBeVisible();
  expect(screen.getByText(/原点处并不是极值点/)).toBeVisible();
  expect(screen.getByText(/原点附近同时有正值和负值/)).toBeVisible();
  expect(screen.queryByText(/原点处的最小值/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('曲面方程')).toHaveTextContent('z = (x² − y²) / 3');
  expect(screen.getByLabelText('空间点坐标')).toHaveTextContent('P = (2, 2, 4)');
  expect(screen.getByLabelText('空间向量长度')).toHaveTextContent('4.8990');
});
