"use client";

import { useEffect, useState } from 'react';
import {
  isValidSpaceExperimentId,
  SPACE_EXPERIMENT_LIMITS,
  type SpaceExperiment,
  type SpaceExperimentId,
  type SpaceModel,
  type SpaceViewState,
} from '@/domain/space';
import {
  deleteSpaceExperiment,
  exportSpaceExperiment,
  importSpaceExperiment,
  readSpaceExperiments,
  saveSpaceExperiment,
} from '@/stores/space-experiments';

interface BridgeResult {
  ok: boolean;
  id?: string;
  error?: string;
}

interface StudyExperimentsBridge {
  saveNote(input: { title: string; body: string; route: string }): Promise<BridgeResult>;
  createTask(input: { title: string; route: string }): Promise<BridgeResult>;
}

declare global {
  interface Window {
    studyExperiments?: StudyExperimentsBridge;
  }
}

interface SpaceExperimentPanelProps {
  model: SpaceModel;
  getCamera: () => SpaceViewState['camera'];
  onRestore: (state: SpaceViewState) => void;
}

function createId(): SpaceExperimentId {
  const uuid = globalThis.crypto?.randomUUID?.();
  const id = uuid ? uuid.replaceAll('-', '') : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return id.slice(0, 80);
}

function describeState(experiment: SpaceExperiment): string {
  const { model, camera } = experiment.state;
  return [
    experiment.description,
    '',
    `曲面：${model.shape}；参数 a=${model.size}；线框：${model.wireframe ? '开' : '关'}`,
    `空间点 P=(${model.point.join(', ')})`,
    `相机位置=(${camera.position.join(', ')})；观察目标=(${camera.target.join(', ')})`,
  ].filter(Boolean).join('\n');
}

