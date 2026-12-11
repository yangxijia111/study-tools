import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanText, isExampleValue, decodeText, classifyPath, audit } from '../scripts/public-release-audit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function secret() { return 'sk-' + randomBytes(30).toString('hex'); }

test('凭据仅保留类别与行号，不能包含匹配值或可逆 URI', () => {
  const value = secret();
  const credentialUri = 'https://' + 'service:' + randomBytes(20).toString('hex') + '@private.example.invalid/api';
  const result = scanText(`const apiKey = "${value}";\nconst endpoint = "${credentialUri}";`);
  assert.ok(result.findings.some(item => item.category === 'credential.provider-key' && item.line === 1));
  assert.ok(result.findings.some(item => item.category === 'credential.uri-userinfo' && item.line === 2));
  assert.equal(JSON.stringify(result).includes(value), false);
  assert.equal(JSON.stringify(result).includes(credentialUri), false);
  const fixture = scanText('const fetchImpl = () => {};\nconst apiKey = "sk-readable-fixture-for-tests-only";', 'tests/provider.test.cjs');
  assert.equal(fixture.findings.some(item => item.assessment === 'requires-review'), false);
  const realShapedInTest = scanText(`const fetchImpl = () => {};\napiKey = "${value}";`, 'tests/provider.test.cjs');
  assert.ok(realShapedInTest.findings.some(item => item.assessment === 'requires-review'));
});

test('示例和环境变量引用不会混同已确认凭据格式', () => {
  const example = 'sk-' + 'example-' + 'key-for-documentation-only';
  const result = scanText(`apiKey = "${example}"\napiKey = process.env.SERVICE_KEY\npassword = "changeme"\npassword = settings.password`);
  assert.equal(result.findings.some(item => item.category.startsWith('credential.')), false);
  assert.ok(result.examples.length >= 2);
  assert.equal(result.referencesSuppressed, 2);
  assert.equal(isExampleValue('your-api-key'), true);
  assert.equal(isExampleValue(secret()), false);
  const expressions = scanText('const token = tokenize(source);\nconst TOKEN = /^[a-z_-]+$/;\napiKey = readField(form);', 'production.cjs');
  assert.equal(expressions.findings.some(item => item.category.startsWith('credential.')), false);
  const unquotedConfig = scanText('API_KEY=' + randomBytes(24).toString('hex'), '.env');
  assert.ok(unquotedConfig.findings.some(item => item.category === 'credential.assignment'));
});

test('短明文密码按赋值上下文识别，只有 PEM 标记不能判真实私钥', () => {
  const password = randomBytes(5).toString('hex');
  const literal = scanText(`password = "${password}"\nconst documentation = "-----BEGIN PRIVATE KEY-----";`);
  assert.ok(literal.findings.some(item => item.category === 'credential.assignment'));
  assert.equal(literal.findings.some(item => item.category === 'credential.private-key'), false);
  const pem = ['-----BEGIN PRIVATE KEY-----', randomBytes(60).toString('base64'), randomBytes(60).toString('base64'), '-----END PRIVATE KEY-----'].join('\n');
  assert.ok(scanText(pem).findings.some(item => item.category === 'credential.private-key'));
});

test('个人路径、内网、回环和普通公开 API 分别分类', () => {
  const result = scanText('C:\\Users\\fixture-user\\AppData\\file.json\nhttp://192.168.12.34/api\nhttp://127.0.0.1:8080\nhttps://api.openai.com/v1\nmail@example.com');
  assert.ok(result.findings.some(item => item.category === 'absolute-path.personal'));
  assert.ok(result.findings.some(item => item.category === 'network.private-address'));
  assert.ok(result.findings.some(item => item.category === 'network.loopback' && item.severity === 'info'));
  assert.equal(result.findings.some(item => item.line === 4), false);
  assert.ok(result.examples.some(item => item.category === 'personal-information.email'));
});

test('未识别的供应商仅提示待核，不能判私服，常见官方端点不误判', () => {
  const unknown = 'https://' + 'proxy.audit-fixture.invalid-provider.net' + '/v1';
  const text = `const BASE_URL = '${unknown}';\nconst baseUrl = 'https://api.deepseek.com/v1';`;
  const result = scanText(text, 'desktop/assistant-provider.cjs');
  assert.ok(result.findings.some(item => item.category === 'configuration.provider-preset-needs-verification' && item.severity === 'info' && item.line === 1));
  assert.equal(result.findings.some(item => item.line === 2), false);
  assert.equal(JSON.stringify(result).includes(unknown), false);
  const agnes = scanText("const BASE_URL = 'https://apihub.agnes-ai.com/v1';", 'desktop/assistant-provider.cjs');
  assert.equal(agnes.findings.length, 0);
  const unverifiedSubdomain = scanText("const BASE_URL = 'https://unverified-subdomain.agnes-ai.com/v1';", 'desktop/assistant-provider.cjs');
  assert.ok(unverifiedSubdomain.findings.some(item => item.category === 'configuration.provider-preset-needs-verification'));
});

