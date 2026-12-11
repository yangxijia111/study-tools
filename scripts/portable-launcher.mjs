import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const portableScriptNames = ['一键启动.cmd', '检查运行环境.cmd', 'study-tools-portable.ps1'];
export const electronRequiredFiles = [
  'StudyTools.exe', 'ffmpeg.dll', 'd3dcompiler_47.dll',
  'dxcompiler.dll', 'dxil.dll', 'vulkan-1.dll', 'vk_swiftshader.dll', 'vk_swiftshader_icd.json',
  'icudtl.dat', 'resources.pak', 'chrome_100_percent.pak', 'chrome_200_percent.pak',
  'snapshot_blob.bin', 'v8_context_snapshot.bin', 'locales/zh-CN.pak', 'locales/en-US.pak',
];
export const portableUsage = '\r\n便携启动与离线自检\r\n请先完整解压到当前用户可写的文件夹，再双击“一键启动.cmd”；无需管理员权限、Node.js 或开发环境。\r\nGCC/G++、Python、GDB 与 clangd C/C++ 语言服务随完整便携包提供，无需在新电脑另外安装。\r\n双击“检查运行环境.cmd”可检查 Electron 文件、全部模块入口、内置工具链与数据目录写权限，失败会明确显示原因并返回非零状态。\r\n脚本仅调用 Windows 自带 PowerShell，不联网、不安装软件；启动 EXE 也不需要 Node.js。\r\n支持中文及空格路径；不要只复制 EXE，不要在压缩包内运行，避免放在 Program Files 等受保护目录。\r\n自检只在 .study-tools-data 下创建并删除临时写入探针，不修改已有学习库或手工工具链设置。\r\n顶层脚本、使用说明及 Electron 文件的 SHA-256 见 portable-integrity.json；应用文件见 release-manifest.json。\r\n自检通过表示基础文件和工具可用；实际界面、编译和调试流程仍以应用内运行结果为准。\r\n';

const sha256 = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const psQuote = value => `'${String(value).replaceAll("'", "''")}'`;
const crlf = value => value.replace(/\r?\n/g, '\r\n');

