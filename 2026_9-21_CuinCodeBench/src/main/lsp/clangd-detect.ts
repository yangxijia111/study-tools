import { execFileSync } from 'child_process'
import { statSync } from 'fs'
import { isAbsolute, join } from 'path'
import { DETECT_TIMEOUT_MS } from '@shared/constants'

/** clangd 独立于判题工具链；有效手工路径优先，其次随包路径，最后 PATH。 */
export interface ClangdInfo {
  program: string
  version: string
  source: 'path' | 'manual' | 'bundled'
}

let override: ClangdInfo | null | undefined

/** 测试注入专用：强制 clangd 信息 / 禁用（null）/ 恢复常规解析（undefined） */
export function overrideClangdPath(info: ClangdInfo | null | undefined): void {
  override = info
}

/** 只依赖 Electron 的进程资源路径，开发或非 Electron 环境不依赖 electron 模块。 */
export function bundledNativeRoot(resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath): string | null {
  return resourcesPath && isAbsolute(resourcesPath) ? join(resourcesPath, 'app', 'toolchains', 'native-c') : null
}

export function resolveClangd(manualPath: string | undefined): ClangdInfo | null {
  if (override !== undefined) return override
  if (manualPath !== undefined && manualPath.trim() !== '') {
    const version = probeVersion(manualPath.trim())
    if (version !== null) return { program: manualPath.trim(), version, source: 'manual' }
  }
  const root = bundledNativeRoot()
  if (root !== null) {
    const program = join(root, 'bin', 'clangd.exe')
    const version = probeVersion(program)
    if (version !== null) return { program, version, source: 'bundled' }
  }
  const found = locateOnPath('clangd.exe') ?? locateOnPath('clangd')
  if (found === null) return null
  const version = probeVersion(found)
  return version !== null ? { program: found, version, source: 'path' } : null
}

/** 仅允许当前包内两个驱动的精确路径，不能把用户路径变为 glob 许可。 */
export function bundledClangdDrivers(): string[] {
  const root = bundledNativeRoot()
  if (root === null) return []
  return ['gcc.exe', 'g++.exe'].map((name) => join(root, 'bin', name))
    .filter((program) => ![',', '*', '?', '[', ']', '{', '}', '\n', '\r'].some((character) => program.includes(character)) && isFile(program))
}

function isFile(program: string): boolean {
  try { return statSync(program).isFile() } catch { return false }
}

function locateOnPath(name: string): string | null {
  try {
    const where = process.env.SystemRoot ? join(process.env.SystemRoot, 'System32', 'where.exe') : 'where.exe'
    const out = execFileSync(where, [name], { timeout: DETECT_TIMEOUT_MS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    return out.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '') ?? null
  } catch {
    return null
  }
}

function probeVersion(program: string): string | null {
  try {
    const out = execFileSync(program, ['--version'], { timeout: DETECT_TIMEOUT_MS, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    const firstLine = out.split(/\r?\n/).find((line) => line.trim() !== '')
    return firstLine !== undefined && /clangd version \d/i.test(firstLine) ? firstLine.trim() : null
  } catch {
    return null
  }
}
