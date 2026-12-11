import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import { bundledClangdDrivers, bundledNativeRoot, resolveClangd } from '../src/main/lsp/clangd-detect'

vi.mock('child_process', () => ({ execFileSync: vi.fn() }))
const exec = vi.mocked(execFileSync)
const resourceDescriptor = Object.getOwnPropertyDescriptor(process, 'resourcesPath')
const base = resolve(__dirname, '../../.cache/clangd-detect-tests')
let directory: string

beforeEach(() => {
  mkdirSync(base, { recursive: true })
  directory = mkdtempSync(join(base, 'case-'))
  Object.defineProperty(process, 'resourcesPath', { configurable: true, value: join(directory, '中文 空格', 'resources') })
  exec.mockReset()
})
afterEach(() => {
  if (resourceDescriptor) Object.defineProperty(process, 'resourcesPath', resourceDescriptor)
  else Reflect.deleteProperty(process, 'resourcesPath')
  rmSync(directory, { recursive: true, force: true })
})

function nativeRoot(): string { return bundledNativeRoot()! }
function drivers(): string[] {
  const bin = join(nativeRoot(), 'bin')
  mkdirSync(bin, { recursive: true })
  for (const name of ['gcc.exe', 'g++.exe']) writeFileSync(join(bin, name), 'fixture')
  return [join(bin, 'gcc.exe'), join(bin, 'g++.exe')]
}

describe('随包 clangd 定位和驱动白名单', () => {
  it('有效手工配置优先，参数不经过 shell', () => {
    exec.mockReturnValue('clangd version 23.1.0\n')
    expect(resolveClangd('D:\\custom & tools\\clangd.exe')).toMatchObject({ program: 'D:\\custom & tools\\clangd.exe', source: 'manual' })
    expect(exec).toHaveBeenCalledTimes(1)
    expect(exec.mock.calls[0]?.[1]).toEqual(['--version'])
  })

  it('旧手工路径失效时直接回退中文空格包内路径，不查 PATH', () => {
    const bundled = join(nativeRoot(), 'bin', 'clangd.exe')
    exec.mockImplementation((program) => {
      if (program === bundled) return 'clangd version 23.1.0\n'
      throw new Error('路径不存在')
    })
    expect(resolveClangd('Z:/old-machine/clangd.exe')).toEqual({ program: bundled, version: 'clangd version 23.1.0', source: 'bundled' })
    expect(exec.mock.calls).toHaveLength(2)
  })

  it('无手工配置且 PATH 无工具时仍优先随包版本', () => {
    exec.mockReturnValue('clangd version 23.1.0\n')
    expect(resolveClangd(undefined)?.source).toBe('bundled')
    expect(exec.mock.calls).toHaveLength(1)
  })

  it('没有有效包内版本仍支持原 PATH 探测', () => {
    exec.mockImplementation((program, args) => {
      if (String(program).endsWith('where.exe')) return 'D:\\system\\clangd.exe\n'
      if (String(program) === 'D:\\system\\clangd.exe' && args?.[0] === '--version') return 'clangd version 22.1.0\n'
      throw new Error('路径不存在')
    })
    expect(resolveClangd(undefined)).toMatchObject({ source: 'path', program: 'D:\\system\\clangd.exe' })
  })

  it('仅允许存在的包内 gcc/g++ 精确路径，不含通配符', () => {
    expect(bundledClangdDrivers()).toEqual([])
    const expected = drivers()
    expect(bundledClangdDrivers()).toEqual(expected)
    expect(expected.every((program) => !program.includes('*'))).toBe(true)
  })

  it('资源目录含 query-driver 特殊字符时不扩大可执行白名单', () => {
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: join(directory, 'unsafe,glob', 'resources') })
    drivers()
    expect(bundledClangdDrivers()).toEqual([])
    expect(bundledNativeRoot('relative/resources')).toBeNull()
  })
})
