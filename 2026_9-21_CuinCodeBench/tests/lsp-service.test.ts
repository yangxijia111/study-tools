import { describe, expect, it, afterEach } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import type { Toolchain, LspCompletionItem, LspDiagnosticsEvent } from '@shared/types'
import type { ToolchainService } from '../src/main/services/toolchain-service'
import { LspService, relativeWithin } from '../src/main/services/lsp-service'
import type { FallbackRunCommand } from '../src/main/lsp/fallback-diagnostics'
import { overridePyrightEntry } from '../src/main/lsp/pyright-resolve'
import { overrideClangdPath } from '../src/main/lsp/clangd-detect'

/**
 * v1.4 P3：LspService 编排（docs/V1_4_DESIGN.md §2/§3）。
 * 用桩语言服务器（fixtures/stub-langserver.mjs，经 overridePyrightEntry 注入）
 * 驱动真实子进程：启动/工作区挂载/诊断推送/补全/崩溃退避重启/降级回退链。
 */

const stubEntry = join(__dirname, 'fixtures', 'stub-langserver.mjs')

const gccToolchain: Toolchain = {
  id: 'gcc-c:x',
  languageIds: ['c'],
  kind: 'gcc-c',
  program: 'gcc.exe',
  version: 'test',
  source: 'path'
}

function fakeToolchains(toolchain: Toolchain | null): ToolchainService {
  return { select: () => Promise.resolve(toolchain) } as unknown as ToolchainService
}

const services: LspService[] = []
const tempDirs: string[] = []

afterEach(() => {
  for (const s of services.splice(0)) s.shutdown()
  for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true })
  overridePyrightEntry(undefined)
  overrideClangdPath(undefined)
})

function makeHarness(toolchain: Toolchain | null, runCommand?: FallbackRunCommand): {
  service: LspService
  events: LspDiagnosticsEvent[]
  dir: string
} {
  // CI windows runner 装有 clangd：本套用例的回退/降级路径假设「无语言服务器」，
  // 强制禁用 clangd（pyright 由各用例经 overridePyrightEntry 注入桩/禁用）
  overrideClangdPath(null)
  const events: LspDiagnosticsEvent[] = []
  const dir = mkdtempSync(join(tmpdir(), 'ccb-lspsvc-'))
  tempDirs.push(dir)
  const service = new LspService({
    toolchains: fakeToolchains(toolchain),
    settings: () => ({}),
    pushEvent: (e) => events.push(e),
    ...(runCommand !== undefined ? { runCommand } : {}),
    restartBaseMs: 1,
    fallbackDebounceMs: 5
  })
  services.push(service)
  return { service, events, dir }
}

type Awaitable<V> = V | Promise<V>

function waitFor<T>(predicate: () => Awaitable<T | undefined>, timeoutMs: number, what: string): Promise<T> {
  const deadline = Date.now() + timeoutMs
  const tick = async (): Promise<T> => {
    const hit = await predicate()
    if (hit !== undefined) return hit
    if (Date.now() > deadline) throw new Error(`等待超时：${what}`)
    await new Promise((r) => setTimeout(r, 20))
    return tick()
  }
  return tick()
}

