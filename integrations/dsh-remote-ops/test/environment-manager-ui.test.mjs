import test from 'node:test';
import assert from 'node:assert/strict';
import { createEnvironmentGroupPicker, createEnvironmentManager } from '../lib/environment-client.js';

const tick = () => new Promise(setImmediate);
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
function mount(overrides = {}, factory = createEnvironmentManager) {
  let index = 0, tree;
  const hooks = [], effects = [], hook = () => hooks[index++] ??= {};
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat(Infinity) }),
    useState(initial) { const slot = hook(); if (!('value' in slot)) slot.value = typeof initial === 'function' ? initial() : initial; return [slot.value, value => { slot.value = typeof value === 'function' ? value(slot.value) : value; }]; },
    useId() { return 'test-group-list'; },
    useRef(initial) { const slot = hook(); return slot.value ??= { current: initial }; },
    useEffect(effect, deps) { const slot = hook(); if (!slot.deps || deps.some((value, i) => value !== slot.deps[i])) { slot.deps = deps; effects.push(() => { slot.cleanup?.(); slot.cleanup = effect(); }); } },
  };
  const props = { kind: 'ssh', environments: [{ id: 'a', name: 'Same name', group: 'one' }, { id: 'b', name: 'Same name', group: 'two' }], groups: ['one', 'two'], search: '', group: '', onGroup() {}, onSearch() {}, describe: env => env.group, ask: async () => true, onDelete: async () => true, ...overrides };
  const Manager = factory(React);
  const render = () => { index = 0; tree = Manager(props); effects.splice(0).forEach(run => run()); return tree; };
  const nodes = () => { const list = []; const visit = node => { if (node && typeof node === 'object') { list.push(node); node.children?.forEach(visit); } }; visit(tree); return list; };
  const button = label => nodes().find(node => node.type === 'button' && node.children.includes(label));
  const field = label => nodes().find(node => node.props['aria-label'] === label);
  const selectAll = () => { button('批量管理').props.onClick(); render(); field('选择当前结果').props.onChange({ target: { checked: true } }); render(); };
  render();
  return { props, render, nodes, button, field, selectAll, unmount: () => hooks.forEach(slot => slot.cleanup?.()) };
}

function picker(overrides = {}) {
  const changes = [];
  const view = mount({ kind: 'ssh', value: 'default', groups: ['Lab', '机房甲', '机房乙', 'Lab'],
    onChange: name => { changes.push(name); view.props.value = name; }, ...overrides }, createEnvironmentGroupPicker);
  const input = () => view.nodes().find(n => n.props.role === 'combobox').props;
  const options = () => view.nodes().filter(n => n.props.role === 'option');
  const type = value => { input().onChange({ target: { value } }); view.render(); };
  const key = (key, composing = false) => {
    let prevented = false;
    input().onKeyDown({ key, nativeEvent: { isComposing: composing }, preventDefault: () => { prevented = true; } });
    view.render();
    return prevented;
  };
  return { ...view, input, options, type, key, changes };
}

test('group picker lists every saved group once, selects by click and preserves the default storage key', () => {
  const v = picker();
  assert.equal(v.input().value, '默认分组');
  v.input().onClick(); v.render();
  assert.deepEqual(v.options().map(n => n.props['aria-label']), ['默认分组', 'Lab', '机房甲', '机房乙']);
  v.type('la');
  v.field('Lab').props.onClick(); v.render();
  assert.equal(v.input()['aria-expanded'], false);
  assert.equal(v.input().value, 'Lab');
  v.input().onFocus(); v.render();
  v.field('默认分组').props.onClick(); v.render();
  assert.deepEqual(v.changes, ['Lab', 'default']);
});

test('group picker supports arrows and Enter, handles IME, and discards searches on Escape or blur', () => {
  const v = picker({ value: 'Lab' });
  v.type('机房');
  assert.equal(v.key('Enter', true), false);
  assert.equal(v.key('ArrowDown'), true);
  assert.equal(v.input()['aria-activedescendant'], v.field('机房乙').props.id);
  v.key('ArrowUp'); v.key('Enter');
  assert.deepEqual(v.changes, ['机房甲']);
  v.type('未保存'); assert.equal(v.key('Escape'), true);
  v.type('过滤'); v.input().onBlur(); v.render();
  assert.equal(v.input().value, '机房甲');
  assert.deepEqual(v.changes, ['机房甲']);
});

test('pointer selection keeps the DSH pane from blurring the input before the click', () => {
  const v = picker();
  v.input().onFocus(); v.render();
  const list = v.nodes().find(node => node.props.role === 'listbox');
  let stopped = false, prevented = false;
  list.props.onPointerDown({ stopPropagation: () => { stopped = true; } });
  list.props.onMouseDown({ preventDefault: () => { prevented = true; } });
  assert.ok(stopped && prevented);
  const option = v.field('Lab');
  assert.equal(option.type, 'button');
  assert.equal(option.props.type, 'button');
  assert.equal(option.props.tabIndex, -1);
  option.props.onClick(); v.render();
  assert.deepEqual(v.changes, ['Lab']);
});

