import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { LEARNING_CHAPTERS, LEARNING_LESSONS } from '@/content/calculus-curriculum';
import { LearningCatalog } from './LearningCatalog';
import { LessonGuide } from './LessonGuide';

it('按七章定位知识，未支持章节显示范围，三维入口携带对应曲面', () => {
  render(<LearningCatalog onStart={vi.fn()} full={false}/>);
  expect(screen.getByRole('navigation', { name: '高数章节' }).querySelectorAll('button')).toHaveLength(7);
  fireEvent.click(screen.getByRole('button', { name: /第7章/ }));
  expect(screen.getByText(/暂无常微分方程专门演示/)).toBeVisible();
  expect(screen.queryByText('开始观察')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /第4章/ }));
  expect(screen.getByRole('link', { name: /观察球面与空间向量/ })).toHaveAttribute('href', '/space?shape=sphere');
});

it('搜索跨章节知识并提供空结果反馈，卡片触发真实课程数据', () => {
  const start = vi.fn();
  render(<LearningCatalog onStart={start} full={false}/>);
  const search = screen.getByRole('searchbox', { name: '搜索高数知识点' });
  fireEvent.change(search, { target: { value: '黎曼和' } });
  fireEvent.click(screen.getByRole('button', { name: /把曲线下面分成小矩形/ }));
  expect(start).toHaveBeenCalledWith(LEARNING_LESSONS.find(lesson => lesson.id === 'integral-riemann'));
  fireEvent.change(search, { target: { value: '未有的主题' } });
  expect(screen.getByRole('status')).toHaveTextContent('暂无匹配的可视化演示');
  fireEvent.click(screen.getByRole('button', { name: /第2章/ }));
  expect(search).toHaveValue('');
  expect(screen.getByRole('button', { name: /让割线慢慢变成切线/ })).toBeVisible();
});

it('达到容量上限仍可打开已有课程，并明确展示限制', () => {
  render(<LearningCatalog onStart={vi.fn()} full/>);
  expect(screen.getByRole('status')).toHaveTextContent('表达式已达 20 条');
  expect(screen.getByRole('button', { name: /接近 0/ })).not.toBeDisabled();
  for (const chapter of LEARNING_CHAPTERS) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(`第${chapter.number}章`) }));
    expect(screen.getByText(chapter.limitation!)).toBeVisible();
  }
});

it('课程引导能定位控制、重新开始，提交前不挂载参考答案', () => {
  const locate = vi.fn(), restart = vi.fn();
  const lesson = LEARNING_LESSONS.find(item => item.id === 'limit-sinc')!;
  render(<LessonGuide lesson={lesson} progress={{ draft: '', submittedAnswer: null, rating: null }} onDraft={vi.fn()} onSubmit={vi.fn()} onRate={vi.fn()} onLocate={locate} onRestart={restart}/>);
  fireEvent.click(screen.getByRole('button', { name: /找到本课控制区/ }));
  expect(locate).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('button', { name: '重置本课实验' }));
  expect(restart).toHaveBeenCalledOnce();
  expect(screen.queryByText(lesson.answer)).not.toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: '本课回答' })).toHaveValue('');
  expect(screen.getByRole('button', { name: '提交回答' })).toBeDisabled();
});