export function SpaceExperimentPanel({ model, getCamera, onRestore }: SpaceExperimentPanelProps): React.JSX.Element {
  const [experiments, setExperiments] = useState<SpaceExperiment[]>([]);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [message, setMessage] = useState('');
  const [preview, setPreview] = useState<SpaceExperiment | null>(null);

  useEffect(() => {
    let mounted = true;
    const timer = window.setTimeout(() => {
      try {
        const result = readSpaceExperiments(window.localStorage);
        if (!mounted) return;
        if (result.ok) setExperiments(result.value);
        else setMessage(result.message);
      } catch {
        if (mounted) setMessage('无法访问本机存储；仍可使用文件导入和导出。');
      }
    }, 0);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, []);

  const saveCurrent = (): void => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setMessage('请先填写实验名称。');
      return;
    }
    const state: SpaceViewState = { version: 1, model, camera: getCamera() };
    const candidate: SpaceExperiment = {
      format: 'mathviz.space-experiment',
      version: 1,
      id: createId(),
      name: trimmedName,
      description,
      createdAt: new Date().toISOString(),
      state,
    };
    try {
      const result = saveSpaceExperiment(window.localStorage, candidate);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setExperiments(result.value);
      setName('');
      setDescription('');
      setMessage(`已保存实验「${candidate.name}」。`);
    } catch {
      setMessage('无法保存实验到本机，已保留原记录。');
    }
  };

  const remove = (experiment: SpaceExperiment): void => {
    try {
      const result = deleteSpaceExperiment(window.localStorage, experiment.id);
      if (result.ok) {
        setExperiments(result.value);
        setMessage(`已删除实验「${experiment.name}」。`);
      } else setMessage(result.message);
    } catch {
      setMessage('无法删除本机实验，已保留原记录。');
    }
  };

  const download = (experiment: SpaceExperiment): void => {
    const result = exportSpaceExperiment(experiment);
    if (!result.ok) {
      setMessage(result.message);
      return;
    }
    try {
      const blob = new Blob([result.value], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `mathviz-space-${experiment.id}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setMessage(`已导出实验「${experiment.name}」。`);
    } catch {
      setMessage('当前浏览器无法导出文件；本机快照仍已保留。');
    }
  };

  const selectImport = async (event: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > SPACE_EXPERIMENT_LIMITS.snapshotBytes) {
      setMessage('导入文件超出大小限制，未写入本机。');
      return;
    }
    try {
      const result = importSpaceExperiment(await file.text());
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setPreview(result.value);
      setMessage('请检查导入预览；确认后才会写入本机。');
    } catch {
      setMessage('无法读取导入文件，未写入本机。');
    }
  };

  const confirmImport = (): void => {
    if (!preview) return;
    try {
      const result = saveSpaceExperiment(window.localStorage, preview);
      if (!result.ok) {
        setMessage(result.message);
        return;
      }
      setExperiments(result.value);
      setPreview(null);
      setMessage(`已导入实验「${preview.name}」。`);
    } catch {
      setMessage('无法写入导入的实验，已保留原记录。');
    }
  };

  const linkExperiment = async (experiment: SpaceExperiment, action: 'note' | 'task'): Promise<void> => {
    const bridge = window.studyExperiments;
    if (!bridge) {
      setMessage('此联动需要桌面学习工作台；本地快照和文件导入/导出仍可用。');
      return;
    }
    if (!isValidSpaceExperimentId(experiment.id)) {
      setMessage('实验链接无效，未发起桌面联动。');
      return;
    }
    const route = `/space?snapshot=${experiment.id}`;
    const title = `三维实验：${experiment.name}`.slice(0, 160);
    try {
      const result = action === 'note'
        ? await bridge.saveNote({ title, body: describeState(experiment).slice(0, 30_000), route })
        : await bridge.createTask({ title, route });
      if (result.ok) {
        setMessage(action === 'note' ? '已保存为随心记。' : '已加入学习计划。');
      } else {
        setMessage(result.error || (action === 'note' ? '保存随心记失败。' : '创建学习计划任务失败。'));
      }
    } catch {
      setMessage(action === 'note' ? '保存随心记失败，请稍后重试。' : '创建学习计划任务失败，请稍后重试。');
    }
  };

  return <section className="space-experiments" aria-labelledby="space-experiments-title">
    <h2 id="space-experiments-title">命名实验快照</h2>
    <p>保存三维曲面、空间点、线框和相机视角；说明由你填写。仅保存可序列化数据。</p>
    <label>实验名称
      <input aria-label="实验名称" maxLength={SPACE_EXPERIMENT_LIMITS.nameLength} value={name} onChange={event => setName(event.target.value)} />
    </label>
    <label>个人说明
      <textarea aria-label="个人说明" maxLength={SPACE_EXPERIMENT_LIMITS.descriptionLength} value={description} onChange={event => setDescription(event.target.value)} rows={3} />
    </label>
    <button type="button" onClick={saveCurrent}>保存当前三维实验</button>
    <label>导入实验文件
      <input aria-label="导入实验文件" type="file" accept="application/json,.json" onChange={event => { void selectImport(event); }} />
    </label>
    {preview && <div className="space-import-preview" aria-label="导入预览">
      <h3>导入预览：{preview.name}</h3>
      <p>{preview.description || '没有个人说明。'}</p>
      <p>曲面：{preview.state.model.shape}；参数：{preview.state.model.size}；相机位置：{preview.state.camera.position.join(', ')}；观察目标：{preview.state.camera.target.join(', ')}</p>
      <button type="button" onClick={confirmImport}>确认导入</button>
      <button type="button" onClick={() => { setPreview(null); setMessage('已取消导入，未写入本机。'); }}>取消导入</button>
    </div>}
    <p role="status" aria-live="polite">{message}</p>
    <ul aria-label="已保存实验快照">
      {experiments.map(experiment => <li key={experiment.id}>
        <h3>{experiment.name}</h3>
        <p>{experiment.description || '没有个人说明。'}</p>
        <p>{new Date(experiment.createdAt).toLocaleString()}</p>
        <button type="button" onClick={() => onRestore(experiment.state)}>恢复</button>
        <button type="button" onClick={() => download(experiment)}>导出 {experiment.name}</button>
        <button type="button" onClick={() => remove(experiment)}>删除 {experiment.name}</button>
        <button type="button" onClick={() => { void linkExperiment(experiment, 'note'); }}>保存为随心记</button>
        <button type="button" onClick={() => { void linkExperiment(experiment, 'task'); }}>加入学习计划</button>
      </li>)}
    </ul>
  </section>;
}
