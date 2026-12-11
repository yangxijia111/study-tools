import type { ReactNode } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LEARNING_LESSONS } from '@/content/calculus-curriculum';
import { useLab, useLabStore } from '@/stores/LabProvider';
import MathLabClient from './MathLabClient';

// 保持 provider、课程、课程启动与实验面板为真实实现。
// 仅替换依赖浏览器渲染器与 MathLive 的输入外壳。
vi.mock('@/components/math-input/registry', () => ({ MathFieldRegistry: ({ children }: { children: ReactNode }) => children }));
vi.mock('@/components/graph/Graph2D', () => ({ Graph2D: () => <div aria-label="测试二维画布" /> }));
vi.mock('@/components/math-keyboard/MathKeyboard', () => ({ MathKeyboard: () => null }));
vi.mock('@/components/math-input/ExpressionPanel', () => ({ ExpressionPanel: MockExpressionPanel }));

function MockExpressionPanel(): React.JSX.Element {
  const store = useLabStore();
  const expressions = useLab(state => state.expressions);
  const activeId = useLab(state => state.activeId);
  return <section aria-label="测试表达式输入">
    <button onClick={() => store.getState().add()}>添加测试公式</button>
    {expressions.map((expression, index) => <div key={expression.id}>
      <input aria-label={`测试公式 ${index + 1}`} value={expression.rawLatex} onChange={event => store.getState().draft(expression.id, event.target.value)} />
      <button aria-pressed={activeId === expression.id} onClick={() => store.getState().activate(expression.id)}>选择公式 {index + 1}</button>
    </div>)}
  </section>;
}

const LIMIT_TITLE = '接近 0，为什么会接近 1？';
const LIMIT_LATEX = String.raw`\frac{\sin(x)}{x}`;

beforeEach(() => {
  window.localStorage.clear();
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback): number => {
    queueMicrotask(() => callback(0));
    return 1;
  });
  HTMLDialogElement.prototype.showModal = function (): void { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function (): void { this.removeAttribute('open'); };
});

async function openWorkspace(): Promise<ReturnType<typeof render>> {
  const view = render(<MathLabClient />);
  await act(async () => { await Promise.resolve(); });
  return view;
}

async function startLimitLesson(): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(LIMIT_TITLE.replace(/[？]/g, '.')) }));
  await act(async () => { await Promise.resolve(); });
}

