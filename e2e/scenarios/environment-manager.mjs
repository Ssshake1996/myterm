import assert from 'node:assert/strict';

export async function verifyEnvironmentManager(t, { api, device, apiUrl }) {
  const p = t.page, panel = p.locator('.dsh-remote-ops');
  const manager = () => p.locator('.dsh-remote-ops__environmentManager:visible');
  const until = async fn => { for (let i = 0; i < 100; i++) { if (await fn()) return; await p.waitForTimeout(100); } throw Error('Environment manager did not settle'); };
  const row = name => manager().locator('[data-environment-row]').filter({ hasText: name });
  const selectGroup = name => manager().locator('.dsh-remote-ops__environmentMobileGroup select').selectOption(name);
  const toggle = name => manager().getByRole('button', { name: '分组 ' + name, exact: true });
  const more = name => row(name).getByRole('button', { name: '更多环境操作 ' + name, exact: true }).click();
  const confirmation = () => p.getByRole('dialog', { name: '确认操作', exact: true });
  const environments = [
    { id: 'layout-prod-a', name: '布局生产 A', group: '布局生产' },
    { id: 'layout-prod-b', name: '布局生产 B', group: '布局生产' },
    { id: 'layout-test', name: '布局测试', group: '布局测试' },
  ];
  for (const environment of environments) await api('action', { action: 'environment.save', environment: { ...environment, host: device.host, port: device.port, username: device.username }, password: device.password ?? 'e2e-device-pass' });
  await api('action', { action: 'group.create', name: '布局空分组' });
  for (const suffix of ['A', 'B']) await api('api', { action: 'environment.save', environment: { name: '布局 API ' + suffix, group: '布局 API', baseUrl: apiUrl, auth: { mode: 'none' } } });
  await api('api', { action: 'environment.save', environment: { name: '同名分组 API', group: '布局生产', baseUrl: apiUrl, auth: { mode: 'none' } } });
  await panel.getByRole('button', { name: '环境管理', exact: true }).click();
  await p.getByRole('tab', { name: '终端环境', exact: true }).click();
  await t.step('各组可独立折叠，搜索临时展开匹配项，终端与 API 的同名组分别记忆', async () => {
    const production = toggle('布局生产'), test = toggle('布局测试');
    await production.waitFor();
    assert.equal(await production.getAttribute('aria-expanded'), 'true');
    await production.focus(); await p.keyboard.press('Space');
    assert.equal(await production.getAttribute('aria-expanded'), 'false');
    assert.equal(await row('布局生产 A').isVisible(), false);
    assert.equal(await row('布局测试').isVisible(), true);
    await test.click();
    const search = manager().getByLabel('搜索 终端环境 环境', { exact: true });
    await search.fill('生产 A');
    assert.equal(await row('布局生产 A').isVisible(), true);
    assert.equal(await row('布局生产 B').isVisible(), false);
    await search.fill('');
    assert.equal(await production.getAttribute('aria-expanded'), 'false');
    assert.equal(await test.getAttribute('aria-expanded'), 'false');
    const tabs = p.getByRole('tablist', { name: '环境类型' });
    await tabs.getByRole('tab', { name: 'API', exact: true }).click();
    await row('同名分组 API').waitFor();
    assert.equal(await production.getAttribute('aria-expanded'), 'true');
    await production.click();
    await tabs.getByRole('tab', { name: '终端环境', exact: true }).click();
    await production.focus(); await p.keyboard.press('Enter');
    assert.equal(await row('布局生产 A').isVisible(), true);
    assert.equal(await test.getAttribute('aria-expanded'), 'false');
    await test.click();
    // Leave the API group collapsed through the remaining drawer and form operations.
  });
  await t.step('抽屉以分组选择节省空间，保留收藏、连接与更多操作', async () => {
    await selectGroup('布局生产');
    assert.equal(await manager().locator('[data-environment-row]').count(), 2);
    assert.equal(await row('布局生产 A').getByRole('button', { name: '连接', exact: true }).isVisible(), true);
    const star=row('布局生产 A').getByRole('button',{name:'收藏 布局生产 A',exact:true});
    assert.equal(await star.getAttribute('aria-pressed'),'false');
    await star.click();
    assert.equal(await star.getAttribute('aria-pressed'),'true');
    assert.equal(await row('布局生产 A').getByRole('button').count(), 3);
    assert.equal(await manager().getByRole('button', { name: /^删除/ }).count(), 0);
    const more = row('布局生产 A').getByRole('button', { name: '更多环境操作 布局生产 A', exact: true });
    await more.focus(); await p.keyboard.press('Enter');
    assert.equal(await manager().getByRole('button', { name: '编辑', exact: true }).evaluate(node => document.activeElement === node), true);
    assert.equal(await manager().getByRole('button', { name: '测试连接', exact: true }).isVisible(), true);
    await p.keyboard.press('Escape');
    assert.equal(await more.evaluate(node => document.activeElement === node), true);
    assert.equal(await manager().getByRole('group', { name: '环境管理操作', exact: true }).count(), 0);
    await more.click();
    await manager().getByRole('button', { name: '删除环境', exact: true }).click();
    assert.match(await confirmation().innerText(), /布局生产 A/);
    assert.match(await confirmation().innerText(), /现有远程终端连接/);
    await p.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(await manager().locator('[data-environment-row]').count(), 2);
  });
  await t.step('编辑返回保留搜索与分组，非空分组不可误删', async () => {
    await manager().getByLabel('搜索 终端环境 环境', { exact: true }).fill('生产 A');
    await more('布局生产 A');
    await manager().getByRole('button', { name: '编辑', exact: true }).click();
    await p.getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(await manager().getByLabel('搜索 终端环境 环境', { exact: true }).inputValue(), '生产 A');
    await manager().getByLabel('搜索 终端环境 环境', { exact: true }).fill('');
    await manager().getByRole('button', { name: '分组操作 布局生产', exact: true }).click();
    assert.equal(await manager().getByRole('button', { name: '删除空分组', exact: true }).isDisabled(), true);
    await p.keyboard.press('Escape');
    await selectGroup('布局空分组');
    await manager().getByRole('button', { name: '分组操作 布局空分组', exact: true }).click();
    await manager().getByRole('button', { name: '删除空分组', exact: true }).click();
    await confirmation().getByRole('button', { name: '确认', exact: true }).click();
    await until(async () => await manager().locator('select option[value="布局空分组"]').count() === 0);
  });
  await t.step('批量管理只删除确认时选择的环境，取消不产生修改', async () => {
    await selectGroup('布局生产');
    await manager().getByRole('button', { name: '批量管理', exact: true }).click();
    await manager().getByLabel('选择当前结果', { exact: true }).check();
    await manager().getByRole('button', { name: '删除所选（2）', exact: true }).click();
    await confirmation().getByRole('button', { name: '取消', exact: true }).click();
    assert.equal(await manager().locator('[data-environment-row]').count(), 2);
    await manager().getByRole('button', { name: '删除所选（2）', exact: true }).click();
    await confirmation().getByRole('button', { name: '确认', exact: true }).click();
    await until(async () => await manager().locator('[data-environment-row]').count() === 0);
    await manager().getByRole('button', { name: '完成', exact: true }).click();
    await selectGroup('布局测试');
    assert.equal(await row('布局测试').count(), 1);
  });
  await t.step('API 使用同一列表与删除确认，使用环境后回到请求工作区', async () => {
    await p.getByRole('tablist', { name: '环境类型' }).getByRole('tab', { name: 'API', exact: true }).click();
    await selectGroup('布局 API');
    assert.equal(await manager().getByRole('button', { name: /^删除/ }).count(), 0);
    await row('布局 API A').getByRole('button', { name: '使用', exact: true }).click();
    await p.getByLabel('API 请求路径', { exact: true }).fill('unsent-draft');
    await panel.getByRole('button', { name: '环境管理', exact: true }).click();
    await row('布局 API B').getByRole('button', { name: '更多环境操作 布局 API B', exact: true }).click();
    await manager().getByRole('button', { name: '删除环境', exact: true }).click();
    assert.match(await confirmation().innerText(), /登录会话/);
    await confirmation().getByRole('button', { name: '确认', exact: true }).click();
    await until(async () => await row('布局 API B').count() === 0);
    await p.getByRole('button', { name: '关闭环境抽屉', exact: true }).click();
    assert.equal(await p.getByLabel('API 请求路径', { exact: true }).inputValue(), 'unsent-draft');
  });
  await t.step('390px 窄栏使用分组选择，新增、编辑和返回入口可见', async () => {
    await panel.getByRole('button', { name: '环境管理', exact: true }).click();
    await p.setViewportSize({ width: 390, height: 844 }); await p.emulateMedia({ colorScheme: 'dark' });
    // Native DSH applies the responsive sidebar layout after the viewport event.
    await manager().getByLabel('API 环境分组', { exact: true }).waitFor({ state: 'visible' });
    assert.ok(await panel.evaluate(node => node.scrollWidth <= node.clientWidth + 1));
    assert.equal(await manager().getByRole('button', { name: '新建 API 环境', exact: true }).isVisible(), true);
    await more('布局 API A');
    assert.equal(await manager().getByRole('button', { name: '编辑', exact: true }).isVisible(), true);
    await p.keyboard.press('Escape');
    assert.equal(await p.getByRole('button', { name: '关闭环境抽屉', exact: true }).isVisible(), true);
  });
}