export function createPortableLauncherFiles({ modules, withToolchains = false }) {
  const bench = modules.find(item => item.id === 'codebench');
  if (!bench || modules.length === 0) throw new Error('便携启动器需要完整模块清单。');
  const entries = modules.map(({ id, name, directory, entry }) => ({ id, name, file: `${directory}/${entry}`.replaceAll('\\', '/') }));
  const appRequired = [
    'package.json', 'modules.json', 'desktop/main.cjs', 'desktop/ui/index.html',
    `${bench.directory}/out-suite/main/study-backend.js`,
    `${bench.directory}/node_modules/better-sqlite3/package.json`,
    `${bench.directory}/node_modules/zod/package.json`, `${bench.directory}/node_modules/pyright/package.json`,
    ...(withToolchains ? [`${bench.directory}/native/bin/ccb-launcher.exe`] : []),
  ];
  const cmd = check => crlf(`@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
"%SystemRoot%\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0study-tools-portable.ps1"${check ? ' -CheckOnly' : ''}
set "STUDY_TOOLS_EXIT=%ERRORLEVEL%"
${check ? '' : 'if "%STUDY_TOOLS_EXIT%"=="0" exit /b 0\n'}echo.
echo 请按任意键关闭此窗口。
pause >nul
exit /b %STUDY_TOOLS_EXIT%
`);
  const ps = `param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
$packageRoot = [IO.Path]::GetFullPath($PSScriptRoot)
$expectedModules = ConvertFrom-Json ${psQuote(JSON.stringify(entries))}
$electronFiles = ConvertFrom-Json ${psQuote(JSON.stringify(electronRequiredFiles))}
$appRequired = ConvertFrom-Json ${psQuote(JSON.stringify(appRequired))}
$sqliteCandidates = ConvertFrom-Json ${psQuote(JSON.stringify([
    `${bench.directory}/node_modules/better-sqlite3/prebuilds/win32-x64.node`,
    `${bench.directory}/node_modules/better-sqlite3/build/Release/better_sqlite3.node`,
  ]))}
$withToolchains = ${withToolchains ? '$true' : '$false'}

# 所有路径均相对于脚本目录；拒绝目录链接，避免检查或写入包外位置。
function Resolve-PackagePath([string]$relative) {
  if ([string]::IsNullOrWhiteSpace($relative) -or [IO.Path]::IsPathRooted($relative) -or $relative.Contains(':')) {
    throw "包内路径无效：$relative"
  }
  $current = $packageRoot
  foreach ($part in ($relative -split '[/\\\\]')) {
    if ($part -eq '' -or $part -eq '.' -or $part -eq '..') { throw "包内路径无效：$relative" }
    $current = Join-Path $current $part
    if (Test-Path -LiteralPath $current) {
      if (((Get-Item -LiteralPath $current -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) -ne 0) {
        throw "包内路径不能包含目录链接：$relative"
      }
    }
  }
  return $current
}
function Require-File([string]$relative) {
  $file = Resolve-PackagePath $relative
  if (!(Test-Path -LiteralPath $file -PathType Leaf) -or (Get-Item -LiteralPath $file -Force).Length -eq 0) {
    throw "缺少或为空的必要文件：$relative。请重新完整解压便携包，不要单独复制 EXE。"
  }
  return $file
}
function Check-Hash([string]$relative, [string]$expected) {
  $file = Require-File $relative
  if ($expected -notmatch '^[a-fA-F0-9]{64}$' -or (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash -ne $expected) {
    throw "文件完整性校验失败：$relative。请使用完整、未损坏的便携包。"
  }
}
# 参数由固定数组组成，不经过命令解释器；异步读取输出避免管道阻塞。
function Run-Probe([string]$relative, [string[]]$arguments, [string]$pattern) {
  $program = Require-File $relative
  $info = New-Object Diagnostics.ProcessStartInfo
  $info.FileName = $program
  $info.WorkingDirectory = $packageRoot
  $info.UseShellExecute = $false
  $info.CreateNoWindow = $true
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $info.StandardOutputEncoding = $utf8
  $info.StandardErrorEncoding = $utf8
  $info.Arguments = (($arguments | ForEach-Object { '"' + $_.Replace('"', '\\"') + '"' }) -join ' ')
  $process = New-Object Diagnostics.Process
  $process.StartInfo = $info
  try {
    [void]$process.Start()
    $stdout = $process.StandardOutput.ReadToEndAsync()
    $stderr = $process.StandardError.ReadToEndAsync()
    if (!$process.WaitForExit(15000)) {
      $process.Kill()
      throw "工具响应超时：$relative"
    }
    $text = $stdout.GetAwaiter().GetResult() + $stderr.GetAwaiter().GetResult()
    if ($process.ExitCode -ne 0 -or $text -notmatch $pattern) {
      throw "内置工具无法正常运行：$relative（退出码 $($process.ExitCode)）。$text"
    }
    Write-Host "通过：$relative"
  } finally { $process.Dispose() }
}
try {
  if ([Environment]::OSVersion.Platform -ne [PlatformID]::Win32NT -or [Environment]::OSVersion.Version.Major -lt 10 -or ![Environment]::Is64BitOperatingSystem) {
    throw '此便携包仅支持 Windows 10/11 x64。'
  }
  if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64' -or $env:PROCESSOR_ARCHITEW6432 -eq 'ARM64') { throw '此便携包需要 x64 电脑。' }
  Write-Host '学习工作台：正在检查便携运行环境…'
  foreach ($file in $electronFiles) { [void](Require-File $file) }
  $integrity = Get-Content -LiteralPath (Require-File 'portable-integrity.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($integrity.schemaVersion -ne 1 -or @($integrity.files).Count -eq 0) { throw '顶层完整性清单无效。' }
  $topHashes = @{}
  foreach ($record in $integrity.files) {
    if ($topHashes.ContainsKey($record.file)) { throw "完整性清单包含重复路径：$($record.file)" }
    $topHashes[$record.file] = $record.sha256
    Check-Hash $record.file $record.sha256
  }
  foreach ($required in @($electronFiles) + @('一键启动.cmd', '检查运行环境.cmd', 'study-tools-portable.ps1', '使用说明.txt', 'release-manifest.json')) {
    if (!$topHashes.ContainsKey($required)) { throw "完整性清单缺少必要文件：$required" }
  }
  $manifest = Get-Content -LiteralPath (Require-File 'release-manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $appHashes = @{}
  foreach ($record in $manifest.files) {
    if ($appHashes.ContainsKey($record.file)) { throw "应用清单包含重复路径：$($record.file)" }
    $appHashes[$record.file] = $record.sha256
  }
  if (@($manifest.modules).Count -ne @($expectedModules).Count) { throw '发布模块数量与便携入口不一致。' }
  foreach ($file in @($appRequired) + @($expectedModules | ForEach-Object { $_.file })) {
    if (!$appHashes.ContainsKey($file)) { throw "应用完整性清单缺少必要文件：$file" }
    Check-Hash "resources/app/$file" $appHashes[$file]
  }
  # SQLite 官方预编译布局与本机编译布局二选一，不复制或伪造旧路径。
  $sqliteReady = $false
  foreach ($candidate in $sqliteCandidates) {
    if (Test-Path -LiteralPath (Resolve-PackagePath "resources/app/$candidate") -PathType Leaf) {
      if (!$appHashes.ContainsKey($candidate)) { throw "SQLite 原生模块不在应用清单中：$candidate" }
      Check-Hash "resources/app/$candidate" $appHashes[$candidate]
      $sqliteReady = $true
      break
    }
  }
  if (!$sqliteReady) { throw '缺少 Windows x64 SQLite 原生模块（prebuilds/win32-x64.node 或 build/Release/better_sqlite3.node）。' }
  $catalog = Get-Content -LiteralPath (Require-File 'resources/app/modules.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  if (@($catalog).Count -ne @($expectedModules).Count) { throw '模块目录数量不一致。' }
  foreach ($module in $expectedModules) {
    $actual = @($catalog | Where-Object { $_.id -eq $module.id })
    if ($actual.Count -ne 1 -or ($actual[0].directory + '/' + $actual[0].entry) -ne $module.file) { throw "模块入口不一致：$($module.name)" }
  }
  Write-Host "通过：全部 $(@($expectedModules).Count) 个模块静态入口及 Electron 文件。"

  # 探针只使用新建的随机临时文件，不读取、覆盖或迁移已有学习数据。
  $dataDirectory = Resolve-PackagePath '.study-tools-data'
  [void][IO.Directory]::CreateDirectory($dataDirectory)
  $probe = Join-Path $dataDirectory ('.portable-check-' + [Guid]::NewGuid().ToString('N') + '.tmp')
  try {
    $stream = New-Object IO.FileStream($probe, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.WriteByte(1); $stream.Flush() } finally { $stream.Dispose() }
  } finally { if (Test-Path -LiteralPath $probe) { Remove-Item -LiteralPath $probe -Force } }
  Write-Host '通过：包内学习数据目录可写。'

  # 环境仅作用于本进程及其子进程，不修改系统设置。
  foreach ($name in @('ELECTRON_RUN_AS_NODE', 'ELECTRON_RENDERER_URL', 'NODE_OPTIONS', 'NODE_PATH', 'PYTHONHOME', 'PYTHONPATH', 'PYTHONSTARTUP')) {
    [Environment]::SetEnvironmentVariable($name, $null, 'Process')
  }
  if ($withToolchains) {
    if (!$manifest.toolchains) { throw '完整便携包缺少内置工具链元数据。' }
    $toolRoot = 'resources/app/toolchains/native-c'
    foreach ($file in @('bin/gcc.exe', 'bin/g++.exe', 'bin/gdborig.exe', 'bin/clangd.exe', 'opt/bin/python3.exe', 'opt/bin/libpython3.14.dll', 'opt/lib/python3.14/encodings/__init__.py', 'share/gdb/python/gdb/__init__.py')) {
      $appFile = "toolchains/native-c/$file"
      if (!$appHashes.ContainsKey($appFile)) { throw "内置工具链清单缺少：$file" }
      Check-Hash "resources/app/$appFile" $appHashes[$appFile]
    }
    $clangResources = @($manifest.files | Where-Object { $_.file -like 'toolchains/native-c/lib/clang/23/*' })
    if ($clangResources.Count -eq 0) { throw '内置 clangd 缺少 lib/clang/23 资源。' }
    foreach ($record in $clangResources) { Check-Hash ("resources/app/" + $record.file) $record.sha256 }
    $env:PATH = (Resolve-PackagePath "$toolRoot/bin") + ';' + (Resolve-PackagePath "$toolRoot/opt/bin") + ';' + (Join-Path $env:SystemRoot 'System32')
    $env:PYTHONDONTWRITEBYTECODE = '1'
    $env:PYTHONUTF8 = '1'
    Run-Probe "$toolRoot/bin/gcc.exe" @('--version') '16\\.2\\.0'
    Run-Probe "$toolRoot/bin/g++.exe" @('--version') '16\\.2\\.0'
    Run-Probe "$toolRoot/bin/clangd.exe" @('--version') '23\\.1\\.0'
    Run-Probe "$toolRoot/opt/bin/python3.exe" @('-I', '-B', '-c', 'import sys, encodings, json, sqlite3; print(sys.version.split()[0])') '3\\.14\\.6'
    $env:PYTHONHOME = Resolve-PackagePath "$toolRoot/opt"
    $env:PYTHONPATH = Resolve-PackagePath "$toolRoot/share/gdb/python"
    try {
      Run-Probe "$toolRoot/bin/gdborig.exe" @('-nx', '-nh', '-batch', '-ex', 'show version', '-ex', 'python import gdb; print(123456789)') '(?s)17\\.2.*123456789'
    } finally {
      [Environment]::SetEnvironmentVariable('PYTHONHOME', $null, 'Process')
      [Environment]::SetEnvironmentVariable('PYTHONPATH', $null, 'Process')
    }
  } else { Write-Host '提示：此包未包含编译工具链；本机编译和调试需另有可用工具。' }
  Write-Host '运行环境检查通过。'
  if (!$CheckOnly) {
    $started = Start-Process -FilePath (Require-File 'StudyTools.exe') -WorkingDirectory $packageRoot -PassThru
    if ($started.WaitForExit(1200) -and $started.ExitCode -ne 0) { throw "应用启动后异常退出（退出码 $($started.ExitCode)）。" }
    Write-Host '已发送应用启动请求。'
    $started.Dispose()
  }
  exit 0
} catch {
  Write-Host ("检查失败：" + $_.Exception.Message) -ForegroundColor Red
  Write-Host '请完整解压到当前用户可写的文件夹后重试；无需管理员权限，不会自动联网安装或修改学习库。'
  exit 1
}
`;
  return new Map([
    ['一键启动.cmd', Buffer.from(cmd(false), 'utf8')],
    ['检查运行环境.cmd', Buffer.from(cmd(true), 'utf8')],
    ['study-tools-portable.ps1', Buffer.from('\ufeff' + crlf(ps), 'utf8')],
  ]);
}