it('默认按章节学习，选择极限后配置实验、显示引导并收起目录', async () => {
  await openWorkspace();
  expect(screen.getByRole('button', { name: '按章节学习' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '自由探索' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('heading', { name: '你正在学哪一章？' })).toBeVisible();
  expect(screen.getByText(/还不知道从哪开始/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /今天，想探索什么/ })).not.toBeInTheDocument();

  await startLimitLesson();
  const guide = screen.getByRole('region', { name: LIMIT_TITLE });
  expect(guide).toBeVisible();
  expect(within(guide).getByText(/缩小接近距离 h/)).toBeVisible();
  expect(screen.getByLabelText('测试公式 1')).toHaveValue(LIMIT_LATEX);
  expect(screen.getByRole('button', { name: '极限' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '更换知识点' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByRole('heading', { name: '你正在学哪一章？', hidden: true })).not.toBeVisible();
  fireEvent.click(within(guide).getByRole('button', { name: /找到本课控制区/ }));
  expect(document.getElementById('panel-limit')).toHaveFocus();
});

it('切换实验模式后提示脱离本课，返回时复用公式并恢复极限实验', async () => {
  await openWorkspace();
  await startLimitLesson();
  fireEvent.click(screen.getByRole('button', { name: '导数' }));
  expect(screen.queryByRole('region', { name: LIMIT_TITLE })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '回到本课演示' })).toBeVisible();
  expect(screen.getByRole('button', { name: '导数' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('region', { name: '极限实验' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: '回到本课演示' }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('region', { name: LIMIT_TITLE })).toBeVisible();
  expect(screen.getByRole('button', { name: '极限' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('region', { name: '导数实验' })).not.toBeInTheDocument();
  expect(screen.getAllByLabelText(/^测试公式 /)).toHaveLength(1);
  expect(screen.getByLabelText('测试公式 1')).toHaveValue(LIMIT_LATEX);
});

it('切换当前表达式后脱离引导，回到本课保留另一条草稿', async () => {
  await openWorkspace();
  await startLimitLesson();
  fireEvent.click(screen.getByRole('button', { name: '添加测试公式' }));
  fireEvent.change(screen.getByLabelText('测试公式 2'), { target: { value: 'x+' } });
  expect(screen.queryByRole('region', { name: LIMIT_TITLE })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '回到本课演示' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '回到本课演示' }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('region', { name: LIMIT_TITLE })).toBeVisible();
  expect(screen.getByRole('button', { name: '选择公式 1' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByLabelText('测试公式 2')).toHaveValue('x+');
  expect(screen.getAllByLabelText(/^测试公式 /)).toHaveLength(2);
});

it('修改本课公式的原始草稿立即隐藏引导，重新打开时新增演示而不覆盖草稿', async () => {
  await openWorkspace();
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('测试公式 1'), { target: { value: 'x+' } });
  expect(screen.queryByRole('region', { name: LIMIT_TITLE })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: '回到本课演示' })).toBeVisible();

  fireEvent.click(screen.getByRole('button', { name: '回到本课演示' }));
  await act(async () => { await Promise.resolve(); });
  expect(screen.getByRole('region', { name: LIMIT_TITLE })).toBeVisible();
  expect(screen.getByLabelText('测试公式 1')).toHaveValue('x+');
  expect(screen.getByLabelText('测试公式 2')).toHaveValue(LIMIT_LATEX);
  expect(screen.getByRole('button', { name: '选择公式 2' })).toHaveAttribute('aria-pressed', 'true');
});

it('自由探索与章节学习可来回切换，目录可展开收起并保留当前公式', async () => {
  await openWorkspace();
  fireEvent.click(screen.getByRole('button', { name: '自由探索' }));
  expect(screen.getByRole('button', { name: '自由探索' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('heading', { name: '你正在学哪一章？' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /今天，想探索什么/ })).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /看见函数的形状/ }));
  expect(screen.getByLabelText('测试公式 1')).toHaveValue('x^2');

  fireEvent.click(screen.getByRole('button', { name: '按章节学习' }));
  expect(screen.getByRole('heading', { name: '你正在学哪一章？' })).toBeVisible();
  expect(screen.getByLabelText('测试公式 1')).toHaveValue('x^2');
  await startLimitLesson();
  fireEvent.click(screen.getByRole('button', { name: '更换知识点' }));
  expect(screen.getByRole('heading', { name: '你正在学哪一章？' })).toBeVisible();
  expect(screen.getByRole('button', { name: '收起课程目录' })).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(screen.getByRole('button', { name: '收起课程目录' }));
  expect(screen.getByRole('button', { name: '更换知识点' })).toHaveAttribute('aria-expanded', 'false');

  fireEvent.click(screen.getByRole('button', { name: '自由探索' }));
  expect(screen.queryByRole('region', { name: LIMIT_TITLE })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: '按章节学习' }));
  expect(screen.getByRole('region', { name: LIMIT_TITLE })).toBeVisible();
  expect(screen.getByRole('button', { name: '更换知识点' })).toHaveAttribute('aria-expanded', 'false');
  expect(screen.getByLabelText('测试公式 1')).toHaveValue('x^2');
  expect(screen.getByLabelText('测试公式 2')).toHaveValue(LIMIT_LATEX);
});

afterEach(() => { vi.restoreAllMocks(); });

it('非空提交后才展示参考与自评，修改后必须重新提交且清除旧自评', async () => {
  await openWorkspace();
  await startLimitLesson();
  const lesson = LEARNING_LESSONS.find(item => item.id === 'limit-sinc')!;
  expect(screen.queryByText(lesson.answer)).not.toBeInTheDocument();
  const answer = screen.getByRole('textbox', { name: '本课回答' });
  const submit = screen.getByRole('button', { name: '提交回答' });
  expect(submit).toBeDisabled();
  fireEvent.change(answer, { target: { value: '   \n  ' } });
  expect(submit).toBeDisabled();
  expect(screen.queryByTestId('lesson-reference')).not.toBeInTheDocument();
  fireEvent.change(answer, { target: { value: '从两边接近时函数值趋于1。' } });
  fireEvent.click(submit);
  expect(screen.getByTestId('lesson-reference')).toHaveTextContent(lesson.answer);
  expect(screen.getByText(/自评不代表自动判题/)).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: /^已理解$/ }));
  expect(screen.getByTestId('rating-understood')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(answer, { target: { value: '我想修改刚才的解释。' } });
  expect(screen.queryByTestId('lesson-reference')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^已理解$/ })).not.toBeInTheDocument();
  const changed = JSON.parse(localStorage.getItem('mathviz.learning.v1')!);
  expect(changed.lessons['limit-sinc'].rating).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: '提交回答' }));
  expect(screen.getByTestId('rating-understood')).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByTestId('lesson-reference')).toBeVisible();
});

