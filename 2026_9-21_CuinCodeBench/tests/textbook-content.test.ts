import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { problemImportEnvelopeSchema, problemInputSchema } from '../src/shared/schemas'
import { normalizeOutput } from '../src/main/judge/normalize'
import type { ProblemInput } from '../src/shared/types'

type TextbookProblem = ProblemInput & { referenceSolution: { c: string } }

const resourceDirectory = resolve(__dirname, '../resources')
const packs = ['tan-c-foundations.json', 'tan-c-advanced.json'].map((name) => ({
  name,
  raw: JSON.parse(readFileSync(resolve(resourceDirectory, name), 'utf8')) as {
    format: unknown
    version: unknown
    problems: TextbookProblem[]
  }
}))
const problems = packs.flatMap((pack) => pack.raw.problems)
const rank = { easy: 0, medium: 1, hard: 2 }
const titlePattern = /^自写示例 (\d{2}) · .+$/u

describe('公开版自写 C 示例题集', () => {
  for (const pack of packs) {
    it(`${pack.name} 可通过现有 v1 题包导入契约`, () => {
      const parsed = problemImportEnvelopeSchema.safeParse(pack.raw)
      expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true)
      expect(pack.raw.format).toBe('cuincodebench.problems')
      expect(pack.raw.version).toBe(1)
      expect(pack.raw.problems.length).toBeGreaterThan(0)
    })
  }

  it('共2题，标题与序号唯一且按01到02连续递增', () => {
    expect(problems).toHaveLength(2)
    expect(new Set(problems.map((problem) => problem.title)).size).toBe(2)
    const numbers = problems.map((problem) => {
      const match = titlePattern.exec(problem.title)
      expect(match, problem.title).not.toBeNull()
      return Number(match?.[1])
    })
    expect(numbers).toEqual(Array.from({ length: 2 }, (_, index) => index + 1))
  })

  it('难度覆盖 easy/medium 并随题号由易到难排列', () => {
    expect(new Set(problems.map((problem) => problem.difficulty))).toEqual(
      new Set(['easy', 'medium'])
    )
    const ranks = problems.map((problem) => rank[problem.difficulty])
    expect(ranks).toEqual([...ranks].sort((left, right) => left - right))
  })

  for (const problem of problems) {
    it(`${problem.title}：结构、用例、样例、参考解与中文来源完整`, () => {
      const parsed = problemInputSchema.safeParse(problem)
      expect(parsed.success, parsed.success ? '' : parsed.error.message).toBe(true)
      if (!parsed.success) return
      expect(problem.tags).toContain('公开版自写示例')
      expect(problem.initialCode.c.trim()).not.toBe('')
      expect(problem.inputDesc.trim()).not.toBe('')
      expect(problem.outputDesc.trim()).not.toBe('')
      expect(problem.testCases.length).toBeGreaterThanOrEqual(4)
      expect(new Set(problem.testCases.map((testCase) => testCase.stdin)).size).toBe(
        problem.testCases.length
      )
      expect(problem.samples.length).toBeGreaterThanOrEqual(1)
      for (const sample of problem.samples) {
        expect(
          problem.testCases.some((testCase) =>
            normalizeOutput(testCase.stdin) === normalizeOutput(sample.input) &&
            normalizeOutput(testCase.expectedStdout) === normalizeOutput(sample.output)
          ),
          `样例必须属于真实判题用例：${JSON.stringify(sample.input)}`
        ).toBe(true)
      }

      expect(problem.referenceSolution).toBeDefined()
      expect(typeof problem.referenceSolution?.c).toBe('string')
      const reference = problem.referenceSolution?.c ?? ''
      expect(reference.trim()).not.toBe('')
      expect(reference).toMatch(/\bmain\s*\(/u)
      expect(reference).not.toMatch(/\b(?:TODO|FIXME)\b/u)
      expect(problem.description).toContain('解题思路')
      expect(problem.description).toContain('参考程序')
      expect(problem.description).toContain('来源')
      expect(problem.description).toContain('本次编写')
      expect(problem.description).not.toMatch(/谭浩强|出版社|公开解题资料/u)
      expect(problem.description).toMatch(/原创|自编|独立编写|自行编写/u)
      const visiblePrograms = [...problem.description.matchAll(/```c\s*\n([\s\S]*?)```/giu)]
      expect(visiblePrograms.length).toBeGreaterThanOrEqual(1)
      expect(
        visiblePrograms.some((match) => normalizeOutput(match[1].trim()) === normalizeOutput(reference.trim())),
        '界面可见的 C 参考程序必须与真实编译验证的参考解一致'
      ).toBe(true)
      expect(problem.description).not.toMatch(
        /(?:^|\n)\s*(?:[-*]\s*)?(?:来源[:：]\s*)?(?:本题(?:为|是|来自|选自))?(?:谭浩强教材原题|官方授权原题|官方题库原题)/mu
      )
      // 导入允许剥除验证专用扩展，但不得损失可见题目内容。
      expect(parsed.data).not.toHaveProperty('referenceSolution')
      expect(parsed.data.description).toBe(problem.description)
      expect(parsed.data.testCases).toEqual(problem.testCases)
    })
  }
})
