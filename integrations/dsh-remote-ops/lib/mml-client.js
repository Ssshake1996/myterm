import { mmlConfig, validateMml } from './mml-config.js';

// Embedded by sync-api-client.mjs alongside mml-config.js to share defaults/validation.
export function mmlFormValues(environment) {
  return { commandMode: environment?.commandMode ?? 'cli', mml: mmlConfig(environment?.mml) };
}

export function mmlFormSettings(form) {
  if (form.transport === 'serial' || form.commandMode !== 'mml') return { commandMode: 'cli', mml: {} };
  const value = { commandMode: 'mml', mml: form.mml, transport: form.transport, shell: 'server-default' };
  const errors = validateMml(value);
  return errors.length ? { error: errors.join('; ') } : { commandMode: 'mml', mml: { ...form.mml }, shell: 'server-default', platform: 'auto' };
}

export function createMmlFields(React) {
  const h = React.createElement;
  return function MmlFields({ form, change }) {
    if (form.transport === 'serial') return null;
    const config = mmlConfig(form.mml), set = (key, value) => change('mml', { ...config, template: 'custom', [key]: value });
    return h(React.Fragment, null,
      h('label', null, '命令模式', h('select', { 'aria-label': '命令模式', value: form.commandMode, onChange: event => change('commandMode', event.target.value) },
        h('option', { value: 'cli' }, '通用 CLI'), h('option', { value: 'mml' }, 'MML'))),
      form.commandMode === 'mml' ? h(React.Fragment, null,
        h('label', null, '响应模板', h('select', { 'aria-label': 'MML 响应模板', value: config.template, onChange: event => change('mml', event.target.value === 'retcode-end' ? mmlConfig() : { ...config, template: 'custom' }) }, h('option', { value: 'retcode-end' }, 'RETCODE / --- END'), h('option', { value: 'custom' }, '自定义'))),
        h('p', { className: 'dsh-remote-ops__formNote' }, '选择与设备回显匹配的模板，或按设备手册填写结束标记和返回码。'),
        h('details', { className: 'dsh-remote-ops__formAdvanced', open: config.template === 'custom' ? true : undefined },
          h('summary', null, 'MML 响应规则'), h('div', { className: 'dsh-remote-ops__formAdvancedBody' },
            [['endPattern', '响应结束正则'], ['codePattern', '返回码正则（捕获组 1）'], ['notificationPattern', '通知行正则（可选）'], ['pagerPattern', '分页提示正则（可选）'], ['terminator', '命令结束符']].map(([key, label]) => h('label', { key }, label, h('input', { 'aria-label': 'MML ' + label, value: config[key], maxLength: key === 'terminator' ? 8 : 256, onChange: event => set(key, event.target.value) }))),
            h('label', null, '成功返回码（逗号分隔）', h('input', { 'aria-label': 'MML 成功返回码', value: config.successCodes.join(','), onChange: event => set('successCodes', event.target.value.split(',').map(s => s.trim())) })),
            h('label', null, '结束提示符（可选）', h('input', { value: config.endPrompt, maxLength: 128, placeholder: '设备返回的独立提示符，例如 NE>', onChange: event => set('endPrompt', event.target.value) })),
            h('label', null, '响应超时（秒）', h('input', { 'aria-label': 'MML 响应超时', type: 'number', min: 1, max: 300, value: config.timeoutSeconds, onChange: event => set('timeoutSeconds', Number(event.target.value)) })),
            form.transport === 'ssh' ? h('label', null, '回车换行', h('select', { 'aria-label': 'MML 回车换行', value: config.lineEnding, onChange: event => set('lineEnding', event.target.value) }, ['cr', 'lf', 'crlf'].map(value => h('option', { key: value, value }, value.toUpperCase())))) : null,
            h('p', { className: 'dsh-remote-ops__formNote' }, '结束、返回码和通知规则按完整回显行匹配。命令结束符需自行输入，插件保留原文。')))) : null);
  };
}

export function mmlStatusText(snapshot) {
  if (snapshot?.reconnectRequired) return 'MML · 请新建连接以接收命令回执';
  const job = snapshot?.command;
  if (!job && snapshot?.ready === false) return 'MML · 等待设备就绪';
  const label = { queued: '等待发送', running: '正在执行', waiting_input: '等待分页输入', unconfirmed: '结果未确认', succeeded: '执行成功', failed: '执行失败', completed_unknown: '响应结束 · 业务结果未知', not_sent: '未发送' }[job?.status] ?? '就绪';
  return `MML · ${label}${job?.code !== null && job?.code !== undefined ? ' · 返回码 ' + job.code : ''}${snapshot?.queued ? ' · 排队 ' + snapshot.queued : ''}${job?.late ? ' · 迟到响应' : ''}`;
}
