/** 工作台适配入口：复用原数据库、服务、IPC、判题与智能编辑，窗口由工作台管理。 */
import type { WebContents } from 'electron'
import { logger } from './lib/logger'
import { registerIpcHandlers } from './ipc/register'
import { getDataDir } from './ipc'
import { openDatabase } from './db/connection'
import { initServices, getServices, closeServices } from './services'
import { ToolchainService } from './services/toolchain-service'
import type { BundledToolchains } from './runner/detect'
import { JudgeService } from './services/judge-service'
import { loadSeedProblems, resolveSeedFile } from './seed/seed'
import { runLearningSeedStep, resolveLearningSeedFile } from './learning/learning-seed'
import { resolveTextbookSeedFiles, runTextbookSeedStep } from './seed/textbook-seed'
import { ProblemRepository } from './db/repositories/problem-repository'
import { LearningRepository } from './db/repositories/learning-repository'
import { LEARNING_V2_MAPPED_KEY, LEARNING_SEED_V2_KEY } from './db/repositories/settings-repository'
import { cleanLegacyTempDirs } from './runner/temp-dir'
import { killAllActiveProcesses } from './runner/dispatch'
import { configureLauncherContext } from './runner/resolve-launcher'
import { configureLspPathContext } from './lsp/pyright-resolve'
import { LspService } from './services/lsp-service'
import { WorkspaceService } from './services/workspace-service'
import { recoverRestoreJournal } from './backup/restore-coordinator'
import { registerTrustedSender, pushToTrustedWindows } from './ipc/validate-sender'
import { LSP_DIAGNOSTICS_CHANNEL } from '@shared/ipc'

export function startStudyBackend(modulePath: string, bundled?: BundledToolchains): {
  trust: (wc: WebContents) => void
  drain: () => Promise<void>
  shutdown: () => Promise<void>
  detectToolchains: () => ReturnType<ToolchainService['detectAll']>
} {
  // 工作台的发布目录保留模块结构；资源与依赖均相对模块路径解析。
  const pathContext = { isPackaged: false, resourcesPath: modulePath, appPath: modulePath }
  configureLauncherContext(pathContext)
  configureLspPathContext(pathContext)
  recoverRestoreJournal(getDataDir())
  const db = openDatabase({ dataDir: getDataDir() })
  const services = initServices(db)
  if (!services.settings.hasSeeded()) {
    const seeds = loadSeedProblems(resolveSeedFile(false, modulePath, modulePath))
    if (seeds.length === 0) throw new Error('内置题库文件缺失，无法初始化编程练习。')
    for (const seed of seeds) services.problems.create(seed, true)
    services.settings.markSeeded()
    logger.info('工作台题库已初始化', `${seeds.length} 题`)
  }
  // 独立一次性升级：新库及已有题库用户都只补灌一次，失败不影响工作台启动。
  runTextbookSeedStep(
    db,
    services.settings,
    new ProblemRepository(db),
    resolveTextbookSeedFiles(false, modulePath, modulePath)
  )
  const learning = new LearningRepository(db)
  const learningFile = resolveLearningSeedFile(false, modulePath, modulePath)
  runLearningSeedStep(services.settings, learning, LEARNING_V2_MAPPED_KEY, learningFile)
  runLearningSeedStep(services.settings, learning, LEARNING_SEED_V2_KEY, learningFile)
  const toolchains = new ToolchainService(() => getServices().settings.get().manualToolchains, bundled)
  const judge = new JudgeService(toolchains, () => getServices())
  const lsp = new LspService({
    toolchains,
    settings: () => getServices().settings.get(),
    pushEvent: (event) => pushToTrustedWindows(LSP_DIAGNOSTICS_CHANNEL, event)
  })
  const workspace = new WorkspaceService(getDataDir(), lsp, () => getServices().problems)
  registerIpcHandlers({ toolchains, judge, workspace, lsp, learningSeedFile: learningFile })
  void cleanLegacyTempDirs().catch((err: unknown) => logger.warn('临时目录清理失败', String(err)))
  let closed = false
  let shutdownPromise: Promise<void> | null = null
  const drain = async (): Promise<void> => {
    await judge.drain()
    await workspace.drain()
  }
  return {
    trust: registerTrustedSender,
    detectToolchains: () => toolchains.detectAll(true),
    drain,
    shutdown: () => {
      if (closed) return Promise.resolve()
      if (shutdownPromise !== null) return shutdownPromise
      shutdownPromise = (async () => {
        // 排队任务仍可能查询题库或写入判题结果；等它们结束后才关闭 WAL 数据库。
        await drain()
        killAllActiveProcesses()
        lsp.shutdown()
        closeServices()
        closed = true
      })().catch((error: unknown) => {
        shutdownPromise = null
        throw error
      })
      return shutdownPromise
    }
  }
}
