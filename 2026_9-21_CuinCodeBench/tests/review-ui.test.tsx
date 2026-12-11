// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { MistakesView } from '../src/renderer/src/views/MistakesView'
import { ReviewView } from '../src/renderer/src/views/ReviewView'
import type { AppApi } from '../src/shared/ipc'
import type { PracticeSession, ProblemDetail, ReviewItem, ReviewProblemContext } from '../src/shared/types'
import { installApiMock, ok } from './helpers/renderer-api-mock'

const problem: ProblemDetail = {
  id: 'problem-1', title: '整数求和', description: '计算输入的两个整数之和。', difficulty: 'easy', tags: ['入门'],
  inputDesc: '两个整数', outputDesc: '整数和', samples: [{ input: '1 2', output: '3' }],
  initialCode: { c: '', cpp: '', python: '' }, isBuiltin: true, createdAt: 1000, updatedAt: 1000, testCases: [], files: []
}
const reviewItem: ReviewItem = {
  id: 'review-item-1', targetType: 'problem', targetId: 'problem-1', lastReviewedAt: 1000,
  nextReviewAt: 2000, reviewCount: 3, successStreak: 1, failureCount: 2, intervalDays: 7, createdAt: 1000
}
const context: ReviewProblemContext = { failedSubmissionCount: 4, entries: [{ label: '错题', item: reviewItem }] }

function installReviewApi(overrides: Partial<Record<keyof AppApi, unknown>> = {}): void {
  installApiMock({
    getReviewToday: () => Promise.resolve(ok({ dueCount: 1, items: [], byKnowledgePoint: [] })),
    getLatestActiveReviewSession: () => Promise.resolve(ok(null)),
    getLastFinishedReviewSession: () => Promise.resolve(ok(null)),
    getProblem: () => Promise.resolve(ok(problem)),
    getReviewContextForProblem: () => Promise.resolve(ok(context)),
    getMistakeNote: () => Promise.resolve(ok({ problemId: 'problem-1', note: '先检查输入是否正确读入。', updatedAt: 1000 })),
    ...overrides
  })
}

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

function sessionWithStatus(status: 'pending' | 'accepted'): PracticeSession {
  return {
    id: 'review-1', kind: 'review', knowledgePointId: null, config: { size: 5 }, status: 'active', total: 1,
    createdAt: 1000, finishedAt: null,
    items: [{
      id: 'item-1', sessionId: 'review-1', problemId: 'problem-1', sortOrder: 0, status,
      attempts: status === 'pending' ? 0 : 1, firstAcceptedSubmissionId: null,
      firstResultAt: status === 'pending' ? null : 2000
    }]
  }
}

describe('ReviewView 等级确认', () => {
  it('返回已全部作答的 active 会话时直接显示确认，并提交用户覆盖等级', async () => {
    const finish = vi.fn(() => Promise.resolve(ok({ sessionId: 'review-1', graded: 1, nextReviewAt: { 'problem-1': 86_402_000 } })))
    installReviewApi({
      getLatestActiveReviewSession: () => Promise.resolve(ok(sessionWithStatus('accepted'))),
      finishReviewSession: finish,
      listAllKnowledgePoints: () => Promise.resolve(ok([]))
    })
    render(<MemoryRouter><ReviewView /></MemoryRouter>)
    expect(await screen.findByText('复习结果确认')).toBeTruthy()
    const defaultGrade = screen.getByLabelText('掌握')
    if (!(defaultGrade instanceof HTMLInputElement)) throw new Error('默认等级选项缺失')
    expect(defaultGrade.checked).toBe(true)
    fireEvent.click(screen.getByLabelText('困难'))
    fireEvent.click(screen.getByRole('button', { name: '确认完成复习' }))
    await waitFor(() => expect(finish).toHaveBeenCalledWith('review-1', { 'problem-1': 'hard' }))
    expect(await screen.findByText('复习完成')).toBeTruthy()
  })

  it('仍有待作答题目时恢复会话页', async () => {
    installReviewApi({ getLatestActiveReviewSession: () => Promise.resolve(ok(sessionWithStatus('pending'))) })
    render(<MemoryRouter><ReviewView /></MemoryRouter>)
    expect(await screen.findByText('进度 0 / 1')).toBeTruthy()
    expect(screen.queryByText('复习结果确认')).toBeNull()
    expect(await screen.findByText('为何复习')).toBeTruthy()
  })
})

