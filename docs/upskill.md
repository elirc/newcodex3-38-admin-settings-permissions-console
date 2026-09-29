# Admin Settings & Permissions Console Upskill Lab

This guide turns the admin console into a training lab for enterprise settings, team roles, granular permissions, settings versioning, billing/security boundaries, and audit logs.

## Fast Track

| Goal | Command | Status |
| --- | --- | --- |
| Install | `npm install` from repo root | Inferred, not run |
| Run API | `npm run dev -w @learning/admin-settings-permissions-console-server` | Inferred, not run |
| Run UI | `npm run dev -w @learning/admin-settings-permissions-console-client` | Inferred, not run |
| Seed | `npm run seed -w @learning/admin-settings-permissions-console-server` | Inferred, not run |

First files to open:

1. [schema.prisma](../server/prisma/schema.prisma) - teams, roles, permissions, settings, audit events.
2. [index.ts](../server/src/index.ts) - settings updates, permission check, audit log.
3. [App.tsx](../client/src/App.tsx) - admin settings navigation and version display.

## Key Flows

### Flow: Update Setting

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Check role | API | [index.ts](../server/src/index.ts) | Requires Owner role | Needs granular permission model |
| Validate value | API | [index.ts](../server/src/index.ts) | Accepts unknown setting value | Setting-specific schemas needed |
| Version setting | Domain | [index.ts](../server/src/index.ts) | Increments version and audits diff | Race without optimistic locking |

### Flow: Check Permission

| Step | Owner | File | What happens | Risk |
| --- | --- | --- | --- | --- |
| Resolve roles | Auth | [index.ts](../server/src/index.ts) | Reads user roles from request | Header/auth scaffold only |
| Match action | API | [index.ts](../server/src/index.ts) | Checks role permissions | No resource scoping |
| Return decision | UI/API | [index.ts](../server/src/index.ts) | Sends allowed boolean | Must not replace server enforcement |

## Stack Mastery

**Granular permissions:** Roles are bundles; permissions are specific resource/action pairs.

**Settings versioning:** Settings affect production behavior. Store versions, previous values, actor, and timestamp.

**Enterprise UX:** Admin screens should make dangerous changes clear, reversible, and auditable.

**Server enforcement:** Hiding buttons in React is helpful UX, not authorization.

## Pattern Cards

### Pattern: Resource-Action Permission

**Problem:** “Admin” becomes too broad.
**Real example:** `Permission.resource` and `Permission.action` in [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** role names hardcoded everywhere.

### Pattern: Versioned Setting

**Problem:** Config changes need history.
**Real example:** `Setting.version` in [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** overwriting settings with no audit.

### Pattern: Audit Every Admin Mutation

**Problem:** Enterprise customers ask who changed what.
**Real example:** `AuditEvent` in [schema.prisma](../server/prisma/schema.prisma).
**Failure modes:** no accountability for security/billing changes.

## Code Reading Gym

1. Annotate [index.ts](../server/src/index.ts): where permission checks happen.
2. Annotate [schema.prisma](../server/prisma/schema.prisma): how roles connect to users and settings.
3. Annotate [App.tsx](../client/src/App.tsx): which settings need confirmations.

Fake-code contrast:

```ts
// Illustrative fake code: not from this repo.
if (user.role === "admin") updateAnySetting();
```

Better shape: check a scoped permission such as `settings:update` or `billing:update`, then audit the diff.

## Quality Engineering

Testing recipes:

- Viewer cannot update settings.
- Owner can update settings.
- Setting version increments on update.
- Audit event stores previous and next values.
- Permission check is enforced on mutation, not only UI.

Debug scenarios:

1. Button hidden but API succeeds: inspect server-side authorization.
2. Setting overwritten by stale page: inspect optimistic locking.
3. Audit missing actor: inspect auth context.

Security checklist:

- Derive roles from authenticated membership.
- Validate values per setting key.
- Add optimistic locking for settings.
- Audit billing and security changes.

## Contribution Practice

Good first tickets: add member table, add audit filter, add setting editor.

Mid-level tickets: add custom role builder, add optimistic locking, add setting schemas.

Senior projects: design enterprise policy controls, design delegated admin, design permission migration strategy.

## Interview Prep From This App

System design: Design an enterprise SaaS admin console. Mid-level focus: RBAC, settings, audit, billing/security boundaries.

Code review: Block authorization that relies only on role names or frontend visibility.

## Risk Register

| Risk | Evidence | Impact | Confidence | Suggested fix |
| --- | --- | --- | --- | --- |
| Auth is scaffolded header/user | [index.ts](../server/src/index.ts) | Privilege spoofing | High | Real session/JWT auth |
| Unknown setting values accepted | [index.ts](../server/src/index.ts) | Bad config | High | Per-setting schemas |
| No optimistic locking | [schema.prisma](../server/prisma/schema.prisma) | Lost updates | Medium | Version precondition |

## Verification Notes

Created on 2026-07-05. No installs, builds, database migrations, auth, or tests were run.
