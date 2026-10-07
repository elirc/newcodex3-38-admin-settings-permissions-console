# Admin Settings & Permissions Console Upskill Lab

This guide turns the admin console into a training lab for authorization: roles versus permissions, server-side enforcement, versioned settings, and audit logs. The whole backend is [server/src/index.ts](../server/src/index.ts), 50 lines long.

**Read this first.** This is a security-themed app, and the code's central protection does not work. The middleware at lines 21-24 gives **every request the `Owner` role**, so the "Owner only" check on settings updates can never fail. The actor recorded in the audit log is whatever the caller puts in an `x-user-id` header. Both were verified by running the server (see [Verification Notes](#verification-notes)). The earlier guide described this flow as "Requires Owner role" and "Reads user roles from request". Neither is true, and this guide corrects that. The gaps are listed as findings, and the exercise ladder builds the real thing.

## 1. What Is Actually Here

| Capability | In running code? | Evidence |
| --- | --- | --- |
| Identity | `req.user.id` from the `x-user-id` header, default `user-owner`. **Roles hardcoded to `["Owner"]` for everyone** | [index.ts:21-24](../server/src/index.ts) |
| Settings update guard | Checks the role **name** `Owner`, which is always present, so it **always passes** | index.ts:31 |
| Value validation | **None:** `z.unknown()` accepts any JSON, or nothing | index.ts:32 |
| Version counter | Increments on every update | index.ts:37 |
| Optimistic locking | **No.** The version is never compared | none |
| Audit log | Actor (spoofable), key, previous, next. **No timestamp.** World-readable | index.ts:38, 48 |
| Permission check endpoint | Uses the role's **permissions** list, a different model from the update guard | [index.ts:42-46](../server/src/index.ts) |
| Teams / membership scoping | **No.** The schema scopes settings by `teamId`; the runtime has one global list | [schema.prisma:47-57](../server/prisma/schema.prisma) |
| Role and permission management routes | **No** (read-only `GET /api/roles`) | index.ts:27 |
| UI calling the API | **No.** Hardcoded, including a `data_retention_days` setting the TypeScript API does not have | [App.tsx:1-5](../client/src/App.tsx) |

## 2. Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from the parent monorepo root | Inferred, not run |
| Run API | `npm run dev -w @learning/admin-settings-permissions-console-server` (port 4038 or `$PORT`) | Inferred |
| Run UI | `npm run dev -w @learning/admin-settings-permissions-console-client` | Inferred |
| Typecheck | `npm run typecheck -w ...-server` | Not run. Expect errors: see section 3.2 |

Both `tsconfig.json` files extend `../../../tsconfig.base.json`, which exists only in the parent `newcodex3` monorepo. [seed.ts](../server/prisma/seed.ts) exports a constant (four roles, three settings) and writes nothing; the API has two roles and two settings.

## 3. Complete Backend Trace

### 3.1 State (lines 11-19)

- Two roles. `Owner` has `settings:update`, `billing:update`, and `members:invite`. `Viewer` has `settings:read`.
- **Owner does not have `settings:read`.** Verified: `GET /api/permissions/check?action=settings:read` returned `allowed: false` for the (always-Owner) caller, while `settings:update` returned `true`. A flat permission list with no implication rule ("update implies read") produces this kind of inconsistency.
- Two settings: `sso_required: false` (version 1) and `invoice_email: "billing@example.com"` (version 3).
- `audit: unknown[]`.

### 3.2 The identity middleware (lines 21-24)

```ts
app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "user-owner", email: "owner@example.com", roles: ["Owner"] };
  next();
});
```

