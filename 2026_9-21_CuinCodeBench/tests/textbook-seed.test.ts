import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type Database from 'better-sqlite3'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { openDatabase } from '../src/main/db/connection'
import { ProblemRepository } from '../src/main/db/repositories/problem-repository'
import { HistoryRepository } from '../src/main/db/repositories/history-repository'
import { SettingsRepository, LOCAL_MARKER_KEYS } from '../src/main/db/repositories/settings-repository'
import { BackupRepository } from '../src/main/db/repositories/backup-repository'
import { BackupService } from '../src/main/services/backup-service'
import { loadSeedProblems } from '../src/main/seed/seed'
import {
  TAN_C_TEXTBOOK_FILES,
  TAN_C_TEXTBOOK_MARKER,
  loadTextbookSeeds,
  resolveTextbookSeedFiles,
  runTextbookSeedStep
} from '../src/main/seed/textbook-seed'
import type { ProblemInput } from '../src/shared/types'
import { makeProblemInput } from './helpers'

const workspaceRoot = resolve(__dirname, '..')
const originalSeedFile = join(workspaceRoot, 'resources', 'seed-problems.json')

function textbookProblem(title: string): ProblemInput {
  return makeProblemInput({
    title,
    description: '谭浩强 C 教材增量测试题',
    tags: ['教材增量'],
    testCases: [{ stdin: '2 3', expectedStdout: '5', timeoutMs: 5_000 }]
  })
}

function envelope(problems: unknown[]): unknown {
  return { format: 'cuincodebench.problems', version: 1, problems }
}

