import {
  parseSpaceExperiment,
  parseSpaceViewState,
  SPACE_EXPERIMENT_LIMITS,
  type SpaceExperiment,
  type SpaceExperimentId,
  type SpaceViewState,
} from '@/domain/space';

export const SPACE_STATE_STORAGE_KEY = 'mathviz.space.state.v1';
export const SPACE_EXPERIMENTS_STORAGE_KEY = 'mathviz.space.experiments.v1';

export interface SpaceExperimentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type SpaceStorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

interface SpaceExperimentCollectionV1 {
  version: 1;
  experiments: SpaceExperiment[];
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

function parseCollection(value: unknown): SpaceExperimentCollectionV1 | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (candidate.version !== 1 || !Array.isArray(candidate.experiments)
    || candidate.experiments.length > SPACE_EXPERIMENT_LIMITS.collectionCount) return null;
  const experiments: SpaceExperiment[] = [];
  const ids = new Set<string>();
  for (const item of candidate.experiments) {
    const parsed = parseSpaceExperiment(item);
    if (!parsed || ids.has(parsed.id)) return null;
    ids.add(parsed.id);
    experiments.push(parsed);
  }
  const collection = { version: 1 as const, experiments };
  return utf8Bytes(JSON.stringify(collection)) <= SPACE_EXPERIMENT_LIMITS.collectionBytes ? collection : null;
}

export function readSpaceExperiments(storage: Pick<SpaceExperimentStorage, 'getItem'>): SpaceStorageResult<SpaceExperiment[]> {
  try {
    const text = storage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY);
    if (text === null) return { ok: true, value: [] };
    if (utf8Bytes(text) > SPACE_EXPERIMENT_LIMITS.collectionBytes) {
      return { ok: false, message: '三维实验列表超出读取限制，未加载任何记录。' };
    }
    const collection = parseCollection(JSON.parse(text) as unknown);
    if (!collection) return { ok: false, message: '三维实验列表版本或内容无效，未加载任何记录。' };
    return { ok: true, value: collection.experiments };
  } catch {
    return { ok: false, message: '无法读取本机三维实验列表。' };
  }
}

export function saveSpaceViewState(
  storage: Pick<SpaceExperimentStorage, 'setItem'>,
  state: SpaceViewState,
): SpaceStorageResult<SpaceViewState> {
  const parsed = parseSpaceViewState(state);
  if (!parsed) return { ok: false, message: '三维工作区状态无效，未保存。' };
  const text = JSON.stringify(parsed);
  if (utf8Bytes(text) > SPACE_EXPERIMENT_LIMITS.autoSaveBytes) {
    return { ok: false, message: '三维工作区状态超出本地保存限制，未覆盖上次记录。' };
  }
  try {
    storage.setItem(SPACE_STATE_STORAGE_KEY, text);
    return { ok: true, value: parsed };
  } catch {
    return { ok: false, message: '无法保存三维工作区到本机，已保留上次记录。' };
  }
}

export function readSpaceViewState(storage: Pick<SpaceExperimentStorage, 'getItem'>): SpaceStorageResult<SpaceViewState | null> {
  try {
    const text = storage.getItem(SPACE_STATE_STORAGE_KEY);
    if (text === null) return { ok: true, value: null };
    if (utf8Bytes(text) > SPACE_EXPERIMENT_LIMITS.autoSaveBytes) {
      return { ok: false, message: '三维工作区记录超出读取限制，已使用默认设置。' };
    }
    const state = parseSpaceViewState(JSON.parse(text) as unknown);
    return state
      ? { ok: true, value: state }
      : { ok: false, message: '三维工作区记录版本或内容无效，已使用默认设置。' };
  } catch {
    return { ok: false, message: '无法读取三维工作区记录，当前仍可使用。' };
  }
}

export function saveSpaceExperiment(
  storage: SpaceExperimentStorage,
  input: unknown,
): SpaceStorageResult<SpaceExperiment[]> {
  const experiment = parseSpaceExperiment(input);
  if (!experiment) return { ok: false, message: '实验快照无效或超出大小限制，未保存。' };
  const existing = readSpaceExperiments(storage);
  if (!existing.ok) return existing;
  if (existing.value.some(item => item.id === experiment.id)) {
    return { ok: false, message: '该实验 ID 已存在，未覆盖原快照。' };
  }
  if (existing.value.length >= SPACE_EXPERIMENT_LIMITS.collectionCount) {
    return { ok: false, message: '本机实验数量已达上限，请先删除旧快照。' };
  }
  const experiments = [experiment, ...existing.value];
  const text = JSON.stringify({ version: 1, experiments });
  if (utf8Bytes(text) > SPACE_EXPERIMENT_LIMITS.collectionBytes) {
    return { ok: false, message: '实验列表超出本地保存限制，未覆盖原记录。' };
  }
  try {
    storage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, text);
    return { ok: true, value: experiments };
  } catch {
    return { ok: false, message: '无法保存实验快照到本机，已保留原记录。' };
  }
}

export function deleteSpaceExperiment(
  storage: SpaceExperimentStorage,
  id: SpaceExperimentId,
): SpaceStorageResult<SpaceExperiment[]> {
  const existing = readSpaceExperiments(storage);
  if (!existing.ok) return existing;
  const experiments = existing.value.filter(item => item.id !== id);
  if (experiments.length === existing.value.length) {
    return { ok: false, message: '未找到该实验快照，列表未更改。' };
  }
  try {
    storage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, JSON.stringify({ version: 1, experiments }));
    return { ok: true, value: experiments };
  } catch {
    return { ok: false, message: '无法删除本机实验快照，已保留原记录。' };
  }
}

export function exportSpaceExperiment(experiment: SpaceExperiment): SpaceStorageResult<string> {
  const parsed = parseSpaceExperiment(experiment);
  if (!parsed) return { ok: false, message: '实验快照无效，无法导出。' };
  return { ok: true, value: JSON.stringify(parsed, null, 2) };
}

export function importSpaceExperiment(text: string): SpaceStorageResult<SpaceExperiment> {
  if (utf8Bytes(text) > SPACE_EXPERIMENT_LIMITS.snapshotBytes) {
    return { ok: false, message: '导入文件超出大小限制，未写入本机。' };
  }
  try {
    const experiment = parseSpaceExperiment(JSON.parse(text) as unknown);
    return experiment
      ? { ok: true, value: experiment }
      : { ok: false, message: '导入文件版本、内容或字段范围无效，未写入本机。' };
  } catch {
    return { ok: false, message: '导入文件不是有效的 JSON，未写入本机。' };
  }
}
