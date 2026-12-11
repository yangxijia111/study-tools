// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { SettingsView } from '../src/renderer/src/views/SettingsView'
import { DEFAULT_SETTINGS } from '../src/shared/types'
import { installApiMock, ok } from './helpers/renderer-api-mock'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('SettingsView 保存失败', () => {
  it('手工工具链保存失败时提示错误，恢复输入框且不显示已保存', async () => {
    installApiMock({
      getSettings: () => Promise.resolve(ok(DEFAULT_SETTINGS)),
      getAppInfo: () => Promise.resolve(ok({ dataDir: 'test-data' })),
      detectToolchains: () => Promise.resolve(ok([])),
      lspStatus: () => Promise.resolve(ok(null)),
      updateSettings: () => Promise.resolve({ ok: false, code: 'io_error', message: '保存失败' })
    })
    render(<SettingsView />)
    const input = (await screen.findAllByPlaceholderText(/手工指定编译器完整路径/))[0] as HTMLInputElement
    fireEvent.change(input, { target: { value: 'C:\\missing\\gcc.exe' } })
    fireEvent.blur(input)

    await waitFor(() => expect(screen.getByText('保存失败')).toBeTruthy())
    expect(input.value).toBe('')
    expect(screen.queryByText(/已保存手工工具链路径/)).toBeNull()
  })

  it('clangd 路径保存失败时不显示已保存', async () => {
    installApiMock({
      getSettings: () => Promise.resolve(ok(DEFAULT_SETTINGS)),
      getAppInfo: () => Promise.resolve(ok({ dataDir: 'test-data' })),
      detectToolchains: () => Promise.resolve(ok([])),
      lspStatus: () => Promise.resolve(ok(null)),
      updateSettings: () => Promise.resolve({ ok: false, code: 'io_error', message: '保存失败' })
    })
    render(<SettingsView />)
    const input = await screen.findByPlaceholderText(/手工指定 clangd\.exe/)
    if (!(input instanceof HTMLInputElement)) throw new Error('clangd 路径输入框缺失')
    fireEvent.change(input, { target: { value: 'C:\\missing\\clangd.exe' } })
    fireEvent.blur(input)

    await waitFor(() => expect(screen.getByText('保存失败')).toBeTruthy())
    expect(input.value).toBe('')
    expect(screen.queryByText(/已保存 clangd 路径/)).toBeNull()
  })
})
