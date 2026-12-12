// Use an unmodified DSH CLI and Chrome, with loopback SSH, Telnet and model fixtures.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawn, execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { readFile, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve, dirname } from 'node:path';
import { promisify } from 'node:util';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from '../../integrations/dsh-remote-ops/node_modules/playwright-core/index.mjs';
import { startFakeDevice } from '../harness/fake-device.mjs';
import { startTelnetDevice } from '../harness/telnet-device.mjs';

const exec = promisify(execFile), cli = process.env.DSH_CLI;
if (!cli || !process.argv[2]) throw Error('Set DSH_CLI to lib/bin.js and pass a candidate .tgz');
const pkg = resolve(process.argv[2]);
const root = resolve(process.env.MML_NATIVE_OUTPUT ?? 'output/mml-native');
await mkdir(root, { recursive: true });
const out = await mkdtemp(join(root, 'run-')), home = join(out, 'home'), profile = join(home, 'profiles/web');
const env = { ...process.env, DSH_HOME: home, DSH_TELEMETRY_DISABLED: '1', REMOTE_OPS_ACCEPTANCE_KEY: 'loopback-test-key' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const evidence = { hostVersion: JSON.parse(await readFile(join(dirname(cli),'../package.json'),'utf8')).version,
  packageSha256: sha(await readFile(pkg)), devices:'loopback SSH and Telnet fixtures', model:'local deterministic tool caller', checks:[], pageErrors:[] };
const pass = name => { evidence.checks.push(name); console.log('PASS ' + name); };
async function until(check, label, timeout = 45000) {
  const end = Date.now() + timeout;
  do { const value = await check(); if (value) return value; await delay(100); } while (Date.now() < end);
  throw Error('Timed out waiting for ' + label);
}
const held = new Map();
function respond(command, stream) {
  if (command === 'LST PORTS;') {
    const lines = Array.from({length:180},(_,i)=>'port-'+String(i+1).padStart(3,'0')+([5,83,163].includes(i)?' LINK_FAULT loss=9%':' LINK_UP rx=43Mbps'));
    stream.write('\r\n'+lines.join('\r\n')+'\r\nRETCODE = 0\r\n--- END\r\nNE> ');
    return;
  }
  const code = command === 'LST ERROR;' ? '23' : '0';
  stream.write('\r\nALARM test fixture maintenance\r\nRETCODE = ' + code + '\r\n');
  const finish = () => stream.write('RESULT FOR ' + command + '\r\n--- END\r\nNE> ');
  if (['LST AGENT;', 'LST STOP;'].includes(command)) held.set(command, finish);
  else finish();
}
const ssh = await startFakeDevice({ name:'MML SSH fixture', prompt:'NE> ', commandHandler:respond });
const telnet = await startTelnetDevice({ mode:'username-password', commandHandler:respond });
let host, browser, page, owner, sshId, telnetId;
const proofs = new Map(), logStreams = [];
function decode(value) {
  if (Array.isArray(value)) return value.map(decode).find(v => typeof v === 'object') ?? value.map(decode).join('\n');
  if (value?.type === 'text') return decode(value.text);
  if (typeof value === 'string') { try { return decode(JSON.parse(value)); } catch { return value; } }
  return value;
}
let backgroundUrl;
const model = createServer(async (req,res) => {
  try {
    const chunks=[]; for await (const chunk of req) chunks.push(chunk);
    const {messages=[], tools} = JSON.parse(Buffer.concat(chunks).toString());
    const marker = /MML_NATIVE_(INIT|SSH|STOP|SETUP|TELNET|BACKGROUND)/;
    const index = messages.findLastIndex(m => m.role === 'user' && marker.test(JSON.stringify(m.content)));
    const stage = index < 0 ? '' : marker.exec(JSON.stringify(messages[index].content))[1];
    const results = messages.slice(index+1).filter(m => m.role==='tool').map(m => decode(m.content));
    const plans = {
      BACKGROUND: [
        ['remote_browser_open',{url:backgroundUrl,background:true}],
        ['remote_browser_run',{requestId:'background-check',browserId:results[0]?.id,pageId:results[0]?.pageId,background:true,
          steps:[{action:'click',target:{kind:'css',value:'button'}},{action:'read',target:{kind:'css',value:'h3'}}]}],
      ],
      INIT: [['skill',{name:'remote-ops-mml'}]],
      SSH: [['remote_terminal_send',{session:sshId,text:'LST AGENT;'}], ['remote_terminal_read',{session:sshId,mmlCommandId:results[0]?.mml?.id}], ['remote_terminal_log_export',{all:true,format:'zip'}]],
      STOP: [['remote_terminal_send',{session:sshId,text:'LST STOP;'}]],
      SETUP: [
        ['remote_environment_create', {name:'MML native Telnet',host:telnet.host,port:telnet.port,
          transport:'telnet',username:telnet.username,password:telnet.password,telnet:{loginMode:'username-password'},
          commandMode:'mml',mml:{template:'retcode-end'}}],
        ['remote_environment_update', {environment:results[0]?.environment?.id,mml:{template:'custom',notificationPattern:'^ALARM '}}],
        ['remote_terminal_open', {environment:results[0]?.environment?.id}],
      ],
      TELNET: [['remote_terminal_send',{session:telnetId,text:'LST ERROR;'}]],
    };
    const plan = plans[stage] ?? [];
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    const emit = (delta,finish_reason=null) => res.write('data: '+JSON.stringify({id:'mml-native',object:'chat.completion.chunk',created:1,model:'native-test',choices:[{index:0,delta,finish_reason}]})+'\n\n');
    if (tools?.length && results.length < plan.length && !results.some(v => typeof v === 'string' && v.startsWith('Error:'))) {
      const [name,args] = plan[results.length];
      emit({role:'assistant',tool_calls:[{index:0,id:'mml-'+Date.now(),type:'function',function:{name,arguments:JSON.stringify(args)}}]}); emit({},'tool_calls');
    } else {
      if (stage && tools?.length) proofs.set(stage,results);
      emit({role:'assistant',content:'MML_NATIVE_DONE'},'stop');
    }
    res.end('data: [DONE]\n\n');
  } catch(error) { if (!res.headersSent) res.writeHead(500); res.end(String(error)); }
});
try {
  await new Promise(r => model.listen(0,'127.0.0.1',r));
  const install = await exec(process.execPath,[cli,'plugin','--profile','web','add',pkg],{env,windowsHide:true,maxBuffer:4<<20,timeout:180000});
  await writeFile(join(out,'install.log'),install.stdout+install.stderr);
  const installed = join(profile,'node_modules/@dsh/remote-ops');
  evidence.version=JSON.parse(await readFile(join(installed,'package.json'),'utf8')).version;
  assert.match(await readFile(join(installed,'skills/remote-ops-mml/SKILL.md'),'utf8'),/mmlCommandId/);
  const docs=join(out,'documents');await mkdir(docs);
  const patch = [
    '- id: workspace-controller','  config:','    documentsDirectory: '+JSON.stringify(docs),
    '- id: ui-settings-general','  config:','    welcomeNoticeVersion: 2026-09-28.1',
    '- id: agent-default-model','  config:','    provider: remote-ops-acceptance','    model: native-test',
    '- id: llm-pi-ai','  config:','    providers:','      remote-ops-acceptance:',
    '        api: openai-completions','        baseURL: http://127.0.0.1:'+model.address().port+'/v1',
    '        apiKeyEnv: REMOTE_OPS_ACCEPTANCE_KEY','        models:','          - id: native-test',
    '            name: Local MML fixture','            contextWindow: 262144','            maxTokens: 4096','            input: [text]','',
  ].join('\n');
  await writeFile(join(profile,'cordis.patch.yml'),patch);
  const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));
  const port=probe.address().port;await new Promise(r=>probe.close(r));
  host=spawn(process.execPath,[cli,'--profile','web','--host','127.0.0.1','--port',String(port),'--no-open'],{env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  for (const name of ['stdout','stderr']) {
    const file=createWriteStream(join(out,name+'.log'));logStreams.push(file);host[name].pipe(file);
  }
  const url=await until(async()=>{
    if(host.exitCode!==null) throw Error('DSH exited, code '+host.exitCode);
    const raw=await readFile(join(out,'stdout.log'),'utf8').catch(()=>'');
    return raw.match(new RegExp('http://127\\.0\\.0\\.1:'+port+'/\\?\\S+'))?.[0];
  },'DSH web endpoint',90000);
  browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:'chrome'})});
  page=await browser.newPage({locale:'zh-CN',viewport:{width:1500,height:1000}});page.setDefaultTimeout(25000);
  page.on('pageerror',e=>evidence.pageErrors.push(e.message));
  page.on('request',request=>{const u=new URL(request.url());if(u.pathname.endsWith('/dsh-remote-ops/state') && u.searchParams.get('sessionId'))owner=u.searchParams.get('sessionId');});
  await page.goto(url);
  const editor=page.getByRole('textbox',{name:/描述你想要|发消息或创建任务|describe what|message or create/i});
  const begin=async stage=>{await until(()=>editor.isEditable(),'chat editor');await editor.fill('MML_NATIVE_'+stage);await editor.press('Enter');};
  await begin('INIT');
  const initial=await until(()=>proofs.get('INIT'),'installed MML skill');
  assert.match(JSON.stringify(initial),/mmlCommandId/);
  pass('DSH installed the candidate and Agent loaded the bundled MML skill');
  await page.getByRole('button',{name:'Remote Ops',exact:true}).click();
  const panel=page.locator('.dsh-remote-ops');await until(()=>owner,'conversation binding');
  const api=(path,body)=>page.evaluate(async({path,body})=>{
    const res=await fetch('/api/dsh-remote-ops/'+path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
    const value=await res.json();if(!res.ok)throw Error(JSON.stringify(value));return value;
  },{path,body:body?{sessionId:owner,...body}:undefined});
  const state=()=>api('state?sessionId='+encodeURIComponent(owner)), action=body=>api('action',body);
  assert.equal((await state()).pluginVersion,evidence.version);

  await panel.getByRole('button',{name:'环境管理',exact:true}).click();
  await panel.getByRole('tab',{name:/^(终端环境|SSH \/ Telnet)$/}).click();
  await panel.getByRole('button',{name:'+ 环境',exact:true}).click();
  const form=panel.locator('form.dsh-remote-ops__form');
  await form.getByLabel('命令模式',{exact:true}).selectOption('mml');
  await form.getByLabel('MML 响应模板',{exact:true}).selectOption('custom');
  await form.getByLabel('MML 通知行正则（可选）',{exact:true}).fill('^ALARM ');
  await form.getByLabel('显示名称',{exact:true}).fill('MML native SSH');
  await form.getByLabel('主机地址',{exact:true}).fill(ssh.host);
  await form.getByLabel('端口',{exact:true}).fill(String(ssh.port));
  await form.getByLabel('用户名',{exact:true}).fill(ssh.username);
  await form.locator('input[type=password]').fill(ssh.password);
  await form.getByRole('button',{name:'保存',exact:true}).click();
  const saved=await until(async()=>(await state()).environments.find(e=>e.name==='MML native SSH'),'saved environment');
  assert.equal(saved.commandMode,'mml');assert.equal(saved.mml.notificationPattern,'^ALARM ');
  const tested=await action({action:'environment.test',environment:saved.id});assert.ok(tested.ok);
  assert.deepEqual(ssh.log.execs,[]);
  await panel.locator('[data-environment-row]').filter({hasText:'MML native SSH'}).getByRole('button',{name:'连接',exact:true}).click();
  sshId=(await until(async()=>(await state()).sessions.find(s=>s.environmentId===saved.id),'bound SSH MML terminal')).sessionId;
  const input=panel.getByRole('textbox',{name:'MML 命令输入'});await input.waitFor();
  const frame=()=>api('terminal?sessionId='+encodeURIComponent(owner)+'&session='+encodeURIComponent(sshId));
  pass('GUI saved the SSH template, tested only the PTY, and opened an MML terminal');

  await begin('SSH');await until(()=>held.has('LST AGENT;'),'Agent query on SSH');
  await input.fill('LST HUMAN:NAME="A  B";');await input.press('Enter');
  await until(async()=>(await frame()).mml.queued===1,'human query queued');
  assert.deepEqual(ssh.log.commands,['LST AGENT;']);
  held.get('LST AGENT;')();
  const sshProof=await until(()=>proofs.get('SSH'),'Agent scoped read and log export');
  assert.equal(sshProof[0]?.mml?.success,true);
  assert.equal(sshProof[1]?.mml?.command?.id,sshProof[0].mml.id);
  assert.doesNotMatch(sshProof[1].text,/LST HUMAN/);
  assert.deepEqual(ssh.log.commands,['LST AGENT;','LST HUMAN:NAME="A  B";']);
  assert.equal(ssh.log.connections,2); // one connection test and one shared session
  const zip=await page.request.get(new URL(sshProof[2].downloadPath,page.url()).href);
  assert.equal(zip.ok(),true);assert.equal(sha(await zip.body()),sshProof[2].sha256);
  await until(async()=>(await panel.locator('.dsh-remote-ops__mmlStatus').innerText()).includes('执行成功'),'visible device success');
  pass('Human and Agent queued on one SSH session, scoped results and exported ZIP were verified');

  await begin('STOP');await until(()=>held.has('LST STOP;'),'held query before stop');
  await page.getByRole('button',{name:/^(停止|Stop)(生成|回复|响应| response| generating)?$/i}).click();
  const stopped=await until(async()=>{const c=(await frame()).mml.command;return c.status==='unconfirmed'&&c;},'unconfirmed receipt after stopping conversation');
  held.get('LST STOP;')();
  const late=await until(async()=>{const c=(await frame()).mml.command;return c.late&&c;},'late SSH reply');
  assert.equal(late.id,stopped.id);assert.equal(late.success,true);assert.equal(ssh.log.interrupts,0);
  assert.equal(ssh.log.commands.filter(c=>c==='LST STOP;').length,1);
  pass('Stopping the real DSH conversation left one device dispatch, no Ctrl+C, and a late result on the same receipt');

  await begin('SETUP');
  const [created, updated, opened] = await until(()=>proofs.get('SETUP'),'Telnet environment creation, update and connection');
  assert.equal(created?.environment?.commandMode,'mml');
  assert.equal(created.environment.mml.template,'retcode-end');
  assert.equal(updated?.environment?.id,created.environment.id);
  assert.equal(updated.environment.mml.notificationPattern,'^ALARM ');
  assert.equal(opened?.mml?.template,'custom');
  telnetId=opened.sessionId;
  await until(async()=>(await state()).sessions.find(s=>s.sessionId===telnetId)?.login?.state==='ready','Telnet login');
  pass('Agent created and updated an MML environment through the installed tools and opened an authenticated Telnet terminal');
  await begin('TELNET');
  const failed=(await until(()=>proofs.get('TELNET'),'Telnet failure receipt'))[0];
  assert.equal(failed.mml?.status,'failed');assert.equal(failed.mml?.code,'23');assert.equal(telnet.stats.logins,1);
  assert.deepEqual(telnet.commands,['LST ERROR;']);
  await panel.getByRole('tab',{name:/MML native Telnet/}).click();
  await until(async()=>(await panel.locator('.dsh-remote-ops__mmlStatus').innerText()).includes('执行失败 · 返回码 23'),'visible business failure');
  await until(async()=>(await panel.getByLabel('终端输出',{exact:true}).innerText()).includes('RESULT FOR LST ERROR;'),'visible terminal response for the selected Telnet session');
  pass('Authenticated Telnet returned business failure code 23 to both Agent and GUI');
  await page.screenshot({path:join(out,'mml-workspace.png'),animations:'disabled'});
  if(process.argv.includes('--workflows')){
    const { verifyWorkflows }=await import('./workspace-native.mjs');
    await verifyWorkflows({page,panel,owner,api,action,until,ssh,docs,state,editor,out,pass,terminalEnvironment:created.environment.id,
      background:async url=>{backgroundUrl=url;await begin('BACKGROUND');return until(()=>proofs.get('BACKGROUND'),'background tool receipts');}});
  }
  assert.deepEqual(evidence.pageErrors,[]);evidence.status='passed';
} catch(error) {
  evidence.status='failed';evidence.error=error.stack;process.exitCode=1;console.error(error.message);
  await page?.screenshot({path:join(out,'failure.png')}).catch(()=>{});
} finally {
  evidence.sshCommands=ssh.log.commands;evidence.telnetCommands=telnet.commands;
  await writeFile(join(out,'evidence.json'),JSON.stringify(evidence,null,2)+'\n');
  await browser?.close();
  if(host && host.exitCode===null) {
    if(process.platform==='win32')await exec('taskkill.exe',['/PID',String(host.pid),'/T','/F'],{windowsHide:true}).catch(()=>{});
    else host.kill();
  }
  for(const stream of logStreams)stream.end();
  model.closeAllConnections();await new Promise(r=>model.close(r));await telnet.close();await ssh.close();
  console.log('Evidence '+join(out,'evidence.json'));
}
