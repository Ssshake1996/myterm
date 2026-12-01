import { homedir } from "node:os";
import { join } from "node:path";
import { CREDENTIAL_REF_RE, ID_RE, SESSION_NAME_PREFIX, TERMINAL_ENCODINGS } from "./constants.js";
import { validateCliProfile, validateTerminalSize } from "./cli-profile.js";
import { WINDOWS_SHELLS } from "./windows-shell.js";
import { validateSerial } from "./serial-config.js";
import { validateTelnet } from "./telnet-config.js";
import { validateMml } from "./mml-config.js";
import { RE2JS } from 're2js';
import { keyPassphraseRef } from "./environment-password.js";

export { sessionError, summarizeError } from "./errors.js";

let sessionNameSequence = 0;
let environmentIdSequence = 0;

export function normalizeTerminalEncoding(value) {
  const normalized = String(value ?? "utf-8").trim().toLowerCase();
  return TERMINAL_ENCODINGS.has(normalized) ? normalized : "utf-8";
}
export function defaultPasswordRef(environmentId) {
  const suffix = String(environmentId ?? "").trim().replace(/[^a-zA-Z0-9_]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  return `DSH_REMOTE_OPS_${suffix || "ENV"}_PASSWORD`;
}
export function resolveRemoteHome() { const configured = process.env.DSH_HOME?.trim(); return configured ? configured.replace(/^~(?=[\\/])/, homedir()) : join(homedir(), ".dsh"); }

export function normalizeGroupName(value) {
  const normalized = String(value ?? "default")
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "-")
    .replace(/[. ]+$/g, "")
    .replace(/-+/g, "-")
    .slice(0, 64);
  return normalized || "default";
}

export function toLosslessJson(value) {
  const seen = new Set();
  const visit = (current, arrayItem = false) => {
    if (current === undefined) return arrayItem ? null : undefined;
    if (current === null || typeof current === "string" || typeof current === "boolean") return current;
    if (typeof current === "number") return Number.isFinite(current) ? current : null;
    if (typeof current === "bigint") return current.toString();
    if (typeof current !== "object") return undefined;
    if (seen.has(current)) throw new TypeError("Tool output contains a circular value");
    seen.add(current);
    const result = Array.isArray(current) ? current.map((item) => visit(item, true)) : Object.fromEntries(Object.entries(current).flatMap(([key, item]) => {
      const normalized = visit(item);
      return normalized === undefined ? [] : [[key, normalized]];
    }));
    seen.delete(current);
    return result;
  };
  return visit(value) ?? null;
}

export function validateEnvironment(value) {
  const errors = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["environment must be an object"] };
  if (Object.hasOwn(value, "password")) errors.push("Pass password as a tool/save argument so it is stored in DSH credentials; environment definitions contain only passwordRef");
  if (["passphrase", "clearPassphrase", "passphraseConfigured"].some(key => Object.hasOwn(value, key))) errors.push("Key passphrases belong in the separate SSH credential input");
  if (value.passphraseRef && (typeof value.id !== "string" || value.passphraseRef !== keyPassphraseRef(value.id))) errors.push("Invalid environment key passphrase reference");
  const telnet = value.transport === "telnet";
  const serial = value.transport === "serial";
  if (serial) errors.push(...validateSerial(value.serial));
  for (const field of ["id", "name", ...(serial ? [] : ["host"]), ...(!serial && (!telnet || value.telnet?.loginMode === "username-password") ? ["username"] : [])]) {
    if (typeof value[field] !== "string" || value[field].trim().length === 0) errors.push(`${field} is required`);
  }
  if (typeof value.id === "string" && !ID_RE.test(value.id)) errors.push("id must contain only letters, numbers, dot, underscore or hyphen");
  if (value.port !== undefined && (!Number.isInteger(value.port) || value.port < 1 || value.port > 65535)) errors.push("port must be 1-65535");
  if (value.transport !== undefined && !["ssh", "telnet", "serial"].includes(value.transport)) errors.push("transport must be ssh, telnet or serial");
  if (value.username !== undefined && typeof value.username !== "string") errors.push("username must be a string");
  errors.push(...validateTelnet(value.telnet));
  errors.push(...validateMml(value, RE2JS));
  if (telnet && (value.privateKeyPath || value.hostKeySha256 || value.shell && value.shell !== "server-default")) errors.push("Telnet uses the device CLI; SSH keys, fingerprints and Windows shell selection require SSH");
  if (value.platform !== undefined && !["auto", "windows", "posix"].includes(value.platform)) errors.push("platform must be auto, windows or posix");
  if (value.shell !== undefined && !WINDOWS_SHELLS.includes(value.shell)) errors.push("shell must be server-default, cmd, windows-powershell or pwsh");
  if (value.platform === "posix" && value.shell && value.shell !== "server-default") errors.push("Windows shells require platform windows or auto");
  if (value.readyTimeoutMs !== undefined && (!Number.isInteger(value.readyTimeoutMs) || value.readyTimeoutMs < 1000 || value.readyTimeoutMs > 120000)) errors.push("readyTimeoutMs must be 1000-120000");
  if (value.hostKeySha256 !== undefined && value.hostKeySha256 !== "" && !/^SHA256:[A-Za-z0-9+/]{43}$/.test(value.hostKeySha256)) errors.push("hostKeySha256 must be an OpenSSH SHA256 fingerprint");
  if (value.privateKeyPath !== undefined && typeof value.privateKeyPath !== "string") errors.push("privateKeyPath must be a string");
  if (value.passwordRef !== undefined && typeof value.passwordRef !== "string") errors.push("passwordRef must be a string");
  if (typeof value.passwordRef === "string" && value.passwordRef !== "" && !CREDENTIAL_REF_RE.test(value.passwordRef)) errors.push("passwordRef must be a valid Harness credential reference");
  if (value.encoding !== undefined && !TERMINAL_ENCODINGS.has(String(value.encoding).trim().toLowerCase())) errors.push("encoding must be one of utf-8, gb18030, big5, windows-1252 or iso-8859-1");
  errors.push(...validateCliProfile(value.cliProfile), ...validateTerminalSize(value.terminal));
  return { ok: errors.length === 0, errors };
}

export function ownerId(owner) {
  const id = owner?.id;
  if (typeof id !== "string" || !id) throw new Error("REMOTE_AGENT_REQUIRED: an active Harness agent is required");
  return id;
}

export function newSessionName(environmentId) {
  sessionNameSequence += 1;
  return `${SESSION_NAME_PREFIX}${environmentId}-${Date.now().toString(36)}-${sessionNameSequence.toString(36)}`;
}

export function newEnvironmentId(host) {
  environmentIdSequence += 1;
  const safeHost = String(host ?? "environment").trim().toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^[.-]+|[.-]+$/g, "").slice(0, 42) || "environment";
  return `env-${safeHost}-${Date.now().toString(36)}-${environmentIdSequence.toString(36)}`;
}
