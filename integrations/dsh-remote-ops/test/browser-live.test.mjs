import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {BrowserWorkspace} from '../lib/browser-workspace.js';
import {registerBrowserTools} from '../lib/browser-tools.js';
import {registerBrowserRoutes} from '../lib/browser-routes.js';
import {browserInput} from '../lib/browser-view.js';

test('wheel targets the current image position and rejects invalid positions before any input',async t=>{
  const {w,inputs}=await fixture(t),opened=await w.openUrl('a','https://desktop.test/'),r=w.session('a',opened.id);
  r.view={latest:{width:1024,height:768},stop:async()=>{}};
  const base={pageId:r.activePageId,revision:r.revision,kind:'wheel',x:0,y:200};
  await browserInput(w,r,{...base,position:{x:700,y:650}});
  assert.deepEqual(inputs.slice(-2),[['move',700,650],['wheel',0,200]]);
  inputs.length=0;
  for(const position of [{x:1024,y:30},{x:30,y:768},{x:-1,y:0},{x:NaN,y:0},null])await assert.rejects(browserInput(w,r,{...base,position}),/BROWSER_INPUT_INVALID/);
  assert.equal(inputs.length,0);
  await browserInput(w,r,base);assert.deepEqual(inputs,[['wheel',0,200]]);
});

test('pointer drag dispatches down, moves and release without an extra click',async t=>{
  const {w,inputs}=await fixture(t),opened=await w.openUrl('a','https://drag.test/'),r=w.session('a',opened.id);
  const frame=await w.frame('a',r.id,{}),base={kind:'pointer',gestureId:'drag-one',pageId:r.activePageId,revision:frame.revision};
  for(const [phase,x,y] of [['down',100,700],['move',800,700],['up',900,700]])await w.input('a',r.id,{...base,phase,x,y});
  assert.deepEqual(inputs,[['move',100,700],['down',{button:'left'}],['move',800,700],['move',900,700],['up',{button:'left'}]]);
  assert.equal(r.pointerDrag,undefined);
  inputs.length=0;
  assert.equal((await w.input('a',r.id,{...base,phase:'move',x:200,y:700})).cancelled,true);
  assert.deepEqual(inputs,[]);
});

test('stale or invalid pointer input releases its gesture and never affects a newer gesture',async t=>{
  const {w,inputs}=await fixture(t),opened=await w.openUrl('a','https://drag.test/'),r=w.session('a',opened.id);
  const frame=await w.frame('a',r.id,{}),base={kind:'pointer',gestureId:'drag-old',pageId:r.activePageId,revision:frame.revision,x:100,y:100};
  await w.input('a',r.id,{...base,phase:'down'});
  await assert.rejects(w.input('a',r.id,{...base,phase:'move',x:Infinity}),/BROWSER_INPUT_INVALID/);
  assert.equal(inputs.at(-1)[0],'up');assert.equal(r.pointerDrag,undefined);
  await w.input('a',r.id,{...base,phase:'down',gestureId:'drag-new'});
  const count=inputs.length;
  await w.input('a',r.id,{...base,phase:'cancel'});assert.equal(inputs.length,count);
  r.revision++;
  assert.equal((await w.input('a',r.id,{...base,gestureId:'drag-new',phase:'move'})).cancelled,true);
  assert.equal(inputs.at(-1)[0],'up');assert.equal(r.pointerDrag,undefined);
  assert.throws(()=>w.input('b',r.id,{...base,phase:'cancel'}),/BROWSER_SESSION_NOT_FOUND/);
});

test('pointer failures, cancellation and switching pages leave no held mouse button',async t=>{
  const {w,inputs}=await fixture(t),opened=await w.openUrl('a','https://drag.test/'),r=w.session('a',opened.id);
  const frame=await w.frame('a',r.id,{}),base={kind:'pointer',gestureId:'drag-one',pageId:r.activePageId,revision:frame.revision,x:100,y:100};
  const page=r.pages.get(r.activePageId),move=page.mouse.move;
  await w.input('a',r.id,{...base,phase:'down'});
  page.mouse.move=async()=>{throw Error('disconnected mouse');};
  await assert.rejects(w.input('a',r.id,{...base,phase:'move'}),/disconnected/);
  assert.equal(inputs.at(-1)[0],'up');assert.equal(r.pointerDrag,undefined);page.mouse.move=move;
  await w.input('a',r.id,{...base,phase:'down'});
  await w.input('a',r.id,{...base,phase:'cancel',revision:-1});
  assert.equal(r.pointerDrag,undefined);
  await w.input('a',r.id,{...base,phase:'down'});
  await w.navigate('a',r.id,'new-page');
  assert.equal(r.pointerDrag,undefined);assert.equal(inputs.findLast(e=>e[0]==='up')[0],'up');
});

