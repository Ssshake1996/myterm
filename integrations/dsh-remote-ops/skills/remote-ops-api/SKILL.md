---
name: remote-ops-api
description: Manage saved Remote Ops RESTful/API environments, log in with a stored username/password to obtain Token or Cookie, execute business or device API requests, and inspect redacted execution records. Use remote_api_* tools for API operations; use remote-ops-environments for SSH environments.
---

# Remote Ops API

Use the plugin tools so the user sees the same login, request and response in **Remote Ops → API**. Requests originate on the DSH host. For a service with a different authentication contract, establish the login workflow before sending business requests.

The result area has **响应 / 记录** tabs. Expand JSON arrows, then click a field name to copy its RFC 6901 JSON Pointer (array indices are numeric; `~` becomes `~0` and `/` becomes `~1`). Copy the pointer, not the field value, into login configuration. A colored HTTP 2xx badge still requires checking business success fields.

Use the top-left **返回工作区** button to leave environment management and restore the current API request draft. Choose a Token extraction pointer from the actual login response.

For **新建 API 环境** and **更多环境操作 → 编辑**, click **API 分组** to search and select an existing API group. The form inherits the selected group or uses **默认分组** (`default`) when creating from all groups. Type a new name and choose **新建分组** to add it on save. Escape dismisses the list and cancel discards the draft.

Use exact `environments[].group` values from `remote_api_environment_list`. Pass `group` directly to `remote_api_environment_save`, including the API `id` when moving an existing environment. Use `default` for the default group. Omit `group` on unrelated edits. Verify the saved ID and group by listing again. API groups come from saved API entries and are independent of terminal group tools.

In **环境 → API**, filter by group or search, then choose **使用** to select the environment and return to the request workspace; this alone does not log in or send a request. **编辑** stays visible; set the group in the edit form. **更多环境操作 → 删除环境** opens a confirmation, and **批量管理 → 删除所选** confirms the selected names and addresses. Deletion removes configuration and login sessions but keeps execution records; an environment with an active request is retained with an error. Read the result before retrying failed items.

## Fast path

1. `remote_api_environment_list {}`. Pick the exact API environment ID, base URL and group. Do not invent IDs or use an SSH environment ID as the API ID.
2. If the environment is missing, `remote_api_environment_save` with name, baseUrl and auth. For edits, pass id and only the changed fields. Omitted/null fields keep values; `{}` clears headers/headerRefs/extraBody; empty string clears optional text. No SSH fields are required. Optional sshEnvironmentId links the exact existing SSH, Telnet or Serial environment for the same device. Credentials remain separate.
3. When auth.mode is token/cookie and the current conversation has no login session, `remote_api_login {environment, requestId}`. Check state=completed. A 200 response alone is insufficient: the configured token/cookie must be found. The tool never returns the password or token.
4. `remote_api_request {environment, requestId, method, path, body?}`. Check **state, httpStatus and response.body**. HTTP 2xx only means HTTP success; inspect the business API's success/error fields too.
5. `remote_api_records {requestId}` retrieves full redacted details. With no requestId it lists this conversation's summaries, including UI requests. Use the same ID to inspect an ongoing or uncertain operation, not a new mutation.

## Environment example

When the user explicitly supplies an account/password for this environment, call `remote_api_environment_save` with `auth.username` and a **top-level `password`**. Do not redirect them to the GUI or put the password inside `auth`, headers, extraBody or URLs. The plugin writes it to DSH credentials and saves only its reference; the GUI remains an alternative. Use only the supplied password, preserving spaces and special characters, never the example placeholder.

Create and update accept `password` (1–8192 characters). Omit/null keeps the saved credential; empty string is rejected. To replace only the password, pass the exact `id` and `password`. Alternatively pass an existing `auth.passwordRef` and omit `password`; supplying both is rejected. Password replacement uses a separate reference so other environments are unaffected, and invalidates this API environment's login sessions. Log in again before the next request. Plugin results/configuration omit the password; the host still manages conversation and tool-call history.

