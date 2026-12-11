import { existsSync } from 'fs'
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'fs/promises'
import { join, dirname, isAbsolute, relative, resolve, sep } from 'path'
import { randomUUID } from 'crypto'
import { MAX_WORKSPACE_FILES, SOURCE_FILENAMES, WORKSPACE_RESERVED_NAMES } from '@shared/constants'
import { problemIdSchema } from '@shared/schemas'
import { safeJoinWithin, validateFileSet, validateWorkspacePath } from '@shared/workspace-path'
import type { LanguageId, ProblemDetail, WorkspaceFile, WorkspaceFileInput } from '@shared/types'
import { AppError } from '../lib/app-error'
import { logger } from '../lib/logger'
import type { LspService } from './lsp-service'
import type { ProblemService } from './index'

/**
 * 工作区服务（docs/V1_4_DESIGN.md §1）：每题每语言的磁盘编辑态真相。
 * - {dataDir}/workspaces/{problemId}/{language}/，入口 = SOURCE_FILENAMES
 * - seed-on-open：仅补种缺失文件（入口 ← draft（localStorage 迁移）或 initialCode）；
 *   已存在的工作区文件一律保留（solver 编辑态优先）
 * - 判题输入永远由 renderer 显式传入（本服务只服务 LSP 与编辑态，判题不读工作区）
 * - 不进 ServiceContext、不持 DB 引用；problems 经函数取值（防备份换库 stale）
 */

/** 目录内非用户文件（判题产物/缓存/LSP 基础设施） */
const EXCLUDED_FILES = new Set([...WORKSPACE_RESERVED_NAMES, 'app.exe', '__pycache__'])
const DELETED_DEFINITIONS_FILE = '.ccb-deleted-definitions.json'
const DELETED_DEFINITIONS_MAX_BYTES = 8 * 1024

export class WorkspaceService {
  private readonly workspaceQueues = new Map<string, Promise<void>>()
  private readonly workspaceFailures = new Map<string, unknown>()

  constructor(
    private readonly dataDir: string,
    private readonly lsp: LspService,
    private readonly problems: () => ProblemService
  ) {}

  /** 同一工作区的 open/sync/reset 串行执行，避免两个 sync 丢失彼此的删除记录。 */
  private enqueueWorkspace<T>(dir: string, task: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? dir.toLowerCase() : dir
    const previous = this.workspaceQueues.get(key) ?? Promise.resolve()
    const run = previous.then(task, task)
    const tail = run.then(
      () => { this.workspaceFailures.delete(key) },
      (error: unknown) => { this.workspaceFailures.set(key, error) }
    )
    this.workspaceQueues.set(key, tail)
    void tail.then(() => {
      if (this.workspaceQueues.get(key) === tail) this.workspaceQueues.delete(key)
    })
    return run
  }

  /** 等待所有语言工作区排空；串行尾部继续运行，但保存屏障不能吞掉最后的失败。 */
  async drain(): Promise<void> {
    while (this.workspaceQueues.size > 0) await Promise.all([...this.workspaceQueues.values()])
    if (this.workspaceFailures.size > 0) throw this.workspaceFailures.values().next().value
  }

  workspaceDir(problemId: string, language: LanguageId): string {
    // problemId 可经备份进入数据库，不能假定它一定是本进程生成的 UUID。
    // 先限制为单个路径段，再检查规范化结果确实在工作区根内。
    if (!problemIdSchema.safeParse(problemId).success) {
      throw new AppError('invalid_path', `非法题目 ID: ${problemId}`)
    }
    const root = resolve(this.dataDir, 'workspaces')
    const dir = resolve(root, problemId, language)
    const rel = relative(root, dir)
    if (rel === '' || rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new AppError('invalid_path', `工作区路径越界: ${problemId}`)
    }
    return dir
  }