test('dialog acceptance does not wait on the input that opened the dialog',async t=>{
  const {w}=await fixture(t),opened=await w.openUrl('a','https://dialog.test/'),r=w.session('a',opened.id);
  let unblock;r.inputQueue=new Promise(resolve=>{unblock=resolve;});
  r.dialog={accept:async()=>unblock()};
  await Promise.race([w.control('a',r.id,'dialog-accept'),new Promise((_,reject)=>{const timer=setTimeout(()=>{unblock();reject(Error('dialog control deadlocked'));},500);timer.unref();})]);
  assert.equal(r.dialog,undefined);
});

test('closing a browser with a modal dialog releases its blocked input first',async t=>{
  const {w}=await fixture(t),opened=await w.openUrl('a','https://dialog.test/'),r=w.session('a',opened.id);
  let unblock;r.inputQueue=new Promise(resolve=>{unblock=resolve;});
  r.dialog={};const close=r.context.close;r.context.close=async()=>{unblock();await close();};
  await Promise.race([w.control('a',r.id,'close'),new Promise((_,reject)=>{const timer=setTimeout(()=>{unblock();reject(Error('browser close deadlocked'));},500);timer.unref();})]);
  assert.equal(r.closed,true);
});

async function fixture(t) {
  const root=await mkdtemp(join(tmpdir(),'remote-ops-live-')), launches=[], inputs=[];
  const w=new BrowserWorkspace({root,launchContext:async (profile,options)=>{
    const context=new EventEmitter(), pages=[];
    context.pages=()=>pages; context.close=async()=>context.emit('close');
    context.newPage=async()=>{
      const page=new EventEmitter(); let url='about:blank', viewport=options.viewport;
      Object.assign(page,{url:()=>url,mainFrame:()=>page,frames:()=>[page],isClosed:()=>false,title:async()=> 'Fixture',bringToFront:async()=>{},
        goto:async value=>{url=value;page.firstViewport=viewport;page.emit('framenavigated',page);},close:async()=>page.emit('close'),
        viewportSize:()=>viewport,setViewportSize:async size=>{viewport=size;inputs.push(['viewport',size]);},
        locator:()=>({}),getByText:()=>({}),screenshot:async()=>Buffer.from('png'),
        evaluate:async()=>({text:'fixture',elements:[]}),
        mouse:{click:async(...v)=>inputs.push(['click',...v]),move:async(...v)=>inputs.push(['move',...v]),wheel:async(...v)=>inputs.push(['wheel',...v]),down:async(...v)=>inputs.push(['down',...v]),up:async(...v)=>inputs.push(['up',...v])},
        keyboard:{insertText:async v=>inputs.push(['text',v]),press:async v=>inputs.push(['key',v])},
      });pages.push(page);context.emit('page',page);return page;
    };
    context.newCDPSession=async()=>{
      const cdp=new EventEmitter();cdp.detach=async()=>{};
      cdp.send=async name=>{if(name==='Page.startScreencast')queueMicrotask(()=>cdp.emit('Page.screencastFrame',{sessionId:1,data:Buffer.from('jpeg').toString('base64'),metadata:{deviceWidth:1024,deviceHeight:768}}));};return cdp;
    };
    launches.push({profile,options,context});await context.newPage();return context;
  }});await w.ready;
  // Unit fixtures must not depend on CI's current user's Windows associations.
  w.systemBrowser=async()=>({browser:'chrome',executablePath:'C:\\Fixture\\chrome.exe'});
  t.after(async()=>{await w.dispose();await rm(root,{recursive:true,force:true});});
  return {w,root,launches,inputs};
}

