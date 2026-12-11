import { expect, it } from 'vitest';
import {
  DEFAULT_SPACE,
  DEFAULT_SPACE_CAMERA,
  parseSpaceExperiment,
  parseSpaceViewState,
  validSpace,
  validSpaceCamera,
  surfaceHeight,
} from './space';

it('空间模型限制与曲面采样', () => {
  expect(validSpace(DEFAULT_SPACE)).toBe(true);
  expect(validSpace({ ...DEFAULT_SPACE, size: 0 })).toBe(false);
  expect(validSpace({ ...DEFAULT_SPACE, point: [Number.NaN, 0, 0] })).toBe(false);
  expect(validSpace({ ...DEFAULT_SPACE, shape: '__proto__' })).toBe(false);
  expect(validSpace({ ...DEFAULT_SPACE, wireframe: 'false' })).toBe(false);
  expect(surfaceHeight('paraboloid', 2, 3, 2)).toBe(6.5);
  expect(surfaceHeight('saddle', 2, 3, 2)).toBe(-2.5);
  expect(surfaceHeight('plane', 100, 100, 2)).toBe(2);
});

it('只接受范围内的可序列化相机位置与观察目标', () => {
  expect(validSpaceCamera(DEFAULT_SPACE_CAMERA)).toBe(true);
  expect(validSpaceCamera({ position: [0, 0, 0], target: [0, 0, 0] })).toBe(false);
  expect(validSpaceCamera({ position: [101, 0, 0], target: [0, 0, 0] })).toBe(false);
  expect(validSpaceCamera({ position: [Number.POSITIVE_INFINITY, 1, 1], target: [0, 0, 0] })).toBe(false);
  expect(parseSpaceViewState({ version: 2, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA })).toBeNull();
  expect(parseSpaceViewState({ version: 1, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA })).toEqual({
    version: 1,
    model: DEFAULT_SPACE,
    camera: DEFAULT_SPACE_CAMERA,
  });
});

it('命名实验快照接受三维模型与相机数值，并清理不可信输入', () => {
  const parsed = parseSpaceExperiment({
    format: 'mathviz.space-experiment',
    version: 1,
    id: 'safe_id-123',
    name: '我的曲面实验',
    description: '观察马鞍面',
    createdAt: '2026-11-20T09:00:00.000Z',
    state: { version: 1, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA },
    scene: { constructor: '不接受渲染器对象' },
  });
  expect(parsed).not.toBeNull();
  expect(parsed).not.toHaveProperty('scene');
  expect(parseSpaceExperiment({ ...parsed, name: ' '.repeat(2) })).toBeNull();
  expect(parseSpaceExperiment({ ...parsed, name: 'x'.repeat(81) })).toBeNull();
  expect(parseSpaceExperiment({ ...parsed, description: 'x'.repeat(2001) })).toBeNull();
  expect(parseSpaceExperiment({ ...parsed, id: '../file' })).toBeNull();
  expect(parseSpaceExperiment({ ...parsed, version: 2 })).toBeNull();
  expect(parseSpaceExperiment({ ...parsed, state: { ...parsed?.state, camera: { position: [0, 0, 0], target: [0, 0, 0] } } })).toBeNull();
});
