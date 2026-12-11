import type { Problem } from '@shared/types'

export const TEXTBOOK_TAG = '公开版自写示例'

export type ProblemSort = 'difficulty' | 'difficulty-desc' | 'updated'

const difficultyRank: Record<Problem['difficulty'], number> = {
  easy: 0,
  medium: 1,
  hard: 2
}

const textbookTitlePattern = /^自写示例 (\d{2}) · /u

function textbookNumber(problem: Problem): number | null {
  if (!problem.tags.includes(TEXTBOOK_TAG)) return null
  const match = textbookTitlePattern.exec(problem.title)
  return match === null ? null : Number(match[1])
}

/**
 * 对当前筛选结果排序：所有排序均复制数组，不改变 API 返回数据的顺序。
 * 教材题在同难度组内只替换原有教材题所在位置，非教材题保持稳定顺序。
 */
export function orderProblems(problems: Problem[], sort: ProblemSort = 'difficulty'): Problem[] {
  if (sort === 'updated') {
    return problems
      .map((problem, index) => ({ problem, index }))
      .sort((left, right) => right.problem.updatedAt - left.problem.updatedAt || left.index - right.index)
      .map(({ problem }) => problem)
  }

  const direction = sort === 'difficulty-desc' ? -1 : 1
  const groups = new Map<number, Array<{ problem: Problem; index: number }>>()
  problems.forEach((problem, index) => {
    const rank = difficultyRank[problem.difficulty]
    const group = groups.get(rank)
    if (group === undefined) groups.set(rank, [{ problem, index }])
    else group.push({ problem, index })
  })

  const ranks = [...groups.keys()].sort((left, right) => (left - right) * direction)
  return ranks.flatMap((rank) => {
    const group = groups.get(rank) ?? []
    const textbookSlots: number[] = []
    const textbookProblems: Array<{ problem: Problem; index: number; number: number }> = []
    group.forEach((entry, index) => {
      const number = textbookNumber(entry.problem)
      if (number === null) return
      textbookSlots.push(index)
      textbookProblems.push({ ...entry, number })
    })
    textbookProblems.sort((left, right) => left.number - right.number || left.index - right.index)
    let textbookIndex = 0
    return group.map((entry, index) => {
      if (textbookSlots.includes(index)) {
        const next = textbookProblems[textbookIndex]
        textbookIndex += 1
        return next?.problem ?? entry.problem
      }
      return entry.problem
    })
  })
}