test('a URL opens without a saved site and defaults to embedded; active selection is owner scoped',async t=>{
  const {w,launches}=await fixture(t);
  const one=await w.openUrl('a','https://example.test/login');
  assert.equal(one.display,'embedded');assert.equal(launches[0].options.headless,true);assert.equal(w.sites.length,0);
  assert.equal(w.snapshot('a').activeBrowserId,one.id);assert.equal(w.session('a').id,one.id);
  assert.throws(()=>w.session('b',one.id),/BROWSER_SESSION_NOT_FOUND/);
  await assert.rejects(w.openUrl('a','javascript:alert(1)'),/BROWSER_URL_INVALID/);
});

test('background opens leave the visible browser, its OS focus and display preference alone', async t => {
  const { w, launches } = await fixture(t);
  const shown = await w.openUrl('operator', 'https://shown.test/', { display: 'window' });
  const foreground = w.session('operator', shown.id);
  let focusCalls = 0;
  foreground.pages.get(shown.activePageId).bringToFront = async () => { focusCalls++; };
  await w.savePreferences({ display: 'window' });
  const hidden = await w.openUrl('operator', 'https://other.test/', { background: true });
  assert.equal(launches.at(-1).options.headless, true);
  assert.equal(w.snapshot('operator').activeBrowserId, shown.id);
  assert.equal(w.preferences.display, 'window');
  assert.equal(hidden.pageId, hidden.activePageId);
  w.session('operator', hidden.id).pages.get(hidden.pageId).bringToFront = async () => { focusCalls++; };
  await w.openUrl('operator', 'https://other.test/', { background: true });
  assert.equal(focusCalls, 0);
  await assert.rejects(w.openUrl('operator', 'https://shown.test/', { background: true }), /BROWSER_BACKGROUND_WINDOW/);
  assert.equal(foreground.display, 'window');
  assert.equal(foreground.closed, false);
});

test('panel viewport resizes are owner scoped, invalidate old coordinates and deduplicate unchanged sizes',async t=>{
  const {w,inputs}=await fixture(t),one=await w.openUrl('a','https://example.test/'),r=w.session('a',one.id);
  const frame=await w.frame('a',one.id,{});
  await w.resizeViewport('a',one.id,{mode:'panel',width:390,height:480});
  assert.deepEqual(inputs,[['viewport',{width:390,height:480}]]);
  assert.ok(r.revision>frame.revision);
  await assert.rejects(w.input('a',one.id,{kind:'click',x:10,y:10,pageId:frame.pageId,revision:frame.revision}),/BROWSER_FRAME_STALE/);
  await w.resizeViewport('a',one.id,{mode:'panel',width:390,height:480});assert.equal(inputs.length,1);
  await assert.rejects(w.resizeViewport('b',one.id,{mode:'panel',width:390,height:480}),/BROWSER_SESSION_NOT_FOUND/);
  await assert.rejects(w.resizeViewport('a',one.id,{mode:'panel',width:Infinity,height:480}),/BROWSER_VIEWPORT_INVALID/);
  await assert.rejects(w.resizeViewport('a',one.id,{mode:'desktop'}),/BROWSER_VIEWPORT_INVALID/);
});

test('new tabs inherit the selected viewport and resizing never reloads a page or clears its form',async t=>{
  const {w,inputs}=await fixture(t),one=await w.openUrl('a','https://example.test/'),r=w.session('a',one.id);
  await w.resizeViewport('a',one.id,{mode:'panel',width:420,height:500});
  const first=r.pages.get(r.activePageId),url=first.url();first.unsaved='draft';
  await w.navigate('a',one.id,'new-page');await new Promise(setImmediate);
  assert.equal(first.url(),url);assert.equal(first.unsaved,'draft');
  assert.deepEqual(inputs.at(-1),['viewport',{width:420,height:500}]);
  assert.equal(w.publicSession(r).viewport.mode,'panel');
});