  /** 拒绝工作区根以下任何符号链接/junction，防止磁盘上的链接把读写带出数据目录。 */
  private async assertNoWorkspaceLinks(target: string): Promise<void> {
    const root = resolve(this.dataDir, 'workspaces')
    const rel = relative(root, resolve(target))
    if (rel === '..' || rel.startsWith(`..${sep}`) || isAbsolute(rel)) {
      throw new AppError('invalid_path', '工作区路径越界')
    }
    let current = root
    for (const segment of ['', ...rel.split(sep).filter(Boolean)]) {
      if (segment !== '') current = join(current, segment)
      try {
        if ((await lstat(current)).isSymbolicLink()) {
          throw new AppError('invalid_path', `工作区不允许符号链接: ${current}`)
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      }
    }
  }

  /** 递归删除前检查所有后代，明确拒绝指向其他目录的符号链接/junction。 */
  private async assertNoLinksInTree(target: string): Promise<void> {
    let info
    try {
      info = await lstat(target)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return
      throw err
    }
    if (info.isSymbolicLink()) throw new AppError('invalid_path', `工作区不允许符号链接: ${target}`)
    if (!info.isDirectory()) return
    for (const name of await readdir(target)) {
      await this.assertNoLinksInTree(join(target, name))
    }
  }

  private validateWorkspaceFiles(language: LanguageId, files: WorkspaceFile[]): void {
    const extras = files.filter((f) => !f.isEntry).map((f) => ({ path: f.path, content: f.content }))
    const validation = validateFileSet(language, extras)
    if (!validation.ok) {
      throw new AppError('validation', `工作区文件集不合法：${validation.issues.map((i) => i.reason).join('；')}`)
    }
  }

  /**
   * 打开（或切换到）工作区：补种缺失入口文件与题目定义附加文件 → 通知 LSP → 返回全量文件。
   * draft：renderer 的 localStorage 旧草稿（一次性迁移；工作区已有内容时以磁盘为准）。
   */
  async open(problemId: string, language: LanguageId, draft: string | null): Promise<WorkspaceFile[]> {
    return this.enqueueWorkspace(this.workspaceDir(problemId, language), () => this.doOpen(problemId, language, draft))
  }

  private async doOpen(problemId: string, language: LanguageId, draft: string | null): Promise<WorkspaceFile[]> {
    const problem = this.problems().get(problemId)
    if (problem === null) throw new AppError('not_found', `题目不存在: ${problemId}`)
    const dir = this.workspaceDir(problemId, language)
    await this.assertNoWorkspaceLinks(dir)
    await mkdir(dir, { recursive: true })
    const entryPath = join(dir, SOURCE_FILENAMES[language])
    await this.assertNoWorkspaceLinks(entryPath)
    if (!existsSync(entryPath)) {
      await writeFile(entryPath, draft ?? problem.initialCode[language] ?? '', 'utf8')
    }
    const storedDeletions = await this.readDeletedDefinitions(dir, language)
    const currentDefinitions = definitionKeys(problem.files, language)
    const deletedDefinitions = new Set([...storedDeletions].filter((key) => currentDefinitions.has(key)))
    if (!sameStringSet(storedDeletions, deletedDefinitions)) {
      await this.writeDeletedDefinitions(dir, deletedDefinitions)
    }
    await this.seedDefinitionFiles(dir, language, problem.files, deletedDefinitions)
    const files = await this.list(problemId, language)
    this.validateWorkspaceFiles(language, files)
    await this.lsp.openWorkspace(
      problemId,
      language,
      dir,
      files.map((f) => ({ path: f.path, content: f.content }))
    )
    return files
  }

  /** 增量同步（renderer 防抖后调用）：写变更/删移除 → LSP didChange/didClose */
  async sync(
    problemId: string,
    language: LanguageId,
    changed: WorkspaceFileInput[],
    removed: string[]
  ): Promise<void> {
    return this.enqueueWorkspace(this.workspaceDir(problemId, language), () =>
      this.doSync(problemId, language, changed, removed)
    )
  }

  private async doSync(
    problemId: string,
    language: LanguageId,
    changed: WorkspaceFileInput[],
    removed: string[]
  ): Promise<void> {
    const dir = this.workspaceDir(problemId, language)
    const problem = this.problems().get(problemId)
    if (problem === null) throw new AppError('not_found', `题目不存在: ${problemId}`)
    await this.assertNoWorkspaceLinks(dir)
    const entry = SOURCE_FILENAMES[language]
    const changes: { file: WorkspaceFileInput; target: string }[] = []
    const removals: { path: string; target: string }[] = []
    for (const file of changed) {
      // 先预检整个批次，避免前几个文件已写入后才发现后续路径非法。
      if (file.path !== entry) {
        const v = validateWorkspacePath(file.path, language)
        if (!v.ok) throw new AppError('invalid_path', `非法文件路径 ${file.path}：${v.reason}`)
      }
      const rel = safeJoinWithin(file.path)
      if (rel === null) throw new AppError('invalid_path', `路径逃逸被拒绝: ${file.path}`)
      const target = join(dir, rel)
      await this.assertNoWorkspaceLinks(target)
      changes.push({ file, target })
    }
    for (const path of removed) {
      if (path === entry) throw new AppError('invalid_path', '入口文件不可删除')
      const v = validateWorkspacePath(path, language)
      if (!v.ok) throw new AppError('invalid_path', `非法文件路径 ${path}：${v.reason}`)
      const rel = safeJoinWithin(path)
      if (rel === null) throw new AppError('invalid_path', `路径逃逸被拒绝: ${path}`)
      const target = join(dir, rel)
      await this.assertNoWorkspaceLinks(target)
      removals.push({ path, target })
    }

    const projected = new Map((await this.list(problemId, language)).map((f) => [f.path, f]))
    for (const { file } of changes) {
      projected.set(file.path, { path: file.path, content: file.content, isEntry: file.path === entry })
    }
    for (const { path } of removals) projected.delete(path)
    this.validateWorkspaceFiles(language, [...projected.values()])

    const currentDefinitions = definitionKeys(problem.files, language)
    const storedDeletions = await this.readDeletedDefinitions(dir, language)
    const deleted = new Set([...storedDeletions].filter((key) => currentDefinitions.has(key)))
    const beforeRemovals = new Set(deleted)
    for (const { path } of removals) {
      const key = path.toLowerCase()
      if (currentDefinitions.has(key)) beforeRemovals.add(key)
    }
    // 删除意图先落盘；元数据写入失败时原文件仍在，调用也会报错。
    if (!sameStringSet(storedDeletions, beforeRemovals)) {
      await this.writeDeletedDefinitions(dir, beforeRemovals)
    }

    for (const { file, target } of changes) {
      await mkdir(dirname(target), { recursive: true })
      await this.assertNoWorkspaceLinks(target)
      await writeFile(target, file.content, 'utf8')
    }
    for (const { target } of removals) {
      await rm(target, { force: true })
    }
    const finalDeleted = new Set(beforeRemovals)
    for (const { file } of changes) {
      const key = file.path.toLowerCase()
      if (currentDefinitions.has(key)) finalDeleted.delete(key)
    }
    for (const { path } of removals) {
      const key = path.toLowerCase()
      if (currentDefinitions.has(key)) finalDeleted.add(key)
    }
    // 重建文件成功后才清除删除记录；崩溃时优先保留用户写入的内容。
    if (!sameStringSet(beforeRemovals, finalDeleted)) {
      await this.writeDeletedDefinitions(dir, finalDeleted)
    }
    this.lsp.syncDocs(problemId, language, dir, changed, removed)
  }

  /** 重置：清空目录 → 恢复 initialCode 入口 → LSP 重挂（folder 相同，幂等） */
  async reset(problemId: string, language: LanguageId): Promise<WorkspaceFile[]> {
    return this.enqueueWorkspace(this.workspaceDir(problemId, language), () => this.doReset(problemId, language))
  }

  private async doReset(problemId: string, language: LanguageId): Promise<WorkspaceFile[]> {
    const problem = this.problems().get(problemId)
    if (problem === null) throw new AppError('not_found', `题目不存在: ${problemId}`)
    const dir = this.workspaceDir(problemId, language)
    await this.assertNoWorkspaceLinks(dir)
    await this.assertNoLinksInTree(dir)
    await rm(dir, { recursive: true, force: true })
    await mkdir(dir, { recursive: true })
    const entryPath = join(dir, SOURCE_FILENAMES[language])
    await this.assertNoWorkspaceLinks(entryPath)
    await writeFile(entryPath, problem.initialCode[language] ?? '', 'utf8')
    await this.seedDefinitionFiles(dir, language, problem.files)
    const files = await this.list(problemId, language)
    this.validateWorkspaceFiles(language, files)
    await this.lsp.openWorkspace(
      problemId,
      language,
      dir,
      files.map((f) => ({ path: f.path, content: f.content }))
    )
    return files
  }

  /** 删除题目时清理其全部工作区（best-effort） */
  async removeProblem(problemId: string): Promise<void> {
    try {
      const root = resolve(this.dataDir, 'workspaces')
      // 任取一个合法语言来验证题目 ID，然后只删除该题目录。
      this.workspaceDir(problemId, 'c')
      const dir = join(root, problemId)
      await this.assertNoWorkspaceLinks(dir)
      await this.assertNoLinksInTree(dir)
      await rm(dir, { recursive: true, force: true })
    } catch (err) {
      logger.warn('工作区清理失败', err instanceof Error ? err.message : String(err))
    }
  }

  private async readDeletedDefinitions(dir: string, language: LanguageId): Promise<Set<string>> {
    const path = join(dir, DELETED_DEFINITIONS_FILE)
    await this.assertNoWorkspaceLinks(path)
    let info
    try {
      info = await lstat(path)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return new Set()
      throw err
    }
    if (!info.isFile() || info.size > DELETED_DEFINITIONS_MAX_BYTES) {
      throw new AppError('validation', '工作区删除记录损坏')
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await readFile(path, 'utf8'))
    } catch {
      throw new AppError('validation', '工作区删除记录损坏')
    }
    if (parsed === null || typeof parsed !== 'object') throw new AppError('validation', '工作区删除记录损坏')
    const record = parsed as { version?: unknown; deleted?: unknown }
    if (record.version !== 1 || !Array.isArray(record.deleted) || record.deleted.length > MAX_WORKSPACE_FILES * 4) {
      throw new AppError('validation', '工作区删除记录损坏')
    }
    const result = new Set<string>()
    for (const value of record.deleted) {
      if (typeof value !== 'string' || !validateWorkspacePath(value, language).ok) {
        throw new AppError('validation', '工作区删除记录损坏')
      }
      result.add(value.toLowerCase())
    }
    return result
  }

