import cors from "cors";
import express from "express";
import helmet from "helmet";
import { z } from "zod";

const app = express();
app.use(helmet());
app.use(cors());
app.use(express.json());

const roles = [
  { id: "role-owner", name: "Owner", permissions: ["settings:update", "billing:update", "members:invite"] },
  { id: "role-viewer", name: "Viewer", permissions: ["settings:read"] }
];
const settings = [
  { key: "sso_required", value: false, version: 1 },
  { key: "invoice_email", value: "billing@example.com", version: 3 }
];
const audit: unknown[] = [];

app.use((req, _res, next) => {
  req.user = { id: req.header("x-user-id") ?? "user-owner", email: "owner@example.com", roles: ["Owner"] };
  next();
});

app.get("/health", (_req, res) => res.json({ ok: true, service: "admin-settings-permissions-console" }));
app.get("/api/roles", (_req, res) => res.json(roles));
app.get("/api/settings", (_req, res) => res.json(settings));

app.patch("/api/settings/:key", (req, res) => {
  if (!req.user.roles.includes("Owner")) return res.sendStatus(403);
  const input = z.object({ value: z.unknown() }).parse(req.body);
  const setting = settings.find((item) => item.key === req.params.key);
  if (!setting) return res.sendStatus(404);
  const previous = setting.value;
  setting.value = input.value;
  setting.version += 1;
  audit.push({ actorId: req.user.id, action: "setting.updated", key: setting.key, previous, next: input.value });
  res.json(setting);
});

app.get("/api/permissions/check", (req, res) => {
  const action = z.string().parse(req.query.action);
  const allowed = roles.some((role) => req.user.roles.includes(role.name) && role.permissions.includes(action));
  res.json({ action, allowed });
});

app.get("/api/audit", (_req, res) => res.json(audit));

app.listen(process.env.PORT ?? 4038, () => console.log("Admin Console API listening"));
