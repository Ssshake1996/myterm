// The display label is local. Both stores continue to use the key "default".
function groupLabel(name, groups) {
  return name === 'default' ? (groups.includes('默认分组') ? '默认分组（default）' : '默认分组') : name;
}

export function createEnvironmentGroupPicker(React) {
  const { createElement: h, useEffect, useRef, useState } = React;
  const style = `
    .dsh-remote-ops__groupPicker{position:relative;min-width:0;align-self:start;width:100%}
    .dsh-remote-ops__groupPicker .ro-group-field{position:relative;display:block}
    .dsh-remote-ops__groupPicker .ro-group-field input{width:100%;box-sizing:border-box;padding-right:30px;text-overflow:ellipsis}
    .ro-group-field::after{content:"";position:absolute;right:12px;top:50%;width:7px;height:7px;border:solid var(--ro-muted);border-width:0 1.5px 1.5px 0;transform:translateY(-70%) rotate(45deg);pointer-events:none}
    .ro-group-field[data-open=true]::after{transform:translateY(-30%) rotate(225deg)}
    .ro-group-list{position:absolute;inset:auto 0;top:calc(100% + 4px);z-index:5;padding:4px;max-height:min(200px,32vh);overflow-y:auto;overscroll-behavior:contain;border:1px solid var(--ro-border);border-radius:7px;background:var(--ro-bg);color:var(--ro-text);box-shadow:0 5px 18px #0002;font-size:13px}
    .dsh-remote-ops__groupPicker .ro-group-list>*{display:flex;align-items:center;gap:6px;min-height:32px;padding:5px 8px;border-radius:4px;overflow-wrap:anywhere}
    .dsh-remote-ops__groupPicker .ro-group-list>button{width:100%;justify-content:flex-start;text-align:start;cursor:pointer;background:none;border:0;white-space:normal;color:inherit;font-size:inherit;height:auto}
    .dsh-remote-ops__groupPicker .ro-group-list>button:hover,.dsh-remote-ops__groupPicker .ro-group-list>[data-active=true]{background:color-mix(in srgb,var(--ro-accent) 12%,var(--ro-bg))}
    .ro-group-list>[aria-selected=true]::after{content:"✓";margin-left:auto;color:var(--ro-accent)}
    .dsh-remote-ops__groupPicker .ro-group-list>[data-create=true]{color:var(--ro-accent)}
    .ro-group-list>[role=status]{color:var(--ro-muted);font-size:12px}
  `;
  return function EnvironmentGroupPicker({ kind, groups, value, onChange }) {
    const id = React.useId(), listId = id + '-choices', list = useRef(null);
    const [query, setQuery] = useState(null), [highlight, setHighlight] = useState(null);
    const open = query !== null, text = query?.trim() || '', needle = text.toLowerCase();
    const label = kind === 'api' ? 'API 分组' : '环境分组';
    // Include empty terminal groups and the current unsaved choice. Creating a
    // group only changes the form draft until environment.save succeeds.
    const known = new Set(['default', ...groups, value].filter(Boolean));
    const names = [...known];
    const options = names.filter(name => name.toLowerCase().includes(needle) || groupLabel(name, names).toLowerCase().includes(needle));
    const exact = known.has(text) ? text : options.find(name => groupLabel(name, names) === text);
    let error = '';
    if (text && !exact) {
      if (kind === 'api') {
        if (text.length > 120) error = 'API 分组名称最多 120 个字符';
      } else if (text.length > 64 || /[<>:"/\\|?*\x00-\x1f]|[.]$|--/.test(text)) {
        error = '分组名最多 64 个字符，请避开路径符号、连续短横线和末尾的点';
      } else if (names.some(name => name.toLowerCase() === needle)) {
        error = '已有同名分组，请直接选择';
      }
      if (!error) options.push(text);
    }
    const active = options.includes(highlight) ? highlight : (exact || (!text && value) || options[0]);
    const close = () => { setQuery(null); setHighlight(null); };
    const show = () => { if (!open) setQuery(''); };
    const choose = name => { onChange(name); close(); };
    useEffect(() => { if (open) list.current?.scrollIntoView({ block: 'nearest' }); }, [open]);
    useEffect(() => {
      if (open && active) list.current?.children[options.indexOf(active)]?.scrollIntoView({ block: 'nearest' });
    }, [open, active, query]);
    const onKeyDown = event => {
      if (event.isComposing || event.nativeEvent?.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        if (!open) return show();
        const step = event.key === 'ArrowDown' ? 1 : -1;
        if (options.length) setHighlight(options[(options.indexOf(active) + step + options.length) % options.length]);
      } else if (!open && event.key === 'Enter') {
        event.preventDefault();
        show();
      } else if (open && (event.key === 'Enter' || event.key === 'Escape')) {
        event.preventDefault();
        if (event.key === 'Escape') close();
        else if (active) choose(active);
      }
    };
    return h('div', { className: 'dsh-remote-ops__groupPicker' },
      h('style', null, style),
      h('label', { htmlFor: id }, label,
        h('span', { className: 'ro-group-field', 'data-open': open },
          h('input', { id, role: 'combobox', autoComplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': open,
            'aria-controls': open ? listId : undefined, 'aria-activedescendant': open && active ? listId + '-' + options.indexOf(active) : undefined,
            value: open ? query : groupLabel(value, names), placeholder: '搜索或输入新分组名称',
            onFocus: show, onClick: show, onBlur: close, onKeyDown,
            onChange: e => { setQuery(e.target.value); setHighlight(null); } }))),
      // DSH focuses the containing pane on pointerdown over non-interactive elements.
      // Keep DOM focus on the combobox until the option click is delivered.
      open && h('div', { id: listId, ref: list, role: 'listbox', 'aria-label': label + '选项', className: 'ro-group-list',
        onPointerDown: e => e.stopPropagation(), onMouseDown: e => e.preventDefault() },
        options.map((name, index) => {
          const create = !known.has(name), title = create ? '新建分组“' + name + '”' : groupLabel(name, names);
          return h('button', { key: name, type: 'button', tabIndex: -1, id: listId + '-' + index, role: 'option', 'aria-label': title, 'aria-selected': name === value,
            'data-active': name === active, 'data-create': create, onClick: () => choose(name) }, create ? '＋ ' + title : title);
        }),
        error && h('div', { role: 'status' }, error)));
  };
}

// Shared, local UI state for SSH and API environment management.
export function createEnvironmentManager(React) {
  const { createElement: h, useEffect, useRef, useState } = React;
  function readIds(key) {
    try {
      const ids = JSON.parse(localStorage.getItem(key));
      return Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
    } catch { return []; }
  }
  function writeIds(key, ids) {
    try { localStorage.setItem(key, JSON.stringify(ids)); } catch { /* Keep the in-memory list. */ }
  }
  const style = `
    .dsh-remote-ops__environmentManager{container-type:inline-size;position:relative;min-width:0;color:var(--ro-text);font-size:13px}
    .dsh-remote-ops__environmentTop{display:flex;align-items:center;gap:8px;margin-bottom:14px}
    .dsh-remote-ops__environmentTop>input{flex:1;width:0;min-width:0}
    .dsh-remote-ops__environmentTop>button{flex:none;white-space:nowrap}
    .dsh-remote-ops__environmentColumns{display:grid;grid-template-columns:132px minmax(0,1fr);gap:18px;min-height:280px}
    .dsh-remote-ops__environmentGroups{display:flex;flex-direction:column;gap:3px;align-self:start}
    .dsh-remote-ops__environmentGroups>button{display:flex;justify-content:space-between;text-align:left;border:0;background:transparent;min-width:0;padding:8px;color:var(--ro-muted)}
    .dsh-remote-ops__environmentGroups>button>span:first-child{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .dsh-remote-ops__environmentGroups>button[aria-pressed=true]{background:color-mix(in srgb,var(--ro-accent) 9%,var(--ro-bg));color:var(--ro-accent);font-weight:600}
    .dsh-remote-ops__environmentGroupCount{font-size:11px;font-variant-numeric:tabular-nums;flex:none;margin-left:6px}
    .dsh-remote-ops__environmentManager .dsh-remote-ops__groupToggle{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:5px 8px;border:0;border-radius:5px;background:var(--ro-soft);color:var(--ro-text);text-align:start;font-weight:600}
    .dsh-remote-ops__groupToggle:focus-visible{outline:2px solid var(--ro-accent);outline-offset:-2px}
    .dsh-remote-ops__groupToggle::before{content:"";width:6px;height:6px;flex:none;border:solid var(--ro-muted);border-width:0 1.5px 1.5px 0;transform:rotate(-45deg)}
    .dsh-remote-ops__groupToggle[aria-expanded=true]::before{transform:translateY(-2px) rotate(45deg)}
    .dsh-remote-ops__groupToggle>span:first-child{flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
    .dsh-remote-ops__groupToggle>.dsh-remote-ops__environmentGroupCount{color:var(--ro-muted);font-weight:400}
    .dsh-remote-ops__environmentSection+.dsh-remote-ops__environmentSection{margin-top:4px}
    .dsh-remote-ops__environmentList{min-width:0}
    .dsh-remote-ops__environmentListHead{display:flex;align-items:center;gap:6px;min-height:34px;margin-bottom:4px}
    .dsh-remote-ops__environmentListHead>strong{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}
    .dsh-remote-ops__environmentManager .dsh-remote-ops__environmentQuiet{border:0;background:transparent;color:var(--ro-muted);padding:5px 7px;font-size:12px;white-space:nowrap}
    .dsh-remote-ops__environmentManager .dsh-remote-ops__environmentRow{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px 10px;align-items:center;padding:12px 4px;border:0;border-bottom:1px solid var(--ro-border);border-radius:0;margin:0;min-width:0;background:transparent}
    .dsh-remote-ops__environmentManager .dsh-remote-ops__environmentRow>div{min-width:0}
    .dsh-remote-ops__environmentRow[data-selected=true]{background:color-mix(in srgb,var(--ro-accent) 6%,var(--ro-bg))}
    .dsh-remote-ops__environmentRow[data-batch=true]{grid-template-columns:22px minmax(0,1fr)}
    .dsh-remote-ops__environmentName{display:flex;align-items:center;gap:6px;min-width:0;font-weight:600;margin-bottom:4px}
    .dsh-remote-ops__environmentName>span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
    .dsh-remote-ops__environmentMeta{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ro-muted);font-size:12px}
    .dsh-remote-ops__environmentActions{display:flex;align-items:center;gap:3px}
    .dsh-remote-ops__environmentActions>button{white-space:nowrap;padding:4px 7px;font-size:12px;min-height:30px}
    .dsh-remote-ops__environmentActions>button:first-child{color:var(--ro-accent);border-color:color-mix(in srgb,var(--ro-accent) 25%,var(--ro-border));background:color-mix(in srgb,var(--ro-accent) 6%,var(--ro-bg))}
    .dsh-remote-ops__environmentRow>details{grid-column:1/-1;margin:0}
    .dsh-remote-ops__environmentRow>details>summary{padding:2px 0;color:var(--ro-muted);font-size:12px;cursor:pointer}
    .dsh-remote-ops__environmentMobileGroup{display:none;align-items:center;gap:6px;margin-bottom:10px}
    .dsh-remote-ops__environmentMobileGroup>select{flex:1;min-width:0}
    .dsh-remote-ops__environmentBatch{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:9px 0;border-bottom:1px solid var(--ro-border)}
    .dsh-remote-ops__environmentBatch>label{display:flex!important;flex-direction:row!important;align-items:center;gap:6px;margin-right:auto}
    .dsh-remote-ops__environmentManager input[type=checkbox]{width:16px;height:16px;min-height:0;flex:none;accent-color:var(--ro-accent)}
    .dsh-remote-ops__environmentMenu{position:absolute;z-index:12;min-width:170px;max-width:calc(100% - 16px);padding:5px;background:var(--ro-bg);border:1px solid var(--ro-border);border-radius:8px;box-shadow:0 8px 28px #0002;display:flex;flex-direction:column;gap:2px}
    .dsh-remote-ops__environmentMenu>button{text-align:left;justify-content:flex-start;padding:8px 10px;border:0;background:transparent;font-size:13px}
    .dsh-remote-ops__environmentMenu>button:hover:not(:disabled){background:var(--ro-soft)}
    .dsh-remote-ops__environmentMenu>small{color:var(--ro-muted);padding:4px 10px;max-width:190px;font-size:12px}
    .dsh-remote-ops__environmentNotice{padding:8px 0;font-size:12px;overflow-wrap:anywhere}
    .dsh-remote-ops__environmentEmpty{padding:28px 8px;color:var(--ro-muted);text-align:center}
    .dsh-remote-ops__environmentSection .dsh-remote-ops__environmentEmpty{padding:6px 22px;text-align:start;font-size:12px}
    @container(max-width:560px){.dsh-remote-ops__environmentColumns{grid-template-columns:minmax(0,1fr)}.dsh-remote-ops__environmentGroups{display:none}.dsh-remote-ops__environmentMobileGroup{display:flex}.dsh-remote-ops__environmentActions{justify-content:flex-end}.dsh-remote-ops__environmentRow[data-batch=true]{grid-template-columns:22px minmax(0,1fr)}}
    .dsh-remote-ops__environmentDrawer .dsh-remote-ops__environmentTop{position:sticky;top:-12px;z-index:3;background:var(--ro-bg);margin:0;padding:0 0 8px}
    .dsh-remote-ops__environmentDrawer .dsh-remote-ops__environmentMobileGroup{position:sticky;top:30px;z-index:2;background:var(--ro-bg);padding-bottom:8px;margin-bottom:0}
    .dsh-remote-ops__environmentDrawer .dsh-remote-ops__environmentColumns{min-height:0}
    .dsh-remote-ops__environmentDrawer .dsh-remote-ops__environmentMeta{font-size:12px;font-variant-numeric:tabular-nums}
    .dsh-remote-ops__envFilter{display:flex;gap:3px;align-items:center;flex-wrap:wrap;margin:5px 0}
    .dsh-remote-ops__envFilter button{padding:3px 8px;font-size:12px;border-color:transparent;background:transparent;min-height:28px}
    .dsh-remote-ops__envFilter button[aria-pressed=true]{background:color-mix(in srgb,var(--ro-accent) 10%,var(--ro-bg));color:var(--ro-accent);font-weight:600}
    .dsh-remote-ops__environmentRow .dsh-remote-ops__star{font-size:17px;min-width:26px;line-height:1;padding:3px;background:none;border:0}
    .dsh-remote-ops__star[aria-pressed=true]{color:var(--ro-accent)}
    .dsh-remote-ops__environmentBatch{flex-wrap:wrap}
    @media(pointer:coarse){.dsh-remote-ops__environmentManager button{min-height:40px}.dsh-remote-ops__environmentManager input,.dsh-remote-ops__environmentManager select{font-size:16px}}
  `;
  return function EnvironmentManager({ kind, environments, groups, search, onSearch, group, onGroup, busy, hidden, ask, onCreate, onCreateGroup, onRenameGroup, onDeleteGroup, onEdit, onPrimary, primaryLabel, primaryDisabled, onTest, extraActions, onDelete, describe, renderDetails, isActive, recentId }) {
    const [batch, setBatch] = useState(false), [selected, setSelected] = useState([]), [pending, setPending] = useState(false);
    const [menu, setMenu] = useState(null), [notice, setNotice] = useState('');
    const groupListId = React.useId();
    const storageKey = 'remote-ops.environment-collapsed.' + kind;
    const [savedCollapsed, setSavedCollapsed] = useState(() => {
      try {
        const names = JSON.parse(localStorage.getItem(storageKey));
        return Array.isArray(names) ? names.filter(name => typeof name === 'string') : [];
      } catch { return []; }
    });
    const [searchCollapsed, setSearchCollapsed] = useState([]);
    const root = useRef(null), trigger = useRef(null), alive = useRef(true), deleting = useRef(false);
    const title = kind === 'ssh' ? '终端环境' : 'API', locked = busy || pending;
    const favKey = 'remote-ops.favorites.' + kind, recentKey = 'remote-ops.recent.' + kind;
    const [favorites, setFavorites] = useState(() => readIds(favKey));
    const [recent, setRecent] = useState(() => readIds(recentKey));
    const [undo, setUndo] = useState([]);
    const [filter, setFilter] = useState('all');
    const updateFavorites = (ids, added = []) => {
      setFavorites(ids); writeIds(favKey, ids); setUndo(added);
    };
    useEffect(() => {
      if (!recentId) return;
      const next = [recentId, ...recent.filter(id => id !== recentId)].slice(0, 15);
      setRecent(next); writeIds(recentKey, next);
    }, [recentId]);
    const favoriteBatch = () => {
      const additions = visible.map(env => env.id).filter(id => selected.includes(id) && !favorites.includes(id));
      updateFavorites([...favorites, ...additions], additions);
      setNotice(additions.length ? '已新增 ' + additions.length + ' 个收藏' : '所选环境均已收藏');
      setBatch(false); setSelected([]);
    };
    const query = search.trim().toLowerCase();
    const words = query.split(/\s+/);
    const filtering = query || filter !== 'all';
    const collapsed = filtering ? searchCollapsed : savedCollapsed;
    const sections = new Map((filter === 'recent' ? [] : group ? [group] : groups).map(name => [name, []]));
    const visible = [];
    const ordered = filter === 'recent' ? recent.map(id => environments.find(env => env.id === id)).filter(Boolean) : environments;
    for (const env of ordered) {
      if (filter === 'favorites' && !favorites.includes(env.id)) continue;
      if (filter === 'active' && !isActive?.(env)) continue;
      const name = env.group || 'default';
      if (group && name !== group) continue;
      const fields = [env.name, name, groupLabel(name, groups), describe(env)].join(' ').toLowerCase();
      // "生产 A" must not select 生产 B just because both accounts are admin.
      if (query && !words.every(word => words.length>1 && /^[a-z]$/.test(word)
        ? fields.split(/[^a-z0-9]+/).includes(word) : fields.includes(word))) continue;
      if (!sections.has(name)) sections.set(name, []);
      sections.get(name).push(env);
      if (!collapsed.includes(name)) visible.push(env);
    }
    const shownGroups = [...sections].filter(([, items]) => !filtering || items.length);
    const visibleKeys = visible.map(env => env.id).join('\n');
    const toggleGroup = name => {
      const next = collapsed.includes(name) ? collapsed.filter(item => item !== name) : [...collapsed, name];
      if (filtering) { setSearchCollapsed(next); return; }
      setSavedCollapsed(next);
      try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* Storage is optional. */ }
    };
    useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
    useEffect(() => { setMenu(null); setSearchCollapsed([]); if (hidden) { setBatch(false); setSelected([]); } }, [search, group, hidden, filter]);
    useEffect(() => {
      const allowed=new Set(visible.map(env=>env.id));
      const next=selected.filter(id=>allowed.has(id));
      if(next.length!==selected.length){setSelected(next);setNotice('已取消 '+(selected.length-next.length)+' 个不在当前结果中的选择');}
    }, [visibleKeys]);
    useEffect(() => { if (group && !groups.includes(group)) onGroup(''); }, [group, groups.join('\n')]);
    const dismiss = (focus = false) => { setMenu(null); if (focus) trigger.current?.focus(); };
    useEffect(() => {
      if (!menu) return;
      const popup = root.current?.querySelector('.dsh-remote-ops__environmentMenu');
      popup?.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
      const outside = event => { if (!popup?.contains(event.target) && !trigger.current?.contains(event.target)) dismiss(); };
      const key = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); dismiss(true); } };
      const moved = event => { if (!popup?.contains(event.target)) dismiss(); };
      document.addEventListener('pointerdown', outside); document.addEventListener('focusin', outside); document.addEventListener('keydown', key);
      window.addEventListener('resize', moved); window.addEventListener('scroll', moved, true);
      return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('focusin', outside); document.removeEventListener('keydown', key); window.removeEventListener('resize', moved); window.removeEventListener('scroll', moved, true); };
    }, [menu]);
    const showMenu = (event, key, entries, hint) => {
      if (menu?.key === key) { dismiss(); return; }
      trigger.current = event.currentTarget;
      const rect = event.currentTarget.getBoundingClientRect(), box = root.current.getBoundingClientRect();
      const height = entries.length * 38 + (hint ? 48 : 12);
      setMenu({ key, entries, hint, left: Math.max(4, Math.min(rect.right - box.left - 190, box.width - 198)), top: Math.max(0, Math.min(rect.bottom - box.top + 4, Math.min(box.bottom, window.innerHeight - 8) - box.top - height)) });
    };
    const remove = async items => {
      if (!items.length || deleting.current || locked) return;
      deleting.current = true;
      try {
        const impact = kind === 'ssh' ? '删除保存配置，并关闭该环境的现有远程终端连接。远程设备与已保留日志不删除。' : '删除配置与登录会话，保留执行记录。正在执行请求的环境会保留并报告原因。';
        if (!await ask(`删除${items.length === 1 ? '环境“' + items[0].name + '”' : '所选 ' + items.length + ' 个环境'}？\n${items.map(env => env.name + ' · ' + describe(env)).join('\n')}\n${impact}`) || !alive.current) return;
        setPending(true); setNotice(''); const failed = []; let removed = 0;
        for (const item of items) {
          if (!alive.current) break;
          try { if (await onDelete(item)) removed++; else failed.push({ ...item, error: '未收到删除完成确认' }); }
          catch (error) { failed.push({ ...item, error: String(error?.message ?? error).slice(0, 600) }); }
        }
        if (alive.current) { setSelected(failed.map(item => item.id)); setNotice(`已删除 ${removed} 个环境${failed.length ? '；未确认：' + failed.map(item => item.name + '（' + item.error + '）').join('、') + '。请刷新核对后重试。' : ''}`); }
      } finally { deleting.current = false; if (alive.current) setPending(false); }
    };
    const createGroup = onCreateGroup ? h('button', { type: 'button', className: 'dsh-remote-ops__environmentQuiet', disabled: locked, onClick: onCreateGroup }, '+ 分组') : null;
    const groupEntries = group && onRenameGroup ? [
      { label: '重命名分组', run: () => onRenameGroup(group) },
      { label: '删除空分组', danger: true, disabled: environments.some(env => env.group === group), run: async () => { if (await ask(`删除空分组“${group}”？`)) await onDeleteGroup(group); } },
    ] : [];
    const selectGroup = value => { onGroup(value); setNotice(''); };
    const renderRow = env => h('article', { key: env.id, className: (kind === 'ssh' ? 'dsh-remote-ops__env' : 'ro-api__environment') + ' dsh-remote-ops__environmentRow', 'data-environment-row': env.id, 'data-batch': batch, 'data-selected': selected.includes(env.id) },
      batch ? h('input', { type: 'checkbox', 'aria-label': '选择环境 ' + env.name, checked: selected.includes(env.id), disabled: locked, onChange: e => setSelected(ids => e.target.checked ? [...ids, env.id] : ids.filter(id => id !== env.id)) }) : null,
      h('div', null, h('div', { className: 'dsh-remote-ops__envName dsh-remote-ops__environmentName', title: env.name }, kind === 'ssh' ? h('span', { className: 'dsh-remote-ops__dot', 'data-connected': !!env.connectionCount, 'aria-hidden': true }) : null, h('span', null, env.name)), h('small', { className: 'dsh-remote-ops__environmentMeta', title: describe(env) }, describe(env))),
      !batch ? h('div', { className: 'dsh-remote-ops__environmentActions' },
        h('button', { type: 'button', className: 'dsh-remote-ops__star', disabled: locked, 'aria-pressed': favorites.includes(env.id),
          'aria-label': '收藏 ' + env.name, title: favorites.includes(env.id) ? '取消收藏' : '收藏',
          onClick: () => updateFavorites(favorites.includes(env.id) ? favorites.filter(id => id !== env.id) : [...favorites, env.id]) }, favorites.includes(env.id) ? '★' : '☆'),
        h('button', { type: 'button', disabled: locked || primaryDisabled?.(env), onClick: () => onPrimary(env) }, kind === 'ssh' && isActive?.(env) ? '切换' : primaryLabel),
        h('button', { type: 'button', className: 'dsh-remote-ops__environmentQuiet', 'aria-label': '更多环境操作 ' + env.name, 'aria-expanded': menu?.key === env.id, disabled: locked, onClick: e => showMenu(e, env.id, [{ label: '编辑', run: () => onEdit(env) }, ...(onTest ? [{ label: '测试连接', run: () => onTest(env) }] : []), ...(extraActions?.(env) ?? []), { label: '删除环境', danger: true, run: () => void remove([env]) }]) }, '⋯')) : null,
      !batch && renderDetails ? renderDetails(env) : null);
    return h('section', { className: 'dsh-remote-ops__environmentManager', 'aria-label': title + ' 环境管理列表', ref: root, hidden },
      h('style', null, style),
      h('div', { className: 'dsh-remote-ops__environmentTop' }, h('input', { type: 'search', 'aria-label': '搜索 ' + title + ' 环境', placeholder: '搜索名称、分组或地址', value: search, disabled: pending, onChange: e => onSearch(e.target.value) }), h('button', { type: 'button', className: 'dsh-remote-ops__primaryAction', disabled: locked, onClick: () => onCreate(group) }, kind === 'ssh' ? '+ 环境' : '新建 API 环境')),
      h('div', { className: 'dsh-remote-ops__envFilter', role: 'group', 'aria-label': '环境快捷筛选' },
        [['all','全部'], ['favorites','收藏'], ['recent','最近'], ['active',kind === 'ssh' ? '已连接' : '已登录']].map(([value,label]) =>
          h('button', { key:value, type:'button', disabled:locked, 'aria-pressed':filter===value, onClick:()=>setFilter(value) }, label)),
        undo.length ? h('button', {type:'button', onClick:()=>{ updateFavorites(favorites.filter(id => !undo.includes(id))); setNotice('已撤销本次收藏'); }}, '撤销收藏') : null),
      h('div', { className: 'dsh-remote-ops__environmentMobileGroup' }, h('select', { 'aria-label': title + ' 环境分组', value: group, disabled: locked, onChange: e => selectGroup(e.target.value) }, h('option', { value: '' }, '全部分组'), groups.map(name => h('option', { key: name, value: name }, groupLabel(name, groups)))), createGroup),
      h('div', { className: 'dsh-remote-ops__environmentColumns' },
        h('nav', { className: 'dsh-remote-ops__environmentGroups', 'aria-label': title + ' 分组' }, ['', ...groups].map(name => h('button', { type: 'button', key: name, 'aria-label': '筛选分组 ' + (groupLabel(name, groups) || '全部分组'), 'aria-pressed': group === name, disabled: locked, onClick: () => selectGroup(name) }, h('span', null, groupLabel(name, groups) || '全部分组'), h('span', { className: 'dsh-remote-ops__environmentGroupCount', 'aria-hidden': true }, environments.filter(env => !name || env.group === name).length))), createGroup),
        h('div', { className: 'dsh-remote-ops__environmentList' },
          h('div', { className: 'dsh-remote-ops__environmentListHead' }, h('strong', null, groupLabel(group, groups) || '全部环境'), groupEntries.length ? h('button', { type: 'button', className: 'dsh-remote-ops__environmentQuiet', 'aria-label': '分组操作 ' + group, 'aria-expanded': menu?.key === 'group', disabled: locked, onClick: e => showMenu(e, 'group', groupEntries, environments.some(env => env.group === group) ? '分组内仍有环境，仅空分组可删除。' : '') }, '⋯') : null, h('button', { type: 'button', className: 'dsh-remote-ops__environmentQuiet', disabled: locked, onClick: () => { setBatch(!batch); setSelected([]); setNotice(''); dismiss(); } }, batch ? '完成' : '批量管理')),
          batch ? h('div', { className: 'dsh-remote-ops__environmentBatch' }, h('label', null, h('input', { type: 'checkbox', 'aria-label': '选择当前结果', disabled: locked || !visible.length, checked: !!visible.length && visible.every(env => selected.includes(env.id)), onChange: e => setSelected(e.target.checked ? visible.map(env => env.id) : []) }), '已选 ' + selected.length), h('button', { type:'button', disabled:locked || !selected.length, onClick:favoriteBatch }, '收藏所选'), h('button', { type: 'button', className: 'dsh-remote-ops__dangerAction', disabled: locked || !selected.length, onClick: () => void remove(visible.filter(env => selected.includes(env.id))) }, pending ? '删除中…' : `删除所选（${selected.length}）`)) : null,
          shownGroups.map(([name, items], index) => {
            const expanded = !collapsed.includes(name);
            const id = groupListId + '-group-' + index;
            return h('div', { key: name, className: 'dsh-remote-ops__environmentSection' },
              h('button', { type: 'button', className: 'dsh-remote-ops__groupToggle', title: name, 'aria-label': '分组 ' + groupLabel(name, groups), 'aria-expanded': expanded, 'aria-controls': id, onClick: () => toggleGroup(name) },
                h('span', null, groupLabel(name, groups)), h('span', { className: 'dsh-remote-ops__environmentGroupCount', 'aria-hidden': true }, items.length)),
              h('div', { id, hidden: !expanded }, expanded && (items.length ? items.map(renderRow) : h('div', { className: 'dsh-remote-ops__environmentEmpty' }, '此分组还没有环境'))));
          }),
          !shownGroups.length ? h('div', { className: 'dsh-remote-ops__environmentEmpty' }, filtering ? '没有匹配的环境' : '还没有环境，可点击上方新增。', filtering ? h('button',{type:'button',onClick:()=>{onSearch('');onGroup('');setFilter('all');}},'清除筛选') : null) : null,
          notice ? h('div', { className: 'dsh-remote-ops__environmentNotice', role: 'status' }, notice) : null)),
      menu ? h('div', { className: 'dsh-remote-ops__environmentMenu', role: 'group', 'aria-label': '环境管理操作', style: { left: menu.left, top: menu.top } }, menu.entries.map(item => h('button', { type: 'button', key: item.label, className: item.danger ? 'dsh-remote-ops__dangerAction' : undefined, disabled: locked || item.disabled, onClick: () => { dismiss(true); void item.run(); } }, item.label)), menu.hint ? h('small', null, menu.hint) : null) : null);
  };
}