test('文本检测支持字节和 UTF16，数据库及二进制不解析', () => {
  assert.equal(decodeText(Buffer.from('hello'), 'extensionless').text, 'hello');
  assert.equal(decodeText(Buffer.from([0, 1, 2, 3]), 'file.txt').reason, 'binary-null-byte');
  assert.equal(decodeText(Buffer.from('SQLite format 3\0'), 'file.bin').reason, 'database-magic');
  assert.equal(decodeText(Buffer.concat([Buffer.from([255, 254]), Buffer.from('配置测试', 'utf16le')]), 'sample.txt').text, '配置测试');
  assert.equal(classifyPath('.study-tools-data/accounts.json'), 'private-runtime-data');
  assert.equal(classifyPath('.task-backups/backup.json'), 'private-runtime-data');
  assert.equal(classifyPath('data/store.db'), 'database');
});

test('输出越界在运行 Git 前拒绝，且不回显输入路径', async () => {
  await assert.rejects(audit({ output: '../outside.json' }), error => /报告只允许/.test(error.message));
});

test('集成覆盖所有 refs、已删除历史、仅暂存、忽略与候选并验证 Git 不变', async () => {
  const parent = path.join(root, '.cache/public-release-audit');
  fs.mkdirSync(parent, { recursive: true });
  const fixture = fs.mkdtempSync(path.join(parent, 'fixture-'));
  function git(args) {
    const result = spawnSync('git', ['-c', 'core.hooksPath=', '-c', 'commit.gpgsign=false', '-C', fixture, ...args], { encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, '夹具 Git 命令应成功');
    return result.stdout.trim();
  }
  try {
    git(['init', '--initial-branch=main']);
    const value = secret();
    const indexValue = secret();
    fs.writeFileSync(path.join(fixture, '.gitignore'), '.cache/\n.study-tools-data/\nignored-file.txt\n');
    fs.writeFileSync(path.join(fixture, 'config.txt'), `apiKey = "${value}"\n`);
    git(['add', '.']);
    git(['-c', 'user.name=审计测试', '-c', 'user.email=audit@example.invalid', 'commit', '--no-verify', '-m', '历史夹具']);
    const first = git(['rev-parse', 'HEAD']);
    git(['update-ref', 'refs/audit-fixture/snapshot', first]);
    git(['update-ref', 'refs/audit-fixture/tree-only', git(['rev-parse', 'HEAD^{tree}'])]);
    fs.unlinkSync(path.join(fixture, 'config.txt'));
    git(['add', '-u']);
    git(['-c', 'user.name=审计测试', '-c', 'user.email=audit@example.invalid', 'commit', '--no-verify', '-m', '删除夹具']);
    fs.writeFileSync(path.join(fixture, 'index-only.txt'), `apiKey = "${indexValue}"\n`);
    git(['add', 'index-only.txt']);
    fs.writeFileSync(path.join(fixture, 'index-only.txt'), '已清理工作树\n');
    fs.writeFileSync(path.join(fixture, 'candidate.txt'), 'password = "changeme"\n');
    fs.writeFileSync(path.join(fixture, 'ignored-file.txt'), '没有秘密\n');
    fs.mkdirSync(path.join(fixture, '.study-tools-data'));
    fs.writeFileSync(path.join(fixture, '.study-tools-data/never-read.json'), `apiKey = "${secret()}"\n`);
    const beforeIndex = git(['ls-files', '--stage']);
    const beforeRefs = git(['for-each-ref', '--format=%(refname) %(objectname)']);
    const { report } = await audit({ root: fixture, output: '.cache/public-release-audit/result.json' });
    assert.ok(report.history.refs.some(item => item.name === 'refs/audit-fixture/snapshot'));
    assert.ok(report.findings.some(item => item.path === 'config.txt' && item.treeRefExamples?.some(ref => ref.name === 'refs/audit-fixture/tree-only')));
    assert.equal(report.history.unmappedBlobs, 0);
    assert.equal(report.history.commits, 2);
    assert.ok(report.findings.some(item => item.scope === 'history' && item.path === 'config.txt' && item.category === 'credential.provider-key'));
    assert.ok(report.findings.some(item => item.scope === 'index' && item.path === 'index-only.txt' && item.category === 'credential.provider-key'));
    assert.equal(report.findings.some(item => item.path.includes('never-read') && item.category.startsWith('credential.')), false);
    assert.ok(report.coverage.worktree.skipped['private-runtime-not-parsed'] >= 1);
    assert.equal(report.inventory.uploadCandidatesUntracked, 1);
    assert.equal(report.policy.gitignoreRemovesTrackedOrHistory, false);
    assert.equal(report.coverage.worktree.accountedFor, true);
    assert.equal(report.coverage.objects.accountedFor, true);
    assert.ok(Object.values(report.integrity).every(Boolean));
    assert.equal(git(['ls-files', '--stage']), beforeIndex);
    assert.equal(git(['for-each-ref', '--format=%(refname) %(objectname)']), beforeRefs);
    const encoded = JSON.stringify(report);
    assert.equal(encoded.includes(value), false);
    assert.equal(encoded.includes(indexValue), false);
    await assert.rejects(audit({ root: fixture, output: '.cache/public-release-audit/result.json' }), error => error.code === 'EEXIST');
  } finally {
    fs.rmSync(fixture, { recursive: true, force: true });
  }
});
