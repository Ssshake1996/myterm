import { randomUUID, createHash } from "node:crypto";
import { browserError, browserSteps, browserUrl, displayUrl, expandBrowserSteps, locateBrowser, executeBrowserStep } from "./browser-steps.js";
import { recordingUrl } from './browser-recordings.js';
import { observeBrowser, executeObservedStep, closeBrowserMcp } from './browser-mcp.js';
import {installBrowserFocus} from './browser-focus.js';
import {releaseBrowserPointer} from './browser-view.js';
import {clearTargetHighlight, showTargetHighlight} from './browser-highlight.js';

const finished = job => !job || ["completed", "failed", "unknown", "stopped"].includes(job.status);
// A bounded, passive receipt per live background page. Never retain typed data or result text.
const backgroundActivity=new WeakMap();
function noteActivity(record,pageId,action,result) {
  const page=record.pages.get(pageId);
  if(!page || pageId===record.activePageId)return;
  const prior=backgroundActivity.get(page);
  backgroundActivity.set(page,{action,result,count:(prior?.count??0)+1,at:Date.now()});
}

export class BrowserSessions {
  executeObservedStep(record,job,step,begin){return executeObservedStep(this,record,job,step,begin);}
  observeSnapshot(owner,id,pageId,image){const record=this.session(owner,id);return observeBrowser(this,record,pageId??record.activePageId,image);}
  session(owner, id) {
    const record = this.sessions.get(id ?? this.active?.get(owner));
    if (!owner || !record || record.owner !== owner) throw browserError("BROWSER_SESSION_NOT_FOUND", "No browser session belongs to this DSH conversation");
    return record;
  }
  redact(record, value, except) {
    let text = String(value ?? "");
    for (const secret of record.secrets) if (secret && !except?.has(secret)) text = text.split(secret).join("[redacted]");
    return text;
  }
  async secret(record, page, reference, target) {
    if (reference !== record.site.passwordRef) throw browserError("BROWSER_CREDENTIAL_SCOPE", "Only this site's saved password is accessible");
    if (!record.site.allowedOrigins.includes(new URL(page.url()).origin)) throw browserError("BROWSER_CREDENTIAL_ORIGIN", "The current page is outside this site's credential origins");
    const destination = await locateBrowser(page, target).evaluate(node => ({ origin: node.ownerDocument.location.origin }));
    if (!record.site.allowedOrigins.includes(destination.origin)) throw browserError("BROWSER_CREDENTIAL_ORIGIN", "The target frame is outside this site's credential origins");
    const secret = await this.credentials?.resolve?.(reference);
    if (!secret?.value) throw browserError("BROWSER_CREDENTIAL_MISSING", "Use remote_browser_run to fill the user-supplied password, or update the site's saved password");
    record.secrets.add(secret.value);
    return secret.value;
  }
  attachPage(record, page, fixedId) {
    for (const [id, existing] of record.pages) if (existing === page) return id;
    const id = fixedId??randomUUID(); record.pages.set(id, page);
    if (!record.activePageId || !record.openingBackgroundPage && finished(record.job)) record.activePageId = id;
    const context=record.context;
    void this.recordings.append(record,{kind:'page',action:'open',source:'browser',status:'observed',pageId:id,url:recordingUrl(page.url())});
    this.recordings.observePage(record,page,id);
    const title=()=>{const url=page.url();if(typeof page.title==='function')void page.title().then(value=>{if(record.context===context&&record.pages.get(id)===page&&page.url()===url){record.pageTitles??=new Map();record.pageTitles.set(id,value);}}).catch(()=>{});};
    page.on('domcontentloaded',title);title();
    page.on('framenavigated',frame=>{
      if (context === record.context && frame === page.mainFrame() && record.targetHighlight?.page === page) void clearTargetHighlight(record);
      if (context !== record.context || id !== record.activePageId || frame !== page.mainFrame()) return;
      record.revision = (record.revision ?? 0) + 1;
      record.navigationRevision = (record.navigationRevision ?? 0) + 1;
      record.navigatedAt = Date.now();
      record.observation = undefined; record.viewFocus = undefined;
      record.view?.invalidate();
    });
    page.on("dialog", dialog => { if(context===record.context)record.dialog = dialog; });
    page.on("close", () => {
      if (record.switching || record.context !== context) return;
      if (record.targetHighlight?.page === page) void clearTargetHighlight(record);
      const order = [...record.pages.keys()], index = order.indexOf(id);
      record.pages.delete(id);
      if (record.activePageId === id) record.activePageId = order[index + 1] ?? order[index - 1];
      if (!record.pages.size) { record.closed = true; record.job?.wake?.(); void this.closeRecord(record); }
    });
    return id;
  }
  bindContext(record,context) {
    context.on('page',page=>{if(record.context===context&&!record.switching)this.attachPage(record,page);});
    context.on('close',()=>{if(record.context!==context||record.switching)return;record.closed=true;record.job?.wake?.();void record.view?.stop();void closeBrowserMcp(record);});
  }
  async open(owner, siteId, options={}) {
    await this.ready;
    if (!owner || typeof owner !== "string") throw browserError("BROWSER_OWNER_REQUIRED", "Select a DSH conversation first");
    if (this.disposed) throw browserError("BROWSER_DISPOSED", "The plugin is unloading");
    const key = `${owner}:${siteId}`;
    if (this.openings.has(key)) {
      await this.openings.get(key);
      return this.open(owner, siteId, options);
    }
    const savedSite = options.site ?? this.sites.find(item => item.id === siteId);
    const site = options.browser != null && savedSite ? { ...savedSite, browser: options.browser } : savedSite;
    if (!site) throw browserError("BROWSER_SITE_NOT_FOUND", "Save a web site first");
    if (options.background && options.display === 'window') throw browserError('BROWSER_DISPLAY_INVALID', 'Choose embedded display for background work.');
    const existing = [...this.sessions.values()].find(record => !record.closed && record.owner === owner && record.site.id === siteId);
    if (existing && (options.browser != null || options.site) && existing.site.browser !== site.browser) throw browserError('BROWSER_ENGINE_CHANGED', 'This site is already open with another browser setting. Close that browser explicitly before reopening with the requested engine; its current page was preserved.');
    if (existing) {
      if (options.background) {
        if (existing.display !== 'embedded') throw browserError('BROWSER_BACKGROUND_WINDOW', 'This site is already open in an independent window. Use its open page or ask before changing its display.');
      } else {
        this.active?.set(owner,existing.id);
        if (options.display && existing.display !== options.display) await this.changeDisplay(owner,existing.id,options.display);
        await existing.pages.get(existing.activePageId)?.bringToFront();
      }
      return this.publicSession(existing);
    }
    if(options.display)this.validatePreferences({display:options.display});
    const active = [...this.sessions.values()].filter(record => !record.closed);
    if (active.filter(record => record.owner === owner).length + [...this.openings.keys()].filter(key => key.startsWith(`${owner}:`)).length >= 3 || active.length + this.openings.size >= 8) throw browserError("BROWSER_SESSION_LIMIT", "Maximum 3 browsers per conversation, 8 per plugin");
    const opening = (async () => {
      const display=options.background ? 'embedded' : options.display??'window';
      const context = await this.launch(site, owner,display);
      if (this.disposed) { await context.close(); throw browserError("BROWSER_DISPOSED", "The plugin is unloading"); }
      const record = { id: randomUUID(), owner, site, context, display, viewport:{mode:'panel',...this.initialViewport(site.url)}, revision:0, pages: new Map(), secrets: new Set(), closed: false, createdAt: new Date().toISOString(), history: [] };
      const selected = this.sessions.get(this.active?.get(owner));
      this.sessions.set(record.id, record);
      if (!options.background || !selected || selected.closed) this.active?.set(owner,record.id);
      this.bindContext(record,context);
      for (const page of context.pages()) this.attachPage(record, page);
      const page = record.pages.values().next().value ?? await context.newPage();
      this.attachPage(record, page);
      await installBrowserFocus(record);
      try { await this.prepareNavigationViewport(record, page, site.url); await page.goto(site.url, { waitUntil: "domcontentloaded", timeout: 30000 }); }
      catch { record.notice = "The browser opened, but navigation did not finish. Inspect the visible page before continuing"; }
      for (const [id, old] of this.sessions) if (old.closed && this.sessions.size > 24) this.sessions.delete(id);
      return this.publicSession(record);
    })();
    this.openings.set(key, opening);
    try { return await opening; } finally { this.openings.delete(key); }
  }
  async openBackgroundUrl(owner, id, url) {
    const record = this.session(owner, id);
    const pending = (record.inputQueue ?? Promise.resolve()).then(async () => {
      if (record.closed || record.switching || record.display !== 'embedded') throw browserError('BROWSER_CLOSED', 'The embedded browser is no longer available');
      const match = [...record.pages].find(([, page]) => page.url() === url);
      if (match) return { ...this.publicSession(record), pageId: match[0] };
      if (record.pages.size >= 12) throw browserError('BROWSER_PAGE_LIMIT', 'At most twelve pages per browser');
      record.openingBackgroundPage = true;
      let page, pageId;
      try {
        page = await record.context.newPage();
        pageId = this.attachPage(record, page);
      } finally { record.openingBackgroundPage = false; }
      const handle = await this.recordings.begin(record, 'agent', 'goto', { url: recordingUrl(url) }, pageId);
      try {
        await this.prepareNavigationViewport(record, page, url);
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
        await this.recordings.end(record, handle, 'completed');
        noteActivity(record,pageId,'goto','completed');
      } catch (error) {
        noteActivity(record,pageId,'goto','unknown');
        await this.recordings.end(record, handle, 'unknown', { code: error.code ?? 'BROWSER_NAVIGATION_FAILED' });
        throw error;
      }
      return { ...this.publicSession(record), pageId };
    });
    record.inputQueue = pending.catch(() => {});
    return pending;
  }
  publicSession(record) {
    return { id: record.id, siteId: record.site.id, name: record.site.name, display:record.display??'window', viewport:record.viewport??{mode:'desktop',width:1024,height:768}, temporary:!!record.site.temporary, revision:record.revision??0, closed: record.closed, holder: "shared", activePageId: record.activePageId ?? null,
      pages: [...record.pages].map(([id, page]) => ({ id, url: displayUrl(page.url()), title:this.redact(record,record.pageTitles?.get(id)??'').slice(0,120), active: id === record.activePageId, ...(id!==record.activePageId && backgroundActivity.has(page)?{activity:backgroundActivity.get(page)}:{}) })),
      job: record.job ? this.publicJob(record, record.job) : null, history: record.history.slice(-15), notice: record.notice ?? "",
      dialog: record.dialog ? { type: record.dialog.type(), message: this.redact(record, record.dialog.message()).slice(0, 1000) } : null,
      screenshotAt: record.screenshot?.at ?? null, recording:this.recordings.summary(record) };
  }
  publicJob(record, job) {
    return { id: job.id, pageId: job.pageId, status: job.status, index: job.index, count: job.steps.length, results: job.results, error: job.error ?? null, startedAt: job.startedAt, finishedAt: job.finishedAt ?? null, inFlight: job.inFlight };
  }
  snapshot(owner) { return { sites: this.sites, flows: this.flows, preferences:this.preferences, activeBrowserId:this.active?.get(owner)??null, sessions: [...this.sessions.values()].filter(record => record.owner === owner).map(record => this.publicSession(record)) }; }
  async navigate(owner,id,action,value,source='human') {
    const r=this.session(owner,id);
    await clearTargetHighlight(r);
    await r.inputQueue; await releaseBrowserPointer(r);
    if(r.closed||r.switching)throw browserError('BROWSER_CLOSED','This browser was closed or is changing display');
    const page=r.pages.get(r.activePageId);
    const handle=await this.recordings.begin(r,source,action,{...(value?{url:recordingUrl(value)}:{})});
    try {
    if(action==='goto'){const url=browserUrl(value);await this.prepareNavigationViewport(r,page,url);await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000});}
    else if(action==='back')await page.goBack({waitUntil:'domcontentloaded',timeout:30000});
    else if(action==='forward')await page.goForward({waitUntil:'domcontentloaded',timeout:30000});
    else if(action==='reload'){await this.prepareNavigationViewport(r,page,page.url());await page.reload({waitUntil:'domcontentloaded',timeout:30000});}
    else if(action==='new-page') {if(r.pages.size>=12)throw browserError('BROWSER_PAGE_LIMIT','At most twelve pages per browser');const opened=await r.context.newPage();r.activePageId=this.attachPage(r,opened);if(r.display==='embedded'&&r.viewport)await opened.setViewportSize?.({width:r.viewport.width,height:r.viewport.height});}
    else throw browserError('BROWSER_ACTION_INVALID','Unknown navigation action');
    await this.recordings.end(r,handle,'completed');
    this.active?.set(owner,r.id);return this.publicSession(r);
    }catch(error){await this.recordings.end(r,handle,'unknown',{code:error.code??'BROWSER_NAVIGATION_FAILED'});throw error;}
  }
  async changeDisplay(owner,id,display) {
    if(!['embedded','window'].includes(display))throw browserError('BROWSER_DISPLAY_INVALID','Choose embedded or window');
    const r=this.session(owner,id);
    if(!finished(r.job)||r.switching||r.dialog)throw browserError('BROWSER_BUSY','Finish the current task and any webpage dialog before changing display');
    if(r.closed)throw browserError('BROWSER_CLOSED','This browser was closed');
    if(r.display===display)return this.publicSession(r);
    r.switching=true;
    let launchOptions;
    try { launchOptions=await this.launchOptions(r.site,display); }
    catch(error) { r.switching=false;throw error; }
    const urls=[...r.pages].map(([id,page])=>[id,page.url()]),selected=r.activePageId;
    try {
      await clearTargetHighlight(r);await r.inputQueue;await this.saveStorage(r);await r.view?.stop();await closeBrowserMcp(r);await r.context.close();
      const context=await this.launch(r.site,owner,display,launchOptions);r.context=context;r.pages=new Map();r.closed=false;
      r.display = display;
      r.viewportHint = undefined;
      r.observation = undefined; r.pendingViewport = undefined; r.viewFocus = undefined;
      if (display === 'embedded') r.viewport = { mode: 'panel', ...this.initialViewport(r.site.url) };
      await installBrowserFocus(r);
      if(r.recording?.metadata.status==='recording')await this.recordings.install(r);
      const initial=context.pages();
      for(let n=1;n<initial.length;n++)await initial[n].close();
      for(let n=0;n<urls.length;n++) {
        const page=n===0&&initial[0]?initial[0]:await context.newPage();this.attachPage(r,page,urls[n][0]);
        if(/^https?:/.test(urls[n][1])){await this.prepareNavigationViewport(r,page,urls[n][1]);await page.goto(urls[n][1],{waitUntil:'domcontentloaded',timeout:30000});}
      }
      r.activePageId=selected;this.bindContext(r,context);
      r.notice='显示模式已切换，网页已重新载入；登录状态保留，未提交表单不会恢复。';
      await this.savePreferences({display});return this.publicSession(r);
    }catch(error){r.closed=true;await r.context.close().catch(()=>{});throw error;}
    finally{r.switching=false;}
  }
  async run(owner, id, source, { requestId = randomUUID(), mode = "run", variables = {}, pageId, actor = 'agent', background = false } = {}) {
    await this.ready;
    variables ??= {};
    pageId ??= undefined;
    const record = this.session(owner, id);
    id=record.id;
    if (record.closed||record.switching) throw browserError("BROWSER_CLOSED", "Open a new browser; nothing was replayed");
    const flow = typeof source === "string" ? this.flows.find(item => item.id === source) : undefined;
    if (typeof source === "string" && !flow) throw browserError("BROWSER_FLOW_NOT_FOUND", "The saved flow does not exist. Read remote_browser_list for valid flow IDs, or omit flowId and provide inline steps. Nothing was dispatched");
    if (flow && flow.siteId !== record.site.id) throw browserError("BROWSER_FLOW_SITE_MISMATCH", "The saved flow belongs to another site. Open its siteId with remote_browser_open and use the returned browserId, or omit flowId for inline steps in the current browser. Nothing was dispatched");
    const templateSteps = browserSteps(flow?.steps ?? source);
    const steps = expandBrowserSteps(templateSteps, variables);
    if(steps.length!==1&&steps.some(step=>['ref','point'].includes(step.target?.kind)))throw browserError('BROWSER_STEP_INVALID','Use one observed action per run, then observe again before the next action. Nothing was dispatched');
    if (typeof requestId !== "string" || !requestId || requestId.length > 160) throw browserError("BROWSER_REQUEST_INVALID", "Use a request ID up to 160 characters");
    const hash = createHash("sha256").update(JSON.stringify({ steps, mode, pageId, ...(background ? { background } : {}) })).digest("hex"), key = `${owner}:${id}:${requestId}`;
    for (const [receiptKey, receipt] of this.receipts) if (finished(receipt.job) && (Date.now() - receipt.at > 600000 || this.receipts.size > 100)) this.receipts.delete(receiptKey);
    const previous = this.receipts.get(key);
    if (previous) { if (previous.hash !== hash) throw browserError("BROWSER_REQUEST_CONFLICT", "This request ID already has a different operation"); return previous.job; }
    if (background && record.display !== 'embedded') throw browserError('BROWSER_BACKGROUND_WINDOW', 'Use a plugin-managed embedded browser for background work.');
    if (!finished(record.job) || record.observing) throw browserError("BROWSER_BUSY", "Wait for the current browser operation before starting another");
    if (!["run", "step"].includes(mode) || !record.pages.has(pageId ?? record.activePageId)) throw browserError("BROWSER_PAGE_INVALID", "Choose an existing page and run/step mode");
    const password = variables.password;
    if (typeof password === "string" && password && steps.some(step => step.action === "fill" && step.value === password)) {
      (record.passwords ??= new Set()).add(password);
      record.secrets.add(password);
    }
    const job = { id: randomUUID(), steps, actor, background, pageId: pageId ?? record.activePageId, index: 0, status: mode === "step" ? "paused" : "running", paused: mode === "step", results: [], startedAt: new Date().toISOString(), inFlight: false };
    job.passwordFills = templateSteps.map(step => step.action === "fill" && step.value === "{{password}}");
    record.job = job;
    this.receipts.set(key, { at: Date.now(), hash, job });
    job.done = this.execute(record, job); void job.done.catch(() => {});
    return job;
  }
  async execute(record, job) {
    let duration = 0;
    try {
      while (job.index < job.steps.length && !job.stop && !record.closed) {
        if (job.paused) {
          job.status = "paused";
          await new Promise(resolve => { job.wake = resolve; }); job.wake = undefined; continue;
        }
        job.status = "running"; job.inFlight = true;
        await record.inputQueue;
        await releaseBrowserPointer(record);
        const started = Date.now();
        let handle;
        try {
          const step = job.steps[job.index];
          const begin = async (inputKind, input) => {
            if (record.recording?.metadata.status !== "recording") return;
            const saved = { ...step };
            if (saved.url) saved.url = recordingUrl(saved.url);
            if (inputKind === 'password') delete saved.secretRef;
            if (inputKind === 'sensitive') {
              delete saved.value;
              saved.input = { redacted: true, reason: "sensitive-field" };
            }
            handle = await this.recordings.begin(record, job.actor, step.action, { jobId: job.id, stepIndex: job.index + 1, step: saved }, job.pageId, inputKind === 'password' ? input : undefined);
          };
          const result = await executeBrowserStep(this, record, job, step, begin);
          await this.recordings.end(record,handle,'completed',{completion:result.completion,pageId:result.pageId});
          if(job.actor==='agent')noteActivity(record,job.pageId,step.action,result.completion??'completed');
          job.results.push({ index: job.index + 1, ...result, durationMs: Date.now() - started }); job.index++;
          if (job.single) { job.single = false; job.paused = true; }
        } catch(error){
          if(job.actor==='agent')noteActivity(record,job.pageId,job.steps[job.index].action,job.effectStarted?'unknown':job.stop?'cancelled':'failed');
          await this.recordings.end(record,handle,job.effectStarted?'unknown':job.stop?'cancelled':'failed',{code:error.code??'BROWSER_OPERATION_FAILED'});throw error;}
        finally { job.inFlight = false; duration += Date.now() - started; }
        if (duration > 300000) throw browserError("BROWSER_FLOW_TIMEOUT", "The flow reached its five-minute active execution limit");
      }
      job.status = job.stop || record.closed ? "stopped" : "completed";
    } catch (error) {
      job.status = job.effectStarted ? "unknown" : job.stop ? "stopped" : "failed";
      if(job.status!=="stopped")job.error = { code: error.code ?? "BROWSER_OPERATION_FAILED", message: this.redact(record, error.message).slice(0, 1800), ...(job.effectStarted ? { note: "An effect may already have happened. Inspect the page; this step will not be retried automatically" } : {}) };
    } finally {
      await clearTargetHighlight(record);
      job.finishedAt = new Date().toISOString();
      record.history.push(this.publicJob(record, job)); record.history = record.history.slice(-15);
      if (!record.closed) await this.saveStorage(record).catch(() => { record.notice = "Unable to save the login session; you may need to log in again after closing the browser"; });
      if (!record.closed) await this.capture(record).catch(() => {});
    }
    return this.publicJob(record, job);
  }
  async login(owner, id, options = {}) {
    const record = this.session(owner, id), login = record.site.login;
    if (options.background && record.display !== 'embedded') throw browserError('BROWSER_BACKGROUND_WINDOW', 'Use a plugin-managed embedded browser for background work.');
    if (!login || !record.site.passwordRef) throw browserError("BROWSER_LOGIN_CONFIG_REQUIRED", "Use remote_browser_run with the user-supplied password, or configure a saved login for this site");
    const pageId = options.pageId ?? record.activePageId, page = record.pages.get(pageId);
    if (record.closed || !page) throw browserError("BROWSER_PAGE_INVALID", "The requested page is no longer open");
    const success = locateBrowser(page, login.success);
    if (await success.count() === 1 && await success.isVisible()) return { authenticated: true };
    return this.run(owner, id, [{ action: "fill", target: login.username, value: record.site.username }, { action: "fill", target: login.password, secretRef: record.site.passwordRef }, { action: "click", target: login.submit, expect: { target: login.success } }], { ...options, pageId });
  }
  async control(owner, id, action, value, source='human') {
    const record = this.session(owner, id), job = record.job;
    // Dialog handling and closing can unblock the input currently waiting in Chromium.
    if (!['dialog-accept','dialog-dismiss','close','close-page'].includes(action)) {
      await record.inputQueue; await releaseBrowserPointer(record);
    }
    const handle=await this.recordings.begin(record,source,action,{...(value?{selectedPageId:value}:{})});
    try {
    if (action === "close") { await this.recordings.end(record,handle,'dispatched');await this.closeRecord(record); return this.publicSession(record); }
    if (record.closed) throw browserError("BROWSER_CLOSED", "This browser was closed");
    if (action === "focus") await record.pages.get(record.activePageId)?.bringToFront();
    else if (action === "close-page") {
      const page=record.pages.get(value??record.activePageId);
      if(!page)throw browserError("BROWSER_PAGE_INVALID","The page is no longer open");
      const dialogPage=record.dialog?.page?.();
      await page.close();
      if(dialogPage===page)record.dialog=undefined;
      if(record.pointerDrag?.page===page)await releaseBrowserPointer(record);
      if(!record.pages.size)await this.closeRecord(record);
    }
    else if (action === "select-page") {
      if (!record.pages.has(value)) throw browserError("BROWSER_PAGE_INVALID", "The page is no longer open");
      record.activePageId = value;
      backgroundActivity.delete(record.pages.get(value));
    } else if (["dialog-accept", "dialog-dismiss"].includes(action)) {
      if (!record.dialog) throw browserError("BROWSER_DIALOG_MISSING", "No browser dialog is pending");
      await record.dialog[action === "dialog-accept" ? "accept" : "dismiss"](); record.dialog = undefined;
    } else if (["pause", "resume", "step", "stop"].includes(action)) {
      if (finished(job)) throw browserError("BROWSER_JOB_FINISHED", "Start a flow first");
      if (action === "pause") { job.paused = true; job.status = job.inFlight ? "pausing" : "paused"; }
      if (action === "resume" || action === "step") { job.paused = false; job.single = action === "step"; job.status = "running"; }
      if (action === "stop") { job.stop = true; job.status = job.inFlight ? "stopping" : "stopped"; }
      job.wake?.();
    } else if (action !== "focus") throw browserError("BROWSER_CONTROL_INVALID", "Unknown browser control");
    await this.recordings.end(record,handle,'completed');
    return this.publicSession(record);
    }catch(error){await this.recordings.end(record,handle,'unknown',{code:error.code??'BROWSER_CONTROL_FAILED'});throw error;}
  }
  async observe(owner, id, pageId) {
    const record = this.session(owner, id);
    pageId ??= record.activePageId;
    if (record.closed) throw browserError("BROWSER_CLOSED", "The page was closed");
    const page = record.pages.get(pageId);
    if (!page) throw browserError("BROWSER_PAGE_INVALID", "The requested page is no longer open");
    const content = await page.evaluate(() => ({
      text: (document.body?.innerText ?? "").slice(0, 16000),
      elements: [...document.querySelectorAll('button,a,input,textarea,select,[role="button"],[contenteditable="true"]')].slice(0, 100).map(node => ({ tag: node.tagName.toLowerCase(), id: node.id, type: node.getAttribute("type"), role: node.getAttribute("role"), name: node.getAttribute("aria-label") || node.labels?.[0]?.innerText || node.getAttribute("placeholder") || (node.matches("button,a") ? node.innerText.slice(0, 100) : "") })),
    }));
    const clean = value => typeof value === "string" ? this.redact(record, value) : Array.isArray(value) ? value.map(clean) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, clean(item)])) : value;
    return { pageId, url: displayUrl(page.url()), title: this.redact(record, await page.title()), ...clean(content) };
  }
  async testTarget(owner, id, target, pageId, signal) {
    const record = this.session(owner, id);
    pageId ??= record.activePageId;
    const page = record.pages.get(pageId);
    if (record.closed || !page) throw browserError("BROWSER_PAGE_INVALID", "The requested page is no longer open");
    if (record.job?.inFlight) throw browserError("BROWSER_BUSY", "Wait for the current action");
    const locator = locateBrowser(page, target), count = await locator.count();
    if (count === 1) await showTargetHighlight(record, page, locator, signal);
    else await clearTargetHighlight(record);
    return { count, unique: count === 1, pageId };
  }
  async clearOwnerHighlights(owner) {
    await Promise.all([...this.sessions.values()].filter(record => record.owner === owner).map(record => clearTargetHighlight(record)));
  }
  async capture(record) {
    const page = record.pages.get(record.activePageId);
    if (!page || record.closed) throw browserError("BROWSER_CLOSED", "No active page");
    const buffer = await page.screenshot({ type: "png", timeout: 5000 });
    record.screenshot = { at: new Date().toISOString(), pageId: record.activePageId, buffer }; return record.screenshot;
  }
  async closeRecord(record) {
    await clearTargetHighlight(record);
    // Closing a context dismisses even a chain of modal dialogs and releases pending inputs.
    if(record.dialog){record.dialog=undefined;await record.context.close().catch(()=>{});}
    await record.inputQueue; await releaseBrowserPointer(record);
    if (record.job && !finished(record.job)) { record.job.stop = true; record.job.wake?.(); }
    if(record.recording?.metadata.status==='recording')await this.recordings.stop(record.owner,record.recording.metadata.id,'browser-closed');
    if (!record.closed) await this.saveStorage(record).catch(() => { record.notice = "Unable to save the login session"; });
    record.closed = true;
    await record.view?.stop();
    await closeBrowserMcp(record);
    await record.context.close().catch(() => {}); await record.job?.done;
  }
}