export function writePortableLaunchers(destination, options) {
  const files = createPortableLauncherFiles(options);
  for (const [name, content] of files) {
    const target = path.join(destination, name);
    options.backup?.(target);
    fs.writeFileSync(target, content);
    if (!fs.readFileSync(target).equals(content)) throw new Error(`便携入口写入校验失败：${name}`);
  }
  return [...files.keys()];
}

// 顶层清单单独记录，保持原应用文件清单相对于 resources/app 的语义。
export function writePortableIntegrity(destination, { runtimeDirectory, backup }) {
  const records = new Map();
  function add(name, source) {
    const file = name.replaceAll('\\', '/');
    const target = path.join(destination, file);
    if (!fs.statSync(target, { throwIfNoEntry: false })?.isFile() || fs.statSync(target).size === 0) throw new Error(`便携包缺少必要文件：${file}`);
    const digest = sha256(target);
    if (source && digest !== sha256(source)) throw new Error(`便携 Electron 文件与源运行时不一致：${file}`);
    records.set(file, { file, sha256: digest });
  }
  function walk(directory, relative = '') {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const name = path.posix.join(relative, entry.name);
      const full = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`Electron 运行时不能含链接：${name}`);
      if (entry.isDirectory()) walk(full, name);
      else if (entry.isFile() && entry.name !== 'debug.log') add(name === 'electron.exe' ? 'StudyTools.exe' : name, full);
    }
  }
  walk(runtimeDirectory);
  for (const file of [...electronRequiredFiles, ...portableScriptNames, '使用说明.txt', 'THIRD_PARTY_NOTICES.md', 'release-manifest.json']) add(file);
  const manifest = { schemaVersion: 1, algorithm: 'SHA-256', files: [...records.values()].sort((a, b) => a.file.localeCompare(b.file, 'en')) };
  const target = path.join(destination, 'portable-integrity.json');
  backup?.(target);
  fs.writeFileSync(target, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}