- **Roles are a constant.** No header, token, or lookup can make a caller anything other than `Owner`. Sending `x-role: Viewer` changes nothing, because the server does not read it. Verified: a request with `x-user-id: viewer-7` and `x-role: Viewer` updated `sso_required`.
- **The ID is caller-chosen.** Whatever is in `x-user-id` becomes the audit actor. Verified: an update sent with `x-user-id: ceo@victim.test` was logged with that actor.
- `email` is constant for everyone.
- **Typing:** Express's `Request` type has no `user` property, and the repo contains no `.d.ts` declaration merge. `tsc` would therefore reject `req.user` at lines 22, 31, 38, and 44 (read, not run; `tsx` strips types without checking, so the server still runs). Fix it with `declare global { namespace Express { interface Request { user: SessionUser } } }`, the pattern the parent monorepo's shared `rbac.ts` uses for apps 16-30.

### 3.3 `PATCH /api/settings/:key` (lines 30-40)

```ts
if (!req.user.roles.includes("Owner")) return res.sendStatus(403);   // never true
const input = z.object({ value: z.unknown() }).parse(req.body);
...
setting.value = input.value;
setting.version += 1;
audit.push({ actorId: req.user.id, action: "setting.updated", key: setting.key, previous, next: input.value });
```

1. **Dead guard.** The 403 branch cannot execute (section 3.2). The "viewer cannot update settings" testing recipe can never pass, and it can never fail either. A test written against today's code would pass vacuously.
2. **Role name, not permission.** Even with real roles, line 31 checks for the *name* `Owner` instead of the permission `settings:update` that the role table defines. Adding an `Admin` role with `settings:update` would not let admins update. This is the "role names hardcoded everywhere" failure mode from the pattern card.
3. **No value validation.** `sso_required` became the string `"nope"`, and `invoice_email` became the object `{"evil": true}` (verified). Downstream code that does `if (settings.sso_required)` treats `"nope"` as truthy, so SSO would be "required".
4. **`{}` erases a value.** `z.unknown()` accepts a missing `value`, so `setting.value = undefined`. `JSON.stringify` then **omits the key**. Verified: after `PATCH {}`, `invoice_email` was returned as `{"key":"invoice_email","version":5}` with no `value` at all, while the version still incremented.
5. **No optimistic locking.** The version increments but the request never states which version it edited, so a stale browser tab silently overwrites a newer change.
6. **Billing is not separate.** `invoice_email` is a billing setting, but the guard (if it worked) is the same as for every other setting. The `billing:update` permission is defined but never checked.
7. **Audit has no time and no team.** Entries record actor, key, previous, and next, but no `createdAt` (verified). The schema requires `teamId` and `createdAt`.
8. An unknown key returns 404 text. `data_retention_days` (shown in the UI) returned 404 (verified).

### 3.4 `GET /api/permissions/check` (lines 42-46)

- Uses a **different model** from the PATCH guard: the permission list, not the role name. The two can disagree. For example, a future role with `settings:update` but not named `Owner` would be told `allowed: true` here and then get 403 on the actual PATCH.
- `action` is read from the query string with `z.string()`. A missing `action`, or `?action=a&action=b` (which Express parses into an array), throws, which gives a 500 HTML page (verified).
- The endpoint is useful for the UI (hide buttons), but the original guide's warning stands: **it must not replace server enforcement**. Here it is the only place that consults permissions at all.

### 3.5 Open reads (lines 27, 28, 48)

Roles, settings, and the full audit log are readable by anyone. Audit logs often contain sensitive previous values (old billing emails, security toggles), so the log needs its own permission (`audit:read`).

## 4. Concept Chapters

### 4.1 Authentication versus authorization, in this file

| Question | Who answers it here | Who should |
| --- | --- | --- |
| Who is calling? | The caller, via `x-user-id` | A verified session or token |
| What role do they have in this team? | A constant `["Owner"]` | `TeamMember(teamId, userId) -> Role` (schema.prisma:19-28) |
| May they do X? | Role **name** check on PATCH; permission list on `/check` | One function: `can(user, team, "resource:action")` |
| Who did it, when? | Spoofable actor, no time | Authenticated actor, server timestamp, team |