describe('LspService 编排（桩语言服务器）', () => {
  it('openWorkspace 启动服务器；错误文件 → 诊断推送到 renderer；补全/hover 往返', async () => {
    overridePyrightEntry(stubEntry)
    const h = makeHarness(null)
    await h.service.openWorkspace('p1', 'python', h.dir, [{ path: 'main.py', content: 'STUB_ERROR 第一行\n' }])
    const event = await waitFor(
      () => h.events.find((e) => e.path === 'main.py' && e.diagnostics.length > 0),
      10_000,
      '诊断推送'
    )
    expect(event).toMatchObject({ problemId: 'p1', language: 'python', path: 'main.py' })
    expect(event.diagnostics[0]).toMatchObject({ severity: 'error', line: 0, col: 0 })
    expect(String(event.diagnostics[0]?.message)).toContain('stub:')

    const items = await h.service.requestCompletion('p1', 'python', h.dir, 'main.py', 0, 0, 'STUB_ERROR 第一行\n')
    expect(items.map((i) => i.label)).toEqual(['stub_alpha', 'stub_beta'])

    const hover = await h.service.requestHover('p1', 'python', h.dir, 'main.py', 0, 0, 'STUB_ERROR 第一行\n')
    expect(hover).toEqual({ contents: '**桩** hover 内容', isMarkdown: true })

    const st = await h.service.status()
    expect(st.python).toEqual({ server: 'pyright', state: 'ready' })
  }, 30_000)

  it('补全携带最新内容（didChange 先行）：内容变更后请求仍成功', async () => {
    overridePyrightEntry(stubEntry)
    const h = makeHarness(null)
    await h.service.openWorkspace('p1', 'python', h.dir, [{ path: 'main.py', content: 'ok\n' }])
    // 编辑后立即补全（防抖窗口内）：应携带新内容 didChange 而非旧文本
    const items = await h.service.requestCompletion('p1', 'python', h.dir, 'main.py', 1, 0, 'x = 1\nprint(x)\n')
    expect(items.length).toBeGreaterThan(0)
  }, 30_000)

  it('语言服务器启动中切题，完成后挂载最新工作区及源码', async () => {
    overridePyrightEntry(stubEntry)
    const first = makeHarness(null)
    const second = makeHarness(null)
    let releaseSelect!: (toolchain: Toolchain | null) => void
    let selecting = false
    const events: LspDiagnosticsEvent[] = []
    const service = new LspService({
      toolchains: { select: () => {
        selecting = true
        return new Promise((resolve) => { releaseSelect = resolve })
      } } as unknown as ToolchainService,
      settings: () => ({}),
      pushEvent: (event) => events.push(event)
    })
    services.push(service)
    const starting = service.openWorkspace('p1', 'python', first.dir, [{ path: 'main.py', content: 'STUB_ERROR old' }])
    await waitFor(() => selecting ? true : undefined, 2000, '工具链选择开始')
    await service.openWorkspace('p2', 'python', second.dir, [{ path: 'main.py', content: 'STUB_ERROR latest' }])
    releaseSelect(null)
    await starting
    const latest = await waitFor(() => events.find((event) => event.diagnostics.length > 0), 2000, '最新工作区诊断')
    expect(latest).toMatchObject({ problemId: 'p2', path: 'main.py' })
    expect(latest.diagnostics[0]?.message).toBe('stub: STUB_ERROR latest')
  })

  it('崩溃 → 退避重启（新进程重挂工作区）→ 再次可用', async () => {
    overridePyrightEntry(stubEntry)
    const h = makeHarness(null)
    await h.service.openWorkspace('p1', 'python', h.dir, [{ path: 'main.py', content: 'ok\n' }])
    // 触发崩溃：didOpen 内容含 CRASH_SERVER
    h.service.syncDocs('p1', 'python', h.dir, [{ path: 'main.py', content: 'CRASH_SERVER\n' }], [])
    await new Promise((r) => setTimeout(r, 200)) // 等崩溃与退避重启落地
    // 重启后（新进程）重放 docs，恢复正常内容即可继续补全
    const items = await waitFor<LspCompletionItem[]>(
      () => {
        const pending = h.service.requestCompletion('p1', 'python', h.dir, 'main.py', 0, 0, 'ok\n')
        return pending.then((r) => (r.length > 0 ? r : undefined))
      },
      15_000,
      '重启后补全恢复'
    )
    expect(items.length).toBeGreaterThan(0)
    const st = await h.service.status()
    expect(st.python).toEqual({ server: 'pyright', state: 'ready' })
  }, 45_000)

  it('无 LSP → 编译器回退诊断接管（含清空旧诊断）', async () => {
    overridePyrightEntry(null) // pyright 不可用 → 直接回退
    let runCount = 0
    const fakeRun: FallbackRunCommand = (_program, args) => {
      runCount += 1
      return Promise.resolve(
        runCount <= 1
          ? { stdout: '', stderr: `${args[args.length - 1]}:2:5: error: expected expression\n` }
          : { stdout: '', stderr: '' }
      )
    }
    const h = makeHarness(gccToolchain, fakeRun)
    // 回退诊断读磁盘工作区（生产中 WorkspaceService 先写盘，此处模拟）
    writeFileSync(join(h.dir, 'main.c'), 'int main(){}\n')
    await h.service.openWorkspace('p1', 'c', h.dir, [{ path: 'main.c', content: 'int main(){}\n' }])
    const errEvent = await waitFor(
      () => h.events.find((e) => e.path === 'main.c' && e.diagnostics.length > 0),
      5_000,
      '回退诊断'
    )
    expect(errEvent.diagnostics[0]).toMatchObject({ severity: 'error', source: 'gcc' })
    const st = await h.service.status()
    expect(st.c).toEqual({ server: 'fallback', state: 'ready' })

    // 再次同步（回退执行器此时返回干净）→ 旧诊断被清空
    h.service.syncDocs('p1', 'c', h.dir, [{ path: 'main.c', content: 'int main(){return 0;}\n' }], [])
    const clearEvent = await waitFor(
      () => h.events.find((e) => e.path === 'main.c' && e.diagnostics.length === 0 && e !== errEvent),
      5_000,
      '清空旧诊断'
    )
    expect(clearEvent.diagnostics).toEqual([])
  }, 30_000)

  it('status：无 LSP 无工具链 → none/degraded；有工具链无 LSP → fallback', async () => {
    overridePyrightEntry(null)
    const none = makeHarness(null)
    const stNone = await none.service.status()
    expect(stNone.python).toEqual({ server: 'none', state: 'degraded' })

    const fb = makeHarness(gccToolchain)
    const stFb = await fb.service.status()
    expect(stFb.c).toEqual({ server: 'fallback', state: 'ready' })
  })

  it('compile_flags.txt 为 junction 时拒绝打开工作区', async () => {
    const h = makeHarness(null)
    const target = join(h.dir, 'flags-target')
    mkdirSync(target)
    symlinkSync(target, join(h.dir, 'compile_flags.txt'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(h.service.openWorkspace('p1', 'c', h.dir, [])).rejects.toMatchObject({ code: 'invalid_path' })
  })

  it('compile_flags.txt 为符号链接时拒绝写入，保留目标内容', async (context) => {
    const h = makeHarness(null)
    const target = join(h.dir, 'original.txt')
    writeFileSync(target, 'must stay intact')
    try {
      symlinkSync(target, join(h.dir, 'compile_flags.txt'), 'file')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EPERM') {
        context.skip()
        return
      }
      throw err
    }
    await expect(h.service.openWorkspace('p1', 'c', h.dir, [])).rejects.toMatchObject({ code: 'invalid_path' })
    expect(readFileSync(target, 'utf8')).toBe('must stay intact')
  })

  it('同一工作区较旧的回退结果不能覆盖新编辑的诊断', async () => {
    let completeOld!: (result: { stdout: string; stderr: string }) => void
    let calls = 0
    const h = makeHarness(gccToolchain, (_program, args) => {
      calls += 1
      if (calls === 1) return new Promise((resolve) => { completeOld = resolve })
      return Promise.resolve({ stdout: '', stderr: `${args.at(-1)}:1:1: error: current error` })
    })
    writeFileSync(join(h.dir, 'main.c'), 'int main(){}')
    await h.service.openWorkspace('p1', 'c', h.dir, [{ path: 'main.c', content: '' }])
    await waitFor(() => calls === 1 ? true : undefined, 2000, '旧诊断开始')
    h.service.syncDocs('p1', 'c', h.dir, [{ path: 'main.c', content: 'new' }], [])
    await waitFor(() => h.events.length === 1 ? true : undefined, 2000, '最新诊断完成')
    completeOld({ stdout: '', stderr: 'main.c:1:1: error: stale error' })
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(h.events).toHaveLength(1)
    expect(h.events[0]?.diagnostics[0]?.message).toBe('current error')
  })

  it('同一题目从 C 切换 C++ 后不发布先前 C 的回退结果', async () => {
    let completeC!: (result: { stdout: string; stderr: string }) => void
    let cStarted = false
    const h = makeHarness(gccToolchain, (_program, args) => {
      if (args.at(-1) === 'main.c') {
        cStarted = true
        return new Promise((resolve) => { completeC = resolve })
      }
      return Promise.resolve({ stdout: '', stderr: 'main.cpp:1:1: error: C++ error' })
    })
    writeFileSync(join(h.dir, 'main.c'), '')
    writeFileSync(join(h.dir, 'main.cpp'), '')
    await h.service.openWorkspace('p1', 'c', h.dir, [{ path: 'main.c', content: '' }])
    await waitFor(() => cStarted ? true : undefined, 2000, 'C 诊断开始')
    await h.service.openWorkspace('p1', 'cpp', h.dir, [{ path: 'main.cpp', content: '' }])
    await waitFor(() => h.events.length === 1 ? true : undefined, 2000, 'C++ 诊断完成')
    completeC({ stdout: '', stderr: 'main.c:1:1: error: C error' })
    await new Promise((resolve) => setTimeout(resolve, 25))
    expect(h.events.map((event) => event.language)).toEqual(['cpp'])
  })
})

describe('LSP 诊断路径映射', () => {
  it('只接收当前工作区内路径，不把同盘其他题目误映射进来', () => {
    const base = join(process.cwd(), 'workspaces')
    const current = join(base, 'p1', 'python')
    expect(relativeWithin(current, join(current, 'sub', 'util.py'))).toBe('sub/util.py')
    expect(relativeWithin(current, join(base, 'p2', 'python', 'main.py'))).toBeNull()
    expect(relativeWithin(current, join(base, 'main.py'))).toBeNull()
    expect(relativeWithin(current, current)).toBeNull()
  })
})
