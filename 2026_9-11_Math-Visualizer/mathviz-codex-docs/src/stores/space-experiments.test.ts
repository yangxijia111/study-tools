import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_SPACE, DEFAULT_SPACE_CAMERA, type SpaceExperiment } from '@/domain/space';
import {
  deleteSpaceExperiment,
  exportSpaceExperiment,
  importSpaceExperiment,
  readSpaceExperiments,
  readSpaceViewState,
  saveSpaceExperiment,
  saveSpaceViewState,
  SPACE_EXPERIMENTS_STORAGE_KEY,
  SPACE_STATE_STORAGE_KEY,
} from './space-experiments';

function experiment(id: string, name = '曲面观察'): SpaceExperiment {
  return {
    format: 'mathviz.space-experiment',
    version: 1,
    id,
    name,
    description: '记录一次观察',
    createdAt: '2026-11-20T09:30:00.000Z',
    state: { version: 1, model: { ...DEFAULT_SPACE, point: [...DEFAULT_SPACE.point] }, camera: { ...DEFAULT_SPACE_CAMERA, position: [...DEFAULT_SPACE_CAMERA.position], target: [...DEFAULT_SPACE_CAMERA.target] } },
  };
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, value); },
  };
}

describe('独立三维实验与相机持久化', () => {
  it('自动保存/读取可序列化模型和相机，使用独立键不触碰二维 v1', () => {
    const storage = memoryStorage({ 'mathviz.snapshot.v1': '二维原记录' });
    const state = { version: 1 as const, model: experiment('id-1').state.model, camera: experiment('id-1').state.camera };
    expect(saveSpaceViewState(storage, state).ok).toBe(true);
    expect(readSpaceViewState(storage)).toEqual({ ok: true, value: state });
    expect(storage.getItem('mathviz.snapshot.v1')).toBe('二维原记录');
    expect(storage.getItem(SPACE_STATE_STORAGE_KEY)).not.toContain('three');
  });

  it('拒绝损坏/超限自动保存状态并在写入失败时保留原数据', () => {
    const existing = JSON.stringify({ version: 1, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA });
    const storage = memoryStorage({ [SPACE_STATE_STORAGE_KEY]: existing });
    const broken = { version: 1 as const, model: DEFAULT_SPACE, camera: { position: [0, 0, 0] as [number, number, number], target: [0, 0, 0] as [number, number, number] } };
    expect(saveSpaceViewState(storage, broken).ok).toBe(false);
    const blocked = { ...storage, setItem: vi.fn(() => { throw new Error('quota'); }) };
    expect(saveSpaceViewState(blocked, { version: 1, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA })).toMatchObject({ ok: false });
    expect(storage.getItem(SPACE_STATE_STORAGE_KEY)).toBe(existing);
  });

  it('命名快照保存、列出、恢复数据并安全删除', () => {
    const storage = memoryStorage();
    const first = experiment('snapshot-1');
    const saved = saveSpaceExperiment(storage, first);
    expect(saved).toMatchObject({ ok: true, value: [first] });
    expect(readSpaceExperiments(storage)).toMatchObject({ ok: true, value: [first] });
    expect(saveSpaceExperiment(storage, first)).toMatchObject({ ok: false, message: expect.stringContaining('已存在') });
    expect(deleteSpaceExperiment(storage, 'snapshot-1')).toMatchObject({ ok: true, value: [] });
    expect(storage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY)).toBe(JSON.stringify({ version: 1, experiments: [] }));
  });

  it('文件导出/导入先校验，拒绝超限、未知版本和 JSON 损坏', () => {
    const source = experiment('portable-1');
    const exported = exportSpaceExperiment(source);
    expect(exported.ok).toBe(true);
    if (!exported.ok) return;
    expect(importSpaceExperiment(exported.value)).toEqual({ ok: true, value: source });
    expect(importSpaceExperiment('{broken')).toMatchObject({ ok: false });
    expect(importSpaceExperiment(' '.repeat(16_385))).toMatchObject({ ok: false, message: expect.stringContaining('大小限制') });
    expect(importSpaceExperiment(JSON.stringify({ ...source, version: 7 }))).toMatchObject({ ok: false });
  });

  it('超大和损坏列表不会部分恢复或覆盖原始存储', () => {
    const corrupt = memoryStorage({ [SPACE_EXPERIMENTS_STORAGE_KEY]: JSON.stringify({ version: 1, experiments: [experiment('ok'), { version: 99 }] }) });
    const original = corrupt.getItem(SPACE_EXPERIMENTS_STORAGE_KEY);
    expect(readSpaceExperiments(corrupt)).toMatchObject({ ok: false });
    expect(saveSpaceExperiment(corrupt, experiment('new'))).toMatchObject({ ok: false });
    expect(corrupt.getItem(SPACE_EXPERIMENTS_STORAGE_KEY)).toBe(original);
    const tooLarge = memoryStorage({ [SPACE_EXPERIMENTS_STORAGE_KEY]: ' '.repeat(262_145) });
    expect(readSpaceExperiments(tooLarge)).toMatchObject({ ok: false });
  });

  it('浏览器配额异常通过可见失败结果返回', () => {
    const blocked = memoryStorage();
    blocked.setItem = () => { throw new Error('quota'); };
    expect(saveSpaceExperiment(blocked, experiment('no-write'))).toMatchObject({ ok: false, message: expect.stringContaining('无法保存') });
    expect(readSpaceExperiments(blocked)).toMatchObject({ ok: true, value: [] });
  });
});
