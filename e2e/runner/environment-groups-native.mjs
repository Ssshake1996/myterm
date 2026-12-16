// Exercise the installed plugin in an isolated DSH. No terminal, API or model request is sent.
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { chromium } from '../../integrations/dsh-remote-ops/node_modules/playwright-core/index.mjs';

const cli = process.env.DSH_CLI;
if (!cli || !process.argv[2]) throw Error('Set DSH_CLI and pass the plugin tgz');
const archive = resolve(process.argv[2]), out = resolve(process.env.GROUP_TEST_OUTPUT || 'output/playwright/environment-groups');
await mkdir(out, { recursive: true });
const home = await mkdtemp(join(out, 'home-')), profile = join(home, 'profiles/web');
const run = promisify(execFile), windows = process.platform === 'win32';
const env = { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1', GROUP_TEST_KEY: 'isolated-test-fixture' };
const result = { steps: [], errors: [], sha256: createHash('sha256').update(await readFile(archive)).digest('hex'),
  hostVersion: JSON.parse(await readFile(join(dirname(cli), '../package.json'), 'utf8')).version };
const pass = name => { result.steps.push(name); console.log('PASS', name); };
let browser, page, host;
try {
  await mkdir(profile, { recursive: true });
  await writeFile(join(profile, 'cordis.patch.yml'), [
    '- id: workspace-controller', '  config:', '    documentsDirectory: ' + JSON.stringify(join(home, 'documents')),
    '- id: ui-settings-general', '  config:', '    welcomeNoticeVersion: 2026-09-28.1',
    '- id: agent-default-model', '  config:', '    provider: group-test', '    model: group-test',
    '- id: llm-pi-ai', '  config:', '    providers:', '      group-test:', '        api: openai-completions',
    '        baseURL: http://127.0.0.1:1/v1', '        apiKeyEnv: GROUP_TEST_KEY', '        models:',
    '          - id: group-test', '            name: Groups', '            contextWindow: 262144', '            maxTokens: 4096', '            input: [text]', '',
  ].join('\n'));
  await run(process.execPath, [cli, 'plugin', '--profile', 'web', 'add', archive], { env, windowsHide: true, timeout: 240000, maxBuffer: 8000000 });
  result.installed = JSON.parse(await readFile(join(profile, 'node_modules/@dsh/remote-ops/package.json'), 'utf8')).version;
  const probe = createServer();
  await new Promise(r => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise(r => probe.close(r));
  host = spawn(process.execPath, [cli, '--profile', 'web', '--host', '127.0.0.1', '--port', String(port), '--no-open'],
    { env, windowsHide: true, detached: !windows, stdio: ['ignore', 'pipe', 'ignore'] });
  let startup = '';
  host.stdout.on('data', chunk => { startup = (startup + chunk).slice(-16000); });
  const url = new RegExp('http://127\\.0\\.0\\.1:' + port + '/\\?\\S+');
  for (let n = 0; n < 900 && host.exitCode === null && !url.test(startup); n++) await delay(100);
  if (!url.test(startup)) throw Error('DSH did not start');
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(10000);
  page.on('pageerror', error => result.errors.push(error.message));
  page.on('response', async response => {
    if (new URL(response.url()).pathname === '/api/dsh-remote-ops/state' && response.ok()) {
      const snapshot = await response.json().catch(() => null);
      if (snapshot?.pluginVersion) result.runtime = snapshot.pluginVersion;
    }
  });
  const role = (type, name) => page.getByRole(type, { name, exact: true });
  const button = name => role('button', name), field = name => page.getByLabel(name, { exact: true });
  const drawer = page.locator('.dsh-remote-ops__environmentDrawer:visible');
  const option = name => role('option', name);
  const open = async () => {
    if (!await button('环境管理').isVisible()) await button('Remote Ops').click();
    await field('终端输出').waitFor();
    if (!await drawer.isVisible()) await button('环境管理').click();
    await role('tab', '终端环境').click();
  };
  const filter = async (name, kind = '终端环境') => {
    const mobile = role('combobox', kind + ' 环境分组');
    if (await mobile.isVisible()) await mobile.selectOption(name);
    else await button('筛选分组 ' + (name || '全部分组')).click();
  };
  const edit = async name => { await button('更多环境操作 ' + name).click(); await button('编辑').click(); };
  const group = role('combobox', '环境分组'), api = role('combobox', 'API 分组');
  const create = async (input, name) => {
    await input.click(); await input.fill(name); await option('新建分组“' + name + '”').click();
    assert.equal(await input.inputValue(), name);
  };
  const save = async (name, api = false) => {
    await button(api ? '保存 API 环境' : '保存').click();
    await button('更多环境操作 ' + name).waitFor();
  };
  const capture = async name => {
    const menu = drawer.getByRole('listbox');
    const bounds = await menu.boundingBox(), box = await drawer.boundingBox();
    assert.ok(bounds.x >= box.x && bounds.x + bounds.width <= box.x + box.width + 1);
    assert.ok(bounds.y >= box.y && bounds.y + bounds.height <= box.y + box.height + 1);
    await drawer.screenshot({ path: join(out, name + '.png') });
  };
  await page.goto(startup.match(url)[0]);
  await open();
  const addEmptyGroup = async name => {
    await button('+ 分组').click();
    await field('环境分组名称').fill(name); await field('环境分组名称').press('Enter');
    await button('分组 ' + name).waitFor();
  };
  await addEmptyGroup('A 机房');
  await button('+ 环境').click(); assert.equal(await group.inputValue(), 'A 机房');
  await create(group, '不应保存'); await button('取消').click();
  await filter('');
  await button('+ 环境').click();
  assert.equal(await group.inputValue(), '默认分组');
  await field('显示名称').fill('SSH 测试');
  await group.click(); await option('A 机房').waitFor();
  assert.equal(await option('不应保存').count(), 0);
  await group.fill('机房'); await group.press('Escape');
  assert.equal(await group.inputValue(), '默认分组');
  await group.click(); await option('A 机房').click();
  await field('主机地址').fill('ssh.example.invalid'); await save('SSH 测试');
  pass('Selected group, default from all groups, discarded draft, empty group and SSH save');
  await button('+ 环境').click();
  await field('连接协议').selectOption('telnet'); await field('显示名称').fill('Telnet 测试');
  await create(group, 'B 机房'); await field('主机地址').fill('telnet.example.invalid'); await save('Telnet 测试');
  await button('+ 环境').click();
  await field('连接协议').selectOption('serial'); await field('显示名称').fill('Serial 测试');
  await group.click(); await capture('terminal-groups');
  await group.fill('机房'); await group.press('ArrowDown'); await group.press('Enter');
  assert.equal(await group.inputValue(), 'B 机房');
  await field('串口号 / 设备路径').fill(windows ? 'COM252' : '/dev/ttyUSB252'); await save('Serial 测试');
  pass('Inline Telnet group and keyboard selection for Serial');
  await filter('A 机房'); await edit('SSH 测试'); assert.equal(await group.inputValue(), 'A 机房');
  await group.click(); await option('B 机房').click(); await save('SSH 测试');
  await button('更多环境操作 Serial 测试').waitFor();
  pass('Moved an SSH entry between groups and followed the selected filter');
  for (let n = 1; n <= 8; n++) await addEmptyGroup('联调 ' + n);
  await button('+ 环境').click(); await group.click();
  const last = option('联调 8');
  await last.waitFor();
  await page.waitForFunction(() => {
    const menu = document.querySelector('.ro-group-list');
    return menu && menu.scrollHeight > menu.clientHeight && menu.scrollTop > 0;
  });
  await group.fill('A 机'); await option('A 机房').click();
  assert.equal(await group.inputValue(), 'A 机房');
  await button('取消').click();
  pass('A long list scrolls to the selected group and filtering finds an empty group');
  await drawer.getByRole('tab', { name: 'API', exact: true }).click();
  await button('新建 API 环境').click(); assert.equal(await api.inputValue(), '默认分组');
  await api.click(); assert.equal(await option('B 机房').count(), 0);
  await create(api, '接口联调');
  await field('API 环境名称').fill('API 测试'); await field('Base URL').fill('https://api.example.invalid');
  await field('API 认证方式').selectOption('none'); await save('API 测试', true);
  await filter('接口联调', 'API'); await button('新建 API 环境').click();
  assert.equal(await api.inputValue(), '接口联调');
  await api.click(); await capture('api-groups'); await option('默认分组').click();
  await field('API 环境名称').fill('API 默认'); await field('Base URL').fill('https://default.example.invalid');
  await field('API 认证方式').selectOption('none'); await save('API 默认', true);
  await edit('API 默认'); await api.click(); await api.fill('联调'); await option('接口联调').click(); await save('API 默认', true);
  await button('更多环境操作 API 测试').waitFor();
  pass('Independent API groups, filter inheritance, default and move to an existing group');
  await page.reload(); await open();
  await filter('B 机房');
  for (const name of ['SSH 测试', 'Telnet 测试', 'Serial 测试']) await button('更多环境操作 ' + name).waitFor();
  await edit('Serial 测试'); assert.equal(await group.inputValue(), 'B 机房');
  await group.click(); await option('A 机房').waitFor(); assert.equal(await option('接口联调').count(), 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await option('B 机房').waitFor(); await capture('narrow-groups');
  await option('A 机房').click(); await button('取消').click();
  await drawer.getByRole('tab', { name: 'API', exact: true }).click(); await filter('接口联调', 'API');
  await edit('API 默认'); assert.equal(await api.inputValue(), '接口联调');
  pass('Persistence after reload, cross-list isolation and a 390px window');
  assert.equal(result.runtime, result.installed);
  assert.deepEqual(result.errors, []);
  result.passed = true;
} catch (error) {
  result.error = error.message;
  await page?.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
  throw error;
} finally {
  await writeFile(join(out, 'evidence.json'), JSON.stringify(result, null, 2));
  await browser?.close();
  if (host && host.exitCode === null) {
    if (windows) await run('taskkill.exe', ['/PID', String(host.pid), '/T', '/F'], { windowsHide: true }).catch(() => {});
    else { try { process.kill(-host.pid, 'SIGTERM'); } catch {} }
  }
}
