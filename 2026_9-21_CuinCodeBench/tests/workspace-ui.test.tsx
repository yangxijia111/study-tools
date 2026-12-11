// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { PracticeView } from '../src/renderer/src/views/PracticeView'
import { useWorkspace, legacyDraftKey } from '../src/renderer/src/hooks/useWorkspace'
import { useApiData } from '../src/renderer/src/api/client'
import { installApiMock, ok } from './helpers/renderer-api-mock'
import type { AppApi } from '../src/shared/ipc'
import type { IpcResult } from '../src/shared/ipc'
import type { LanguageId, ProblemDetail, WorkspaceFile } from '../src/shared/types'

/**
 * v1.4 P5：工作区 hook 与练习页集成（docs/V1_4_DESIGN.md §1/§9）。
 * window.api 用代理 mock；诊断经事件订阅回放。
 */

const entryFile: WorkspaceFile = { path: 'main.py', content: 'print("hi")\n', isEntry: true }
const utilFile: WorkspaceFile = { path: 'util.py', content: 'def add(a, b):\n    return a + b\n', isEntry: false }

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function makeProblem(): ProblemDetail {
  return {
    id: 'p1',
    title: '两数之和',
    description: '输入两个数，输出和',
    difficulty: 'easy',
    tags: [],
    inputDesc: '两个整数',
    outputDesc: '一个整数',
    samples: [],
    initialCode: { c: '', cpp: '', python: 'print("hi")\n' },
    isBuiltin: true,
    createdAt: 0,
    updatedAt: 0,
    testCases: [],
    files: []
  }
}

let apiImpl: Partial<Record<keyof AppApi, unknown>>
let diagnosticsCb: ((e: never) => void) | null = null

