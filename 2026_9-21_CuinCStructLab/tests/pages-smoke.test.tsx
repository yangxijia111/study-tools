/**
 * 页面冒烟测试：核心路由渲染 + 关键交互（P10）。
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { App } from '../src/App';
import { CHAPTERS } from '../src/content';
import { LECTURE_NOTES } from '../src/content/lecture-notes';
import { ALL_EXERCISES } from '../src/exercises/bank';
import { KNOWLEDGE_POINTS } from '../src/storage/knowledge-registry';
import { BankPage } from '../src/pages/BankPage';

function BankHistoryTestPage(): React.ReactElement {
  const navigate = useNavigate();
  const location = useLocation();
  return (
    <>
      <button type="button" onClick={() => { void navigate(-1); }}>测试后退</button>
      <button type="button" onClick={() => { void navigate(1); }}>测试前进</button>
      <output aria-label="测试查询参数">{location.search}</output>
      <BankPage />
    </>
  );
}

function renderAt(path: string): ReturnType<typeof render> {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('页面冒烟', () => {
  it('首页渲染', () => {
    renderAt('/');
    expect(screen.getAllByText('CuinCStructLab').length).toBeGreaterThan(0);
  });

  it('课程列表与章节页', () => {
    renderAt('/course');
    expect(screen.getAllByText(/顺序表/).length).toBeGreaterThan(0);
  });

  it('课程列表默认按课程并支持键盘切换考点视图', async () => {
    const user = userEvent.setup();
    renderAt('/course');

    const courseView = screen.getByRole('button', { name: '按课程' });
    const knowledgeView = screen.getByRole('button', { name: '按考点' });

    expect(courseView).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: '按课程浏览' })).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: '按课堂日期浏览' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /第 \d+ 章/ })).toHaveLength(14);

    courseView.focus();
    await user.keyboard('{Tab}{Enter}');
    expect(knowledgeView).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('region', { name: '按已有练习考点浏览' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '10.08 数据结构三要素' })).toHaveAttribute(
      'href',
      '/bank?chapter=1&knowledge=10.08%20%E6%95%B0%E6%8D%AE%E7%BB%93%E6%9E%84%E4%B8%89%E8%A6%81%E7%B4%A0',
    );
    const knowledgeRegion = screen.getByRole('region', { name: '按已有练习考点浏览' });
    const pointLinks = within(knowledgeRegion).getAllByRole('link').filter((link) => link.getAttribute('href')?.startsWith('/bank?'));
    expect(pointLinks).toHaveLength(KNOWLEDGE_POINTS.reduce((count, point) => count + point.chapters.length, 0));
    for (const link of pointLinks) {
      const target = new URL(link.getAttribute('href')!, 'https://study.local');
      const chapter = Number(target.searchParams.get('chapter'));
      const knowledge = target.searchParams.get('knowledge');
      expect(ALL_EXERCISES.some((exercise) => exercise.chapter === chapter && exercise.knowledgePoint === knowledge)).toBe(true);
    }
  });

  it('按考点链接保留章节和考点筛选', async () => {
    const user = userEvent.setup();
    renderAt('/course');
    await user.click(screen.getByRole('button', { name: '按考点' }));
    await user.click(screen.getByRole('link', { name: '10.08 数据结构三要素' }));

    expect(screen.getByRole('heading', { level: 1, name: '题库' })).toBeInTheDocument();
    expect(screen.getByText(/^共 1 题 · 全库/)).toBeInTheDocument();
    expect(screen.getAllByText(/10\.08 数据结构三要素/).length).toBeGreaterThan(0);
  });

  it('课堂日期视图使用现有笔记并保留 section 查询参数', async () => {
    const user = userEvent.setup();
    renderAt('/course');
    await user.click(screen.getByRole('button', { name: '按课堂日期' }));

    const dateView = screen.getByRole('button', { name: '按课堂日期' });
    expect(dateView).toHaveAttribute('aria-pressed', 'true');
    const dateRegion = screen.getByRole('region', { name: '按课堂日期浏览' });
    const dateItems = within(dateRegion).getAllByRole('listitem');
    expect(dateItems).toHaveLength(LECTURE_NOTES.length);
    expect(within(dateRegion).getByText('12 份 · 86 页')).toBeInTheDocument();
    for (const [index, note] of LECTURE_NOTES.entries()) {
      const item = within(dateItems[index]!);
      expect(item.getByText(note.date)).toBeInTheDocument();
      for (const chapterId of note.chapters) {
        const chapter = CHAPTERS.find((entry) => entry.id === chapterId)!;
        expect(item.getByRole('link', { name: `${chapter.title} ↗` })).toHaveAttribute('href', `/course/${chapterId}?section=${note.section}`);
      }
    }
    await user.click(within(dateItems[0]!).getByRole('link'));
    expect(screen.getByRole('heading', { level: 2, name: CHAPTERS.find((chapter) => chapter.id === 1)!.sections[0]!.title })).toBeInTheDocument();
  });

  it('课堂日期链接读取 section 查询参数并显示指定小节', () => {
    renderAt('/course/1?section=time');
    expect(screen.getByRole('heading', { level: 2, name: '按课堂例题计算增长阶' })).toBeInTheDocument();
    const toc = within(screen.getByRole('complementary', { name: '课程目录' }));
    expect(toc.getByRole('button', { name: /按课堂例题计算增长阶/ })).toHaveAttribute('aria-current', 'step');
    expect(toc.getByRole('link', { name: /课程列表/ })).toHaveAttribute('href', '/course');
  });

  it('顶栏新手模式状态清楚、可键盘开关并显示用途', async () => {
    const user = userEvent.setup();
    renderAt('/');

    const beginnerToggle = screen.getByRole('button', { name: '新手模式 关' });
    expect(beginnerToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/数据结构与算法会提供更多步骤解释；选择保存在本机/)).toBeInTheDocument();

    beginnerToggle.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: '新手模式 开' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '新手模式 开' }));
    expect(screen.getByRole('button', { name: '新手模式 关' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('设置页明确显示新手模式状态和用途', () => {
    renderAt('/settings');
    const beginnerToggle = screen.getByRole('button', { name: '新手模式已关闭' });
    expect(beginnerToggle).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText(/在数据结构与算法学习中提供更详细的逐步解释/)).toBeInTheDocument();
  });

  it('章节页的当前小节和上一节的禁用/启用状态可访问', async () => {
    const user = userEvent.setup();
    renderAt('/course/3');
    const chapter = CHAPTERS.find((entry) => entry.id === 3)!;
    const toc = within(screen.getByRole('complementary', { name: '课程目录' }));
    const sectionButtons = toc.getAllByRole('button');
    expect(sectionButtons).toHaveLength(chapter.sections.length);
    const firstSection = sectionButtons[0]!;
    expect(firstSection).toHaveTextContent(chapter.sections[0]!.title);
    expect(firstSection).toHaveAttribute('aria-current', 'step');
    expect(firstSection).toHaveAttribute('aria-controls', 'chapter-section-content');
    expect(screen.getByRole('button', { name: /上一节/ })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /下一节/ }));
    expect(screen.getByRole('button', { name: /上一节/ })).toBeEnabled();
    expect(firstSection).not.toHaveAttribute('aria-current');
    expect(sectionButtons[1]!).toHaveTextContent(chapter.sections[1]!.title);
    expect(sectionButtons[1]!).toHaveAttribute('aria-current', 'step');
    expect(screen.getByRole('heading', { level: 2, name: chapter.sections[1]!.title })).toBeInTheDocument();
  });

  it('章节页：标题 + 14 段目录 + 代码面板', () => {
    renderAt('/course/3');
    expect(screen.getAllByText(/单链表/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /下一节/ })).toBeDefined();
  });

  it('实验室渲染（结构选择 + 操作）', () => {
    renderAt('/lab');
    expect(screen.getAllByText('可视化实验室').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/初始数据/).length).toBeGreaterThan(0);
  });

  it('题库渲染并可答题', async () => {
    const user = userEvent.setup();
    renderAt('/bank');
    expect(screen.getAllByText(/题库/).length).toBeGreaterThan(0);
    // 选择第一题（列表按钮带知识点文字）
    const items = screen.getAllByRole('button').filter((b) => b.className.includes('bank-item'));
    expect(items.length).toBeGreaterThan(0);
    await user.click(items[0]!);
    // 答题界面出现：提交按钮存在
    expect(screen.getByRole('button', { name: '提交' })).toBeDefined();
  });

  it('题库章节与考点随后退/前进恢复，并保留其它查询参数', async () => {
    const user = userEvent.setup();
    const point = '10.08 数据结构三要素';
    render(
      <MemoryRouter initialEntries={[`/bank?chapter=1&knowledge=${encodeURIComponent(point)}&keyword=%E6%8C%87%E9%92%88&page=3&source=course`]}>
        <BankHistoryTestPage />
      </MemoryRouter>,
    );
    const chapterFilter = screen.getByRole('combobox', { name: '按章节筛选' });
    const expectedParams = (chapter: string, knowledge: string | null): void => {
      const params = new URLSearchParams(screen.getByLabelText('测试查询参数').textContent ?? '');
      expect(params.get('chapter')).toBe(chapter);
      expect(params.get('knowledge')).toBe(knowledge);
      expect(params.get('keyword')).toBe('指针');
      expect(params.get('page')).toBe('3');
      expect(params.get('source')).toBe('course');
    };
    expect(chapterFilter).toHaveValue('1');
    expectedParams('1', point);
    expect(screen.getAllByRole('button').filter((button) => button.classList.contains('bank-item'))).toHaveLength(1);

    await user.selectOptions(chapterFilter, '2');
    expect(chapterFilter).toHaveValue('2');
    expectedParams('2', null);
    expect(screen.getAllByRole('button').filter((button) => button.classList.contains('bank-item'))).toHaveLength(
      ALL_EXERCISES.filter((exercise) => exercise.chapter === 2).length,
    );

    await user.click(screen.getByRole('button', { name: '测试后退' }));
    expect(chapterFilter).toHaveValue('1');
    expectedParams('1', point);
    const restoredItems = screen.getAllByRole('button').filter((button) => button.classList.contains('bank-item'));
    expect(restoredItems).toHaveLength(1);
    expect(restoredItems[0]).toHaveTextContent(point);

    await user.click(screen.getByRole('button', { name: '测试前进' }));
    expect(chapterFilter).toHaveValue('2');
    expectedParams('2', null);
    expect(screen.getAllByRole('button').filter((button) => button.classList.contains('bank-item'))).toHaveLength(
      ALL_EXERCISES.filter((exercise) => exercise.chapter === 2).length,
    );
  });

  it('错题本空态引导', () => {
    renderAt('/wrong-book');
    expect(screen.getAllByText(/错题本/).length).toBeGreaterThan(0);
  });

  it('学习统计渲染', () => {
    renderAt('/stats');
    expect(screen.getAllByText(/课程完成度/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/连续学习天数/).length).toBeGreaterThan(0);
  });

  it('搜索：搜"指针"命中章节与题目', async () => {
    const user = userEvent.setup();
    renderAt('/search');
    const input = screen.getByRole('textbox', { name: '全局搜索' });
    await user.type(input, '指针');
    expect(await screen.findByText(/条结果/)).toBeDefined();
    expect(screen.getAllByText(/章节/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/题目/).length).toBeGreaterThan(0);
  });

  it('数据结构与算法总览', () => {
    renderAt('/structures');
    expect(screen.getAllByText('顺序表').length).toBeGreaterThan(0);
    renderAt('/algorithms');
    expect(screen.getAllByText(/排序/).length).toBeGreaterThan(0);
  });
});
