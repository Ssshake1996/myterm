// Opt in with mml-native.mjs <tgz> --workflows. All devices, HTTP and model calls use isolated fixtures.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';

export async function verifyWorkflows({page,panel,owner,api,action,until,ssh,docs,state,editor,out,pass,terminalEnvironment,background}){
  page.setDefaultTimeout(9000);
  const by=(role,name,scope=panel)=>scope.getByRole(role,{name,exact:true});
  const button=name=>by('button',name);
  const label=name=>panel.getByLabel(name,{exact:true});
  const go=async name=>{await by('tab',name,by('tablist','Remote Ops 工作区')).click();await delay(250);};
  const tabs=by('tablist','终端会话'),tab=name=>by('tab',name,tabs);
  const picture=async name=>panel.screenshot({animations:'disabled',path:join(out,name+'.png')});
  const business=[];
  const server=createServer((req,res)=>{
    if(req.url.startsWith('/demo/')){
      business.push(req.url);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({path:req.url,errors:business.length,...(business.length===1?{rx:null,old:1}:{rx:0,new:true})}));
    }else{
      res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});
      res.end('<!doctype html><title>设备巡检 '+req.url+'</title><h3>状态</h3><input><button>检查</button>');
    }
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try{
    await editor.fill('巡检草稿保留测试');
    const cmd=by('textbox','MML 命令输入'),output=label('终端输出'),search=label('搜索终端输出');
    await cmd.fill('LST PORTS;');await cmd.press('Enter');
    await until(async()=>(await output.innerText()).includes('port-180'),'180 rows');
    await delay(400);
    const checkHit=async(port,index)=>{
      const hit=output.locator('[data-current-match=true]');
      await until(async()=>await hit.count()===1 && (await hit.innerText()).includes('port-'+port) &&
        await hit.evaluate(el=>{const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();return r.top>=p.top-1&&r.bottom<=p.bottom+1;}),
        'visible current line '+port,4000);
      assert.equal(await panel.locator('.ro-find [role=status]').innerText(),index+'/3');
    };
    await button('搜索输出').click();
    await until(()=>search.evaluate(e=>document.activeElement===e),'search focus',3000);
    await search.fill('LINK_FAULT');await checkHit('006',1);
    await search.press('Enter');await checkHit('084',2);
    await search.press('Enter');await checkHit('164',3);
    await search.press('Shift+Enter');await checkHit('084',2);
    await button('命中清单').click();await panel.locator('.ro-match-list button').filter({hasText:'port-084'}).click();
    await picture('search-084');
    await tab('MML native SSH').click();await button('搜索输出').click();await search.fill('RETCODE');
    await tab('MML native Telnet').click();await checkHit('084',2);assert.equal(await search.inputValue(),'LINK_FAULT');
    await search.press('Escape');await search.waitFor({state:'hidden'});
    await until(()=>output.evaluate(e=>e.scrollHeight-e.scrollTop-e.clientHeight<3),'original bottom',4000);
    pass('180-line first/next/previous/list, per-session search and Escape restore');
    await button('搜索输出').click();await search.fill('LINK_FAULT');
    await button('端口 6 · 复制原文').waitFor();
    await button('关闭查找').click();
    await api('api',{action:'environment.save',environment:{name:'东区网关',group:'巡检',baseUrl:base+'/demo/',auth:{mode:'none'},sshEnvironmentId:terminalEnvironment,portPathTemplate:'/interfaces/{port}'}});
    await go('API');
    const path=label('API 请求路径');
    await path.fill('interfaces/6');await go('终端');
    await button('搜索输出').click();await search.fill('LINK_FAULT');await search.press('Enter');await checkHit('084',2);
    await button('端口 84 · 生成 API 草稿').click();
    await panel.locator('.ro-api__note button').filter({hasText:'GET '+base+'/demo/interfaces/84'}).click();
    assert.equal(await path.inputValue(),'/interfaces/84');assert.equal(await label('HTTP 方法').inputValue(),'GET');
    await button('撤回草稿').click();assert.equal(await path.inputValue(),'interfaces/6');assert.equal(business.length,0);
    for(const v of ['interfaces/84','interfaces/84','interfaces/164']){
      const count=business.length;
      await path.fill(v);await button('发送请求').click();
      await until(()=>business.length===count+1,'manual API send');await delay(400);
    }
    await path.fill('interfaces/6');await by('tab','记录').click();
    await panel.locator('.ro-api__row').filter({hasText:'interfaces/84'}).first().click();
    await button('对比上次').click();
    const diff=label('响应差异');
    await until(async()=> (await diff.innerText()).includes('/rx'),'API diff');
    assert.match(await diff.innerText(),/null → 0/);assert.match(await diff.innerText(),/新增/);assert.match(await diff.innerText(),/移除/);
    await picture('api-compare');
    await button('用作草稿').click();assert.equal(await path.inputValue(),'interfaces/84');
    await button('撤回草稿').click();assert.equal(await path.inputValue(),'interfaces/6');assert.equal(business.length,3);
    pass('Mapped GET, history reuse, undo and JSON comparison sent zero additional business requests');
    await go('终端');await button('关闭查找').click();
    for(let i=1;i<=5;i++){
      const id='ui2-gw-'+i;
      await action({action:'environment.save',environment:{id,name:'东区 / 网关 GW-0'+i,group:'核心交换',host:ssh.host,port:ssh.port,username:ssh.username},password:ssh.password});
      await action({action:'open',environment:id});
    }
    await until(async()=>await tabs.getByRole('tab').count()>=8,'eight tabs');
    await page.setViewportSize({width:390,height:844});await delay(500);
    const sessions=(await state()).sessions.length;
    assert.ok(await panel.evaluate(el=>el.clientWidth<=390));
    await button('查找已打开的会话').click();await label('查找会话').fill('GW-05');
    await picture('narrow-sessions');
    await panel.locator('[data-choose]').first().click();
    const target=tab('东区 / 网关 GW-05');
    await until(async()=>await target.getAttribute('aria-selected')==='true','switch to selected tab',4000);
    assert.equal((await state()).sessions.length,sessions);
    await until(()=>target.evaluate(el=>{
      const a=el.getBoundingClientRect(),b=el.closest('[role=tablist]').getBoundingClientRect();
      return a.left>=b.left-1 && a.right<=b.right+1;
    }),'active tab in view',4500);
    await picture('narrow-active');
    await target.click({button:'right'});await button('固定 东区 / 网关 GW-05').click();await page.keyboard.press('Escape');
    await until(async()=>await tabs.getByRole('tab').first().getAttribute('aria-label')==='东区 / 网关 GW-05','pinned first',4000);
    await button('环境管理').click();
    const filter=panel.getByRole('searchbox').filter({visible:true}).first();
    await filter.fill('核心交换 A');
    assert.equal(await panel.locator('[data-environment-row]:visible').count(),0);
    for(const text of ['GW-05 核心交换','核心交换 GW-05']){
      await filter.fill(text);await button('收藏 东区 / 网关 GW-05').waitFor();
      assert.equal(await button('切换').count(),1);
    }
    await button('批量管理').click();await label('选择当前结果').check();await button('收藏所选').click();
    await button('撤销收藏').click();await picture('narrow-favorites');await button('关闭环境抽屉').click();
    pass('389 px sidebar: eight sessions, select and pin without reconnecting, reverse filter, favorites and undo');
    await page.setViewportSize({width:1500,height:1000});
    const a=join(docs,'from'),b=join(docs,'to');await mkdir(a);await mkdir(b);
    for(const name of ['one','two','three'])await writeFile(join(a,name),name);
    await writeFile(join(b,'two'),'original');
    await page.evaluate(({owner,a,b})=>localStorage.setItem('remote-ops.files.'+owner,JSON.stringify({panes:[{kind:'host',path:a},{kind:'host',path:b}]})),{owner,a,b});
    await go('文件');await label('全选 A').check();await label('筛选目录 A').fill('one');
    const selected=button('仅选中 A');assert.match(await selected.innerText(),/已选 3 · 隐藏 2/);
    await selected.click();await button('移除 three').click();await button('完成').click();
    await button('A → B · 复制到 DSH 主机').click();await label('本次同名文件策略').selectOption('skip');await picture('transfer-review');
    await button('确认传输').click();await go('网页');
    await until(()=>readFile(join(b,'one'),'utf8').then(v=>v==='one').catch(()=>false),'file transferred');
    assert.equal(await readFile(join(b,'two'),'utf8'),'original');await assert.rejects(readFile(join(b,'three')),{code:'ENOENT'});
    pass('Three selected, two hidden, removed one, skipped conflict and completed after switching');
    const address=label('网页地址');await address.fill(base+'/ops');await address.press('Enter');
    await until(()=>label('网页键盘输入').isVisible(),'browser available',35000);
    await address.fill('https://lab.example/draft');
    assert.equal(await editor.evaluate(e=>e.value??e.innerText),'巡检草稿保留测试');
    const receipts=await background(base+'/second');
    assert.ok(receipts[0]?.pageId,JSON.stringify(receipts).slice(0,260));
    await button('查看后台更新').waitFor();
    assert.equal(await address.inputValue(),'https://lab.example/draft');
    await until(async()=> (await button('查看后台更新').getAttribute('title')).includes('读取'),'background completion',10000);
    await button('查看后台更新').click();assert.equal(await panel.locator('.ro-match-list button').count(),1);
    await picture('background');await panel.locator('.ro-match-list button').click();await button('↩ 返回').click();
    await until(async()=>await address.inputValue()==='https://lab.example/draft','address restored',4500);
    pass('Real Agent tools: background navigation and steps coalesced, jump and restore original draft');
    if(process.platform==='win32'){
      await go('桌面');
      const fixture=fileURLToPath(new URL('../../integrations/dsh-remote-ops/desktop/test-app/RemoteOpsDesktopTest.exe',import.meta.url));
      const children=[];
      const start=()=>{
        const app=spawn(fixture,[join(out,'acceptance-'+children.length+'.txt')],{windowsHide:false});
        children.push(app);return app;
      };
      const window=label('桌面窗口'),input=label('桌面输入内容');
      async function choose(app){
        const entry=window.locator('option').filter({hasText:'PID '+app.pid+' ·'});
        await entry.waitFor({state:'attached',timeout:14000});
        const id=await entry.getAttribute('value');await window.selectOption(id);
        await until(async()=>await window.inputValue()===id&&await input.isVisible(),'desktop window '+id,15000);
      }
      try{
        const first=start(),second=start();
        await button('连接桌面').click();await choose(first);await input.fill('draft-a');
        await choose(second);assert.equal(await input.inputValue(),'');await input.fill('draft-b');
        await choose(first);assert.equal(await input.inputValue(),'draft-a');
        const exit=once(first,'exit');first.kill();await exit;
        await choose(start());assert.equal(await input.inputValue(),'');await button('取回草稿，不发送').waitFor();
        assert.equal(await button('取回草稿，不发送').isEnabled(),false);
        const source=label('同名窗口草稿来源');
        assert.equal(await source.locator('option').count(),3);
        const old=source.locator('option').filter({hasText:'PID '+first.pid+' ·'});
        await source.selectOption(await old.getAttribute('value'));
        await button('取回草稿，不发送').click();assert.equal(await input.inputValue(),'draft-a');
        await go('终端');await delay(10500);await go('桌面');
        await button('重新获取并确认窗口').waitFor();
        assert.equal(await by('button','发送',panel.locator('.dsh-remote-ops__desktopEntry')).isEnabled(),false);
        await button('重新获取并确认窗口').click();
        await until(()=>by('button','发送',panel.locator('.dsh-remote-ops__desktopEntry')).isEnabled(),'reverified',8000);
        await choose(second);assert.equal(await input.inputValue(),'draft-b');
        pass('Native Windows same-title windows: drafts isolated, restored only on matching instance, no replay on replacement');
      }finally{for(const child of children)if(child.exitCode===null&&!child.killed)child.kill();}
    }
  }finally{server.closeAllConnections();server.close();}
}