### 4.2 Roles are bundles; permissions are the unit of enforcement

The schema gets this right: `Permission(roleId, resource, action)` with `@@unique([roleId, resource, action])` (schema.prisma:37-45). Code should only ever ask "does this user have `settings:update`?" and never "is this user an Owner?". Then adding a role is a data change, not a code change. Implication rules (`settings:update` implies `settings:read`) fix the "Owner cannot read" oddity in section 3.1. The E3 reference solution implements both.

### 4.3 Server enforcement versus UI hints

`/api/permissions/check` exists so the React console can hide buttons. Hiding is UX. The mutation route must re-check the same permission through the same function. The canonical failure, "button hidden but API succeeds", is what this API does today for every caller.

### 4.4 Typed settings

`Setting.value` is `Json` in the schema and `unknown` in the code. Each key needs its own schema and its own required permission:

| Key | Type rule | Permission |
| --- | --- | --- |
| `sso_required` | boolean | `security:update` |
| `invoice_email` | valid email | `billing:update` |
| `data_retention_days` | integer 30-3650 | `settings:update` |

A registry like this is data the server owns. Unknown keys are rejected, and adding a setting means adding a row to the registry. The E4 reference validators reject `"nope"`, `{evil: true}`, and `undefined`.

### 4.5 Versioning and optimistic concurrency

The `version` column already exists. Make it a precondition: the client sends the version it loaded (`If-Match: 3` or `{ value, version: 3 }`), and the server returns **409** if the current version differs. The E5 reference shows the stale second tab receiving 409, with the value and audit log untouched.

### 4.6 Audit as a security control

An audit event is only trustworthy if the actor comes from authentication, the timestamp from the server, and the log is append-only with restricted reads. Today the actor is client-chosen, there is no timestamp, and anyone can read the log. As implemented, it would mislead an investigation rather than help one.

### 4.7 Schema versus runtime drift

| Concept | schema.prisma | index.ts |
| --- | --- | --- |
| `Team`, `TeamMember` | yes | absent; one global tenant |
| `Permission(resource, action)` rows | yes | `"resource:action"` strings inside roles |
| `Setting` unique per `(teamId, key)` | yes | global keys |
| `Setting.updatedAt` | yes | absent |
| `AuditEvent.teamId`, `createdAt`, `payload Json` | yes | flat object, no team, no time |

## 5. Feature Traces

### Flow: Update Setting

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Identify | middleware | index.ts:21-24 | ID from header; roles constant `Owner` | Spoofable actor; everyone is Owner |
| Authorize | handler | index.ts:31 | Role-name check | Always passes |
| Validate | zod | index.ts:32 | `z.unknown()` | Any type; `{}` erases the value |
| Find | handler | index.ts:33-34 | By key; 404 text | No team scoping |
| Write + version | handler | index.ts:35-37 | Overwrite, `version += 1` | No precondition, so lost updates |
| Audit | handler | index.ts:38 | Actor, key, previous, next | No timestamp; world-readable |

### Flow: Check Permission

| Step | Owner | File:line | What happens | Risk |
| --- | --- | --- | --- | --- |
| Parse | zod | index.ts:43 | `action` must be a single string | Missing or repeated: 500 |
| Resolve | handler | index.ts:44 | Any of the caller's role names whose permissions include the action | Always the Owner set |
| Respond | handler | index.ts:45 | `{ action, allowed }` | Disagrees with the PATCH guard's model |

## 6. Pattern Cards

### Pattern: Resource-Action Permission

**Problem:** "Admin" becomes too broad.
**In this repo:** modelled in the schema and in the role table's strings, but used only by the check endpoint.
**Failure modes seen here:** the mutation guard checks a role name (index.ts:31).

### Pattern: Versioned Setting

**Problem:** Configuration changes need history and concurrency safety.
**In this repo:** a `version` counter that increments.
**Failure modes seen here:** the counter is never used as a precondition, and there is no history beyond the audit's previous/next.

