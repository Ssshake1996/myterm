import { listSerialPorts } from "./serial-connection.js";
import { registerRuntimeFetch } from "./hot-reload.js";
import { describeFailure } from "./diagnostics.js";
import { isLocalSessionId } from "./constants.js";
import { publicEnvironment } from "./environment-password.js";
import { normalizeGroupName, sessionError, summarizeError } from "./common.js";

const registerRoute = (ctx, state, label, definition) => ctx.effect(() => registerRuntimeFetch(ctx, state, definition), label);

const OWNERLESS_ACTIONS = new Set(["local.catalog", "local.settings", "local.open", "local.reopen", "serial.ports", "group.create", "group.rename", "group.delete", "environment.save", "environment.delete", "environment.test", "quick-group.create", "quick-group.rename", "quick-group.delete", "quick.save", "quick.delete"]);

const connectionSummary = (opened, extra = {}) => ({ sessionId: opened.sessionId, environment: opened.environment.name, transport: opened.environment.transport ?? "ssh", ...(opened.session.login ? { login: { ...opened.session.login } } : {}), status: opened.session.status(), viewport: opened.session.output.slice(-64 * 1024), ...extra });

async function saveEnvironmentAction(state, body) {
  const environment = state.normalizeEnvironment({ ...body.environment, group: normalizeGroupName(body.environment?.group) });
  const password = body.password === "" ? undefined : body.password;
  const saved = await state.saveEnvironmentWithPassword(environment, password, { passphrase: body.passphrase, clearPassphrase: body.clearPassphrase });
  return { saved: true, environment: { ...publicEnvironment(saved), passwordRef: saved.passwordRef } };
}

const ACTIONS = {
  "local.catalog": ({ state, body }) => state.localShellCatalog(body.refresh === true),
  "local.settings": ({ state, body }) => state.saveLocalSettings(body.settings),
  "local.open": ({ state, body }) => state.openLocalTerminal(body.options ?? {}),
  "local.reopen": ({ state, body }) => state.reopenLocalTerminal(body.session),
  "group.create": ({ state, body }) => state.createGroup(body.name),
  "group.rename": ({ state, body }) => state.renameGroup(body.group, body.name),
  "group.delete": ({ state, body }) => state.deleteGroup(body.group),
  "environment.save": ({ state, body }) => saveEnvironmentAction(state, body),
  "serial.ports": () => listSerialPorts(),
  "environment.test": ({ state, body }) => state.testEnvironment(body.environment),
  "environment.delete": ({ state, body, agent }) => state.deleteEnvironment(agent, body.environment),
  "quick-group.create": ({ state, body }) => state.createQuickGroup(body.name),
  "quick-group.rename": ({ state, body }) => state.renameQuickGroup(body.group, body.name),
  "quick-group.delete": ({ state, body }) => state.deleteQuickGroup(body.group),
  "quick.save": ({ state, body }) => state.saveQuickCommand({ ...body.command, group: normalizeGroupName(body.command?.group) }),
  "quick.delete": ({ state, body }) => state.deleteQuickCommand(body.commandId),
  "open": async ({ state, body, agent }) => connectionSummary(await state.open(agent, body.environment)),
  "open-command": async ({ state, body, agent }) => connectionSummary(await state.openDirect(agent, body.environment), { direct: true }),
  "send": ({ state, body, agent }) => state.send(agent, body.session, { ...body, actor: "manual" }),
  "input": ({ state, body, agent }) => state.input(agent, body.session, body.text, "manual", body.streamId),
  "signal": ({ state, body, agent }) => state.signal(agent, body.session, body.signal),
  "close": ({ state, body, agent }) => state.close(agent, body.session),
  "close-many": ({ state, body, agent }) => state.closeMany(agent, body.sessions),
  "resize": ({ state, body, agent }) => state.resize(agent, body.session, body.rows, body.cols),
  "sftp": ({ state, body, agent }) => body.operation === "local-list" ? state.listLocalFiles(body.path) : state.sftp(agent, body.environment, body.operation, body),
};