it('跨课答案和自评隔离，重新挂载后恢复最后课程且不重设实验', async () => {
  const view = await openWorkspace();
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '极限课回答' } });
  fireEvent.click(screen.getByRole('button', { name: '提交回答' }));
  fireEvent.click(screen.getByTestId('rating-uncertain'));
  fireEvent.click(screen.getByRole('button', { name: '更换知识点' }));
  const second = LEARNING_LESSONS.find(item => item.id === 'function-parameters')!;
  fireEvent.click(screen.getByRole('button', { name: new RegExp(second.title) }));
  expect(screen.getByLabelText('本课回答')).toHaveValue('');
  expect(screen.queryByTestId('lesson-reference')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '参数课草稿' } });
  fireEvent.click(screen.getByRole('button', { name: '更换知识点' }));
  await startLimitLesson();
  expect(screen.getByLabelText('本课回答')).toHaveValue('极限课回答');
  expect(screen.getByTestId('rating-uncertain')).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(screen.getByLabelText('测试公式 1'), { target: { value: 'x+' } });
  view.unmount();
  await openWorkspace();
  expect(screen.getByTestId('lesson-guide')).toHaveAttribute('data-lesson-id', 'limit-sinc');
  expect(screen.getByLabelText('本课回答')).toHaveValue('极限课回答');
  expect(screen.getByTestId('rating-uncertain')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('已恢复学习记录，实验设置保持当前状态。')).toBeVisible();
  expect(screen.getByLabelText('测试公式 1')).toHaveValue('x+');
  expect(screen.getByLabelText('测试公式 2')).toHaveValue(second.latex);
  expect(screen.getByRole('button', { name: '函数绘图' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '重新载入本课实验' })).toBeVisible();
});

it('未提交草稿重开后保留，但仍不能查看参考或自评', async () => {
  const view = await openWorkspace();
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '尚未提交的回答' } });
  view.unmount();
  await openWorkspace();
  expect(screen.getByLabelText('本课回答')).toHaveValue('尚未提交的回答');
  expect(screen.queryByTestId('lesson-reference')).not.toBeInTheDocument();
  expect(screen.queryByTestId('rating-understood')).not.toBeInTheDocument();
});

it.each(['{broken', '{"version":2,"lastLessonId":"limit-sinc","lessons":{"future":"保留"}}'])('读取失败后选课、切课、作答和失败重试均保留原值：%s', async raw => {
  localStorage.setItem('mathviz.learning.v1', raw);
  await openWorkspace();
  expect(screen.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
  expect(localStorage.getItem('mathviz.learning.v1')).toBe(raw);
  await startLimitLesson();
  expect(localStorage.getItem('mathviz.learning.v1')).toBe(raw);
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '仅暂存的回答' } });
  fireEvent.click(screen.getByRole('button', { name: '提交回答' }));
  fireEvent.click(screen.getByTestId('rating-again'));
  fireEvent.click(screen.getByRole('button', { name: '更换知识点' }));
  fireEvent.click(screen.getByRole('button', { name: /拖动参数，读懂函数图像/ }));
  expect(localStorage.getItem('mathviz.learning.v1')).toBe(raw);
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('仅暂存');
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('原记录保留');
  expect(screen.getByTestId('learning-save-status')).not.toHaveTextContent('已保存');
  fireEvent.click(screen.getByRole('button', { name: '重试保存学习记录' }));
  expect(localStorage.getItem('mathviz.learning.v1')).toBe(raw);
  expect(screen.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
});

