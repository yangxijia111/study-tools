import type Database from 'better-sqlite3'
import { existsSync, readFileSync } from 'fs'
import { join } from 'path'
import { problemImportEnvelopeSchema } from '@shared/schemas'
import type { ProblemInput } from '@shared/types'
import { logger } from '../lib/logger'
import type { ProblemRepository } from '../db/repositories/problem-repository'
import { TAN_C_TEXTBOOK_V1_KEY } from '../db/repositories/settings-repository'

/** 公开版 C 示例题库的独立一次性升级标记。 */
export const TAN_C_TEXTBOOK_MARKER = TAN_C_TEXTBOOK_V1_KEY

/** 打包后位于 resources 根目录、开发态位于 appPath/resources/。 */
export const TAN_C_TEXTBOOK_FILES = ['tan-c-foundations.json', 'tan-c-advanced.json'] as const

export interface SeedMarkerStore {
  hasMarker(key: string): boolean
  markMarker(key: string): void
}

export type TextbookSeedFiles = readonly [string, string]

/** 一次性题库升级的执行结果。missing/failed 均不写 marker，下一次启动可重试。 */
export type TextbookSeedOutcome = 'seeded' | 'skipped' | 'missing' | 'failed'

/** 解析开发态或打包态的教材题包路径。 */
export function resolveTextbookSeedFile(
  isPackaged: boolean,
  appPath: string,
  resourcesPath: string,
  fileName: (typeof TAN_C_TEXTBOOK_FILES)[number]
): string {
  return join(isPackaged ? resourcesPath : join(appPath, 'resources'), fileName)
}

export function resolveTextbookSeedFiles(
  isPackaged: boolean,
  appPath: string,
  resourcesPath: string
): TextbookSeedFiles {
  return [
    resolveTextbookSeedFile(isPackaged, appPath, resourcesPath, TAN_C_TEXTBOOK_FILES[0]),
    resolveTextbookSeedFile(isPackaged, appPath, resourcesPath, TAN_C_TEXTBOOK_FILES[1])
  ]
}

/** 读取并校验一个教材题包；文件不存在返回 null，损坏或 schema 不合规直接抛出。 */
export function loadTextbookSeedFile(seedFile: string): ProblemInput[] | null {
  if (!existsSync(seedFile)) return null
  const raw = JSON.parse(readFileSync(seedFile, 'utf-8')) as unknown
  return problemImportEnvelopeSchema.parse(raw).problems
}

/** 两个包必须全部存在且全部校验成功，任何一个失败都不会进入数据库事务。 */
export function loadTextbookSeeds(seedFiles: TextbookSeedFiles): ProblemInput[] | null {
  const loaded = seedFiles.map(loadTextbookSeedFile)
  if (loaded.some((problems): problems is null => problems === null)) return null
  return loaded.flatMap((problems) => problems as ProblemInput[])
}

/**
 * 执行谭浩强教材题库一次性升级。
 *
 * 解析和 schema 校验全部完成后，才在同一 SQLite 事务中批量插题并写 marker。
 * createMany 自身也带事务；better-sqlite3 会将嵌套事务降为 SAVEPOINT，外层仍保证
 * marker 与题目写入原子提交。用户删除新增题后 marker 保留，因此重启不会复活。
 */
export function runTextbookSeedStep(
  db: Database.Database,
  settings: SeedMarkerStore,
  problems: Pick<ProblemRepository, 'createMany'>,
  seedFiles: TextbookSeedFiles
): TextbookSeedOutcome {
  try {
    if (settings.hasMarker(TAN_C_TEXTBOOK_MARKER)) return 'skipped'

    const seeds = loadTextbookSeeds(seedFiles)
    if (seeds === null) {
      logger.warn('公开版 C 示例题库资源缺失，下次启动重试', seedFiles.join(', '))
      return 'missing'
    }

    const transaction = db.transaction(() => {
      problems.createMany(seeds, true)
      settings.markMarker(TAN_C_TEXTBOOK_MARKER)
    })
    transaction()
    logger.info('公开版 C 示例题库已灌入', `${seeds.length} 题`)
    return 'seeded'
  } catch (err) {
    logger.error('公开版 C 示例题库灌入失败（下次启动重试）', err instanceof Error ? err.stack : String(err))
    return 'failed'
  }
}
