import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { root, modules, benchDir, inside, run, buildsReady } from './lib.mjs';
import { copyPackageInput, modulePackageInputs, packageFileHash, verifyPackageInputs } from './package-inputs.mjs';
import { collectRuntimeFiles, assertRuntimeFilesMatch } from './runtime-manifest.mjs';
import { prepareBundledToolchains } from './package-toolchains.mjs';
import { portableUsage, writePortableLaunchers, writePortableIntegrity } from './portable-launcher.mjs';

// Existence alone does not prove an output includes the latest source changes.
if (!process.argv.includes('--skip-build') || !buildsReady()) await run(process.execPath, [path.join(root, 'scripts/build.mjs')]);
const inputs = new Map(modules.map(item => [item.id, modulePackageInputs(item)]));
const require = createRequire(path.join(benchDir, 'package.json'));
const electronExe = require('electron');
const out = process.argv.find((arg) => arg.startsWith('--output='))?.slice('--output='.length);
const destination = inside(out || 'release/StudyTools-win-x64');
if (!path.relative(inside('release'), destination) || path.dirname(destination) !== inside('release')) {
  throw new Error('发布输出必须是 release 下独立的一级目录。');
}
const withToolchains = process.argv.includes('--with-toolchains');
if (withToolchains && (!out || fs.existsSync(destination))) {
  throw new Error('带工具链的发布包需要指定一个全新的 --output=release/目录。');
}
if (withToolchains && !fs.existsSync(inside(benchDir, 'native/bin/ccb-launcher.exe'))) {
  throw new Error('参赛版缺少编程执行器，请先运行 npm run build:native。');
}
const toolchains = withToolchains ? await prepareBundledToolchains() : null;
const appDir = inside(destination, 'resources/app');
const copied = new Set();
const copiedInputs = [];
const copy = (source, target) => copyPackageInput(source, target, { resolveTarget: inside, backup });
const copyAppInput = (source, target) => copyPackageInput(source, target, {
  resolveTarget: inside, backup, recordFile: (from, to) => copiedInputs.push([from, to]),
});
const backupRoot = inside('artifacts/portable-full-update', new Date().toISOString().replace(/[:.]/g, '-'));
fs.mkdirSync(backupRoot, {recursive: true});
const hash = packageFileHash;
function backup(file) {
  if (!fs.existsSync(file)) return;
  const relative = path.relative(root, file);
  const destination = inside(path.relative(root, backupRoot), 'baseline', relative);
  if (fs.existsSync(destination)) return;
  fs.mkdirSync(path.dirname(destination), {recursive: true});
  fs.copyFileSync(file, destination);
  fs.appendFileSync(path.join(backupRoot, 'backups.jsonl'), JSON.stringify({file: relative, sha256: hash(file)}) + '\n');
}
console.log(`更新前文件备份：${backupRoot}`);

// Credentials belong to the private data directory, never the shipped renderer/main sources.
function checkAssistantSources(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`发布输入不能包含目录链接：${file}`);
    if (entry.isDirectory()) checkAssistantSources(file);
    else if (/\.(?:cjs|mjs|js|json|html|css|md|txt)$/.test(entry.name) &&
      /sk-[A-Za-z0-9_-]{16,}/.test(fs.readFileSync(file, 'utf8'))) {
      throw new Error(`发布源码含疑似明文 API Key，已停止打包：${path.relative(root, file)}`);
    }
  }
}
checkAssistantSources(inside('desktop'));

