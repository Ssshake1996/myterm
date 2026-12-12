import { PLUGIN_NAME, PLUGIN_VERSION } from "../version.js";
import { LOCAL_SESSION_ID, MAX_SESSIONS_PER_ENVIRONMENT } from "../constants.js";
import { ownerId } from "../common.js";
import { publicEnvironment } from "../environment-password.js";

// What the UI and the model see: snapshots, the catalog, diagnostics events and tool receipts.
export const withSnapshots = (Base) => class SnapshotsLayer extends Base {
  localSnapshot(id = LOCAL_SESSION_ID, session = this.localSession) {
    if (!session) return undefined;
    return { sessionId: id, name: session.environment.name, kind: "local", shell: session.localOptions?.shell ?? (process.platform === "win32" ? "cmd" : "sh"), distribution: session.localOptions?.distribution || undefined,
      status: session.status(), workingDirectory: session.workingDirectory ?? this.base, ownerId: "shared", lastActivity: session.lastActivity,
      outputCursor: this.outputCursor(session), control: this.controlSnapshot(session), operation: this.terminalOperation(session, id) };
  }

  localSnapshots() { return this.localTerminalEntries().map(([id, session]) => this.localSnapshot(id, session)); }

  catalog() {
    return {
      groups: this.groupList(),
      environments: this.allEnvironments().map((value) => ({ ...publicEnvironment(value), active: false, running: false, status: "idle", connectionCount: 0, maxConnections: value.transport === "serial" ? 1 : MAX_SESSIONS_PER_ENVIRONMENT })),
      quickGroups: this.quickGroupList(),
      quickCommands: this.quickCommands,
      sessions: this.localSnapshots(),
      events: [],
      bound: false,
      localError: this.localError || undefined,
      pluginName: PLUGIN_NAME,
      pluginVersion: PLUGIN_VERSION,
      runtimeId: this.runtimeId,
      update: this.updateProgress(),
    };
  }

  connectionSnapshot(record) {
    return { sessionId: record.sessionId, environmentId: record.environment.id, name: record.environment.name,
      ...(record.environment.commandMode === 'mml' ? { commandMode: 'mml', mml: record.session.mml?.snapshot() ?? { ready: false, reconnectRequired: true } } : {}),
      endpoint: record.environment.transport === "serial" ? {path:record.environment.serial.path, baudRate:record.environment.serial.baudRate ?? 9600} : { host: record.environment.host, port: record.environment.port ?? (record.environment.transport === "telnet" ? 23 : 22), username: record.environment.username },
      kind: record.environment.transport ?? "ssh", status: record.session.status(), ...(record.session.login ? { login: { ...record.session.login } } : {}),
      platform: record.environment.platform ?? "auto", shell: record.environment.shell ?? "server-default", encoding: record.session.environment?.encoding ?? "utf-8", identity: record.session.identity ?? null, detected: record.session.detected ?? null,
      ownerId: record.ownerId, lastActivity: record.session.lastActivity ?? null, outputCursor: this.outputCursor(record.session), control: this.controlSnapshot(record.session), operation: this.terminalOperation(record.session, record.sessionId, record.ownerId), direct: Boolean(record.direct) };
  }

  outputCursor(session) {
    const buffer = session.outputBuffer;
    return buffer ? { streamId: buffer.streamId, offset: buffer.endOffset } : null;
  }

  workspaceActivity(id) {
    // Reuse the existing state poll. Never fetch terminal text, browser frames or credentials for badges.
    return {
      transfers: (this.transfers?.list(id) ?? []).map(({ id, status, source }) => ({ id, status, source: source.kind })),
      activeBrowserId: this.browser?.active?.get(id) ?? null,
      desktops: this.desktop?.snapshot(id).sessions.map(({ desktopId, status }) => ({ desktopId, status })) ?? [],
      browsers: [...(this.browser?.sessions?.values() ?? [])].filter(record => record.owner === id && !record.closed && record.job).map(record => {
        const job = record.job;
        return { browserId: record.id, id: job.id, status: job.status, index: job.index, count: job.steps.length };
      }),
    };
  }

  toolReceipt(owner, session) {
    if (!owner) return null;
    const receipt = session.toolReceipts?.get(ownerId(owner));
    if (!receipt || receipt.streamId !== session.outputBuffer.streamId) return null;
    return { ...receipt, newOutput: receipt.nextOffset === null ? null : receipt.nextOffset < session.outputBuffer.endOffset };
  }

  recordToolReceipt(owner, session, result, source) {
    if (!owner) return;
    session.toolReceipts ??= new Map();
    session.toolReceipts.set(ownerId(owner), { at: new Date().toISOString(), source, streamId: result.streamId ?? session.outputBuffer.streamId,
      startOffset: result.startOffset ?? null, nextOffset: result.nextOffset ?? null,
      lineBegin: result.lineBegin ?? null, lineEnd: result.lineEnd ?? null, truncated: Boolean(result.truncated) });
    if (session.toolReceipts.size > 100) session.toolReceipts.delete(session.toolReceipts.keys().next().value);
    session.outputBuffer.notify();
  }

  event(owner, kind, data = {}) {
    const id = ownerId(owner);
    const list = this.events.get(id) ?? [];
    list.push({ at: new Date().toISOString(), kind, ...data });
    while (list.length > 100) list.shift();
    this.events.set(id, list);
  }

  snapshot(owner) {
    const id = ownerId(owner);
    this.reconcileHostSessions(owner);
    const executing = new Set([...this.commands.values()].filter(job => job.owner === id && job.status === "running").map(job => job.target));
    const remoteSessions = [...this.sessions.values()].filter((x) => x.ownerId === id && (x.session.status().kind !== "exited" || executing.has(x.sessionId))).map(x => this.connectionSnapshot(x));
    const sessions = [...this.localSnapshots(), ...remoteSessions];
    const mapped = new Set([...(this.api?.environments?.values() ?? [])].filter(env=>env.portPathTemplate).map(env=>env.sshEnvironmentId));
    const environments = this.allEnvironments().map((x) => {
      const connectionCount = remoteSessions.filter((session) => session.environmentId === x.id && session.status.kind !== "exited").length;
      return { ...publicEnvironment(x), ...(mapped.has(x.id)?{portMapping:true}:{}), active: connectionCount > 0, running: connectionCount > 0, status: connectionCount > 0 ? "running" : "idle", connectionCount, maxConnections: x.transport === "serial" ? 1 : MAX_SESSIONS_PER_ENVIRONMENT };
    });
    return { groups: this.groupList(), environments, quickGroups: this.quickGroupList(), quickCommands: this.quickCommands, sessions, activity: this.workspaceActivity(id), events: this.events.get(id) ?? [], ...(this.disconnects.get(id)?.length ? { disconnects: this.disconnects.get(id) } : {}), localError: this.localError || undefined, pluginName: PLUGIN_NAME, pluginVersion: PLUGIN_VERSION, runtimeId: this.runtimeId, update: this.updateProgress() };
  }

  controlSnapshot(session) {
    return { holder: "shared", waiting: Boolean(session.pendingSend || session.active) };
  }

  terminalOperation(session, target, owner) {
    const job = [...this.commands.values()].find(job => job.target === target && (!owner || job.owner === owner) && job.status === "running");
    const operation = session.closing ? { kind: "closing" }
      : job ? { kind: "command", actor: job.actor ?? "agent" }
      : session.status().kind === "exited" ? { kind: "disconnected" }
      : session.pendingSend || session.active ? { kind: "waiting", actor: session.pendingSendActor ?? null }
      : { kind: "idle" };
    const previous = session.operationStatus;
    if (!previous || previous.kind !== operation.kind || previous.actor !== operation.actor) session.operationStatus = { ...operation, revision: (previous?.revision ?? 0) + 1 };
    return session.operationStatus;
  }
};