```json
{
  "name": "Lab device API",
  "group": "lab",
  "baseUrl": "https://device.example/api/v1",
  "password": "user-supplied-password",
  "auth": {
    "mode": "token",
    "username": "operator",
    "loginPath": "login",
    "bodyFormat": "json",
    "usernameField": "username",
    "passwordField": "password",
    "tokenSource": "body",
    "tokenPointer": "/data/token",
    "headerName": "Authorization",
    "prefix": "Bearer "
  }
}
```

Login is one POST; usernameField/passwordField are literal top-level body keys. tokenPointer and successPointer use **JSON Pointer** (`/data/token`, not `data.token` or XPath). For form login use bodyFormat=form. For a token in a response header use tokenSource=header and tokenResponseHeader. For Cookie use mode=cookie and preferably cookieName; Cookie domain/path/Secure/expiry rules apply. Optional csrfCookie and csrfHeader send a cookie value in a header. Optional successPointer + successValue checks a login business flag.

For API keys or other secret headers use `headerRefs: {"X-Api-Key":"LAB_API_KEY"}`; headers only accept non-secret values. Preserve managed token/CSRF headers. TLS certificates are verified; use caPem for a private CA certificate.

## Request example

Replace the environment ID with one actually returned by list. Use a path within the saved base URL. A leading `/` preserves its prefix: both `volumes` and `/volumes` resolve to `/api/v1/volumes` in the example. A redirect is returned for inspection; verify the endpoint before another request.

```json
{
  "environment": "api-id-returned-by-list",
  "requestId": "inspect-volumes-1",
  "method": "GET",
  "path": "volumes?limit=20"
}
```

`body` accepts an actual JSON object/array or literal text. Use an object for JSON, not a string containing serialized JSON. Omit body for GET/HEAD. Request size limit 1 MiB; response preview 128 KiB with truncated=true when shortened. Use explicit API pagination to obtain more data.

## Recovery and boundaries

- **API_LOGIN_REQUIRED / API_CREDENTIAL_MISSING**: configure credentials or login explicitly. No business request was dispatched during preflight.
- **401 / API_AUTH_EXPIRED**: session is cleared; request is not replayed. Inspect the receipt and, for mutations, query device state before considering another attempt. Login again explicitly.
- **state=unknown** (timeout, cancellation, interrupted response): the device may already have applied the operation. Do not retry automatically or claim it failed. Check with a read-only request or ask the user how to verify.
- **http_error**: inspect HTTP status and redacted body; 3xx is returned without following redirects. Fix the endpoint when needed.
- Reusing an identical requestId/arguments returns its retained receipt. Different arguments with the same ID fail. Deduplication covers only the last 100 receipts per conversation in this DSH process; after eviction/restart, inspect device state before retrying.
- Environment edits invalidate login sessions. Already running requests keep their captured target; their old login cannot populate the new configuration. UI selection never changes an Agent request's environment.
- Login sessions and execution records are isolated by conversation and live only until DSH restarts. Configurations and credential references persist. Export JSON from the API pane before restart when records are needed.
- Stopping the DSH conversation cancels waiting Agent requests; already dispatched requests cannot be rolled back. Closing/switching the plugin pane does not cancel requests. Humans and Agent may operate concurrently.
- Login uses one POST returning Token/Cookie; renew an expired session with an explicit login. Obtain endpoints and field mappings from the system's API documentation or a user-provided contract.

## Drafts and comparison (v0.22+)

- For a user-confirmed terminal-to-API mapping, obtain the exact environment IDs from both lists. Set `sshEnvironmentId` and `portPathTemplate` with `remote_api_environment_save`. Use one literal `{port}` in a relative path such as `/interfaces/{port}`, without scheme, query, traversal or fragment. Verify the actual device endpoint first. Clear the template with an empty string when unlinking. No credentials transfer.
- In the terminal, search for a line containing one port identifier such as `port-084`. Choose the linked endpoint to prepare a GET for 84. No mapping means copy only. If several endpoints match, verify device and URL explicitly. A changed connection or mapping requires a fresh check. For a draft-only request, do not call `remote_api_request`.
- API → 记录 → 用作草稿 restores the original environment, method and redacted path. Query, per-request headers and body are cleared. 撤回草稿 works before editing or sending. 对比上次 uses stored responses only. Use `remote_api_records` to compare the prior successful complete JSON for the same environment, method and URL. Distinguish missing, null, false and zero. Do not replay a request to fill a gap.