describe('谭浩强 C 教材题库一次性升级', () => {
  let tempDir: string
  let dbPath: string
  let db: Database.Database
  let settings: SettingsRepository
  let repo: ProblemRepository
  let seedFiles: [string, string]

  function writePackages(
    first: unknown[] = [textbookProblem('教材基础题')],
    second: unknown[] = [textbookProblem('教材进阶题')]
  ): void {
    writeFileSync(seedFiles[0], JSON.stringify(envelope(first)), 'utf-8')
    writeFileSync(seedFiles[1], JSON.stringify(envelope(second)), 'utf-8')
  }

  function reopenDatabase(): void {
    db.close()
    db = openDatabase({ file: dbPath })
    settings = new SettingsRepository(db)
    repo = new ProblemRepository(db)
  }

  beforeEach(() => {
    const cacheRoot = join(workspaceRoot, '.cache')
    mkdirSync(cacheRoot, { recursive: true })
    tempDir = mkdtempSync(join(cacheRoot, 'textbook-seed-test-'))
    const resourcesDir = join(tempDir, 'resources')
    mkdirSync(resourcesDir, { recursive: true })
    seedFiles = [
      join(resourcesDir, TAN_C_TEXTBOOK_FILES[0]),
      join(resourcesDir, TAN_C_TEXTBOOK_FILES[1])
    ]
    dbPath = join(tempDir, 'isolated.db')
    db = openDatabase({ file: dbPath })
    settings = new SettingsRepository(db)
    repo = new ProblemRepository(db)
    writePackages()
  })

  afterEach(() => {
    if (db?.open) db.close()
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('全新库即使尚无旧题库 marker 也独立补灌两包', () => {
    writePackages([
      {
        ...textbookProblem('教材基础题'),
        referenceSolution: { c: 'c-reference', cpp: 'cpp-reference', python: 'python-reference' }
      }
    ])
    const validated = loadTextbookSeeds(seedFiles)
    expect(validated).not.toBeNull()
    expect('referenceSolution' in (validated?.[0] ?? {})).toBe(false)
    expect(settings.hasSeeded()).toBe(false)
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(repo.count()).toBe(2)
    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(true)
    expect(settings.hasSeeded()).toBe(false)
  })

  it('已播种旧库保留原45题与学习提交，仅追加教材题', () => {
    const legacy = loadSeedProblems(originalSeedFile)
    expect(legacy).toHaveLength(45)
    repo.createMany(legacy, true)
    settings.markSeeded()

    const oldProblem = repo.list({ keyword: '', difficulty: 'all', tag: 'all' })[0]
    expect(oldProblem).toBeDefined()
    const history = new HistoryRepository(db)
    history.insertSubmission(
      {
        problemId: oldProblem.id,
        language: 'c',
        code: 'int main(void) { return 0; }',
        status: 'accepted',
        passedCount: 1,
        totalCount: 1,
        durationMs: 12
      },
      []
    )
    const originalTitles = repo.list({ keyword: '', difficulty: 'all', tag: 'all' }).map((p) => p.title)
    const originalProblemIds = repo.list({ keyword: '', difficulty: 'all', tag: 'all' }).map((p) => p.id)
    const originalProblemSnapshots = originalProblemIds.map((id) => repo.getById(id))
    const originalSubmission = db.prepare('SELECT id, problem_id, status, created_at FROM submissions').get()

    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(settings.hasSeeded()).toBe(true)
    expect(repo.count()).toBe(47)
    expect(repo.list({ keyword: '', difficulty: 'all', tag: 'all' }).filter((p) => originalTitles.includes(p.title))).toHaveLength(45)
    expect(originalProblemIds.map((id) => repo.getById(id))).toEqual(originalProblemSnapshots)
    expect(db.prepare('SELECT id, problem_id, status, created_at FROM submissions').get()).toEqual(originalSubmission)
    expect(new BackupRepository(db).counts().submissions).toBe(1)
  })

  it('重启幂等；marker 经旧备份恢复保留，用户删除教材题后不会复活', () => {
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(LOCAL_MARKER_KEYS.includes(TAN_C_TEXTBOOK_MARKER)).toBe(true)

    const backup = new BackupService(db)
    const { json } = backup.exportJson('test')
    const legacyBackup = JSON.parse(json) as { data: { settings: Record<string, string> } }
    delete legacyBackup.data.settings[TAN_C_TEXTBOOK_MARKER]
    const { envelope: parsed } = backup.validate(JSON.stringify(legacyBackup))
    backup.restore(parsed)

    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(true)
    reopenDatabase()
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('skipped')
    expect(repo.count()).toBe(2)

    const deleted = repo.list({ keyword: '教材基础题', difficulty: 'all', tag: 'all' })[0]
    expect(deleted).toBeDefined()
    repo.delete(deleted.id)
    reopenDatabase()
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('skipped')
    expect(repo.count()).toBe(1)
    expect(repo.list({ keyword: '教材基础题', difficulty: 'all', tag: 'all' })).toHaveLength(0)
  })

  it('两包全部解析及schema校验成功后才入库；第二包损坏时不部分写入并可重试', () => {
    writePackages([textbookProblem('应保持未写入')], [{ ...textbookProblem('无效题'), difficulty: 'impossible' }])
    expect(() => loadTextbookSeeds(seedFiles)).toThrow()
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('failed')
    expect(repo.count()).toBe(0)
    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(false)

    writePackages()
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(repo.count()).toBe(2)
  })

  it('缺包或 JSON 损坏均不标记；资源修复后可重试', () => {
    writeFileSync(seedFiles[0], JSON.stringify(envelope([textbookProblem('教材基础题')])), 'utf-8')
    unlinkSync(seedFiles[1])
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('missing')
    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(false)
    expect(repo.count()).toBe(0)

    writeFileSync(seedFiles[1], '{ invalid json', 'utf-8')
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('failed')
    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(false)
    expect(repo.count()).toBe(0)

    writePackages()
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(repo.count()).toBe(2)
  })

  it('题目已创建但写 marker 失败时事务整体回滚，移除故障后可安全重试', () => {
    db.exec(`CREATE TRIGGER fail_textbook_marker BEFORE INSERT ON settings
      WHEN NEW.key = '${TAN_C_TEXTBOOK_MARKER}'
      BEGIN SELECT RAISE(ABORT, 'injected marker failure'); END`)

    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('failed')
    expect(repo.count()).toBe(0)
    expect(settings.hasMarker(TAN_C_TEXTBOOK_MARKER)).toBe(false)

    db.exec('DROP TRIGGER fail_textbook_marker')
    expect(runTextbookSeedStep(db, settings, repo, seedFiles)).toBe('seeded')
    expect(repo.count()).toBe(2)
  })

  it('打包资源从 resources 根读取，开发态从 appPath/resources 读取', () => {
    expect(resolveTextbookSeedFiles(false, tempDir, '/ignored')).toEqual(seedFiles)
    expect(resolveTextbookSeedFiles(true, '/ignored', '/packed/resources')).toEqual([
      join('/packed/resources', TAN_C_TEXTBOOK_FILES[0]),
      join('/packed/resources', TAN_C_TEXTBOOK_FILES[1])
    ])
  })
})
