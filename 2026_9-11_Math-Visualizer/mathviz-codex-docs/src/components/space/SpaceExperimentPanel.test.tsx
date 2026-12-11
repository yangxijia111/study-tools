import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SPACE, DEFAULT_SPACE_CAMERA, type SpaceExperiment } from '@/domain/space';
import { SpaceExperimentPanel } from './SpaceExperimentPanel';
import { SPACE_EXPERIMENTS_STORAGE_KEY } from '@/stores/space-experiments';

function savedExperiment(): SpaceExperiment {
  return {
    format: 'mathviz.space-experiment',
    version: 1,
    id: 'panel-test-1',
    name: '曲面复习',
    description: '观察曲率变化',
    createdAt: '2026-11-20T09:30:00.000Z',
    state: { version: 1, model: DEFAULT_SPACE, camera: DEFAULT_SPACE_CAMERA },
  };
}

beforeEach(() => {
  window.localStorage.clear();
  delete window.studyExperiments;
});

describe('三维实验快照面板', () => {
  it('保存当前实验后可列出、恢复、导出并删除，不要求桌面桥可用', async () => {
    const onRestore = vi.fn();
    render(<SpaceExperimentPanel model={{ ...DEFAULT_SPACE, shape: 'saddle' }} getCamera={() => DEFAULT_SPACE_CAMERA} onRestore={onRestore} />);
    fireEvent.change(screen.getByLabelText('实验名称'), { target: { value: '鞍面观察' } });
    fireEvent.change(screen.getByLabelText('个人说明'), { target: { value: '比较两个方向' } });
    fireEvent.click(screen.getByRole('button', { name: '保存当前三维实验' }));

    const list = screen.getByRole('list', { name: '已保存实验快照' });
    const row = await within(list).findByRole('heading', { name: '鞍面观察' });
    expect(row).toBeVisible();
    const persisted = JSON.parse(window.localStorage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY) ?? '{}') as { experiments: SpaceExperiment[] };
    expect(persisted.experiments[0].state.model.shape).toBe('saddle');
    expect(persisted.experiments[0].description).toBe('比较两个方向');

    fireEvent.click(within(list).getByRole('button', { name: '恢复' }));
    expect(onRestore).toHaveBeenCalledWith(persisted.experiments[0].state);

    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:space-test');
    const revokeObjectUrl = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    fireEvent.click(within(list).getByRole('button', { name: '导出 鞍面观察' }));
    expect(createObjectUrl).toHaveBeenCalledOnce();
    expect(click).toHaveBeenCalledOnce();
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:space-test');

    fireEvent.click(within(list).getByRole('button', { name: '删除 鞍面观察' }));
    await waitFor(() => expect(within(list).queryByRole('heading', { name: '鞍面观察' })).not.toBeInTheDocument());
    createObjectUrl.mockRestore();
    revokeObjectUrl.mockRestore();
    click.mockRestore();
  });

  it('取消导入不写入本机；同 ID 冲突保留原快照', async () => {
    const seed = savedExperiment();
    window.localStorage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, JSON.stringify({ version: 1, experiments: [seed] }));
    render(<SpaceExperimentPanel model={DEFAULT_SPACE} getCamera={() => DEFAULT_SPACE_CAMERA} onRestore={vi.fn()} />);
    const file = new File([JSON.stringify({ ...seed, id: 'other-id', name: '导入候选' })], 'candidate.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('导入实验文件'), { target: { files: [file] } });
    fireEvent.click(await screen.findByRole('button', { name: '取消导入' }));
    expect(window.localStorage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY)).toContain('panel-test-1');
    expect(window.localStorage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY)).not.toContain('other-id');
    expect(screen.getByRole('status')).toHaveTextContent('已取消导入');

    const duplicate = new File([JSON.stringify({ ...seed, name: '重复名称但同 ID' })], 'duplicate.json', { type: 'application/json' });
    fireEvent.change(screen.getByLabelText('导入实验文件'), { target: { files: [duplicate] } });
    fireEvent.click(await screen.findByRole('button', { name: '确认导入' }));
    expect(screen.getByRole('status')).toHaveTextContent('ID 已存在');
    const persisted = JSON.parse(window.localStorage.getItem(SPACE_EXPERIMENTS_STORAGE_KEY) ?? '{}') as { experiments: SpaceExperiment[] };
    expect(persisted.experiments).toHaveLength(1);
    expect(persisted.experiments[0].name).toBe('曲面复习');
  });

  it('桌面联动缺失时解释环境要求', async () => {
    window.localStorage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, JSON.stringify({ version: 1, experiments: [savedExperiment()] }));
    render(<SpaceExperimentPanel model={DEFAULT_SPACE} getCamera={() => DEFAULT_SPACE_CAMERA} onRestore={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: '保存为随心记' }));
    expect(screen.getByRole('status')).toHaveTextContent('此联动需要桌面学习工作台');
  });

  it('存在桌面桥但任务创建返回失败时不误报成功', async () => {
    const createTask = vi.fn().mockResolvedValue({ ok: false, error: '计划接口暂不可用' });
    window.studyExperiments = { saveNote: vi.fn(), createTask };
    window.localStorage.setItem(SPACE_EXPERIMENTS_STORAGE_KEY, JSON.stringify({ version: 1, experiments: [savedExperiment()] }));
    render(<SpaceExperimentPanel model={DEFAULT_SPACE} getCamera={() => DEFAULT_SPACE_CAMERA} onRestore={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: '加入学习计划' }));
    expect(createTask).toHaveBeenCalledWith({ title: '三维实验：曲面复习', route: '/space?snapshot=panel-test-1' });
    expect(await screen.findByRole('status')).toHaveTextContent('计划接口暂不可用');
    expect(screen.getByRole('status')).not.toHaveTextContent('已加入学习计划');
  });
});
