/** 只导入编译器所需变量，避免 vcvars 的临时目录覆盖宿主的本地数据策略。 */
export function parseMsvcEnvironment(
  output: string,
  inherited: Record<string, string | undefined>
): Record<string, string> {
  const allowed = new Set(['PATH', 'INCLUDE', 'LIB', 'LIBPATH'])
  const environment: Record<string, string> = {}
  for (const line of output.split(/\r?\n/)) {
    const matched = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
    if (matched === null) continue
    const key = (matched[1] ?? '').toUpperCase()
    const value = matched[2] ?? ''
    if (allowed.has(key) && value !== inherited[key]) environment[key] = value
  }
  return environment
}
