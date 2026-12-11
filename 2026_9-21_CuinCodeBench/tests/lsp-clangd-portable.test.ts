import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import type { LanguageId, LspDiagnosticsEvent, Toolchain } from '@shared/types'
import type { ToolchainService } from '../src/main/services/toolchain-service'
import { LspService } from '../src/main/services/lsp-service'
import { resolveClangd } from '../src/main/lsp/clangd-detect'
import { logger } from '../src/main/lib/logger'

// 主控可传入最终成品的 resources/app/toolchains/native-c；不启动 Electron 或真实数据库。
const toolchainDirectory = process.env.BUNDLED_TOOLCHAIN_TEST_ROOT
const reportFile = process.env.CLANGD_PROBE_REPORT
const resourceDescriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
const base = resolve(__dirname, '../../.cache/clangd-runtime-tests')
const dirs: string[] = []
const services: LspService[] = []
const results: unknown[] = []

afterEach(() => {
  for (const service of services.splice(0)) service.shutdown()
  vi.unstubAllEnvs()
  if (resourceDescriptor) Object.defineProperty(process, 'resourcesPath', resourceDescriptor)
  else Reflect.deleteProperty(process, 'resourcesPath')
  for (const directory of dirs.splice(0)) rmSync(directory, { recursive: true, force: true })
  if (reportFile) writeFileSync(reportFile, JSON.stringify({ results }, null, 2))
})

async function waitFor<T>(get: () => T | undefined | Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 20_000
  for (;;) {
    const value = await get()
    if (value !== undefined) return value
    if (Date.now() > deadline) throw new Error('等待真实 clangd 响应超时')
    await new Promise((resolve) => setTimeout(resolve, 25))
  }
}

describe.skipIf(!toolchainDirectory)('真实随包 clangd 清 PATH 验证', () => {
  it.each(['c', 'cpp'] as const)('%s：相对包探测、标准头诊断、补全与悬停', async (language: LanguageId) => {
    expect(existsSync(join(toolchainDirectory!, 'bin/clangd.exe'))).toBe(true)
    mkdirSync(base, { recursive: true })
    const directory = mkdtempSync(join(base, 'case-'))
    dirs.push(directory)
    const resources = join(directory, '中文 空格', 'resources')
    const native = join(resources, 'app', 'toolchains', 'native-c')
    mkdirSync(join(resources, 'app', 'toolchains'), { recursive: true })
    symlinkSync(resolve(toolchainDirectory!), native, 'junction')
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: resources })
    for (const name of Object.keys(process.env)) {
      if (name.toLowerCase() === 'path') vi.stubEnv(name, '')
    }
    vi.stubEnv('PATH', '')
    const clangd = resolveClangd('Z:/已失效/clangd.exe')
    expect(clangd?.source).toBe('bundled')
    const events: LspDiagnosticsEvent[] = []
    const selectedToolchain: Toolchain | null = language === 'python' ? null : {
      id: `bundled-${language}`, languageIds: [language], kind: language === 'c' ? 'gcc-c' : 'gcc-cpp',
      program: join(native, 'bin', language === 'c' ? 'gcc.exe' : 'g++.exe'), version: '16.2.0', source: 'path'
    }
    const service = new LspService({
      toolchains: { select: (id: LanguageId): Promise<Toolchain | null> => Promise.resolve(id === 'python' ? null : selectedToolchain) } as unknown as ToolchainService,
      settings: () => ({ manualClangdPath: 'Z:/已失效/clangd.exe' }),
      pushEvent: (event) => events.push(event)
    })
    services.push(service)
    const workspace = join(directory, '代码 工作区')
    mkdirSync(workspace)
    const file = language === 'c' ? 'main.c' : 'main.cpp'
    const content = language === 'c'
      ? '#include <stdio.h>\n#include <stdlib.h>\nint portable_answer = 42;\nint main(void) { printf("%d", portable_answer); return 0; }\n'
      : '#include <vector>\n#include <iostream>\nint portable_answer = 42;\nint main() { std::vector<int> values{portable_answer}; return values[0]; }\n'
    writeFileSync(join(workspace, file), content)
    await service.openWorkspace('portable-probe', language, workspace, [{ path: file, content }])
    expect((await service.status())[language]).toEqual({ server: 'clangd', state: 'ready' })
    const diagnostics = await waitFor(() => events.find((event) => event.path === file))
    expect(diagnostics.diagnostics.filter((item) => item.severity === 'error')).toEqual([])
    const hover = await service.requestHover('portable-probe', language, workspace, file, 2, 8, content)
    expect(hover?.contents).toContain('portable_answer')
    const completionContent = content.split('\n').slice(0, 3).join('\n') + '\nint main(void) { return portable_'
    const completionColumn = completionContent.split('\n')[3].length
    const completion = await waitFor(async () => {
      const value = await service.requestCompletion('portable-probe', language, workspace, file, 3, completionColumn, completionContent)
      return value.some((item) => item.label.includes('portable_answer')) ? value : undefined
    })
    const driverMessages = logger.recent().filter((entry) => String(entry.detail).includes('System includes extractor'))
    results.push({ language, path: file, clangd, status: (await service.status())[language], diagnostics: diagnostics.diagnostics,
      hover, completion: completion.filter((item) => item.label.includes('portable_answer')), driverMessages })
  }, 45_000)
})
