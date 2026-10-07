# 38. Admin Settings & Permissions Console

A JS/React/TypeScript/Node learning app about admin authorization: team roles, resource-action permissions, versioned settings, billing and security settings, and audit logs.

This repo is one app from the `newcodex3` learning monorepo (`apps/38-admin-settings-permissions-console`). Its sibling `newcodex3-38-admin-settings-permissions-console-net` implements the same API in ASP.NET Core.

## Security status: teaching scaffold, authorization does not work

These were verified by running the server. Do not reuse this code as-is.

- The identity middleware gives **every request the `Owner` role**. The settings update guard checks for `Owner`, so it can never refuse anyone.
- The audit actor is taken from the caller-supplied `x-user-id` header.
- Setting values are not validated: a boolean can become a string or an object, and an empty body erases the value.
- The version counter increments but is never checked, so concurrent edits silently overwrite each other.

What is sound: audit entries record previous and next values, settings carry versions, and the `resource:action` permission vocabulary exists, ready for a real `can()` function.

## What is inside

| Path | What it is | Status |
| --- | --- | --- |
| `server/src/index.ts` | The whole Express API in 50 lines: roles, settings, guarded PATCH, permission check, audit list | Runs. In-memory |
| `server/prisma/schema.prisma` | `Team`, `TeamMember`, `Role`, `Permission(resource, action)`, team-scoped `Setting` with `version`, `AuditEvent` | Design only |
| `server/prisma/seed.ts` | A constant listing four roles and three settings | Writes nothing |
| `client/src/App.tsx` | Admin console mock with settings and versions | Hardcoded; does not call the API |
| `docs/upskill.md` | Trace, security findings, and an exercise ladder that builds membership-derived permissions, typed settings, optimistic locking, and a trustworthy audit log | Start here |

## Running it

The app needs the parent monorepo (the `tsconfig.json` files extend `../../../tsconfig.base.json`). Inferred and not run:

```bash
npm install
npm run dev -w @learning/admin-settings-permissions-console-server   # API on port 4038
npm run dev -w @learning/admin-settings-permissions-console-client   # Vite UI
```

See [docs/upskill.md](docs/upskill.md).