test('an advisory resize queued before a display switch is discarded without failing or reviving the closed view',async t=>{
  const {w,inputs}=await fixture(t),one=await w.openUrl('a','https://example.test/'),r=w.session('a',one.id);
  let release;r.inputQueue=new Promise(resolve=>{release=resolve;});
  const pending=w.resizeViewport('a',one.id,{mode:'panel',width:390,height:480});
  r.switching=true;release();
  assert.equal((await pending).viewportSkipped,true);assert.equal(inputs.length,0);
  r.switching=false;await w.control('a',one.id,'close');
  assert.equal((await w.resizeViewport('a',one.id,{mode:'panel',width:390,height:480})).viewportSkipped,true);
  assert.equal(r.closed,true);assert.equal(inputs.length,0);
});
test('display preferences persist and legacy saved-site opens remain visible',async t=>{
  const {w,root,launches}=await fixture(t);
  await w.savePreferences({display:'window',browser:'msedge'});
  const one=await w.openUrl('a','https://example.test/');
  assert.equal(one.display,'window');assert.equal(launches[0].options.headless,false);
  assert.equal(JSON.parse(await readFile(join(root,'preferences.json'),'utf8')).display,'window');
  const site=await w.saveSite({name:'Legacy',url:'https://old.test/'});
  await w.open('a',site.id);assert.equal(launches[1].options.headless,false);
  await assert.rejects(w.savePreferences({display:'invalid'}),/BROWSER_DISPLAY_INVALID/);
});

test('independent windows inherit the system browser while embedded mode and explicit engines stay separate',async t=>{
  const {w,launches}=await fixture(t);let queries=0;
  w.systemBrowser=async protocol=>{queries++;assert.equal(protocol,'https:');return {browser:'chrome',executablePath:'C:\\Chrome\\chrome.exe'};};
  await w.savePreferences({browser:'msedge',windowBrowser:'system'});
  const one=await w.openUrl('a','https://example.test/');assert.equal(launches[0].options.channel,'msedge');
  await w.changeDisplay('a',one.id,'window');assert.equal(queries,1);assert.equal(launches[1].options.channel,undefined);assert.equal(launches[1].options.executablePath,'C:\\Chrome\\chrome.exe');
  assert.equal(w.snapshot('a').preferences.windowBrowser,'system');
  await w.openUrl('a','https://override.test/',{display:'window',browser:'msedge'});assert.equal(launches[2].options.channel,'msedge');assert.equal(queries,1);
  const site=await w.saveSite({name:'Default',url:'https://saved.test/'});assert.equal(site.browser,'default');
  await w.open('b',site.id,{display:'window',browser:'chrome'});assert.equal(launches[3].options.channel,'chrome');
});

test('opening an existing origin with another explicit engine reports the mismatch without losing the page',async t=>{
  const {w,launches}=await fixture(t),one=await w.openUrl('a','https://example.test/',{browser:'msedge'});
  await assert.rejects(w.openUrl('a','https://example.test/next',{browser:'chrome'}),/BROWSER_ENGINE_CHANGED/);
  assert.equal(launches.length,1);assert.equal(w.session('a',one.id).closed,false);assert.equal(w.session('a',one.id).pages.values().next().value.url(),'https://example.test/');
});