### Pattern: Audit Every Admin Mutation

**Problem:** Enterprise customers ask who changed what, and when.
**In this repo:** one event per settings update.
**Failure modes seen here:** a spoofable actor, no time, and world-readable.

## 7. Exercise Ladder

Each exercise has a **Goal** and a **Check**. Items marked *(plain node)* need only Node 22. The reference solutions for E2-E5 passed with `node --test` (5 tests). The rest need the monorepo install.

**E1. Prove the guard is dead** *(read + run)*
Goal: send `PATCH /api/settings/sso_required` with `x-user-id: viewer-7` and `x-role: Viewer`.
Check: you get 200 and the audit shows `actorId: "viewer-7"`. Explain in two sentences why line 31 cannot return 403.

**E2. Reproduce the "Owner cannot read" oddity** *(plain node)*
Goal: copy line 44 into a function `allowed(userRoles, action)` with the seed roles.
Check: `allowed(["Owner"], "settings:read") === false` and `allowed(["Owner"], "settings:update") === true`.

**E3. Membership-derived permissions** *(plain node)*
Goal: build `members = [{ teamId, userId, roleId }]` and `can(teamId, userId, action)` that resolves the role from membership, expands implications (`settings:update` implies `settings:read`), and returns false for non-members.
Check: the viewer cannot `settings:update`; the owner can `settings:read`; the owner of team `t1` cannot act in team `t2`.

**E4. Per-key value schemas** *(plain node)*
Goal: write the registry from section 4.4 (validator and required permission per key).
Check: `sso_required("nope")`, `invoice_email({evil:true})`, and `invoice_email(undefined)` are all false; `data_retention_days(30)` is true; `invoice_email` requires `billing:update`.

**E5. Optimistic locking with audit** *(plain node)*
Goal: write `update(setting, value, expectedVersion, actorId, audit, now)` that returns 409 on a version mismatch, else writes and appends an audit entry with `createdAt` and the new `version`.
Check: tab A (version 1) succeeds and tab B (also version 1) gets 409. The value is A's, and there is exactly one audit entry.

**E6. Real authentication middleware**
Goal: replace lines 21-24 with middleware that resolves `x-user-id` against a `users` table, then **membership** for the team in the URL, and returns 401 for unknown users. Add the `declare global` typing from section 3.2.
Check: an unknown user ID returns 401, and `npm run typecheck` passes with no `req.user` errors.

**E7. One authorization function everywhere**
Goal: route both the PATCH guard and `/api/permissions/check` through `can()` from E3, with the permission taken from the E4 registry per key.
Check: a viewer gets 403 on PATCH **and** `allowed: false` from `/check` for the same action. Changing `invoice_email` requires `billing:update`.

**E8. Wire the validators**
Goal: use E4 in the PATCH handler and reject unknown keys and invalid values with 400 JSON.
Check: `{"value":"nope"}` on `sso_required` returns 400, and `{}` returns 400 instead of erasing the value.

**E9. Version precondition over HTTP**
Goal: require `If-Match: <version>` on PATCH and return 409 or 428 (precondition required) when it is missing or stale.
Check: two curl calls with the same `If-Match` give 200 then 409.

**E10. Protect and enrich the audit log**
Goal: require `audit:read` for `GET /api/audit`, add `createdAt` and `teamId` to every event, and make the actor the authenticated user ID.
Check: a viewer gets 403 on the audit route, and every event has an ISO timestamp.

**E11. Dangerous-change confirmations (design)**
Goal: list which settings need a confirmation step (for example turning `sso_required` on can lock out everyone without SSO access) and design a two-step "propose, then confirm" flow.
Check: your design says what happens if the proposer's session expires between the steps.

