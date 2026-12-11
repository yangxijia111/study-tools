import { describe, expect, it } from 'vitest'
import { parseMsvcEnvironment } from '../src/main/runner/msvc-env'

describe('MSVC 中文路径与宿主临时目录隔离', () => {
  it('保留中文编译器路径及 SDK 环境，不导入临时目录或无关变量', () => {
    const output = 'Path=D:\\开发工具\\bin;C:\\Windows\r\nINCLUDE=D:\\开发工具\\include\r\nLIB=D:\\SDK\\lib\r\nTEMP=D:\\旧临时目录\r\nTMP=D:\\旧临时目录\r\nUNRELATED=value\r\n'
    const decoded = Buffer.from(output, 'utf16le').toString('utf16le')
    expect(parseMsvcEnvironment(decoded, {})).toEqual({
      PATH: 'D:\\开发工具\\bin;C:\\Windows', INCLUDE: 'D:\\开发工具\\include', LIB: 'D:\\SDK\\lib'
    })
  })
  it('只保留环境差异，正确处理值内等号', () => {
    expect(parseMsvcEnvironment('INCLUDE=same\r\nLIBPATH=folder=a\r\nnot a variable', { INCLUDE: 'same' }))
      .toEqual({ LIBPATH: 'folder=a' })
  })
})