test('inline group creation is a draft, stays selectable until save and respects each store’s names', () => {
  const v = picker();
  v.type('  办公室  '); v.key('Enter');
  assert.deepEqual(v.changes, ['办公室']);
  v.input().onClick(); v.render();
  assert.equal(v.field('办公室').props['aria-selected'], true);
  for (const bad of ['bad/name', 'x'.repeat(65), 'bad--name']) {
    v.type(bad); assert.equal(v.options().length, 0);
    assert.equal(v.key('Enter'), true);
  }
  assert.deepEqual(v.changes, ['办公室']);
  const api = picker({ kind: 'api', groups: ['API/内网'] });
  api.input().onClick(); api.render();
  assert.equal(api.field('Lab'), undefined);
  api.type('API/测试'); api.key('Enter');
  assert.deepEqual(api.changes, ['API/测试']);
  api.type('x'.repeat(121)); assert.equal(api.options().length, 0);
});

test('a literal 默认分组 and a partial match do not override the exact stored group', () => {
  const v = picker({ groups: ['默认分组', '测试二组', '测试'] });
  assert.equal(v.input().value, '默认分组（default）');
  v.type('默认分组'); v.key('Enter');
  v.type('测试'); v.key('Enter');
  assert.deepEqual(v.changes, ['默认分组', '测试']);
});

test('collapsing a selected group removes its hidden rows from batch deletion', async () => {
  const deleted = [];
  const view = mount({ onDelete: async env => { deleted.push(env.id); return true; } });
  view.selectAll();
  view.field('分组 one').props.onClick();
  view.render(); view.render();
  assert.equal(view.field('分组 one').props['aria-expanded'], false);
  assert.equal(view.field('分组 two').props['aria-expanded'], true);
  assert.deepEqual(view.nodes().filter(node => node.type === 'article').map(node => node.props['data-environment-row']), ['b']);
  view.button('删除所选（1）').props.onClick();
  await tick();
  assert.deepEqual(deleted, ['b']);
  view.unmount();
});

test('batch deletion freezes IDs before confirmation, deduplicates clicks and excludes new environments', async () => {
  const confirmation = deferred(), calls = []; let questions = 0;
  const view = mount({ ask: () => { questions++; return confirmation.promise; }, onDelete: async env => { calls.push(env.id); return true; } });
  view.selectAll(); const click = view.button('删除所选（2）').props.onClick;
  click(); click(); assert.equal(questions, 1); assert.deepEqual(calls, []);
  view.props.environments = [...view.props.environments, { id: 'later', name: 'Later', group: 'one' }]; view.render();
  confirmation.resolve(true); await tick();
  assert.deepEqual(calls, ['a', 'b']); view.unmount();
});

test('cancelled or unmounted confirmations never delete an environment', async () => {
  for (const unmount of [false, true]) {
    const confirmation = deferred(), calls = [];
    const view = mount({ ask: () => confirmation.promise, onDelete: async env => { calls.push(env.id); return true; } });
    view.selectAll(); view.button('删除所选（2）').props.onClick();
    if (unmount) view.unmount(); confirmation.resolve(unmount); await tick();
    assert.deepEqual(calls, []);
  }
});

test('partial deletion reports its error and retains the failed exact ID even when names match', async () => {
  const view = mount({ onDelete: async env => { if (env.id === 'b') throw Error('request still running'); return true; } });
  view.selectAll(); view.button('删除所选（2）').props.onClick(); await tick(); view.render();
  const selected = view.nodes().filter(node => node.type === 'input' && node.props.type === 'checkbox' && node.props['aria-label'] === '选择环境 Same name');
  assert.deepEqual(selected.map(node => node.props.checked), [false, true]);
  const notice = view.nodes().find(node => node.props.role === 'status');
  assert.match(notice.children.join(''), /已删除 1 个环境/);
  assert.match(notice.children.join(''), /request still running/);
  view.unmount();
});

test('environment search matches every token across fields, including reversed order, and undoes only new favorites', () => {
  const view = mount({ environments: [
    { id:'a', name:'GW-05', group:'one' }, { id:'b', name:'GW-06', group:'one' }
  ] });
  const rows = () => view.nodes().filter(n=>n.type==='article').map(n=>n.props['data-environment-row']);
  for (const query of ['one GW-05', 'gw-05   ONE']) {
    view.props.search=query; view.render(); assert.deepEqual(rows(), ['a']);
  }
  view.props.search=''; view.render();
  view.field('收藏 GW-05').props.onClick(); view.render();
  view.selectAll(); view.button('收藏所选').props.onClick(); view.render();
  view.button('撤销收藏').props.onClick(); view.render();
  view.button('收藏').props.onClick(); view.render();
  assert.deepEqual(rows(), ['a']);
  view.unmount();
});

test('single-letter selectors in combined search cannot match a shared account substring in a batch',()=>{
  const view=mount({environments:[
    {id:'a',name:'布局生产 A',group:'布局生产'},{id:'b',name:'布局生产 B',group:'布局生产'}
  ],describe:()=> 'SSH · admin@127.0.0.1:22'});
  for(const query of ['生产 A','a 生产','布局生产   A']){
    view.props.search=query;view.render();
    assert.deepEqual(view.nodes().filter(n=>n.type==='article').map(n=>n.props['data-environment-row']),['a']);
  }
  view.selectAll();
  assert.equal(view.field('选择当前结果').props.checked,true);
  assert.equal(view.button('删除所选（1）').props.disabled,false);
  view.unmount();
});