beforeEach(() => {
  localStorage.clear()
  diagnosticsCb = null
  apiImpl = {
    getProblem: () => Promise.resolve(ok(makeProblem())),
    getSettings: () =>
      Promise.resolve(
        ok({ fontSize: 14, tabSize: 4, wordWrap: false, manualToolchains: {}, judgeTimeoutDefaultMs: 5000, manualClangdPath: '' })
      ),
    listProblems: () => Promise.resolve(ok([])),
    getProblemKnowledgePoints: () => Promise.resolve(ok([])),
    workspaceOpen: vi.fn(() => Promise.resolve(ok([entryFile, utilFile]))),
    workspaceSync: vi.fn(() => Promise.resolve(ok(undefined))),
    workspaceReset: vi.fn(() => Promise.resolve(ok([entryFile]))),
    lspStatus: () =>
      Promise.resolve(
        ok({
          c: { server: 'none', state: 'degraded' },
          cpp: { server: 'none', state: 'degraded' },
          python: { server: 'pyright', state: 'ready' }
        })
      ),
    lspComplete: () => Promise.resolve(ok([{ label: 'print_x' }])),
    lspHover: () => Promise.resolve(ok(null)),
    judgeSubmit: vi.fn(() =>
      Promise.resolve(
        ok({ submissionId: 's1', status: 'accepted', passedCount: 1, totalCount: 1, durationMs: 10, compile: null, cases: [], problemStats: { problemId: 'p1', attempts: 1, acceptedCount: 1, firstAcceptedAt: 1, lastAttemptAt: 1 } })
      )
    ),
    onLspDiagnostics: (cb: (e: never) => void) => {
      diagnosticsCb = cb
      return () => {
        diagnosticsCb = null
      }
    }
  }
  installApiMock(apiImpl)
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('useApiData', () => {
  it('重新筛选时立即进入加载态并忽略旧请求', async () => {
    const pending = deferred<IpcResult<string>>()
    const { result, rerender } = renderHook(({ id }) => useApiData(() => id === 'slow' ? pending.promise : Promise.resolve(ok(id)), [id]), { initialProps: { id: 'first' } })
    await waitFor(() => expect(result.current.data).toBe('first'))
    rerender({ id: 'slow' })
    expect(result.current.loading).toBe(true)
    rerender({ id: 'latest' })
    await waitFor(() => expect(result.current.data).toBe('latest'))
    await act(async () => { pending.resolve(ok('stale')); await pending.promise })
    expect(result.current.data).toBe('latest')
    expect(result.current.loading).toBe(false)
  })
  it('依赖变化后请求成功会清除上次失败提示', async () => {
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useApiData(
        () => Promise.resolve(id === 'first'
          ? { ok: false as const, code: 'io_error', message: '首次请求失败' }
          : ok(id)),
        [id]
      ),
      { initialProps: { id: 'first' } }
    )
    await waitFor(() => expect(result.current.error).toBe('首次请求失败'))
    rerender({ id: 'second' })
    await waitFor(() => expect(result.current.data).toBe('second'))
    expect(result.current.error).toBeNull()
  })
})

describe('useWorkspace', () => {
  it('关闭屏障立即保存最后一次编辑，并等待前后两次异步保存', async () => {
    const first = deferred<IpcResult<void>>()
    const last = deferred<IpcResult<void>>()
    apiImpl['workspaceSync'] = vi.fn()
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(last.promise)
    const { result } = renderHook(() => useWorkspace('flush-last', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    act(() => result.current.updateFile('main.py', 'first edit'))
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))
    act(() => result.current.updateFile('main.py', 'last edit'))

    const flush = Reflect.get(window, '__studyToolsFlush') as (() => Promise<void>) | undefined
    expect(flush).toBeTypeOf('function')
    let finished = false
    const saving = flush!().then(() => { finished = true })
    await act(async () => { first.resolve(ok(undefined)); await first.promise })
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(2))
    expect(apiImpl['workspaceSync']).toHaveBeenLastCalledWith('flush-last', 'python', [
      { path: 'main.py', content: 'last edit' }
    ], [])
    expect(finished).toBe(false)
    await act(async () => { last.resolve(ok(undefined)); await saving })
    expect(finished).toBe(true)
    expect(localStorage.getItem('ccbench.workspace.recovery.flush-last.python')).toBeNull()
  })

  it('关闭屏障传播保存失败并保留恢复副本，重试编辑保存后才能通过', async () => {
    apiImpl['workspaceSync'] = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'io_error', message: '关闭保存失败' })
      .mockResolvedValueOnce(ok(undefined))
    const { result } = renderHook(() => useWorkspace('flush-failure', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    act(() => result.current.updateFile('main.py', 'retain last edit'))
    const flush = Reflect.get(window, '__studyToolsFlush') as (() => Promise<void>) | undefined
    expect(flush).toBeTypeOf('function')
    await act(async () => { await expect(flush!()).rejects.toThrow('关闭保存失败') })
    expect(localStorage.getItem('ccbench.workspace.recovery.flush-failure.python')).toContain('retain last edit')
    await expect(flush!()).rejects.toThrow('关闭保存失败')
    act(() => result.current.updateFile('main.py', 'retry last edit'))
    await act(async () => { await flush!() })
    expect(localStorage.getItem('ccbench.workspace.recovery.flush-failure.python')).toBeNull()
  })

  it('关闭屏障等待切走题目后仍在保存的旧工作区', async () => {
    const oldSave = deferred<IpcResult<void>>()
    apiImpl['workspaceSync'] = vi.fn(() => oldSave.promise)
    const hook = renderHook(() => useWorkspace('flush-unmounted', 'python'))
    await waitFor(() => expect(hook.result.current.files).toHaveLength(2))
    act(() => hook.result.current.updateFile('main.py', 'old owner edit'))
    hook.unmount()
    const flush = Reflect.get(window, '__studyToolsFlush') as (() => Promise<void>) | undefined
    expect(flush).toBeTypeOf('function')
    let finished = false
    const saving = flush!().then(() => { finished = true })
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))
    expect(finished).toBe(false)
    oldSave.resolve(ok(undefined))
    await saving
    expect(finished).toBe(true)
  })

  it('open → files/activePath；LSP 状态加载', async () => {
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    expect(result.current.activePath).toBe('main.py')
    await waitFor(() => expect(result.current.lspStatus?.python?.server).toBe('pyright'))
  })

  it('localStorage 旧草稿一次性迁移（open 携带 → 成功后清除）', async () => {
    localStorage.setItem(legacyDraftKey('p1', 'python'), 'OLD_DRAFT')
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    expect(apiImpl['workspaceOpen']).toHaveBeenCalledWith('p1', 'python', 'OLD_DRAFT')
    expect(localStorage.getItem(legacyDraftKey('p1', 'python'))).toBeNull()
    expect(result.current.files[0]?.content).toBe('print("hi")\n')
  })

  it('编辑 → 防抖 sync 只传变更文件', async () => {
    vi.useFakeTimers()
    try {
      const { result } = renderHook(() => useWorkspace('p1', 'python'))
      // open 先完成（fake timers 下 promise 微任务仍执行）
      await vi.waitFor(() => expect(result.current.files).toHaveLength(2))
      act(() => {
        result.current.updateFile('main.py', 'print("edited")\n')
        result.current.updateFile('main.py', 'print("edited2")\n')
      })
      // 防抖窗口内不触发
      expect(apiImpl['workspaceSync']).not.toHaveBeenCalled()
      act(() => {
        vi.advanceTimersByTime(260)
      })
      await vi.waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalled())
      expect(apiImpl['workspaceSync']).toHaveBeenCalledWith('p1', 'python', [{ path: 'main.py', content: 'print("edited2")\n' }], [])
    } finally {
      vi.useRealTimers()
    }
  })

  it('诊断事件按 problemId+language 过滤并落位', async () => {
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    act(() => {
      diagnosticsCb?.({
        problemId: 'p1',
        language: 'python',
        path: 'util.py',
        diagnostics: [{ line: 0, col: 0, endLine: 0, endCol: 3, severity: 'error', message: '测试诊断' }]
      } as never)
      // 其他题目/语言的事件被忽略
      diagnosticsCb?.({ problemId: 'other', language: 'python', path: 'x.py', diagnostics: [] } as never)
    })
    expect(result.current.diagnostics['util.py']?.[0]?.message).toBe('测试诊断')
    expect(result.current.diagnostics['x.py']).toBeUndefined()
  })

  it('removeFile：非入口文件可删；入口文件报错上浮', async () => {
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    let okFlag = false
    await act(async () => {
      okFlag = await result.current.removeFile('util.py')
    })
    expect(okFlag).toBe(true)
    expect(result.current.files.map((f) => f.path)).toEqual(['main.py'])
    expect(apiImpl['workspaceSync']).toHaveBeenCalledWith('p1', 'python', [], ['util.py'])
  })

  it('已有路径不可新建，避免清空原文件或出现重复 Tab', async () => {
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    let added = true
    await act(async () => { added = await result.current.addFile('UTIL.py') })
    expect(added).toBe(false)
    expect(result.current.files).toHaveLength(2)
    expect(result.current.files[1]?.content).toContain('def add')
    expect(apiImpl['workspaceSync']).not.toHaveBeenCalled()
  })

  it('同步失败保留恢复副本，重新打开后重放编辑并清理副本', async () => {
    apiImpl['workspaceOpen'] = vi.fn(() => Promise.resolve(ok([entryFile])))
    apiImpl['workspaceSync'] = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'io_error', message: '磁盘不可写' })
      .mockResolvedValueOnce(ok(undefined))
    const first = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(first.result.current.files).toHaveLength(1))
    act(() => first.result.current.updateFile('main.py', 'print("recovered")\n'))
    await waitFor(() => expect(first.result.current.error).toContain('磁盘不可写'))
    const recoveryKey = 'ccbench.workspace.recovery.p1.python'
    expect(localStorage.getItem(recoveryKey)).toContain('print(\\"recovered\\")')
    first.unmount()

    const second = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(second.result.current.files[0]?.content).toBe('print("recovered")\n'))
    await waitFor(() => expect(localStorage.getItem(recoveryKey)).toBeNull())
    expect(apiImpl['workspaceSync']).toHaveBeenLastCalledWith('p1', 'python', [
      { path: 'main.py', content: 'print("recovered")\n' }
    ], [])
  })

  it('localStorage 写入失败仍尝试磁盘同步，失败时在本次进程内恢复', async () => {
    apiImpl['workspaceOpen'] = vi.fn(() => Promise.resolve(ok([entryFile])))
    apiImpl['workspaceSync'] = vi.fn()
      .mockResolvedValueOnce({ ok: false, code: 'io_error', message: '磁盘不可写' })
      .mockResolvedValueOnce(ok(undefined))
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    const first = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(first.result.current.files).toHaveLength(1))
    act(() => first.result.current.updateFile('main.py', 'print("memory")\n'))
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(first.result.current.error).toContain('内存'))
    first.unmount()
    setItem.mockRestore()

    const second = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(second.result.current.files[0]?.content).toBe('print("memory")\n'))
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(localStorage.getItem('ccbench.workspace.recovery.p1.python')).toBeNull())
  })

  it('失败的编辑同步先于删除执行，重试快照不再重建被删文件', async () => {
    const firstWrite = deferred<IpcResult<void>>()
    apiImpl['workspaceSync'] = vi.fn((_id: string, _lang: LanguageId, changed: { path: string }[]) =>
      changed.some((f) => f.path === 'util.py') ? firstWrite.promise : Promise.resolve(ok(undefined))
    )
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    act(() => result.current.updateFile('util.py', 'edited'))
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))

    let removal!: Promise<boolean>
    act(() => { removal = result.current.removeFile('util.py') })
    expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1)
    let removed = false
    await act(async () => {
      firstWrite.resolve({ ok: false, code: 'io_error', message: 'first write failed' })
      removed = await removal
    })
    expect(removed).toBe(true)
    expect(result.current.files.map((f) => f.path)).toEqual(['main.py'])
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(3))
    expect(apiImpl['workspaceSync']).toHaveBeenNthCalledWith(2, 'p1', 'python', [], ['util.py'])
    expect(apiImpl['workspaceSync']).toHaveBeenNthCalledWith(3, 'p1', 'python', [], ['util.py'])
    await waitFor(() => expect(localStorage.getItem('ccbench.workspace.recovery.p1.python')).toBeNull())
  })

  it('新增文件等待前次编辑同步，避免旧写入覆盖新增文件', async () => {
    const firstWrite = deferred<IpcResult<void>>()
    apiImpl['workspaceSync'] = vi.fn((_id: string, _lang: LanguageId, changed: { path: string }[]) =>
      changed.some((f) => f.path === 'main.py') && changed.length === 1
        ? firstWrite.promise
        : Promise.resolve(ok(undefined))
    )
    const { result } = renderHook(() => useWorkspace('p1', 'python'))
    await waitFor(() => expect(result.current.files).toHaveLength(2))
    act(() => result.current.updateFile('main.py', 'edited entry'))
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))

    let addition!: Promise<boolean>
    act(() => { addition = result.current.addFile('new.py') })
    expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1)
    await act(async () => {
      firstWrite.resolve({ ok: false, code: 'io_error', message: 'first write failed' })
      expect(await addition).toBe(true)
    })
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(3))
    expect(apiImpl['workspaceSync']).toHaveBeenNthCalledWith(2, 'p1', 'python', [
      { path: 'new.py', content: '' }
    ], [])
    expect(result.current.files.some((f) => f.path === 'new.py')).toBe(true)
  })

  it('切到其他题目再返回时，旧新建请求的失败不污染本次工作区状态', async () => {
    const pending = deferred<IpcResult<void>>()
    let firstOpens = 0
    apiImpl['workspaceOpen'] = vi.fn((id: string) => {
      if (id === 'p1') firstOpens += 1
      return Promise.resolve(ok([{ ...entryFile, content: id === 'p1' ? `open-${firstOpens}` : 'other' }]))
    })
    apiImpl['workspaceSync'] = vi.fn(() => pending.promise)
    const { result, rerender } = renderHook(
      ({ id }: { id: string }) => useWorkspace(id, 'python'),
      { initialProps: { id: 'p1' } }
    )
    await waitFor(() => expect(result.current.files[0]?.content).toBe('open-1'))
    let addition!: Promise<boolean>
    act(() => { addition = result.current.addFile('old.py') })
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledTimes(1))
    rerender({ id: 'p2' })
    await waitFor(() => expect(result.current.files[0]?.content).toBe('other'))
    rerender({ id: 'p1' })
    expect(result.current.busy).toBe(true)
    await act(async () => {
      pending.resolve({ ok: false, code: 'io_error', message: 'old request failed' })
      expect(await addition).toBe(false)
    })
    await waitFor(() => expect(result.current.files[0]?.content).toBe('open-2'))
    expect(result.current.error).toBeNull()
    expect(result.current.busy).toBe(false)
    expect(result.current.files.some((f) => f.path === 'old.py')).toBe(false)
  })

  it('切换语言时旧文件立即隐藏，并将未同步编辑写回原语言', async () => {
    let resolveC!: (result: IpcResult<WorkspaceFile[]>) => void
    const pendingC = new Promise<IpcResult<WorkspaceFile[]>>((resolve) => { resolveC = resolve })
    apiImpl['workspaceOpen'] = vi.fn((_id: string, lang: LanguageId) =>
      lang === 'c' ? pendingC : Promise.resolve(ok([entryFile]))
    )
    const { result, rerender } = renderHook(
      ({ lang }: { lang: LanguageId }) => useWorkspace('p1', lang),
      { initialProps: { lang: 'python' as LanguageId } }
    )
    await waitFor(() => expect(result.current.files).toHaveLength(1))
    act(() => result.current.updateFile('main.py', 'print("edited")\n'))

    rerender({ lang: 'c' })
    expect(result.current.files).toEqual([])
    expect(result.current.busy).toBe(true)
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledWith('p1', 'python', [
      { path: 'main.py', content: 'print("edited")\n' }
    ], []))

    act(() => resolveC(ok([{ path: 'main.c', content: 'int main() {}', isEntry: true }])))
    await waitFor(() => expect(result.current.files[0]?.path).toBe('main.c'))
    expect(result.current.busy).toBe(false)
  })

  it('重置等待期间切走又返回，旧重置失败仍恢复原语言的未保存编辑', async () => {
    const reset = deferred<IpcResult<WorkspaceFile[]>>()
    apiImpl['workspaceOpen'] = vi.fn((_id: string, lang: LanguageId) => Promise.resolve(ok(
      lang === 'c'
        ? [{ path: 'main.c', content: 'int main() {}', isEntry: true }]
        : [entryFile]
    )))
    apiImpl['workspaceReset'] = vi.fn(() => reset.promise)
    const { result, rerender } = renderHook(
      ({ lang }: { lang: LanguageId }) => useWorkspace('p1', lang),
      { initialProps: { lang: 'python' as LanguageId } }
    )
    await waitFor(() => expect(result.current.files[0]?.path).toBe('main.py'))
    act(() => result.current.updateFile('main.py', 'print("unsaved")\n'))
    let resetPromise!: Promise<void>
    act(() => { resetPromise = result.current.resetWorkspace() })
    expect(localStorage.getItem('ccbench.workspace.recovery.p1.python')).toContain('unsaved')

    rerender({ lang: 'c' })
    await waitFor(() => expect(result.current.files[0]?.path).toBe('main.c'))
    rerender({ lang: 'python' })
    expect(result.current.files).toEqual([])
    await act(async () => {
      reset.resolve({ ok: false, code: 'io_error', message: '重置失败' })
      await resetPromise
    })
    await waitFor(() => expect(result.current.files[0]?.content).toBe('print("unsaved")\n'))
    expect(result.current.error).toBeNull()
    await waitFor(() => expect(localStorage.getItem('ccbench.workspace.recovery.p1.python')).toBeNull())
  })
})