it('重新读取成功后合并本次回答与既有记录，再保存且不丢失其他课', async () => {
  localStorage.setItem('mathviz.learning.v1', '{broken');
  await openWorkspace();
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '本次暂存' } });
  localStorage.setItem('mathviz.learning.v1', JSON.stringify({ version: 1, lastLessonId: 'function-parameters', lessons: {
    'function-parameters': { draft: '修复后的原记录', submittedAnswer: '修复后的原记录', rating: 'understood' },
  } }));
  fireEvent.click(screen.getByRole('button', { name: '重试保存学习记录' }));
  const saved = JSON.parse(localStorage.getItem('mathviz.learning.v1')!);
  expect(saved.lessons['limit-sinc'].draft).toBe('本次暂存');
  expect(saved.lessons['function-parameters'].draft).toBe('修复后的原记录');
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('已保存到本机');
});

it('写入失败不宣称已保存且可重试', async () => {
  await openWorkspace();
  await startLimitLesson();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('存储空间不足'); });
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '内存中暂存的回答' } });
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('保存失败');
  expect(screen.getByTestId('learning-save-status')).not.toHaveTextContent('已保存');
  expect(screen.getByLabelText('本课回答')).toHaveValue('内存中暂存的回答');
  vi.restoreAllMocks();
  fireEvent.click(screen.getByRole('button', { name: '重试保存学习记录' }));
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('已保存到本机');
  expect(JSON.parse(localStorage.getItem('mathviz.learning.v1')!).lessons['limit-sinc'].draft).toBe('内存中暂存的回答');
});

it('存储完全不可用也能在本次页面作答，并明确未保存', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('禁止存储'); });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('禁止存储'); });
  await openWorkspace();
  expect(screen.getByTestId('learning-save-status')).toHaveAttribute('role', 'alert');
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('本课回答'), { target: { value: '仅本次页面回答' } });
  fireEvent.click(screen.getByRole('button', { name: '提交回答' }));
  expect(screen.getByTestId('lesson-reference')).toBeVisible();
  expect(screen.getByTestId('learning-save-status')).toHaveTextContent('保存失败');
});

it('上方标签统一切换实验，侧栏只显示当前参数并保留控制值与定位', async () => {
  const { container } = await openWorkspace();
  expect(container.querySelector('.experiment-controls')).not.toBeInTheDocument();
  expect(screen.queryByText('实验参数', { exact: true })).not.toBeInTheDocument();
  await startLimitLesson();
  fireEvent.change(screen.getByLabelText('极限接近程度'), { target: { value: '4' } });
  for (const [label, id] of [['导数', 'derivative'], ['积分', 'integral'], ['Taylor', 'taylor'], ['Newton', 'newton'], ['平面几何', 'geometry'], ['极限', 'limit']]) {
    fireEvent.click(screen.getByRole('button', { name: label }));
    await act(async () => { await Promise.resolve(); });
    expect(container.querySelectorAll('.experiment-control')).toHaveLength(1);
    expect(container.querySelector('.experiment-control')).toHaveAttribute('id', `panel-${id}`);
    expect(document.getElementById(`panel-${id}`)).toHaveFocus();
    expect(screen.getByRole('button', { name: label })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('checkbox', { name: /开启.*实验|开启平面几何/ })).not.toBeInTheDocument();
  }
  expect(screen.getByLabelText('极限接近程度')).toHaveValue('4');
  expect(screen.getByLabelText('测试公式 1')).toHaveValue(LIMIT_LATEX);
  fireEvent.click(screen.getByRole('button', { name: '函数绘图' }));
  await act(async () => { await Promise.resolve(); });
  expect(container.querySelector('.experiment-controls')).not.toBeInTheDocument();
  expect(screen.queryByText('实验参数', { exact: true })).not.toBeInTheDocument();
  expect(document.getElementById('panel-graph')).toHaveFocus();
  expect(screen.getByRole('button', { name: '回到本课演示' })).toBeVisible();
});