**E12. Wire the console**
Goal: make [App.tsx](../client/src/App.tsx) load settings, hide edit controls using `/api/permissions/check`, and send `If-Match`.
Check: as a viewer the edit button is hidden, **and** a hand-crafted PATCH still returns 403. Test both.

## 7a. Reproduce the Probes

From the monorepo, after `npm install`, start the API (port 4038) and send these requests in order. The table records what the verification run observed and what each row must become once E6-E10 are done. Treat the right-hand column as the acceptance test for "authorization works".

| # | Request | Headers / body | Observed | Target |
| --- | --- | --- | --- | --- |
| 1 | `PATCH /api/settings/sso_required` | `x-user-id: viewer-7`, `x-role: Viewer`; `{"value":"nope"}` | 200, value `"nope"`, version 2 | 403 (viewer); 400 even for an owner (not a boolean) |
| 2 | `PATCH /api/settings/invoice_email` | `x-user-id: ceo@victim.test`; `{"value":{"evil":true}}` | 200, version 4, audit actor `ceo@victim.test` | 401 (unknown user) |
| 3 | `PATCH /api/settings/invoice_email` | no headers; `{}` | 200, version 5, `value` key missing | 401 without identity; 400 with it |
| 4 | `PATCH /api/settings/data_retention_days` | `{"value":30}` | 404 text | 200 once the key is in the registry |
| 5 | `GET /api/audit` | none | 200, three entries, no timestamps | 401/403 without `audit:read`; entries have `createdAt` |
| 6 | `GET /api/permissions/check?action=settings:update` | none | `allowed: true` | depends on the authenticated user |
| 7 | `GET /api/permissions/check?action=settings:read` | none | `allowed: false` for "Owner" | `true` for owners (implication) |
| 8 | `GET /api/permissions/check` | none | 500 HTML `ZodError` | 400 JSON |
| 9 | `GET /api/permissions/check?action=a&action=b` | none | 500 HTML (array received) | 400 JSON |

The most important test to keep forever is a pair: row 1 as a viewer must fail at the API **even when** the UI would have hidden the button.

## 8. Senior Review Findings

| ID | Severity | Finding | Evidence | Fix |
| --- | --- | --- | --- | --- |
| F1 | Critical | Everyone is `Owner`; the update guard can never fail | index.ts:22, 31; a `Viewer`-headed request updated a setting | E6, E7 |
| F2 | High | Audit actor is caller-chosen | index.ts:22, 38; actor `ceo@victim.test` logged | E6, E10 |
| F3 | High | Setting values unvalidated; `{}` erases a value | index.ts:32, 36; `"nope"`, `{evil:true}`, missing value all 200 | E4, E8 |
| F4 | High | Two authorization models (role name versus permission list) | index.ts:31 versus 44 | E7 |
| F5 | Medium | No optimistic locking despite a version counter | index.ts:37 | E5, E9 |
| F6 | Medium | Audit log world-readable, no timestamp | index.ts:38, 48 | E10 |
| F7 | Medium | Billing setting guarded like any other; `billing:update` unused | index.ts:12, 31 | E4 + E7 |
| F8 | Low | Owner lacks `settings:read` | index.ts:12; `/check` returned false | Implications (E3) |
| F9 | Low | `/check` returns 500 on a missing or repeated `action` | probe | Return 400 |
| F10 | Low | `req.user` untyped; typecheck would fail | lines 22, 31, 38, 44 (read) | Declaration merge |

Strengths to keep: the audit entry records both previous and next values (good diff shape), settings carry a version, the permission vocabulary (`resource:action`) is already in place, and an unknown setting key gives 404 rather than creating a new key.

## 9. Cross-Stack Comparison (TypeScript vs the `-net` twin)