  private async writeDeletedDefinitions(dir: string, deleted: Set<string>): Promise<void> {
    const path = join(dir, DELETED_DEFINITIONS_FILE)
    const temp = `${path}.${randomUUID()}.tmp`
    const body = JSON.stringify({ version: 1, deleted: [...deleted].sort() })
    if (deleted.size > MAX_WORKSPACE_FILES || Buffer.byteLength(body, 'utf8') > DELETED_DEFINITIONS_MAX_BYTES) {
      throw new AppError('validation', '工作区删除记录超出大小限制')
    }
    await this.assertNoWorkspaceLinks(path)
    await this.assertNoWorkspaceLinks(temp)
    let created = false
    try {
      await writeFile(temp, body, { encoding: 'utf8', flag: 'wx' })
      created = true
      await this.assertNoWorkspaceLinks(path)
      await rename(temp, path)
    } finally {
      if (created) await rm(temp, { force: true })
    }
  }

  /** 首次打开只补缺失且未被用户删除的文件；重置删空目录后恢复全部定义文件。 */
  private async seedDefinitionFiles(
    dir: string,
    language: LanguageId,
    definitions: ProblemDetail['files'],
    deleted: Set<string> = new Set()
  ): Promise<void> {
    for (const def of definitions.filter((f) => f.language === language)) {
      if (deleted.has(def.path.toLowerCase())) continue
      const valid = validateWorkspacePath(def.path, language)
      if (!valid.ok) continue // 旧数据异常时跳过，避免写入工作区外或保留文件
      const rel = safeJoinWithin(def.path)
      if (rel === null) continue
      const target = join(dir, rel)
      await this.assertNoWorkspaceLinks(target)
      if (!existsSync(target)) {
        await mkdir(dirname(target), { recursive: true })
        await this.assertNoWorkspaceLinks(target)
        await writeFile(target, def.content, 'utf8')
      }
    }
  }

