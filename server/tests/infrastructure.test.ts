import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Koa from "koa";
import Router from "@koa/router";
import z from "zod";
import { SessionType } from "../src/enums/SessionType.js";
import { ClientSafeError } from "../src/middleware/clientSafeError.js";
import type { Container, Snapshot } from "../src/services/infrastructure/contract.js";
import { AlertTracker, diagnose, failure, health, metrics, projectSummary } from "../src/services/infrastructure/diagnostics.js";
import { registerInfrastructureRoutes } from "../src/services/infrastructure/routes.js";
import { projectJournal } from "../src/services/infrastructure/security.js";
import { readSnapshot, seal, unseal, writeSnapshot } from "../src/services/infrastructure/snapshot.js";

const at = "2026-12-30T12:00:00.000Z";
const start = Date.parse(at);
const sample = { at, error: null, data: { hostname: "test", kernel: null, arch: "x64", os: null, cpuModel: null, cpus: 2,
  virtualization: null, uptime: 80 } } satisfies Snapshot<"host">;

test("authenticated snapshots reject invalid keys, schema mismatches, tampering and cross-source reuse", () => {
  const key = randomBytes(32);
  const encrypted = seal("host", sample, key);
  expect(encrypted.includes(Buffer.from("hostname"))).toBe(false);
  expect(unseal("host", encrypted, key)).toEqual(sample);
  expect(() => unseal("network", encrypted, key)).toThrow();
  expect(() => unseal("host", encrypted, randomBytes(32))).toThrow();
  encrypted[encrypted.length - 1] ^= 1;
  expect(() => unseal("host", encrypted, key)).toThrow();
  expect(() => unseal("host", seal("host", { ...sample, data: { cpus: 1 } }, key), key)).toThrow();
});

