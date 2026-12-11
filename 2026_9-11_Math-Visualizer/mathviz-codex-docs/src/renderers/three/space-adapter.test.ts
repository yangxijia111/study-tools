import { describe, expect, it } from 'vitest';
import { validSpaceCamera, type SpaceCamera } from '@/domain/space';
import { constrainSpaceCameraPan, SpaceAdapter } from './space-adapter';
import * as T from 'three';

function offset(camera: SpaceCamera): number[] {
  return camera.position.map((value, axis) => value - camera.target[axis]);
}

describe('相机平移的持久化边界', () => {
  it.each<SpaceCamera>([
    { position: [140, 112, 105], target: [120, 100, 95] },
    { position: [-140, -112, -105], target: [-120, -100, -95] },
    { position: [140, -130, 120], target: [120, -110, 100] },
  ])('平移超出边界时同时移动位置和目标，保持方向和距离', camera => {
    const result = constrainSpaceCameraPan(camera);
    expect(result).not.toBeNull();
    expect(validSpaceCamera(result)).toBe(true);
    expect(result && offset(result)).toEqual(offset(camera));
    expect(result && Math.hypot(...offset(result))).toBeCloseTo(Math.hypot(...offset(camera)), 8);
  });

  it('边界位置不变，最远和最近距离仍通过领域校验', () => {
    const edge: SpaceCamera = { position: [100, 100, -100], target: [80, 80, -80] };
    expect(constrainSpaceCameraPan(edge)).toEqual(edge);
    for (const distance of [2, 60]) {
      const result = constrainSpaceCameraPan({ position: [150 + distance, 0, 0], target: [150, 0, 0] });
      expect(validSpaceCamera(result)).toBe(true);
      expect(result && Math.hypot(...offset(result))).toBeCloseTo(distance, 8);
    }
  });

  it.each([Number.POSITIVE_INFINITY, Number.NaN, 1e20])('拒绝非有限和异常巨大输入 %s', value => {
    expect(constrainSpaceCameraPan({ position: [value, 2, 3], target: [value, 0, 0] })).toBeNull();
  });

  it('adapter 获取快照时约束实际相机和目标，而不只修改序列化副本', () => {
    const camera = new T.PerspectiveCamera();
    camera.position.set(140, -130, 120);
    const controls = { target: new T.Vector3(120, -110, 100) };
    const result = SpaceAdapter.prototype.getCamera.call({ camera, controls });
    expect(validSpaceCamera(result)).toBe(true);
    expect(camera.position.toArray()).toEqual(result.position);
    expect(controls.target.toArray()).toEqual(result.target);
    expect(offset(result)).toEqual([20, -20, 20]);
  });
});
