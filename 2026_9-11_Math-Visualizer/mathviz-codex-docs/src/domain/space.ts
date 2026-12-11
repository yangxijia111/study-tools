export type SpaceShape = 'sphere' | 'plane' | 'paraboloid' | 'saddle';
export type SpaceExperimentId = string;
export type SpaceVector3 = [number, number, number];

export interface SpaceModel {
  point: SpaceVector3;
  shape: SpaceShape;
  size: number;
  wireframe: boolean;
}

export interface SpaceCamera {
  position: SpaceVector3;
  target: SpaceVector3;
}

export interface SpaceViewState {
  version: 1;
  model: SpaceModel;
  camera: SpaceCamera;
}

export interface SpaceExperiment {
  format: 'mathviz.space-experiment';
  version: 1;
  id: SpaceExperimentId;
  name: string;
  description: string;
  createdAt: string;
  state: SpaceViewState;
}

export const DEFAULT_SPACE: SpaceModel = {
  point: [2, 2, 3],
  shape: 'sphere',
  size: 2,
  wireframe: false,
};

export const DEFAULT_SPACE_CAMERA: SpaceCamera = {
  position: [12, -15, 11],
  target: [0, 0, 0],
};

export const SPACE_EXPERIMENT_LIMITS = {
  nameLength: 80,
  descriptionLength: 2000,
  snapshotBytes: 16_384,
  autoSaveBytes: 8192,
  collectionBytes: 262_144,
  collectionCount: 50,
} as const;

const SPACE_SHAPES: readonly SpaceShape[] = ['sphere', 'plane', 'paraboloid', 'saddle'];
const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isVector3(value: unknown, magnitude: number): value is SpaceVector3 {
  return Array.isArray(value)
    && value.length === 3
    && value.every(component => typeof component === 'number' && Number.isFinite(component) && Math.abs(component) <= magnitude);
}

export function validSpace(value: unknown): value is SpaceModel {
  if (!isRecord(value) || !isVector3(value.point, 10)) return false;
  return typeof value.shape === 'string'
    && SPACE_SHAPES.includes(value.shape as SpaceShape)
    && typeof value.size === 'number'
    && Number.isFinite(value.size)
    && value.size >= 0.2
    && value.size <= 5
    && typeof value.wireframe === 'boolean';
}

export function validSpaceCamera(value: unknown): value is SpaceCamera {
  if (!isRecord(value) || !isVector3(value.position, 100) || !isVector3(value.target, 100)) return false;
  const distance = Math.hypot(
    value.position[0] - value.target[0],
    value.position[1] - value.target[1],
    value.position[2] - value.target[2],
  );
  return distance >= 2 && distance <= 60;
}

export function parseSpaceViewState(value: unknown): SpaceViewState | null {
  if (!isRecord(value) || value.version !== 1 || !validSpace(value.model) || !validSpaceCamera(value.camera)) return null;
  return {
    version: 1,
    model: { point: [...value.model.point], shape: value.model.shape, size: value.model.size, wireframe: value.model.wireframe },
    camera: { position: [...value.camera.position], target: [...value.camera.target] },
  };
}

export function isValidSpaceExperimentId(value: unknown): value is SpaceExperimentId {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function parseSpaceExperiment(value: unknown): SpaceExperiment | null {
  if (!isRecord(value)
    || value.format !== 'mathviz.space-experiment'
    || value.version !== 1
    || !isValidSpaceExperimentId(value.id)
    || typeof value.name !== 'string'
    || value.name.trim().length === 0
    || value.name.length > SPACE_EXPERIMENT_LIMITS.nameLength
    || typeof value.description !== 'string'
    || value.description.length > SPACE_EXPERIMENT_LIMITS.descriptionLength
    || typeof value.createdAt !== 'string'
    || !Number.isFinite(Date.parse(value.createdAt))) return null;
  const state = parseSpaceViewState(value.state);
  if (!state) return null;
  const experiment: SpaceExperiment = {
    format: 'mathviz.space-experiment',
    version: 1,
    id: value.id,
    name: value.name.trim(),
    description: value.description,
    createdAt: value.createdAt,
    state,
  };
  if (new TextEncoder().encode(JSON.stringify(experiment)).byteLength > SPACE_EXPERIMENT_LIMITS.snapshotBytes) return null;
  return experiment;
}

export function surfaceHeight(shape: 'plane' | 'paraboloid' | 'saddle', x: number, y: number, size: number): number {
  return shape === 'plane' ? size : shape === 'paraboloid' ? (x * x + y * y) / size : (x * x - y * y) / size;
}
