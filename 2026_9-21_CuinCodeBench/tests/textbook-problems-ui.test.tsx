// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import type { AppApi } from '../src/shared/ipc'
import type { Problem, ProblemQuery } from '../src/shared/types'
import { ProblemsView } from '../src/renderer/src/views/ProblemsView'
import { installApiMock, ok } from './helpers/renderer-api-mock'

const TEXTBOOK_TAG = '公开版自写示例'

function makeProblem(
  id: string,
  title: string,
  difficulty: Problem['difficulty'],
  updatedAt: number,
  tags: string[] = []
): Problem {
  return {
    id,
    title,
    description: '',
    difficulty,
    tags,
    inputDesc: '',
    outputDesc: '',
    samples: [],
    initialCode: { c: '', cpp: '', python: '' },
    isBuiltin: false,
    createdAt: 0,
    updatedAt
  }
}

const problems = [
  makeProblem('medium-other', '中等普通题', 'medium', 400),
  makeProblem('book-03', '自写示例 03 · 第三题', 'easy', 200, [TEXTBOOK_TAG]),
  makeProblem('easy-other', '普通简单题', 'easy', 200, ['其他标签']),
  makeProblem('book-01', '自写示例 01 · 第一题', 'easy', 100, [TEXTBOOK_TAG]),
  makeProblem('hard-other', '普通困难题', 'hard', 500),
  makeProblem('book-02', '自写示例 02 · 第二题', 'medium', 300, [TEXTBOOK_TAG])
]

let apiImpl: Partial<Record<keyof AppApi, unknown>>

function LocationProbe(): React.JSX.Element {
  return <output aria-label="当前地址">{useLocation().pathname}{useLocation().search}</output>
}

function PracticeReturn(): React.JSX.Element {
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as { problemReturnSearch?: string } | null
  return (
    <button onClick={() => { void navigate({ pathname: '/problems', search: state?.problemReturnSearch ?? '' }) }}>
      返回题库
    </button>
  )
}

function renderProblems(initialEntry = '/problems') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <Routes>
        <Route path="/problems" element={<ProblemsView />} />
        <Route path="/practice/:id" element={<PracticeReturn />} />
      </Routes>
    </MemoryRouter>
  )
}

beforeEach(() => {
  apiImpl = {
    listProblems: vi.fn((query: ProblemQuery) => Promise.resolve(ok(problems.filter((problem) =>
      (query.keyword === '' || `${problem.title} ${problem.description}`.includes(query.keyword)) &&
      (query.difficulty === 'all' || problem.difficulty === query.difficulty) &&
      (query.tag === 'all' || problem.tags.includes(query.tag))
    )))),
    listTags: vi.fn(() => Promise.resolve(ok([TEXTBOOK_TAG, '其他标签']))),
    listAllKnowledgePoints: vi.fn(() => Promise.resolve(ok([])))
  }
  installApiMock(apiImpl)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function visibleTitles(): string[] {
  return screen.getAllByRole('link', { name: /题|普通/ })
    .filter((link) => link.classList.contains('problem-title'))
    .map((link) => link.textContent ?? '')
}

function currentParams(): URLSearchParams {
  const locationText = screen.getByLabelText('当前地址').textContent ?? ''
  const queryStart = locationText.indexOf('?')
  return new URLSearchParams(queryStart < 0 ? '' : locationText.slice(queryStart + 1))
}

describe('ProblemsView 教材题集与排序', () => {
  it('默认按难度由易到难，同难度按教材序号排序且普通题保持稳定', async () => {
    renderProblems()
    await waitFor(() => expect(screen.getAllByRole('link', { name: /题|普通/ }).filter((link) => link.classList.contains('problem-title'))).toHaveLength(6))
    expect(visibleTitles()).toEqual([
      '自写示例 01 · 第一题',
      '普通简单题',
      '自写示例 03 · 第三题',
      '中等普通题',
      '自写示例 02 · 第二题',
      '普通困难题'
    ])
  })

  it('支持由难到易与最近更新排序，更新相同时保持现有顺序', async () => {
    renderProblems()
    await waitFor(() => expect(visibleTitles()).toHaveLength(6))
    fireEvent.change(screen.getByRole('combobox', { name: '题目排序' }), { target: { value: 'difficulty-desc' } })
    expect(visibleTitles()).toEqual([
      '普通困难题',
      '中等普通题',
      '自写示例 02 · 第二题',
      '自写示例 01 · 第一题',
      '普通简单题',
      '自写示例 03 · 第三题'
    ])

    fireEvent.change(screen.getByRole('combobox', { name: '题目排序' }), { target: { value: 'updated' } })
    expect(visibleTitles()).toEqual([
      '普通困难题',
      '中等普通题',
      '自写示例 02 · 第二题',
      '自写示例 03 · 第三题',
      '普通简单题',
      '自写示例 01 · 第一题'
    ])
  })

  it('教材入口只设置标签，保留其他筛选和排序并随练习返回', async () => {
    renderProblems('/problems?q=题&difficulty=easy&tag=其他标签&knowledge=kp-1')
    await waitFor(() => expect(visibleTitles()).toEqual(['普通简单题']))
    fireEvent.change(screen.getByRole('combobox', { name: '题目排序' }), { target: { value: 'updated' } })
    expect(currentParams().get('sort')).toBe('updated')

    fireEvent.click(screen.getByRole('button', { name: '查看自写示例' }))
    expect(currentParams().get('q')).toBe('题')
    expect(currentParams().get('difficulty')).toBe('easy')
    expect(currentParams().get('tag')).toBe(TEXTBOOK_TAG)
    expect(currentParams().get('knowledge')).toBe('kp-1')
    expect(currentParams().get('sort')).toBe('updated')
    await waitFor(() => expect(visibleTitles()).toHaveLength(2))
    expect(screen.getByText('本次新写的两道小型示例，题干、程序和用例不依据教材改写。')).toBeTruthy()

    fireEvent.click(screen.getByRole('link', { name: '自写示例 01 · 第一题' }))
    fireEvent.click(screen.getByRole('button', { name: '返回题库' }))
    expect(currentParams().get('q')).toBe('题')
    expect(currentParams().get('difficulty')).toBe('easy')
    expect(currentParams().get('knowledge')).toBe('kp-1')
    expect(currentParams().get('sort')).toBe('updated')
    expect(currentParams().get('tag')).toBe(TEXTBOOK_TAG)
  })
})