test('an unsupported system default rejects a display switch before closing the live embedded page',async t=>{
  const {w,launches}=await fixture(t),one=await w.openUrl('a','https://example.test/');
  await w.savePreferences({windowBrowser:'system'});w.systemBrowser=async()=>{throw new Error('BROWSER_DEFAULT_UNSUPPORTED');};
  await assert.rejects(w.changeDisplay('a',one.id,'window'),/BROWSER_DEFAULT_UNSUPPORTED/);
  const record=w.session('a',one.id);assert.equal(record.closed,false);assert.equal(record.switching,false);assert.equal(record.display,'embedded');assert.equal(record.context,launches[0].context);
});
test('live frames require the same conversation, while human input needs no takeover even during an Agent action',async t=>{
  const {w,inputs}=await fixture(t), one=await w.openUrl('a','https://example.test/');
  const frame=await w.frame('a',one.id,{});
  assert.ok(frame.data);assert.equal(frame.width,1024);
  w.session('a',one.id).job={status:'running',inFlight:true,steps:[],index:0,results:[]};
  await w.input('a',one.id,{kind:'text',text:'中文',pageId:frame.pageId,revision:frame.revision});
  assert.deepEqual(inputs,[['text','中文']]);
  w.session('a',one.id).job={status:'completed',steps:[],index:0,results:[]};
  await w.session('a',one.id).pages.values().next().value.goto('https://example.test/next');
  await assert.rejects(w.input('a',one.id,{kind:'click',x:10,y:10,pageId:frame.pageId,revision:frame.revision}),/BROWSER_FRAME_STALE/);
  await assert.rejects(w.frame('b',one.id,{}),/BROWSER_SESSION_NOT_FOUND/);
});
test('view abort disconnects only the frame request; it does not close the browser',async t=>{
  const {w}=await fixture(t), one=await w.openUrl('a','https://example.test/');
  const frame=await w.frame('a',one.id,{}), controller=new AbortController();
  const waiting=w.frame('a',one.id,{after:frame.sequence,signal:controller.signal});controller.abort();
  await assert.rejects(waiting,/abort/i);assert.equal(w.session('a',one.id).closed,false);
});
test('shared input validates bounds and drops input captured before a page change',async t=>{
  const {w,inputs}=await fixture(t),one=await w.openUrl('a','https://example.test/'),frame=await w.frame('a',one.id,{});
  await assert.rejects(w.input('a',one.id,{kind:'click',x:-1,y:0,pageId:frame.pageId,revision:frame.revision}),/BROWSER_INPUT_INVALID/);
  await w.navigate('a',one.id,'goto','https://example.test/new');
  await assert.rejects(w.input('a',one.id,{kind:'text',text:'late',pageId:frame.pageId,revision:frame.revision}),/BROWSER_FRAME_STALE/);
  assert.deepEqual(inputs,[]);
});
test('direct URL and browser frame routes are owner guarded, and Agent opens the active page without a site ID',async t=>{
  const {w}=await fixture(t),routes=new Map(),tools=new Map(),agents=new Map([['a',{id:'a'}],['b',{id:'b'}]]);
  const ctx={effect:f=>f(),connection:{fetch:{register:r=>routes.set(r.path,r)}},agents:{get:id=>agents.get(id)},tools:{register:d=>tools.set(d.name,d)},systemPrompt:{section(){}}};
  const state={browser:w,resolveOwner:async id=>{if(!agents.has(id))throw Error('unknown');return agents.get(id);}};
  registerBrowserRoutes(ctx,state);registerBrowserTools(ctx,state);
  await assert.rejects(tools.get('remote_browser_control').execute({action:'takeover'},{agent:agents.get('a')}),/BROWSER_CONTROL_INVALID/);
  const opened=await tools.get('remote_browser_open').execute({url:'https://example.test/'},{agent:agents.get('a')});
  assert.equal(w.session('a').id,opened.id);
  const saved=await w.saveSite({name:'Saved',url:'https://saved.test/'});
  const savedResponse=await routes.get('/api/dsh-remote-ops/browser').fetch(new Request('http://local/api',{method:'POST',body:JSON.stringify({action:'open',sessionId:'a',siteId:saved.id})}));
  assert.equal((await savedResponse.json()).result.display,'embedded','saved-site UI opens must honor the same display preference as direct URLs');
  const route=routes.get('/api/dsh-remote-ops/browser/frame');assert.ok(route);
  const response=await route.fetch(new Request(`http://local/api?sessionId=b&browserId=${opened.id}`));assert.equal(response.status,404);
  await w.control('a',opened.id,'close');
  const ended=await route.fetch(new Request(`http://local/api?sessionId=a&browserId=${opened.id}`));assert.equal(ended.status,200);assert.equal((await ended.json()).closed,true);
});
test('changing display keeps browser identity and URLs but is refused while a task is unfinished',async t=>{
  const {w,launches}=await fixture(t),one=await w.openUrl('a','https://example.test/login');
  const r=w.session('a',one.id),pageId=r.activePageId;
  const changed=await w.changeDisplay('a',one.id,'window');
  assert.equal(changed.id,one.id);assert.equal(changed.display,'window');assert.equal(changed.activePageId,pageId);
  assert.equal(r.pages.get(pageId).url(),'https://example.test/login');assert.equal(launches[1].options.headless,false);
  r.job={status:'paused',steps:[],index:0,results:[]};
  await assert.rejects(w.changeDisplay('a',one.id,'embedded'),/BROWSER_BUSY/);
  r.job.status='stopped';
});
test('the canonical DSH turn cancellation stops future browser steps only in that conversation',async t=>{
  const {w}=await fixture(t),a=await w.openUrl('a','https://example.test/'),b=await w.openUrl('b','https://example.test/');
  for(const id of [a.id,b.id])w.sessions.get(id).job={status:'paused',steps:[],index:0,results:[]};
  const handlers=new Map(),ctx={on:(name,fn)=>handlers.set(name,fn),tools:{register(){}},systemPrompt:{section(){}}};
  registerBrowserTools(ctx,{browser:w});
  const signal=new AbortController();let reached=false;
  await handlers.get('agent/pre-step')({agent:{id:'a'},signal:signal.signal},async()=>{reached=true;});signal.abort();
  assert.equal(reached,true);assert.equal(w.session('a').job.status,'stopped');assert.equal(w.session('b').job.status,'paused');
  w.session('b').job.status='stopped';
});
test('a navigation restarts the frame source even when the new page is visually idle',async t=>{
  const {w}=await fixture(t),one=await w.openUrl('a','https://example.test/');
  const first=await w.frame('a',one.id,{});await w.navigate('a',one.id,'goto','https://example.test/next');
  const next=await Promise.race([w.frame('a',one.id,{after:first.sequence}),new Promise((_,reject)=>setTimeout(()=>reject(Error('no fresh frame after navigation')),100))]);
  assert.ok(next.revision>first.revision);assert.ok(next.sequence>first.sequence);
});
test('navigation in an inactive tab does not invalidate input in the active page',async t=>{
  const {w}=await fixture(t),one=await w.openUrl('a','https://example.test/'),r=w.session('a',one.id),selected=r.activePageId;
  const background=await r.context.newPage();await w.control('a',one.id,'select-page',selected);
  const revision=r.revision;await background.goto('https://example.test/background');assert.equal(r.revision,revision);
});