describe('复习依据与原题回练', () => {
  it('会话展示实际失败次数、重学评分、间隔、备注和原题，并可直接回练', async () => {
    installReviewApi({ getLatestActiveReviewSession: () => Promise.resolve(ok(sessionWithStatus('pending'))) })
    render(<MemoryRouter><Routes><Route path="/" element={<ReviewView />} /><Route path="/practice/problem-1" element={<p>原题练习页</p>} /></Routes></MemoryRouter>)
    expect(await screen.findByText('已记录判题未通过 4 次。')).toBeTruthy()
    expect(screen.getByText('已有 2 次复习评为「重学」；当前间隔 7 天；已到复习时间。')).toBeTruthy()
    expect(screen.getByText('先检查输入是否正确读入。')).toBeTruthy()
    fireEvent.click(screen.getByText('原题内容与来源'))
    expect(screen.getByText('来源：内置题库')).toBeTruthy()
    expect(screen.getByText('计算输入的两个整数之和。')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '直接回练原题 →' }))
    expect(await screen.findByText('原题练习页')).toBeTruthy()
  })

  it('概览直接展示到期题目的复习依据', async () => {
    installReviewApi({ getReviewToday: () => Promise.resolve(ok({ dueCount: 1, items: [reviewItem], byKnowledgePoint: [] })) })
    render(<MemoryRouter><ReviewView /></MemoryRouter>)
    expect(await screen.findByText('为何安排这些复习')).toBeTruthy()
    expect(await screen.findByText('整数求和')).toBeTruthy()
  })

  it('错题本复用依据、保留重新练习入口，不从判题结果猜测具体错因', async () => {
    installReviewApi({
      listMistakes: () => Promise.resolve(ok([{
        problemId: 'problem-1', problemTitle: '整数求和', failedCount: 4, firstFailedAt: 1000, lastFailedAt: 2000,
        lastErrorType: 'wrong_answer', errorTypeCounts: [{ type: 'wrong_answer', count: 4 }], mastered: false, masteredAt: null
      }]))
    })
    render(<MemoryRouter><MistakesView /></MemoryRouter>)
    expect(await screen.findByText('已记录判题未通过 4 次。')).toBeTruthy()
    expect(screen.getByRole('button', { name: '重新练习' })).toBeTruthy()
    expect(screen.queryByText('数组越界')).toBeNull()
    expect(screen.queryByText('差一错误')).toBeNull()
  })

  it('未到期和无备注如实显示，不误报已经到期或虚构错因', async () => {
    installReviewApi({
      getLatestActiveReviewSession: () => Promise.resolve(ok(sessionWithStatus('pending'))),
      getReviewContextForProblem: () => Promise.resolve(ok({ failedSubmissionCount: 0, entries: [{ label: '输入输出', item: { ...reviewItem, targetType: 'knowledge_point', nextReviewAt: Date.now() + 86_400_000, failureCount: 0 } }] })),
      getMistakeNote: () => Promise.resolve(ok(null))
    })
    render(<MemoryRouter><ReviewView /></MemoryRouter>)
    expect(await screen.findByText('暂无已保存的错题备注。')).toBeTruthy()
    expect(screen.getByText('来源：关联知识点「输入输出」复习计划')).toBeTruthy()
    expect(screen.queryByText('已到复习时间', { exact: false })).toBeNull()
    expect(screen.getByText('下次复习：', { exact: false })).toBeTruthy()
  })

  it('读取复习说明失败时显式展示失败', async () => {
    installReviewApi({
      getLatestActiveReviewSession: () => Promise.resolve(ok(sessionWithStatus('pending'))),
      getReviewContextForProblem: () => Promise.resolve({ ok: false, code: 'internal', message: '读取失败' })
    })
    render(<MemoryRouter><ReviewView /></MemoryRouter>)
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByText('复习说明加载失败：读取失败')).toBeTruthy()
  })
})