// 本机已安装的同版本 Electron 运行时直接打包，不下载或升级全局工具。
console.log('打包 Electron 运行时…');
if (!process.argv.includes('--update') || !fs.existsSync(path.join(destination, 'StudyTools.exe'))) {
  copy(path.dirname(electronExe), destination);
}
const copiedElectron = path.join(destination, 'electron.exe');
const appExe = path.join(destination, 'StudyTools.exe');
if (fs.existsSync(copiedElectron)) {
  backup(appExe);
  if (fs.existsSync(appExe)) fs.copyFileSync(copiedElectron, appExe);
  else fs.renameSync(copiedElectron, appExe);
}
if (fs.existsSync(copiedElectron)) fs.unlinkSync(copiedElectron);
copyAppInput(path.join(root, 'desktop'), path.join(appDir, 'desktop'));
copyAppInput(path.join(root, 'modules.json'), path.join(appDir, 'modules.json'));
copy(path.join(root, 'THIRD_PARTY_NOTICES.md'), path.join(destination, 'THIRD_PARTY_NOTICES.md'));
if (toolchains) {
  console.log('收集随包编译与调试工具链…');
  copyAppInput(toolchains.directory, path.join(appDir, 'toolchains/native-c'));
}
const appPackage = { name: 'study-tools', productName: 'Study Tools', version: '1.0.0', main: 'desktop/main.cjs', private: true };
backup(path.join(appDir, 'package.json'));
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify(appPackage, null, 2));

for (const item of modules) {
  console.log(`收集 ${item.original}…`);
  const source = inside(item.directory);
  const output = path.join(appDir, item.directory);
  for (const input of inputs.get(item.id)) {
    const relative = withToolchains && item.id === 'codebench' && input === path.join('native', 'bin')
      ? path.join(input, 'ccb-launcher.exe') : input;
    copyAppInput(path.join(source, relative), path.join(output, relative));
  }
}

// 后端发布依赖的传递闭包；前端依赖已进入各自的生产 bundle。
const dependencyRoot = path.join(appDir, modules.find((m) => m.id === 'codebench').directory, 'node_modules');
function copyDependency(name, parentRequire = require) {
  if (copied.has(name)) return;
  const packageFile = parentRequire.resolve(`${name}/package.json`);
  const source = path.dirname(packageFile);
  const metadata = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
  const target = path.join(dependencyRoot, ...name.split('/'));
  copyAppInput(source, target);
  copied.add(name);
  const dependencyRequire = createRequire(packageFile);
  for (const dependency of Object.keys(metadata.dependencies ?? {})) copyDependency(dependency, dependencyRequire);
}
for (const dependency of ['better-sqlite3', 'zod', 'pyright']) copyDependency(dependency);
const readme = "学习工作台 Study Tools 1.0\r\n\r\n双击 StudyTools.exe 启动，无需安装 Node.js。\r\n四个学习模块在同一窗口内切换；编程运行与判题需要本机 C/C++ 编译器或 Python。\r\n学习数据保存在本目录的 .study-tools-data 中。整个文件夹构成完整应用，请连同数据一起保管。\r\n\r\ncuin AI 学习助手\r\n默认称呼为 cuin；右键顶部选择“与 cuin 对话”，或点击顶部入口、右下角角色。\r\n可发送文字、图片，或点击“看工作台”附上当前学习页面。图片能力按当前连接设置启用。\r\n输入框支持粘贴图片；Enter 发送，Shift+Enter 换行。角色可拖动，右键可隐藏。\r\n助手面板左侧边框可拖拽调宽，松手保存，双击还原默认宽度。\r\n\r\n模型与连接\r\n点击齿轮可选择 Agnes、DeepSeek 或新增自定义 OpenAI Chat Completions 兼容服务。\r\n可设置 API 地址、模型 ID、思考深度，测试连接并获取模型列表。密钥在本机加密保存，各连接独立。\r\nDeepSeek 可选默认、关闭、轻度、深入、最高思考；自定义服务可在兼容选项中选择思考参数格式。\r\n输出上限 0 表示服务商默认，包含思考预算；超时时间也可调整。具体能力与费用以模型服务商为准。\r\n本机服务可使用 http://localhost:端口/v1，并关闭“此接口需要 API Key”。远程接口使用 HTTPS。\r\n旧 Agnes 模型与密钥保留到原连接，更换接口地址后请重新填写对应密钥。\r\n\r\n历史、性格与记忆\r\n新对话保留历史；可搜索、继续、重命名和置顶，每条会话独立保存。\r\n“性格与记忆”可修改称呼、性格和教学方式，保存到 assistant/SOUL.md。\r\n长期记忆位于 assistant/MEMORY.md；点击消息下“记住这条”，确认后加入记忆，也可关闭记忆使用。\r\n旧 history.json 迁移后原样保留；图片只在内存，重启后需要重新附图。\r\n远程模型仅在发送时接收问题、启用的记忆和所选资料。本机模型需先启动对应兼容服务。\r\n\r\n角色动作参考：YunYueSama，https://github.com/YunYueSama/codex-deepseek-pet。\r\n公开版角色与壁纸为原创几何图形，开屏不含第三方视频。许可范围见 THIRD_PARTY_NOTICES.md 与 resources/app/desktop/ui/vendor。\r\n";
const bubbleGuide = '\r\n桌宠主动气泡\r\n工作台在前台时，闲置约 5 分钟会轻声提醒，回来时会欢迎你；连续学习约 25 分钟会提示歇一歇。\r\n长按头部摸头也有回应。气泡 10 秒后收起，点击文字打开聊天，点 × 可关闭。\r\n同一次闲置只提醒一次，主动提醒间隔至少 15 分钟；聊天、后台、最小化、隐藏桌宠时保持安静。\r\n右键“桌宠主动气泡”，或模型设置→更多设置，可关闭；这些本地互动不消耗模型额度。\r\n';
const toolchainGuide = toolchains
  ? '内置 GCC、G++、GDB、Python 和 clangd C/C++ 语言服务。可在 C 执行可视化体验真实运行和逐行调试，在编程练习和 C 数据结构体验本地编译与判题。'
  : '编程运行与判题需要本机 C/C++ 编译器或 Python。';
