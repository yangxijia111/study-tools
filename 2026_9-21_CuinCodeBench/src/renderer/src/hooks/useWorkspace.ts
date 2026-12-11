import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { LanguageId, LspDiagnostic, LspServerStatus, WorkspaceFile, WorkspaceFileInput } from '@shared/types'
import { unwrap } from '../api/client'

/**
 * v1.4 工作区 hook（docs/V1_4_DESIGN.md §1）：
 * - workspace.open 建立编辑态（含 localStorage 旧草稿一次性迁移）
 * - 编辑防抖 250ms → workspace.sync（只传变更/删除）；卸载时 flush 兜底（防编辑丢失）
 * - 订阅 lsp.diagnostics 事件（按 problemId+language 过滤）
 * - 文件增删为低频操作：立即 flush
 */

const SYNC_DEBOUNCE_MS = 250
const RECOVERY_PREFIX = 'ccbench.workspace.recovery.'

interface RecoveryOverlay {
  changed: WorkspaceFileInput[]
  removed: string[]
}

interface RecoverySnapshot {
  raw: string
  overlay: RecoveryOverlay
  durable: boolean
  revision: number
}

const syncQueues = new Map<string, Promise<void>>()
const syncFailures = new Map<string, unknown>()
const workspaceFlushers = new Set<() => void>()
const memoryRecovery = new Map<string, RecoverySnapshot>()
let recoveryRevision = 0

/** 取消各编辑器防抖，直到当前与等待期间追加的保存全部完成；失败交给关闭保护处理。 */
async function flushWorkspaces(): Promise<void> {
  for (;;) {
    for (const flush of workspaceFlushers) flush()
    const queued = [...syncQueues.values()]
    if (queued.length === 0) break
    await Promise.all(queued)
  }
  if (syncFailures.size > 0) throw syncFailures.values().next().value
}

// 使用属性契约，避免与各宿主已有的 Window 类型声明冲突；卸载后仍需等待旧工作区任务。
Object.defineProperty(window, '__studyToolsFlush', { configurable: true, value: flushWorkspaces })

function recoveryKey(problemId: string, lang: LanguageId): string {
  return `${RECOVERY_PREFIX}${problemId}.${lang}`
}

function readRecovery(key: string): RecoverySnapshot | null {
  const inMemory = memoryRecovery.get(key)
  if (inMemory !== undefined) return inMemory
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return null
    const record = value as Record<string, unknown>
    if (!Array.isArray(record.changed) || !Array.isArray(record.removed)) return null
    const changed = record.changed.filter(
      (f): f is WorkspaceFileInput => typeof f === 'object' && f !== null &&
        typeof (f as WorkspaceFileInput).path === 'string' && typeof (f as WorkspaceFileInput).content === 'string'
    )
    const removed = record.removed.filter((path): path is string => typeof path === 'string')
    const snapshot = { raw, overlay: { changed, removed }, durable: true, revision: ++recoveryRevision }
    memoryRecovery.set(key, snapshot)
    return snapshot
  } catch {
    return null
  }
}

function storeRecovery(key: string, overlay: RecoveryOverlay): RecoverySnapshot {
  const raw = JSON.stringify(overlay)
  const snapshot: RecoverySnapshot = { raw, overlay, durable: false, revision: ++recoveryRevision }
  memoryRecovery.set(key, snapshot)
  try {
    localStorage.setItem(key, raw)
    snapshot.durable = true
  } catch {
    // 存储不可用时仍尝试写磁盘；本次进程内保留恢复副本。
  }
  return snapshot
}

function saveRecovery(key: string, changed: WorkspaceFileInput[], removed: string[]): RecoverySnapshot {
  const previous = readRecovery(key)?.overlay
  const changedMap = new Map((previous?.changed ?? []).map((f) => [f.path, f]))
  const removedSet = new Set(previous?.removed ?? [])
  for (const path of removed) {
    changedMap.delete(path)
    removedSet.add(path)
  }
  for (const file of changed) {
    removedSet.delete(file.path)
    changedMap.set(file.path, file)
  }
  const overlay = { changed: [...changedMap.values()], removed: [...removedSet] }
  return storeRecovery(key, overlay)
}

function clearRecovery(key: string, expected: RecoverySnapshot | null = null): void {
  const current = readRecovery(key)
  if (expected === null ? current !== null : current?.revision !== expected.revision) return
  memoryRecovery.delete(key)
  try {
    localStorage.removeItem(key)
  } catch {
    // 磁盘已写入；不可删除的本地副本可能在下次打开时幂等重放。
  }
}

function applyRecovery(files: WorkspaceFile[], overlay: RecoveryOverlay): WorkspaceFile[] {
  const byPath = new Map(files.map((f) => [f.path, f]))
  for (const path of overlay.removed) byPath.delete(path)
  for (const file of overlay.changed) {
    const prior = byPath.get(file.path)
    byPath.set(file.path, { ...file, isEntry: prior?.isEntry ?? false })
  }
  return [...byPath.values()]
}