| Concern | TypeScript (this repo) | .NET twin `Program.cs` |
| --- | --- | --- |
| Role source | constant `Owner` | **`x-role` request header**, default `Owner` when absent |
| Can a caller pick their role? | No (everyone is Owner anyway) | Yes: any caller can send `x-role: Owner` |
| Guard checks | role **name** | **permission** (`settings:update`) |
| Forbidden response | 403 via `sendStatus` | `Results.Forbid()` with no authentication scheme registered, which typically throws and becomes a 500 (*verify*) |
| Audit actor | `x-user-id` header | hardcoded `user-owner` |
| Audit ID / time | none / none | GUID / `UtcNow` |
| Settings | 2 | 3 (includes `data_retention_days`) |
| Owner has `settings:read` | no | no |

The .NET twin uses the better model (permission strings through one `IsAllowed` function), but feeds it a client-supplied role. This is a textbook confused deputy: the server trusts the caller to say how powerful the caller is.

## 10. Debugging Scenarios

1. **"The Update button is hidden for viewers, but a viewer changed a setting."** Server enforcement is absent (F1). There is no viewer at runtime.
2. **"The audit says the CEO changed the billing email."** The actor comes from `x-user-id` (F2). Do not trust it until E6.
3. **"SSO is required for everyone after a typo."** `sso_required` was set to a non-boolean truthy string (F3). Check the audit `next` value.
4. **"`invoice_email` disappeared from the settings response."** Someone sent `PATCH {}` (F3). `undefined` values are dropped by `JSON.stringify`.
5. **"My change was overwritten by a colleague's older tab."** No version precondition (F5).
6. **"The permission check says yes but the PATCH says 403."** After you add roles: the two routes use different models (F4).

## 11. Contribution Practice

Good first tickets: E8 (validators), F9 (400 for a bad `action`), audit timestamps, the `req.user` typing, and adding `settings:read` to Owner (or E3 implications).

Mid-level tickets: E6 + E7 (real identity, one `can()`), E9 (optimistic locking), E10 (audit protection), team scoping.

Senior projects: a custom role builder with permission migrations, delegated admin (a team admin who cannot grant permissions they lack), enterprise policy controls, and the E11 confirmation flow.

## 12. Interview Prep From This App

- **Code review drill:** hand someone lines 21-40 and ask for the most severe bug. Expected: F1, the constant role.
- **Concept:** roles versus permissions, and why checking `role === "Owner"` does not scale.
- **Design:** "Design an enterprise SaaS admin console." Cover membership-scoped RBAC, typed settings, optimistic locking, an audit log, and billing/security boundaries.
- **Cross-stack:** why is reading the role from a request header (the .NET twin) worse than hardcoding it?

## 13. Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Authorization bypass (constant Owner) | index.ts:21-24, 31, probe | Any caller changes any setting | High (run) | E6, E7 |
| Spoofed audit actor | index.ts:22, 38, probe | Misleading investigations | High (run) | E6 |
| Invalid setting values | index.ts:32, probe | Bad configuration, erased values | High (run) | E4, E8 |
| Lost updates | index.ts:37 | Silent overwrites | High (read) | E5, E9 |
| Audit exposure | index.ts:48 | Leaks previous sensitive values | Medium | E10 |

## Verification Notes

Refined on 2026-10-06 against the committed code.

What was run:

- `server/src/index.ts` was copied to a scratch folder, its imports were pointed at already-installed Express 4.22, zod 3.25, and cors 2.8, and helmet was replaced by a pass-through stub (security headers were **not** verified). The copy was run with `node --experimental-strip-types` (Node 22.16; type stripping does not typecheck) and probed with `fetch`: the `Viewer`-headed update (200), the spoofed actor, the object value, the `{}` erasure (value key missing, version 5), the 404 for `data_retention_days`, `/check` results (`settings:update` true, `settings:read` false), and the 500s for missing or repeated `action`.
- The E2-E5 reference solutions passed with `node --test` (5 tests).

Not run: `npm install`, `tsc` (so the `req.user` typing finding is from reading), Prisma, Vite, the React client, and the .NET twin.