const moduleGuide = `全部 ${modules.length} 个模块在同一窗口内切换：${modules.map(item => item.name).join('、')}。\r\n${toolchainGuide}`;
backup(path.join(destination, '使用说明.txt'));
fs.writeFileSync(path.join(destination, '使用说明.txt'), '\ufeff' + readme.replace('双击 StudyTools.exe 启动，无需安装 Node.js。', '双击“一键启动.cmd”检查后启动；也可直接运行 StudyTools.exe，无需安装 Node.js。').replace('四个学习模块在同一窗口内切换；编程运行与判题需要本机 C/C++ 编译器或 Python。', moduleGuide) + bubbleGuide + portableUsage, 'utf8');
writePortableLaunchers(destination, { modules, withToolchains, backup });

// The same recorded inputs drive verification and the strict application-tree check.
const verifiedFiles = verifyPackageInputs(appDir, copiedInputs);
const verifiedNames = new Set(verifiedFiles.map(item => item.file));
function recordVerifiedFile(name, sourceHash) {
  const file = name.replaceAll('\\', '/');
  if (verifiedNames.has(file)) return;
  verifiedNames.add(file);
  verifiedFiles.push({ file, sha256: sourceHash });
}
function verifyGenerated(name, target, expected) {
  const actual = fs.readFileSync(target);
  if (!actual.equals(expected)) throw new Error(`发布文件不一致：${name}`);
  recordVerifiedFile(name, hash(target));
}
verifyGenerated('package.json', path.join(appDir, 'package.json'), Buffer.from(JSON.stringify(appPackage, null, 2)));
assertRuntimeFilesMatch(verifiedFiles.map(item => item.file), collectRuntimeFiles(appDir));
const manifest = {builtAt: new Date().toISOString(), modules: modules.map(({id, name, entry}) => ({id, name, entry})), backup: path.relative(root, backupRoot), files: verifiedFiles};
if (toolchains) {
  const { source, sha256, gcc, gdb, python } = toolchains;
  manifest.toolchains = { source, sha256, gcc, gdb, python };
}
backup(path.join(destination, 'release-manifest.json'));
fs.writeFileSync(path.join(destination, 'release-manifest.json'), JSON.stringify(manifest, null, 2));
fs.writeFileSync(path.join(backupRoot, 'release-manifest.json'), JSON.stringify(manifest, null, 2));
const portableIntegrity = writePortableIntegrity(destination, { runtimeDirectory: path.dirname(electronExe), backup });
console.log(`已验证 ${portableIntegrity.files.length} 个顶层便携入口、说明及 Electron 运行文件。`);
console.log(`已验证 ${modules.length} 个模块、${verifiedFiles.length} 个运行资源文件与源码一致。`);
console.log(`\n独立桌面程序已生成：${appExe}\n运行时依赖：${[...copied].join(', ')}`);