function enqueueOwnerTask<T>(key: string, task: () => Promise<T>): Promise<T> {
  const previous = syncQueues.get(key) ?? Promise.resolve()
  const current = previous.then(task)
  const tail = current.then(() => undefined, (error: unknown) => { syncFailures.set(key, error) })
  syncQueues.set(key, tail)
  void tail.then(() => {
    if (syncQueues.get(key) === tail) syncQueues.delete(key)
  })
  return current
}

function enqueueRecoverySync(problemId: string, lang: LanguageId, snapshot: RecoverySnapshot): Promise<void> {
  const key = recoveryKey(problemId, lang)
  return enqueueOwnerTask(key, async () => {
    await unwrap(window.api.workspaceSync(problemId, lang, snapshot.overlay.changed, snapshot.overlay.removed))
    clearRecovery(key, snapshot)
    syncFailures.delete(key)
  })
}

/** v1.3 及以前的草稿 key（迁移源；迁移成功后删除） */
export function legacyDraftKey(problemId: string, lang: LanguageId): string {
  return `ccbench.draft.${problemId}.${lang}`
}

function readLegacyDraft(problemId: string, lang: LanguageId): string | null {
  try {
    return localStorage.getItem(legacyDraftKey(problemId, lang))
  } catch {
    return null
  }
}

function clearLegacyDraft(problemId: string, lang: LanguageId): void {
  try {
    localStorage.removeItem(legacyDraftKey(problemId, lang))
  } catch {
    // 忽略（隐私模式等）
  }
}

export interface UseWorkspaceResult {
  files: WorkspaceFile[]
  activePath: string
  setActivePath: (path: string) => void
  /** 编辑当前/指定文件内容（进入防抖同步） */
  updateFile: (path: string, content: string) => void
  /** 新建附加文件（空内容）；成功返回 true */
  addFile: (path: string) => Promise<boolean>
  /** 删除附加文件（入口不可删）；成功返回 true */
  removeFile: (path: string) => Promise<boolean>
  /** 重置整个工作区（恢复 initialCode 与题目定义的附加文件） */
  resetWorkspace: () => Promise<void>
  /** path → 诊断（含空数组 = 已清空） */
  diagnostics: Record<string, LspDiagnostic[]>
  lspStatus: Record<LanguageId, LspServerStatus> | null
  error: string | null
  busy: boolean
}