  /** 全量文件列表（排除判题产物/缓存/保留名；入口排首位） */
  private async list(problemId: string, language: LanguageId): Promise<WorkspaceFile[]> {
    const dir = this.workspaceDir(problemId, language)
    const entry = SOURCE_FILENAMES[language]
    const out: WorkspaceFile[] = []
    const walk = async (rel: string): Promise<void> => {
      let entries: string[]
      try {
        entries = await readdir(join(dir, rel))
      } catch {
        return
      }
      for (const name of entries.sort()) {
        if (EXCLUDED_FILES.has(name) || name.startsWith('.')) continue
        const relPath = rel === '' ? name : `${rel}/${name}`
        let st
        try {
          st = await lstat(join(dir, relPath))
        } catch {
          continue
        }
        if (st.isSymbolicLink()) continue
        if (st.isDirectory()) {
          await walk(relPath)
        } else {
          out.push({
            path: relPath,
            content: await readFile(join(dir, relPath), 'utf8'),
            isEntry: relPath === entry
          })
        }
      }
    }
    await walk('')
    // 入口固定首位（UI Tab 顺序稳定）
    out.sort((a, b) => (a.isEntry === b.isEntry ? a.path.localeCompare(b.path) : a.isEntry ? -1 : 1))
    return out
  }
}

function sameStringSet(a: Set<string>, b: Set<string>): boolean {
  return a.size === b.size && [...a].every((value) => b.has(value))
}

function definitionKeys(definitions: ProblemDetail['files'], language: LanguageId): Set<string> {
  return new Set(definitions.filter((f) => f.language === language).map((f) => f.path.toLowerCase()))
}