export function registerRoutes(ctx, state) {
  // UI-only reveal: Connection authenticates this route. Accept an exact saved
  // environment ID, never an arbitrary credential reference, and do not log values.
  registerRoute(ctx, state, "dsh-remote-ops environment password", {
    path: "/api/dsh-remote-ops/environment-password", methods: ["POST"], requestBody: "buffered",
    fetch: async request => {
      const headers = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };
      const failure = (status, code, error) => Response.json({ code, error }, { status, headers });
      let body;
      try { body = await request.json(); } catch { return failure(400, "REMOTE_ENV_INVALID", "请选择一个已保存的环境。"); }
      if (!body || Array.isArray(body) || typeof body.environment !== "string" || !body.environment || Object.keys(body).some(key => key !== "environment")) return failure(400, "REMOTE_ENV_INVALID", "请选择一个已保存的环境。");
      try {
        await state.ready;
        const environment = state.allEnvironments().find(item => item.id === body.environment);
        if (!environment) return failure(404, "REMOTE_ENV_NOT_FOUND", "环境已不存在，请刷新环境列表。");
        if (!environment.passwordRef) return failure(404, "REMOTE_PASSWORD_NOT_CONFIGURED", "此环境未配置密码，可输入新密码后保存。");
        const password = await state.resolvePassword(environment);
        if (typeof password !== "string" || !password) return failure(404, "REMOTE_PASSWORD_NOT_FOUND", "未找到此环境的密码，可重新输入后保存。");
        return Response.json({ password }, { headers });
      } catch {
        // Provider exceptions can contain secret material; keep them out of UI/diagnostics.
        return failure(503, "REMOTE_PASSWORD_UNAVAILABLE", "暂时无法读取密码，请重试；也可重新输入密码后保存。");
      }
    },
  });
  registerRoute(ctx, state, "dsh-remote-ops state route", {
    path: "/api/dsh-remote-ops/state",
    methods: ["GET"],
    requestBody: "buffered",
    fetch: async (request) => {
      const sessionId = new URL(request.url).searchParams.get("sessionId");
      const agent = sessionId ? ctx.agents.get(sessionId) : undefined;
      await state.ready;
      return Response.json(agent ? { ...state.snapshot(agent), agentCommands: state.agentCommandView(agent), bound: true } : state.catalog(), { headers: { "Cache-Control": "no-store" } });
    },
  });
  registerRoute(ctx, state, "dsh-remote-ops terminal route", {
    path: "/api/dsh-remote-ops/terminal",
    methods: ["GET"],
    requestBody: "buffered",
    fetch: async (request) => {
      const url = new URL(request.url);
      const target = url.searchParams.get("session");
      const sessionId = url.searchParams.get("sessionId");
      const rawOffset = url.searchParams.get("offset");
      const waitMs = Math.max(0, Math.min(25_000, Number(url.searchParams.get("waitMs") ?? 0) || 0));
      if (!target) return Response.json({ error: "REMOTE_SESSION_REQUIRED" }, { status: 400 });
      const offset = rawOffset === null ? undefined : Number(rawOffset);
      if (offset !== undefined && (!Number.isSafeInteger(offset) || offset < 0)) return Response.json({ error: "REMOTE_OFFSET_INVALID" }, { status: 400 });
      const agent = sessionId ? ctx.agents.get(sessionId) : undefined;
      if (!isLocalSessionId(target) && !agent) return Response.json({ error: "REMOTE_SESSION_NOT_ACTIVE" }, { status: 404 });
      try {
        await state.ready;
        const frame = await state.terminalOutput(agent, target, offset, waitMs, request.signal, url.searchParams.get("streamId"));
        const latest = agent && state.agentCommandRuns?.size && state.agentCommandView(agent).at(-1);
        if (latest) frame.agentCommandStamp = latest.startedAt + ":" + latest.status;
        return Response.json(frame, { headers: { "Cache-Control": "no-store" } });
      } catch (error) { return Response.json({ error: summarizeError(error), code: error?.code }, { status: 400, headers: { "Cache-Control": "no-store" } }); }
    },
  });
  registerRoute(ctx, state, "dsh-remote-ops update route", {
    path: "/api/dsh-remote-ops/update",
    methods: ["GET", "POST"],
    requestBody: "buffered",
    fetch: async (request) => {
      try {
        await state.ready;
        let value;
        if (request.method === "GET") value = await state.updateStatus();
        else {
          const text = await request.text();
          const body = text ? JSON.parse(text) : { action: "install" };
          if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "UPDATE_ACTION_INVALID", code: "UPDATE_ACTION_INVALID" }, { status: 400, headers: { "Cache-Control": "no-store" } });
          if (body.action === "settings") value = await state.saveUpdateSettings(body.settings);
          else if (body.action === "check") { await state.checkForUpdate(true); value = await state.updateStatus(); }
          else if (["install", "resume", "restart-download"].includes(body.action)) {
            // Installation can replace this route. Acknowledge once, then let
            // GET reconcile the result across runtime and client replacement.
            void state.upgrade({ resume: body.action !== 'install', restartDownload: body.action === 'restart-download' }).catch(() => {});
            return Response.json({ ...await state.updateStatus(), accepted: true }, { status: 202, headers: { "Cache-Control": "no-store" } });
          }
          else return Response.json({ error: "UPDATE_ACTION_INVALID", code: "UPDATE_ACTION_INVALID" }, { status: 400, headers: { "Cache-Control": "no-store" } });
        }
        return Response.json(value, { headers: { "Cache-Control": "no-store" } });
      } catch (error) { return Response.json({ error: summarizeError(error), code: error?.code, requestFailure: error?.requestFailure }, { status: 400, headers: { "Cache-Control": "no-store" } }); }
    },
  });
  registerRoute(ctx, state, "dsh-remote-ops action route", {
    path: "/api/dsh-remote-ops/action",
    methods: ["POST"],
    requestBody: "buffered",
    fetch: async (request) => {
      const body = await request.json();
      await state.ready;
      const localTerminalAction = isLocalSessionId(body.session) && ["send", "input", "signal", "close"].includes(body.action);
      const localSftpAction = body.action === "sftp" && body.operation === "local-list";
      const ownerOptional = OWNERLESS_ACTIONS.has(body.action) || localTerminalAction || localSftpAction;
      let agent = body.sessionId ? ctx.agents.get(body.sessionId) : undefined;
      if (!agent && !ownerOptional) {
        try { agent = await state.resolveOwner(body.sessionId); } catch (error) { return Response.json({ error: summarizeError(error), ...describeFailure(error, "session-activation") }, { status: 400 }); }
      }
      if (!agent && !ownerOptional) return Response.json({ error: "REMOTE_SESSION_NOT_ACTIVE" }, { status: 404 });
      try {
        if (!Object.hasOwn(ACTIONS, body.action)) throw new Error(`Unknown action: ${body.action}`);
        const value = await ACTIONS[body.action]({ state, body, agent });
        return Response.json(value ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
      } catch (error) {
        return Response.json({ error: summarizeError(error), ...describeFailure(error, body.action) }, { status: 400 });
      }
    },
  });
}