export const environmentManagerScenario = { id: 'environment-manager', title: '统一环境管理、分组导航与批量删除', async run(t) {
  const p = t.page, info = await t.info();
  await p.getByRole('button', { name: 'Remote Ops', exact: true }).click(); await p.getByLabel('终端输出', { exact: true }).waitFor();
  const api = (path, body) => p.evaluate(async ({ path, body }) => {
    const response = await fetch('/api/dsh-remote-ops/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const value = await response.json(); if (!response.ok) throw Error(JSON.stringify(value)); return value;
  }, { path, body: { sessionId: info.sessionId, ...body } });
  await verifyEnvironmentManager(t, { api, device: info.device, apiUrl: info.website.url });
  await t.step('重新加载后恢复 API 分组，终端同名组仍展开', async () => {
    await p.reload();
    await p.getByRole('button', { name: 'Remote Ops', exact: true }).click();
    await p.getByRole('button', { name: '环境管理', exact: true }).click();
    const tabs = p.getByRole('tablist', { name: '环境类型' });
    const group = p.getByRole('button', { name: '分组 布局生产', exact: true });
    await tabs.getByRole('tab', { name: 'API', exact: true }).click();
    await group.waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'false');
    await tabs.getByRole('tab', { name: '终端环境', exact: true }).click();
    await group.waitFor();
    assert.equal(await group.getAttribute('aria-expanded'), 'true');
  });
} };
