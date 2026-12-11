import type { ReviewContextEntry, ReviewItem } from '@shared/types'

export function reviewReason(item: ReviewItem, now: number): string[] {
  const reasons: string[] = []
  if (item.failureCount > 0) reasons.push(`已有 ${item.failureCount} 次复习评为「重学」`)
  if (item.intervalDays > 0) reasons.push(`当前间隔 ${item.intervalDays} 天`)
  if (item.nextReviewAt <= now) reasons.push('已到复习时间')
  else reasons.push(`计划复习时间：${new Date(item.nextReviewAt).toLocaleString('zh-CN', { hour12: false })}`)
  return reasons
}

export function formatReviewSchedule(item: ReviewItem, now: number): string {
  const dueText = item.nextReviewAt <= now
    ? `已到期（${new Date(item.nextReviewAt).toLocaleString('zh-CN', { hour12: false })}）`
    : `下次复习：${new Date(item.nextReviewAt).toLocaleString('zh-CN', { hour12: false })}`
  const lastReviewed = item.lastReviewedAt === null ? '尚未评分' : `上次评分：${new Date(item.lastReviewedAt).toLocaleString('zh-CN', { hour12: false })}`
  return `已评分 ${item.reviewCount} 次；「重学」 ${item.failureCount} 次；间隔 ${item.intervalDays} 天；${lastReviewed}；${dueText}`
}

export function sortReviewContexts(contexts: ReviewContextEntry[]): ReviewContextEntry[] {
  return [...contexts].sort((a, b) => {
    const typeOrder = Number(a.item.targetType !== 'problem') - Number(b.item.targetType !== 'problem')
    return typeOrder || a.item.nextReviewAt - b.item.nextReviewAt
  })
}