export function useWorkspace(problemId: string, language: LanguageId): UseWorkspaceResult {
  const ownerToken = useMemo(() => Symbol(recoveryKey(problemId, language)), [problemId, language])
  const [files, setFiles] = useState<WorkspaceFile[]>([])
  const [activePath, setActivePath] = useState('')
  const [diagnostics, setDiagnostics] = useState<Record<string, LspDiagnostic[]>>({})
  const [lspStatus, setLspStatus] = useState<Record<LanguageId, LspServerStatus> | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [openedFor, setOpenedFor] = useState<{ problemId: string; language: LanguageId; token: symbol } | null>(null)

  /** 待同步变更（path → content）与删除（路径） */
  const pendingChanged = useRef<Map<string, string>>(new Map())
  const pendingRemoved = useRef<Set<string>>(new Set())
  const pendingAdds = useRef<Set<string>>(new Set())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const problemIdRef = useRef(problemId)
  const languageRef = useRef(language)
  const ownerRef = useRef(recoveryKey(problemId, language))
  const generationRef = useRef(0)

  // layout effect 先于旧异步回调运行，使切换后的状态更新只归属新 owner。
  useLayoutEffect(() => {
    generationRef.current += 1
    problemIdRef.current = problemId
    languageRef.current = language
    ownerRef.current = recoveryKey(problemId, language)
    return () => { ownerRef.current = '' }
  }, [problemId, language])

  const flushSync = useCallback((owner?: { problemId: string; language: LanguageId; generation: number }): void => {
    const pid = owner?.problemId ?? problemIdRef.current
    const lang = owner?.language ?? languageRef.current
    const key = recoveryKey(pid, lang)
    const generation = owner?.generation ?? generationRef.current
    const changed = [...pendingChanged.current.entries()].map(([path, content]) => ({ path, content }))
    const removed = [...pendingRemoved.current]
    if (changed.length === 0 && removed.length === 0) return
    let snapshot: RecoverySnapshot | null = null
    let job: Promise<void>
    try {
      snapshot = saveRecovery(key, changed, removed)
      job = enqueueRecoverySync(pid, lang, snapshot)
    } catch (e) {
      // 暂存失败也必须尝试落盘，不能在离开页面时直接丢弃本轮编辑。
      job = enqueueOwnerTask(key, async () => {
        await unwrap(window.api.workspaceSync(pid, lang, changed, removed))
        syncFailures.delete(key)
      })
      if (ownerRef.current === key && generationRef.current === generation) {
        setError(`无法暂存代码修改，正在尝试直接保存：${e instanceof Error ? e.message : String(e)}`)
      }
    }
    pendingChanged.current = new Map()
    pendingRemoved.current = new Set()
    void job
      .then(() => { if (ownerRef.current === key && generationRef.current === generation) setError(null) })
      .catch((e: unknown) => {
        if (ownerRef.current !== key || generationRef.current !== generation) return
        const recovery = snapshot?.durable ? '重新打开时将尝试恢复' : '修改仅保留在本次运行内存中'
        setError(`代码未保存到工作区，${recovery}：${e instanceof Error ? e.message : String(e)}`)
      })
  }, [])

  const scheduleSync = useCallback(
    (path: string, content: string): void => {
      const owner = {
        problemId: problemIdRef.current,
        language: languageRef.current,
        generation: generationRef.current
      }
      pendingRemoved.current.delete(path)
      pendingChanged.current.set(path, content)
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = setTimeout(() => {
        timer.current = null
        flushSync(owner)
      }, SYNC_DEBOUNCE_MS)
    },
    [flushSync]
  )

  // 打开工作区（problemId/language 变化）
  useEffect(() => {
    let alive = true
    if (problemId === '') return
    const generation = generationRef.current
    // 切换工作区：丢弃旧 pending 与定时器（防旧 dirty 写入新工作区）
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    pendingChanged.current = new Map()
    pendingRemoved.current = new Set()
    void (async () => {
      setError(null)
      setBusy(true)
      setDiagnostics({})
      try {
        const draft = readLegacyDraft(problemId, language)
        const opened = await enqueueOwnerTask(recoveryKey(problemId, language), () =>
          unwrap(window.api.workspaceOpen(problemId, language, draft))
        )
        if (!alive) return
        // 迁移成功：旧草稿退役（工作区成为唯一真相）
        if (draft !== null) clearLegacyDraft(problemId, language)
        const recovery = readRecovery(recoveryKey(problemId, language))
        const visible = recovery === null ? opened : applyRecovery(opened, recovery.overlay)
        setFiles(visible)
        const entry = visible.find((f) => f.isEntry)
        setActivePath(entry?.path ?? visible[0]?.path ?? '')
        setOpenedFor({ problemId, language, token: ownerToken })
        if (recovery !== null) {
          void enqueueRecoverySync(problemId, language, recovery)
            .then(() => { if (alive) setError(null) })
            .catch((e: unknown) => {
              if (alive) setError(`代码未保存到工作区，重新打开时将尝试恢复：${e instanceof Error ? e.message : String(e)}`)
            })
        }
        void window.api.lspStatus().then((res) => {
          if (alive && res.ok) setLspStatus(res.data)
        })
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e))
      } finally {
        if (alive) setBusy(false)
      }
    })()
    return () => {
      alive = false
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      flushSync({ problemId, language, generation })
    }
  }, [problemId, language, ownerToken, flushSync])

  useEffect(() => {
    const flush = (): void => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
      flushSync()
    }
    workspaceFlushers.add(flush)
    return () => { workspaceFlushers.delete(flush) }
  }, [flushSync])

  // 诊断订阅（唯一事件通道）
  useEffect(() => {
    if (problemId === '') return
    const unsubscribe = window.api.onLspDiagnostics((event) => {
      if (event.problemId !== problemId || event.language !== language) return
      setDiagnostics((prev) => ({ ...prev, [event.path]: event.diagnostics }))
    })
    return unsubscribe
  }, [problemId, language])

  const updateFile = useCallback(
    (path: string, content: string): void => {
      setFiles((prev) => prev.map((f) => (f.path === path ? { ...f, content } : f)))
      scheduleSync(path, content)
    },
    [scheduleSync]
  )

  const addFile = useCallback(
    async (path: string): Promise<boolean> => {
      const key = recoveryKey(problemId, language)
      const generation = generationRef.current
      if (ownerRef.current !== key || openedFor?.problemId !== problemId ||
        openedFor.language !== language || openedFor.token !== ownerToken) return false
      const pathKey = path.toLowerCase()
      const pendingKey = `${generation}\0${key}\0${pathKey}`
      if (files.some((f) => f.path.toLowerCase() === pathKey) || pendingAdds.current.has(pendingKey)) {
        setError(`文件已存在：${path}`)
        return false
      }
      pendingAdds.current.add(pendingKey)
      setBusy(true)
      flushSync({ problemId, language, generation })
      try {
        await enqueueOwnerTask(key, async () => {
          await unwrap(window.api.workspaceSync(problemId, language, [{ path, content: '' }], []))
        })
        const snapshot = saveRecovery(key, [{ path, content: '' }], [])
        void enqueueRecoverySync(problemId, language, snapshot).catch((e: unknown) => {
          if (ownerRef.current === key && generationRef.current === generation) {
            setError(e instanceof Error ? e.message : String(e))
          }
        })
        if (ownerRef.current === key && generationRef.current === generation) {
          setFiles((prev) => [...prev, { path, content: '', isEntry: false }])
          setActivePath(path)
        }
        return true
      } catch (e) {
        if (ownerRef.current === key && generationRef.current === generation) setError(e instanceof Error ? e.message : String(e))
        return false
      } finally {
        pendingAdds.current.delete(pendingKey)
        if (ownerRef.current === key && generationRef.current === generation) setBusy(false)
      }
    },
    [problemId, language, ownerToken, openedFor, files, flushSync]
  )

  const removeFile = useCallback(
    async (path: string): Promise<boolean> => {
      const key = recoveryKey(problemId, language)
      const generation = generationRef.current
      if (ownerRef.current !== key || openedFor?.problemId !== problemId ||
        openedFor.language !== language || openedFor.token !== ownerToken) return false
      setBusy(true)
      flushSync({ problemId, language, generation })
      try {
        await enqueueOwnerTask(key, async () => {
          await unwrap(window.api.workspaceSync(problemId, language, [], [path]))
        })
        const snapshot = saveRecovery(key, [], [path])
        void enqueueRecoverySync(problemId, language, snapshot).catch((e: unknown) => {
          if (ownerRef.current === key && generationRef.current === generation) {
            setError(e instanceof Error ? e.message : String(e))
          }
        })
        if (ownerRef.current === key && generationRef.current === generation) {
          pendingChanged.current.delete(path)
          setFiles((prev) => prev.filter((f) => f.path !== path))
          setActivePath((cur) => {
            if (cur !== path) return cur
            const rest = files.filter((f) => f.path !== path)
            return rest[0]?.path ?? ''
          })
          setDiagnostics((prev) => {
            const next = { ...prev }
            delete next[path]
            return next
          })
        }
        return true
      } catch (e) {
        if (ownerRef.current === key && generationRef.current === generation) setError(e instanceof Error ? e.message : String(e))
        return false
      } finally {
        if (ownerRef.current === key && generationRef.current === generation) setBusy(false)
      }
    },
    [problemId, language, ownerToken, openedFor, files, flushSync]
  )

  const resetWorkspace = useCallback(async (): Promise<void> => {
    const key = recoveryKey(problemId, language)
    const generation = generationRef.current
    if (ownerRef.current !== key || openedFor?.problemId !== problemId ||
      openedFor.language !== language || openedFor.token !== ownerToken) return
    setBusy(true)
    const changedBeforeReset = pendingChanged.current
    const removedBeforeReset = pendingRemoved.current
    let recoveryBeforeReset: RecoverySnapshot | null
    try {
      const changed = [...changedBeforeReset.entries()].map(([path, content]) => ({ path, content }))
      const removed = [...removedBeforeReset]
      recoveryBeforeReset = changed.length > 0 || removed.length > 0
        ? saveRecovery(key, changed, removed)
        : readRecovery(key)
    } catch (e) {
      setError(`无法暂存重置前的修改：${e instanceof Error ? e.message : String(e)}`)
      setBusy(false)
      return
    }
    if (timer.current !== null) clearTimeout(timer.current)
    timer.current = null
    pendingChanged.current = new Map()
    pendingRemoved.current = new Set()
    try {
      const opened = await enqueueOwnerTask(key, () => unwrap(window.api.workspaceReset(problemId, language)))
      clearRecovery(key, recoveryBeforeReset)
      syncFailures.delete(key)
      if (ownerRef.current === key && generationRef.current === generation) {
        setFiles(opened)
        const entry = opened.find((f) => f.isEntry)
        setActivePath(entry?.path ?? opened[0]?.path ?? '')
        setDiagnostics({})
      }
    } catch (e) {
      if (ownerRef.current === key && generationRef.current === generation) {
        pendingChanged.current = changedBeforeReset
        pendingRemoved.current = removedBeforeReset
        setError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (ownerRef.current === key && generationRef.current === generation) setBusy(false)
    }
  }, [problemId, language, ownerToken, openedFor])

  const ready = openedFor?.problemId === problemId && openedFor.language === language &&
    openedFor.token === ownerToken

  return {
    files: ready ? files : [],
    activePath: ready ? activePath : '',
    setActivePath,
    updateFile,
    addFile,
    removeFile,
    resetWorkspace,
    diagnostics,
    lspStatus,
    error,
    busy: busy || !ready
  }
}
