/**
 * AlgorithmPage 冒烟测试：默认输入加载步骤，播放按钮可用（TEST_PLAN T5）。
 */
import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import { registerAll } from '../../core/registry';
import { allEntries } from '../../core/algorithms';
import { initLearningStore } from '../../core/storage/store';
import { collectSteps } from '../../core/step/step';
import { generatePredictQuestion } from '../../core/predict/engine';
import AlgorithmPage from './AlgorithmPage';

beforeAll(() => {
  registerAll(allEntries);
});

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:category/:algoId" element={<AlgorithmPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('AlgorithmPage', () => {
  it('切换专注实验保留课堂步骤，并只用当前步骤的现有预测题', () => {
    initLearningStore(null);
    renderAt('/sorting/bubble-sort');
    const entry = allEntries.find((candidate) => candidate.meta.id === 'bubble-sort');
    if (!entry) throw new Error('缺少冒泡排序测试条目');
    const steps = collectSteps(entry.run(entry.defaultInput));
    const predictIndex = steps.findIndex((_, index) => generatePredictQuestion(steps, index) !== null);
    expect(predictIndex).toBeGreaterThanOrEqual(0);
    for (let index = 0; index < predictIndex; index += 1) {
      fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    }
    const beforeStep = screen.getByText((_, el) => el?.classList.contains('player-step') === true).textContent;

    fireEvent.click(screen.getByRole('button', { name: '开启专注实验' }));
    expect(screen.getByText((_, el) => el?.classList.contains('player-step') === true).textContent).toBe(beforeStep);
    expect(screen.getByRole('region', { name: '算法可视化' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: '当前步骤与预测题' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '教学资料、随堂测验与笔记' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByText('核心思想', { selector: 'dt' })).not.toBeVisible();

    const expected = generatePredictQuestion(steps, predictIndex);
    expect(expected).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '开启预测模式' }));
    fireEvent.click(screen.getByRole('button', { name: '预测下一步' }));
    expect(screen.getByRole('region', { name: '预测下一步' })).toBeInTheDocument();
    expect(screen.getByText(expected!.prompt)).toBeInTheDocument();
    const predictionOptions = within(screen.getByRole('region', { name: '预测下一步' })).getAllByRole('radio');
    fireEvent.click(predictionOptions[0]!);
    expect(predictionOptions[0]).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: '返回原布局' }));
    expect(screen.getByText((_, el) => el?.classList.contains('player-step') === true).textContent).toBe(beforeStep);
    expect(screen.getByText('核心思想', { selector: 'dt' })).toBeVisible();
    expect(within(screen.getByRole('region', { name: '预测下一步' })).getAllByRole('radio')[0]).toBe(predictionOptions[0]);
    expect(predictionOptions[0]).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: '提交答案' }));
    expect(screen.getByRole('button', { name: '继续动画' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开启专注实验' }));
    expect(screen.getByRole('button', { name: '继续动画' })).toBeInTheDocument();
  });

  it('切换专注实验保留未提交输入、随堂测验选择和笔记草稿', () => {
    initLearningStore(null);
    renderAt('/sorting/bubble-sort');
    const input = screen.getByLabelText('自定义数组');
    fireEvent.change(input, { target: { value: '9, 3, 1' } });
    const quizOption = within(screen.getByRole('region', { name: '随堂小测' })).getAllByRole('radio')[0]!;
    fireEvent.click(quizOption);
    const note = screen.getByLabelText('学习笔记内容');
    fireEvent.change(note, { target: { value: '先比较相邻元素' } });

    fireEvent.click(screen.getByRole('button', { name: '开启专注实验' }));
    fireEvent.click(screen.getByRole('button', { name: '返回原布局' }));
    expect(screen.getByLabelText('自定义数组')).toBe(input);
    expect(input).toHaveValue('9, 3, 1');
    expect(quizOption).toBeInTheDocument();
    expect(quizOption).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByLabelText('学习笔记内容')).toBe(note);
    expect(note).toHaveValue('先比较相邻元素');
  });

  it.each(['/sorting/bubble-sort', '/graph/bfs', '/dp/knapsack'])(
    '专注实验复用当前图形与播放条，支持按需展开输入和教学资料：%s',
    (path) => {
      initLearningStore(null);
      renderAt(path);
      const visual = screen.getByRole('region', { name: '算法可视化' });
      const player = screen.getByRole('toolbar', { name: '播放控制器' });
      fireEvent.click(screen.getByRole('button', { name: '开启专注实验' }));
      expect(screen.getByRole('region', { name: '算法可视化' })).toBe(visual);
      expect(screen.getByRole('toolbar', { name: '播放控制器' })).toBe(player);
      expect(screen.getByRole('region', { name: '当前步骤' })).toBeVisible();
      expect(screen.getByRole('heading', { name: '预测下一步' })).toBeVisible();
      expect(screen.queryByRole('region', { name: '输入' })).not.toBeInTheDocument();
      const inputToggle = screen.getByRole('button', { name: '输入与分享' });
      expect(inputToggle).toHaveAttribute('aria-expanded', 'false');
      fireEvent.click(inputToggle);
      expect(screen.getByRole('region', { name: '输入' })).toBeVisible();
      expect(inputToggle).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(inputToggle);
      expect(screen.queryByRole('region', { name: '输入' })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '教学资料、随堂测验与笔记' }));
      expect(screen.getByRole('complementary', { name: '教学说明' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: '收起教学资料、随堂测验与笔记' }));
      expect(screen.queryByRole('complementary', { name: '教学说明' })).not.toBeInTheDocument();
    },
  );

  it('专注实验当前步骤没有可生成的预测题时保持原步进且禁用出题', () => {
    initLearningStore(null);
    renderAt('/sorting/bubble-sort');
    fireEvent.click(screen.getByRole('button', { name: '开启专注实验' }));
    fireEvent.click(screen.getByRole('button', { name: '开启预测模式' }));
    const predict = screen.getByRole('button', { name: '预测下一步' });
    expect(predict).toBeDisabled();
    expect(screen.getByText('当前步骤不适合出题，请用播放条逐步查看后再试。')).toBeInTheDocument();
    expect(screen.getByText((_, el) => el?.classList.contains('player-step') === true)).toHaveTextContent('1 /');
  });

  it('冒泡排序页：标题、教学面板、播放器与步数显示', () => {
    initLearningStore(null);
    renderAt('/sorting/bubble-sort');
    // 标题同时出现在中间卡片与右侧教学面板
    expect(screen.getAllByText('冒泡排序').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('核心思想', { selector: 'dt' })).toBeInTheDocument();
    expect(screen.getByText('时间复杂度', { selector: 'dt' })).toBeInTheDocument();
    // 默认输入 10 个元素：初始态即有步骤
    expect(screen.getByText((_, el) => el?.classList.contains('player-step') === true)).toHaveTextContent('1 /');
  });

  it('点击下一步推进步骤并更新解释', () => {
    renderAt('/sorting/selection-sort');
    const before = screen.getByText((_, el) => el?.classList.contains('player-step') === true).textContent;
    fireEvent.click(screen.getByRole('button', { name: '下一步' }));
    const after = screen.getByText((_, el) => el?.classList.contains('player-step') === true).textContent;
    expect(after).not.toBe(before);
  });

  it('无效算法 id 显示未找到', () => {
    renderAt('/sorting/no-such-algo');
    expect(screen.getByText('未找到该算法')).toBeInTheDocument();
  });

  it('自定义非法数组显示错误且不崩溃', () => {
    renderAt('/sorting/bubble-sort');
    const input = screen.getByLabelText('自定义数组');
    fireEvent.change(input, { target: { value: '1, 2, abc' } });
    fireEvent.click(screen.getByRole('button', { name: '应用' }));
    expect(screen.getByText(/不是整数/)).toBeInTheDocument();
  });

  it('应用合法数组后步骤重新生成', () => {
    renderAt('/sorting/bubble-sort');
    fireEvent.change(screen.getByLabelText('自定义数组'), { target: { value: '2, 1' } });
    fireEvent.click(screen.getByRole('button', { name: '应用' }));
    expect(screen.getByText((_, el) => el?.classList.contains('player-step') === true)).toHaveTextContent('1 /');
  });
});

describe('背包编辑器数字输入（回归：曾清空/输错立即回显 0/NaN 导致输入卡死）', () => {
  it('清空重量输入框保持空态，不强制回显 0；非法值在点运行时报错', () => {
    renderAt('/dp/knapsack');
    const weightInput = screen.getByLabelText('物品 1 重量');
    expect((weightInput as HTMLInputElement).value).toBe('1');
    fireEvent.change(weightInput, { target: { value: '' } });
    expect((weightInput as HTMLInputElement).value).toBe(''); // 空态保持
    fireEvent.change(weightInput, { target: { value: 'abc' } });
    expect((weightInput as HTMLInputElement).value).toBe('abc'); // 原样保留，不回显 NaN
    fireEvent.click(screen.getByRole('button', { name: '运行' }));
    expect(screen.getByRole('alert').textContent).toContain('重量必须是 1–99 的整数');
  });
});
