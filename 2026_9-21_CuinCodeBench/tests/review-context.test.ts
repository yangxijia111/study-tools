import { describe, expect, it } from 'vitest'
import type { ReviewItem } from '../src/shared/types'
import { formatReviewSchedule, reviewReason } from '../src/shared/review-context'

const item: ReviewItem = {
  id: '复习项', targetType: 'problem', targetId: '原题', lastReviewedAt: null,
  nextReviewAt: 2000, reviewCount: 0, successStreak: 0, failureCount: 0, intervalDays: 0, createdAt: 1000
}

describe('复习说明纯函数', () => {
  it('只有到期数据时不推断错误类型或失败', () => {
    expect(reviewReason(item, 2000)).toEqual(['已到复习时间'])
    expect(formatReviewSchedule(item, 2000)).toContain('尚未评分')
    expect(formatReviewSchedule(item, 2000)).toContain('间隔 0 天')
  })
  it('复习失败计数明确标示为已有重学评分，未到期不显示已到期', () => {
    const next = { ...item, failureCount: 2, intervalDays: 7 }
    expect(reviewReason(next, 1000)).toEqual([
      '已有 2 次复习评为「重学」', '当前间隔 7 天', expect.stringContaining('计划复习时间：')
    ])
    expect(formatReviewSchedule(next, 1000)).toContain('下次复习：')
    expect(formatReviewSchedule(next, 1000)).not.toContain('已到期')
  })
})