test("collection failures are independent from the last valid snapshot", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bymr-infra-"));
  try {
    const key = randomBytes(32);
    await writeSnapshot("host", sample, key, dir);
    const failed = { at: "2026-12-30T12:01:00.000Z", data: null, error: "permission" };
    await writeSnapshot("host", failed, key, dir);
    expect(await readSnapshot("host", key, dir)).toEqual(sample);
    expect(await readSnapshot("host", key, dir, true)).toEqual(failed);
    await writeFile(join(dir, "network.bin"), new Uint8Array(1048612));
    await expect(readSnapshot("network", key, dir)).rejects.toThrow();
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("RAM uses MemAvailable and incomplete coverage cannot certify health", () => {
  const resources = { at, error: null, data: { cpu: [], load: [0, 0, 0] as [number, number, number],
    processes: null, memory: { total: 100, available: 60, free: 10, cache: 50, buffers: 5, swapFree: 0, swapTotal: 0 } } };
  const inputs = { host: sample, resources };
  const values = metrics(inputs, start);
  expect(values["host.ram"]).toBe(40);
  expect(values["host.swap"]).toBeUndefined();
  expect(metrics(inputs, start + 360000)["host.collector"]).toBe(0);
  expect(health(diagnose(inputs, values, start), []).score).toBeNull();
});

test("Compose groups dynamically discovered containers and classifies successful init jobs", () => {
  const init = { name: "new-sandbox-db-init-1", project: "new-sandbox", state: "exited",
    exit: 0, health: "none", kind: "task", oom: false, volumes: [], networks: [] } as unknown as Container;
  const app = { ...init, name: "new-sandbox-api-1", state: "running", kind: "service", cpu: 14, memory: 128, health: "healthy" } as Container;
  expect(failure(init)).toBe(false);
  expect(failure({ ...init, exit: 1 })).toBe(true);
  expect(projectSummary([init, app])[0]).toMatchObject({ name: "new-sandbox", running: 1, stopped: 0, failed: 0, state: "Em execução", cpu: 14 });
});

test("alerts require persistence and hysteresis, and gaps interrupt a pending alert", () => {
  const tracker = new AlertTracker();
  const persist = 180_000;
  const cpu = (value: number, now: number) => diagnose({}, { "host.cpu": value }, now).filter((result) => result.id === "cpu");
  expect(tracker.update(cpu(95, start), start).active).toHaveLength(0);
  expect(tracker.update(cpu(95, start + persist), start + persist).active).toHaveLength(0);
  for (let i = 4; i <= 6; i++) tracker.update(cpu(95, start + i * 60000), start + i * 60000);
  expect(tracker.update(cpu(95, start + 360_001), start + 360_001).active[0].severity).toBe("critical");
  expect(tracker.update(cpu(73, start + 390_000), start + 390_000).active).toHaveLength(1);
  expect(tracker.update(cpu(69, start + 420_000), start + 420_000).active).toHaveLength(1);
  expect(tracker.update(cpu(69, start + 600_000), start + 600_000).changes[0].state).toBe("resolved");
});

test("journal projection only emits fixed event types and ignores forgeable SSH identifiers", () => {
  const secrets = ["password=one", "Cookie: session=two", "Bearer three", "postgres://user:four@db", "-----BEGIN PRIVATE KEY-----"];
  const row = { __REALTIME_TIMESTAMP: String(start * 1000), _SYSTEMD_UNIT: "sshd.service", PRIORITY: "4" };
  const entries = projectJournal([
    { ...row, MESSAGE: "Failed password for admin " + secrets.join(" ") },
    { ...row, MESSAGE: "Accepted publickey for admin" },
    { ...row, _SYSTEMD_UNIT: "other.service", SYSLOG_IDENTIFIER: "sshd", UNIT: "sshd.service", MESSAGE: "Failed password for admin" },
  ].map((item) => JSON.stringify(item)).join("\n"));
  expect(entries.map((entry) => entry.kind)).toEqual(["sshFailure", "sshSuccess", "journal"]);
  for (const secret of secrets) expect(JSON.stringify(entries)).not.toContain(secret);
});

test("infrastructure routes deny unauthorized requests and expose bounded, no-cache reads for administrators", async () => {
  const app = new Koa();
  const router = new Router({ prefix: "/account" });
  router.use(async (ctx, next) => {
    ctx.set("Cache-Control", "no-store");
    try { await next(); }
    catch (error) {
      ctx.status = error instanceof ClientSafeError ? error.status : error instanceof z.ZodError ? 400 : 500;
      ctx.body = { error: true };
    }
  });
  registerInfrastructureRoutes(router, async (ctx, next) => {
    const role = ctx.get("x-test-account");
    if (!role) { ctx.status = 401; return; }
    ctx.authUser = { userid: 1001, server_role: role === "player" ? "player" : "moderator", can_manage_roles: role !== "moderator",
      banned: role === "banned" } as typeof ctx.authUser;
    ctx.sessionType = role === "game" ? SessionType.GAME : SessionType.WEBSITE;
    await next();
  });
  app.use(router.routes());
  app.use(router.allowedMethods());
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
  try {
    const binding = server.address();
    if (!binding || typeof binding === "string") throw new Error("Missing test listener");
    const base = `http://127.0.0.1:${binding.port}/account/moderation/infrastructure/`;
    const get = (path: string, role?: string) => fetch(base + path, { headers: role ? { "x-test-account": role } : {} });
    expect((await get("overview")).status).toBe(401);
    for (const role of ["player", "moderator", "game", "banned"]) expect((await get("inventory", role)).status).toBe(403);
    const allowed = await get("overview", "admin");
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get("cache-control")).toBe("no-store");
    expect(await allowed.json()).toMatchObject({ status: "unavailable", collectorStatus: "unavailable", collectedAt: null });
    expect((await get("logs?pageSize=999", "admin")).status).toBe(400);
    expect((await get("metrics/history?series=host.invalid", "admin")).status).toBe(400);
    expect((await get("docker/containers/invalid", "admin")).status).toBe(400);
    expect((await get("docker/containers/" + "a".repeat(64), "admin")).status).toBe(404);
    expect((await fetch(base + "overview", { method: "POST", headers: { "x-test-account": "admin" } })).status).toBe(405);
  } finally { server.closeAllConnections(); server.close(); }
});