test('a new blank tab keeps its browser URL and selection across display changes',async t=>{
  const {w}=await fixture(t),one=await w.openUrl('a','https://example.test/');
  const opened=await w.navigate('a',one.id,'new-page'),blank=opened.pages.find(p=>p.active);
  assert.equal(blank.url,'about:blank');
  const changed=await w.changeDisplay('a',one.id,'window');
  assert.equal(changed.activePageId,blank.id);assert.equal(changed.pages.find(p=>p.active).url,'about:blank');
});
test('a failed screencast start is discarded so the next view request can recover',async t=>{
  const {w}=await fixture(t),one=await w.openUrl('a','https://example.test/'),r=w.session('a',one.id);
  const original=r.context.newCDPSession;let first=true;
  r.context.newCDPSession=async()=>{const cdp=await original();if(first){first=false;cdp.send=async()=>{throw Error('transient start failure');};}return cdp;};
  await assert.rejects(w.frame('a',one.id,{}),/transient start failure/);
  const frame=await Promise.race([w.frame('a',one.id,{}),new Promise((_,reject)=>setTimeout(()=>reject(Error('view did not recover')),100))]);assert.ok(frame.data);
});

test('a background tab retains only a merged receipt and selecting it consumes the notification',async t=>{
  const {w}=await fixture(t);
  const a=await w.openUrl('a','https://device.test/first');
  const b=await w.openUrl('a','https://device.test/second',{background:true});
  const job=await w.run('a',a.id,[{action:'goto',url:'https://device.test/third'},{action:'goto',url:'https://device.test/last'}],{background:true,pageId:b.pageId});
  await job.done;
  const current=()=>w.snapshot('a').sessions.find(s=>s.id===a.id);
  assert.equal(current().activePageId,a.activePageId);
  const receipt=current().pages.filter(p=>p.activity);
  assert.equal(receipt.length,1);
  assert.equal(receipt[0].activity.count,3);
  assert.deepEqual(Object.keys(receipt[0].activity).sort(),['action','at','count','result']);
  await w.control('a',a.id,'select-page',b.pageId);
  await w.control('a',a.id,'select-page',a.activePageId);
  assert.equal(current().pages.some(p=>p.activity),false);
});