describe('PracticeView（文件 Tab 与诊断）', () => {
  function renderPractice(): void {
    render(
      <MemoryRouter initialEntries={['/practice/p1']}>
        <Routes>
          <Route path="/practice/:id" element={<PracticeView />} />
        </Routes>
      </MemoryRouter>
    )
  }

  it('判题期间阻止并发运行和切换语言，完成后恢复', async () => {
    const pending = deferred<Awaited<ReturnType<AppApi['judgeSubmit']>>>()
    apiImpl['judgeSubmit'] = vi.fn(() => pending.promise)
    apiImpl['runOnce'] = vi.fn()
    renderPractice()
    const judge = await screen.findByRole('button', { name: '判题' })
    await waitFor(() => expect(judge.hasAttribute('disabled')).toBe(false))
    const announcement = screen.getByRole('status')
    expect(announcement.textContent).toBe('')
    fireEvent.click(judge)
    expect(announcement.textContent).toContain('正在编译并检查测试用例')
    expect(document.querySelector('.practice-result-body')?.getAttribute('aria-busy')).toBe('true')
    expect(screen.getByRole('button', { name: '运行' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'C' }).hasAttribute('disabled')).toBe(true)
    fireEvent.keyDown(document.querySelector('.practice-layout')!, { key: 'Enter', ctrlKey: true })
    expect(apiImpl['runOnce']).not.toHaveBeenCalled()
    await act(async () => {
      pending.resolve(ok({ submissionId: 'new', status: 'accepted', passedCount: 0, totalCount: 0, durationMs: 0, compile: null, cases: [], problemStats: { problemId: 'p1', attempts: 1, acceptedCount: 1, firstAcceptedAt: 1, lastAttemptAt: 1 } }))
      await pending.promise
    })
    expect(announcement.textContent).toContain('判题完成')
    expect(document.querySelector('.practice-result-body')?.getAttribute('aria-busy')).toBe('false')
    expect(screen.getByRole('button', { name: '运行' }).hasAttribute('disabled')).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    expect(document.querySelector('.judge-summary')).toBeNull()
  })

  it('多文件渲染 Tab；切换 Tab 换编辑内容；判题用入口代码', async () => {
    renderPractice()
    // 工作区打开后出现两个 Tab
    const utilTab = await screen.findByRole('tab', { name: /util\.py/ })
    expect(screen.getByRole('tab', { name: /main\.py/ })).toBeTruthy()
    // 编辑器当前显示入口文件内容
    await waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('print("hi")')
    })

    // 切换到 util.py（点击处理在内层 .file-tab-btn 按钮）
    ;(utilTab.querySelector('button.file-tab-btn') as HTMLElement).click()
    await waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('def add')
    })

    // 判题：无论当前 Tab，提交入口代码 + 附加文件
    screen.getByRole('button', { name: '判题' }).click()
    await waitFor(() => expect(apiImpl['judgeSubmit']).toHaveBeenCalled())
    expect(apiImpl['judgeSubmit']).toHaveBeenCalledWith('p1', 'python', 'print("hi")\n', [
      { path: 'util.py', content: 'def add(a, b):\n    return a + b\n' }
    ])
  })

  it('诊断推送渲染 squiggle（cm-lintRange）', async () => {
    renderPractice()
    await screen.findByRole('tab', { name: /util\.py/ })
    act(() => {
      diagnosticsCb?.({
        problemId: 'p1',
        language: 'python',
        path: 'main.py',
        diagnostics: [{ line: 0, col: 0, endLine: 0, endCol: 5, severity: 'error', message: '未定义名称' }]
      } as never)
    })
    await waitFor(() => {
      expect(document.querySelector('.cm-lintRange-error')).not.toBeNull()
    })
  })

  it('单文件题目（workspace 只回入口）不渲染 Tab 栏', async () => {
    apiImpl['workspaceOpen'] = () => Promise.resolve(ok([entryFile]))
    renderPractice()
    await waitFor(() => {
      expect(document.querySelector('.cm-content')?.textContent).toContain('print("hi")')
    })
    expect(document.querySelector('.file-tabs')).toBeNull()
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('util.py')
    screen.getByRole('button', { name: '新建文件' }).click()
    await waitFor(() => expect(apiImpl['workspaceSync']).toHaveBeenCalledWith(
      'p1', 'python', [{ path: 'util.py', content: '' }], []
    ))
    expect(prompt).toHaveBeenCalledOnce()
  })

  it('切换语言等待工作区打开时不允许提交旧代码', async () => {
    let resolveC!: (result: IpcResult<WorkspaceFile[]>) => void
    const pendingC = new Promise<IpcResult<WorkspaceFile[]>>((resolve) => { resolveC = resolve })
    apiImpl['workspaceOpen'] = vi.fn((_id: string, lang: LanguageId) =>
      lang === 'c' ? pendingC : Promise.resolve(ok([entryFile]))
    )
    renderPractice()
    await waitFor(() => expect(screen.getByRole('button', { name: '判题' }).hasAttribute('disabled')).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: 'C' }))
    expect(screen.getByRole('button', { name: '判题' }).hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('.cm-content')).toBeNull()
    expect(apiImpl['judgeSubmit']).not.toHaveBeenCalled()

    act(() => resolveC(ok([{ path: 'main.c', content: 'int main() {}', isEntry: true }])))
    await waitFor(() => expect(screen.getByRole('button', { name: '判题' }).hasAttribute('disabled')).toBe(false))
  })

  it('重置工作区期间隐藏编辑器并禁用提交', async () => {
    let resolveReset!: (result: IpcResult<WorkspaceFile[]>) => void
    const pendingReset = new Promise<IpcResult<WorkspaceFile[]>>((resolve) => { resolveReset = resolve })
    apiImpl['workspaceOpen'] = () => Promise.resolve(ok([entryFile]))
    apiImpl['workspaceReset'] = vi.fn(() => pendingReset)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderPractice()
    await waitFor(() => expect(document.querySelector('.cm-content')?.textContent).toContain('print("hi")'))

    fireEvent.click(screen.getByRole('button', { name: '重置代码' }))
    expect(screen.getByRole('button', { name: '判题' }).hasAttribute('disabled')).toBe(true)
    expect(document.querySelector('.cm-content')).toBeNull()

    act(() => resolveReset(ok([{ path: 'main.py', content: 'print("reset")', isEntry: true }])))
    await waitFor(() => expect(document.querySelector('.cm-content')?.textContent).toContain('print("reset")'))
    expect(screen.getByRole('button', { name: '判题' }).hasAttribute('disabled')).toBe(false)
  })
})
